// The printing house and the photographer. A paper comes out each morning, set from what really happened: the village's own
// log, the forecast as the watchers have it, the market, and a few small notices. Rules only: the page is laid out in ui.js,
// and the photographs are taken in camera.js.
import { FOLK } from './defs.js';
import { priceOf } from './market.js';
import { railTo } from './rails.js';
import { ageOf, grown } from './people.js';
import { BIG, SYS, called } from './weather.js';
import { clamp, hash2 } from './util.js';

export const KEEP = 7, // papers kept
  ALBUM = 12, // photographs kept
  HEED = 0.85; // harm a storm does to people who read that it was coming
const up = b => b.prog >= 1,
  crewed = (g, kind) => g.buildings.find(b => b.kind === kind && up(b) && b.roof > 0.1 && g.assigned(b) > 0),
  pickBy = (L, n) => L[Math.abs(Math.floor(n)) % L.length];
export const mastOf = (g, town) =>
  `The ${town} ${pickBy(['Herald', 'Courier', 'Barometer', 'Messenger', 'Weathercock', 'Gazette'], g.seed)}`;

const DULL = /^(Not enough|Done|Nobody|A caravan sets out|Goods go by train|Work starts|All your)|firewood|record/i,
  WEIGHT = { bad: 3, warn: 1.6, good: 2, info: 0.8 };
/** The day's news, best first: each thing once, the freshest telling of it. */
export function news(g, since) {
  const seen = new Set();
  return g.log
    .filter(e => e.t > since && !DULL.test(e.text))
    .map(e => ({
      ...e,
      w:
        (WEIGHT[e.tone] || 1) +
        (/killed|taken by|died|froze|lost|burned|washed away|torn/i.test(e.text) ? 2 : 0) +
        (/first|open!|founded|born|married/i.test(e.text) ? 1.2 : 0),
    }))
    .filter(e => {
      const k = e.text.replace(/[0-9]+/g, '#').slice(0, 24);
      return !seen.has(k) && seen.add(k);
    })
    .sort((a, b) => b.w - a.w);
}
/** The forecast in print, no surer than the watchers are. */
export function skyLine(g) {
  const L = g.weather.warnings(g.t, g.skill).filter(u => u.eta < 1.6 && u.chance > 0.3 && SYS[u.as]),
    u = L.find(q => BIG.includes(q.as)) || L[0],
    T = Math.round(g.weather.now.temp);
  if (!u) return { text: `Fair, as far as our watchers can tell. ${T}° at press time.`, big: false };
  const at = u.on ? 'over us now' : u.eta < 0.35 ? 'within hours' : u.eta < 0.9 ? 'before tomorrow' : 'tomorrow or the day after';
  return {
    text: `${called(u.as, u.great)} ${at}, ${clamp(Math.round(u.chance * 10), 1, 9)} chances in 10. ${BIG.includes(u.as) ? 'Rope down roofs and keep children close.' : 'Take a hat.'} ${T}° at press time.`,
    big: BIG.includes(u.as),
  };
}
/** Small notices from the state of the place. */
function notices(g, n) {
  const P = g.people.filter(p => grown(p, g.t)),
    who = k => P[Math.floor(hash2(n, k, g.seed & 1023) * P.length)]?.name || 'A neighbour',
    has = k => g.buildings.some(b => b.kind === k && up(b)),
    w = g.weather.now,
    oldest = g.people.reduce((a, b) => (!a || ageOf(b, g.t) > ageOf(a, g.t) ? b : a), null),
    L = [
      `Lost: one hat, last seen going east at speed. ${who(1)}.`,
      `${who(2)} offers lessons in knots. Bring your own roof.`,
      `Found on the bank: a left boot. The river may keep the other.`,
      `Wanted: a ladder that reaches. Ask for ${who(3)}.`,
      `${who(4)} wishes it known that the goat has been spoken to.`,
    ];
  if (g.buildings.some(b => b.roof < 0.6 && up(b))) L.push(`For sale: part of a roof, lightly used. ${who(5)}.`);
  if (has('tavern')) L.push('At the tavern tonight: a song about the last storm, with all the verses.');
  if (has('fold')) L.push(`Would whoever is feeding the flock at night please stop. ${who(6)}.`);
  if (has('station')) L.push('Passengers are reminded that the train leaves when it leaves.');
  if (has('glass')) L.push('Glasshouse open to visitors. No throwing.');
  if (has('radio')) L.push('Those with strong opinions on the evening music may keep them.');
  if (w.temp < 2) L.push(`Mittens, all sizes, some in pairs. ${who(7)}.`);
  if (w.temp > 26) L.push(`Shade to let, by the hour. ${who(8)}.`);
  if (oldest && ageOf(oldest, g.t) > 60)
    L.push(`${oldest.name}, who is ${Math.floor(ageOf(oldest, g.t))}, says the storms were bigger once.`);
  const a = Math.floor(hash2(n, 11) * L.length),
    b = (a + 1 + Math.floor(hash2(n, 12) * (L.length - 1))) % L.length;
  return [L[a], L[b]];
}
/** Set one page. `album` is the realm's photographs, for a picture if there is a new one. */
export function compose(g, town, since, album = []) {
  const n = (g.paper?.n || 0) + 1,
    L = news(g, since),
    sky = skyLine(g),
    top = L[0],
    born = g.people.filter(p => p.born > since && !p.dead).map(p => p.name);
  let head, lead;
  if (top) {
    const cut = top.text.search(/[.!?:]\s|[,;]\s(?!and |but |or )/);
    head = (cut > 14 ? top.text.slice(0, cut) : top.text).replace(/[.!]$/, '');
    lead =
      cut > 14
        ? top.text
            .slice(cut + 1)
            .trim()
            .replace(/^./, c => c.toUpperCase())
            .replace(/([^.!?])$/, '$1.')
        : '';
  } else {
    const w = g.weather.now;
    head =
      w.rain > 0.2
        ? 'Rain, and more of it'
        : w.temp > 28
          ? 'Heat, and nothing but'
          : w.temp < -4
            ? 'Cold enough to stop a clock'
            : 'A quiet day, thankfully';
  }
  lead ||= pickBy(
    [
      `${g.pop} people live here now, and most of them have an opinion on it.`,
      'Our readers will want to know more, and so would we.',
      'It was much talked about at the hearth last night.',
      'Older readers say they saw it coming.',
    ],
    n + g.seed,
  );
  const dear = g.known.coin
    ? ['food', 'wood', 'cloth', 'stone']
        .map(k => [k, priceOf(g, k)])
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
    : null;
  return {
    n,
    t: Math.round(g.t * 100) / 100,
    name: mastOf(g, town),
    head,
    lead,
    news: L.slice(1, 5).map(e => e.text),
    sky: sky.text,
    big: sky.big,
    born: born.slice(0, 4),
    prices: dear,
    notes: notices(g, n),
    pic:
      [...album].reverse().find(q => q.t > since - 0.2 && q.t <= g.t + 0.01 && (q.town === undefined || q.town === town))?.id ||
      0,
    w: top?.w || 0,
  };
}
/** One paper a day, just after sunrise, if there is wood for the paper and somebody to print it. */
export function printing(g, town, album) {
  const P = (g.paper ||= { n: 0, day: -1, heed: 0, L: [] }),
    day = Math.floor(g.t);
  if (P.day === day || g.dayFrac < 0.24) return null;
  const b = crewed(g, 'press');
  if (!b) return null;
  b.lack = g.res.wood < 1 ? 'wood' : '';
  if (b.lack) return null;
  g.res.wood -= 1;
  P.day = day;
  const e = compose(g, town, P.L.length ? P.L.at(-1).t : g.t - 1, album);
  P.n = e.n;
  P.L.push(e);
  if (P.L.length > KEEP) P.L.shift();
  if (e.big) P.heed = g.t + 1.3;
  g.lore += 0.5;
  g.spirit = clamp(g.spirit + 0.012);
  g.stats.papers = e.n;
  for (const l of g.lines || [])
    if (l.kind === 'rail' && FOLK.some(f => f.id === l.to) && railTo(g, l.to)) {
      const f = g.folk.find(q => q.id === l.to);
      if (f) f.rel = clamp(f.rel + 0.008); // they read it there too
    }
  if (e.n === 1 || e.w >= 4) g.say(`${e.name}: ${e.head}`, 'info', { sheet: 'paper' });
  return e;
}
/** Whether people have read of the storm that is on them. */
export const heeded = g => (g.paper?.heed || 0) > g.t;

/** Something worth a plate, if the photographer is at work and there is light to do it by. */
export function subject(g) {
  const b = crewed(g, 'photo');
  if (!b || g.t < (b.shotT ?? 0)) return null;
  const W = g.weather,
    now = W.now,
    r = g.report,
    dark = g.isNight,
    done = (r && (r.shots ||= {})) || {};
  let q = null;
  if (W.twister && !done.twister) {
    done.twister = 1;
    q = { why: 'Twister', x: W.twister.x, z: W.twister.z, wide: 1 };
  } else if (r && r.crest > 46 && W.discharge > r.crest * 0.93 && !dark && !done.flood) {
    done.flood = 1;
    q = { why: 'The river over its banks', flood: 1 };
  } else if (r && now.stormK > 0.7 && !done.storm && (!dark || now.bolt > 0.3)) {
    done.storm = 1;
    q = { why: called(r.type, r.great), wide: 1 };
  } else if ((g.sky?.bow || 0) > 0.6 && !dark) q = { why: 'A rainbow', bow: 1 };
  else if (g.snow > 0.6 && !dark && now.snow < 0.1 && (g.stats.snowShot ?? -9) < g.t - 12) {
    g.stats.snowShot = g.t;
    q = { why: 'After the snow', wide: 1 };
  }
  if (!q) return null;
  b.shotT = g.t + (q.bow ? 2 : 0.12);
  return { ...q, s: r ? Math.round(r.t0 * 100) / 100 : 0 };
}
/** Put a photograph in the album. The oldest that nobody has marked goes when it is full. */
export function paste(realm, q) {
  const A = (realm.album ||= []);
  q.id = (A.reduce((m, e) => Math.max(m, e.id), 0) || 0) + 1;
  A.push(q);
  while (A.length > ALBUM) {
    const k = A.findIndex(e => !e.keep);
    A.splice(k < 0 || k === A.length - 1 ? 0 : k, 1);
  }
  return q;
}
