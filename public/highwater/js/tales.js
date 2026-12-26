// What a village remembers. Its worst storms get names, stones and a day in the year; people who came through something, or
// are the best at something, get a nickname. Rules only.
import { KIND, idx, inside } from './terrain.js';
import { dateOf } from './almanac.js';
import { YEAR } from './weather.js';
import { best, grown, old, ageOf, remember } from './people.js';
import { clamp } from './util.js';

const MOST = 14;
export const book = g => (g.tales ||= { storms: [], days: [], held: {}, nickT: 0 });
const pickBy = (L, n) => L[Math.abs(Math.floor(n)) % L.length];
const WHAT = {
  gale: ['Great Gale', 'Long Wind', 'Roof-taker'],
  squall: ['Black Squall', 'Sudden Wind', 'Wall of Wind'],
  hail: ['Great Hail', 'Ice Rain', 'Broken Sky'],
  thunder: ['Night of Thunder', 'Burning Sky', 'Long Thunder'],
  twister: ['Twister', 'Black Rope', 'Devourer'],
  deluge: ['Great Flood', 'Drowned Days', 'Brown Water'],
  icejam: ['Ice Flood', 'Breaking of the Ice'],
  blizzard: ['Great Snow', 'White Dark', 'Buried Days'],
  icestorm: ['Glass Night', 'Weight of Ice'],
  dust: ['Dust Dark', 'Red Wind'],
  dry: ['Dry Wind'],
  heat: ['Great Heat', 'Burning Summer'],
  cold: ['Great Freeze', 'Black Frost'],
};
/** How hard a storm bit, for deciding what is told of it. */
export const weight = r =>
  (r.names?.length || r.dead || 0) * 3 +
  (r.lost?.length || 0) * 1.5 +
  (r.dmg || 0) +
  (r.crop || 0) +
  Math.max(0, (r.crest || 0) - 40) * 0.08 +
  Math.max(0, (r.wind || 0) - 95) * 0.05 +
  (r.burst ? 3 : 0) +
  Math.max(0, r.surge || 0) * 2;

/** Write a storm down, if it was worth it. Returns the entry when it is one of the worst yet. */
export function chronicle(g, r) {
  const B = book(g),
    w = weight(r);
  if (w < 2.2) return null;
  const flood = r.crest > 45 && (r.wind || 0) < 85,
    sea = (r.surge || 0) > 0.25,
    L = sea
      ? ['Night of the Sea', 'Salt Flood', 'High Tide']
      : r.burst
        ? ['Breaking of the Dam', 'Day the Lake Came']
        : flood && !['deluge', 'icejam'].includes(r.type)
          ? WHAT.deluge
          : WHAT[r.type] || ['Great Storm'];
  let name = pickBy(L, g.seed + B.storms.length * 7 + r.t0 * 3);
  const taken = q => B.storms.some(s => s.name === q);
  if (taken(name))
    name =
      L.find(q => !taken(q)) ||
      `${['Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh'][B.storms.filter(s => s.name.endsWith(L[0])).length - 1] || 'Last'} ${L[0]}`;
  const e = {
    id: g.nextId++,
    name,
    type: r.type,
    t: Math.round(r.t0 * 100) / 100,
    w: Math.round(w * 10) / 10,
    wind: Math.round(r.wind),
    crest: Math.round(r.crest),
    hail: Math.round(r.hail * 10) / 10,
    surge: sea ? Math.round(r.surge * 10) / 10 : 0,
    dead: (r.names || []).slice(0, 12),
    lost: r.lost.length,
    heroes: (r.heroes || []).slice(0, 4),
  };
  B.storms.push(e);
  const top = [...B.storms].sort((a, b) => b.w - a.w);
  if (B.storms.length > MOST) {
    const last = top.filter(s => !g.buildings.some(b => b.tale === s.id) && !B.days.some(d => d.tale === s.id)).pop();
    if (last) B.storms.splice(B.storms.indexOf(last), 1);
  }
  if ((e.w >= 4 || e.dead.length) && B.days.filter(d => d.tale).length < 2) {
    const d = (g.t + g.weather.flip) % YEAR;
    if (!B.days.some(q => Math.abs(q.d - d) < 1.5)) {
      B.days.push({
        id: e.id,
        tale: e.id,
        name: `${/^(Night|Day|Breaking|Weight|Drowned|Buried)/.test(name) ? 'Remembrance of the ' + name : name + ' Day'}`,
        d: Math.floor(d),
        sad: e.dead.length > 0,
      });
      g.say(`People say this will not be forgotten. ${B.days[B.days.length - 1].name} will be kept every year.`, 'info');
    }
  }
  return top[0] === e || e.dead.length ? e : null;
}
/** A storm told in a few plain sentences. */
export function telling(g, e) {
  const out = [];
  if (e.crest > 34) out.push(`The river stood at its height in ${dateOf(e.t, g.weather.flip)}.`);
  if (e.surge) out.push('The sea came over the banks.');
  if (e.wind > 60) out.push(`Gusts reached ${e.wind} km/h.`);
  if (e.hail > 1.5) out.push(`Hail fell ${Math.round(e.hail)} cm across.`);
  out.push(e.lost ? `${e.lost === 1 ? 'One building was' : `${e.lost} buildings were`} lost.` : 'Every wall held.');
  out.push(
    e.dead.length
      ? `${e.dead.length > 1 ? `${e.dead.slice(0, -1).join(', ')} and ${e.dead[e.dead.length - 1]}` : e.dead[0]} died.`
      : 'Nobody died.',
  );
  if (e.heroes?.length) out.push(`They still speak of ${e.heroes.join(' and ')}.`);
  return out.join(' ');
}
/** The worst storm that has no stone yet. */
export const unmarked = g =>
  [...(g.tales?.storms || [])]
    .filter(s => !g.buildings.some(b => b.tale === s.id))
    .sort((a, b) => b.w + b.dead.length * 4 - a.w - a.dead.length * 4)[0];
/** A new stone is cut for the worst storm without one. */
export function carve(g, b) {
  if (b.tale) return;
  const s = unmarked(g);
  b.tale = s?.id || 0;
  if (s) {
    g.spirit = clamp(g.spirit + 0.05);
    g.stats.stones = (g.stats.stones || 0) + 1;
    g.say(
      s.dead.length ? `The names of the dead are cut in the stone: ${s.name}` : `A stone stands for the ${s.name}`,
      'good',
      g.center(b),
    );
    g.emit('changed', { b });
  }
}
export const taleOf = (g, b) => (g.tales?.storms || []).find(s => s.id === b.tale);
/** Comfort from stones, up to three of them. */
export const comfort = g =>
  Math.min(
    3,
    g.buildings.reduce((n, b) => n + (b.kind === 'memorial' && b.prog >= 1 && b.tale ? 1 : 0), 0),
  ) * 0.02;

// ---------------------------------------------------------------- festival days
/** The fixed ones every village keeps, by day of the year. */
export function calendar(g) {
  const B = book(g),
    L = [...B.days];
  if (g.pop >= 12 || g.stats.fests)
    L.push({ id: 'light', name: 'Midwinter Lights', d: 20 }, { id: 'boats', name: 'River Day', d: 7 });
  if (g.t > 18) L.push({ id: 'found', name: 'Founding Day', d: Math.floor((g.began ?? 1) + g.weather.flip) % YEAR });
  return L.sort((a, b) => a.d - b.d);
}
export const fest = g => (g.fest && g.t < g.fest.till ? g.fest : null);
/** Hold today's festival, once the weather and the stores allow. A storm puts it off for up to two days. */
export function festival(g) {
  const B = book(g);
  if (fest(g) || g.nofest) return false;
  const now = g.weather.now,
    d = (g.t + g.weather.flip) % YEAR,
    f = g.dayFrac,
    y = Math.floor((g.t + g.weather.flip) / YEAR);
  if (f < 0.6 || f > 0.72) return false;
  for (const q of calendar(g)) {
    const late = d - q.d;
    if (late < 0 || late >= 3 || B.held[q.id] === y || (q.tale && g.t - (B.storms.find(s => s.id === q.tale)?.t ?? 0) < 5))
      continue;
    if (q.id === 'found' && y === Math.floor(((g.began ?? 1) + g.weather.flip) / YEAR)) continue;
    const foul = g.danger() || now.rain > 0.3 || now.snow > 0.45 || now.wind > 50 || now.temp < -14;
    if (foul || g.foodDays < 3 || g.fires.length) {
      if (late >= 2 && B.held[q.id] !== y) {
        B.held[q.id] = y;
        g.spirit = clamp(g.spirit - 0.03);
        g.say(`${q.name} went by unkept. ${foul ? 'The weather would not have it' : 'There was not food enough'}`, 'warn');
      }
      continue;
    }
    B.held[q.id] = y;
    g.fest = { id: q.id, name: q.name, till: Math.floor(g.t) + 0.985, sad: !!q.sad, lights: true };
    g.res.food -= Math.min(g.res.food * 0.2, g.mouths * 0.35);
    g.spirit = clamp(g.spirit + (q.sad ? 0.08 : 0.13));
    g.lore += 1;
    g.stats.fests = (g.stats.fests || 0) + 1;
    const s = q.tale && B.storms.find(k => k.id === q.tale);
    for (const p of g.people) p.think = 0;
    g.say(
      s
        ? `${q.name}. Lanterns are set on the river, and the old tell of it: ${telling(g, s)}`
        : q.id === 'light'
          ? 'Midwinter Lights. Every window has a lamp, and the fire is built high.'
          : q.id === 'boats'
            ? 'River Day. Lanterns go down the river for luck with the water.'
            : `Founding Day. The village is ${y - Math.floor(((g.began ?? 1) + g.weather.flip) / YEAR)} years old.`,
      'good',
      g.center(g.hearth),
    );
    g.emit('festival', { f: g.fest });
    return true;
  }
  return false;
}
/** Where someone goes on a festival evening: rings about the fire, or the river bank with a lantern. */
export function party(g, p) {
  const F = fest(g);
  if (!F || g.fires.length || g.raid?.units) return null;
  const now = g.weather.now;
  if (now.rain > 0.4 || now.wind > 60 || g.danger()) return null;
  const h = g.center(g.hearth),
    k = Math.floor(g.t * 22);
  const a = p.id * 2.39 + (F.sad ? 0 : k * 0.5),
    r = 3 + (p.id % 4) * 1.15 + Math.min(4, g.pop * 0.02),
    x = h.x + Math.cos(a) * r,
    z = h.z + Math.sin(a) * r;
  if (inside(x | 0, z | 0)) {
    const i = idx(x | 0, z | 0);
    if (!g.occ[i] && g.water.h[i] < 0.05 && g.terrain.kind[i] !== KIND.BED)
      return { key: 'party' + (F.sad ? p.id : k), x, z, act: 'play', near: 0.7 };
  }
  return { key: 'idle', x: h.x + Math.cos(p.id) * 2.6, z: h.z + Math.sin(p.id) * 2.6, act: 'idle', near: 1 };
}
export const nextFest = g => {
  const d = (g.t + g.weather.flip) % YEAR;
  return calendar(g)
    .map(q => ({ ...q, in: (q.d - Math.floor(d) + YEAR) % YEAR }))
    .sort((a, b) => a.in - b.in)[0];
};

// ---------------------------------------------------------------- nicknames
const FROM = [
  [/lightning/i, ['Thunder-touched', 'the Struck']],
  [/shipwreck/i, ['the Unsinkable', 'Saltblood']],
  [/brought a boat home/i, ['Stormsail', 'the Steady']],
  [/drowned/i, ['the Undrowned', 'Riverborn']],
  [/landslide/i, ['the Unburied', 'Earth-spat']],
  [/cut down by hail/i, ['Hailhead', 'Icebitten']],
  [/hurt in a storm/i, ['Stormscar', 'Windthrown']],
  [/burned/i, ['Cinder', 'the Singed']],
  [/froze/i, ['Frostfoot', 'the Cold']],
  [/raiders/i, ['the Scarred', 'Shieldarm']],
  [/lost at sea/i, ['Saltblood']],
  [/^pulled .* out of/i, ['Lifeline', 'Sure-hand']],
  [/fever/i, ['the Lucky']],
  [/first to see/i, ['Far-eye', 'the Wanderer']],
];
const CRAFT = {
  food: ['Green-hand', 'Long-furrow'],
  wood: ['Oak-arm', 'Splinter'],
  stone: ['Stonefist', 'Deep-digger'],
  fire: ['Soot-beard', 'Hammerhand'],
  craft: ['Quick-fingers', 'the Clever'],
  care: ['Kind-hands', 'the Mender'],
  sky: ['Cloud-reader', 'the Weatherwise'],
  guard: ['Spearwall', 'the Watchful'],
};
/** Name in full, nickname and all. */
export const called = p => (p.nick ? `${p.name} ${p.nick}` : p.name);
/** Now and then the village finds a new name for someone who has earned it. Never for more than one in five. */
export function nicknames(g) {
  const B = book(g);
  if (g.t < B.nickT) return null;
  B.nickT = g.t + 0.4;
  const P = g.people.filter(p => grown(p, g.t)),
    have = P.filter(p => p.nick).length;
  if (have >= Math.max(2, g.pop / 5)) return null;
  const used = new Set(P.map(p => p.nick)),
    free = L => L.find(n => !used.has(n));
  const give = (p, nick, why) => {
    p.nick = nick;
    remember(p, g.t, `People began to say “${called(p)}”`);
    g.say(`${p.name} is called ${called(p)} now, ${why}`, 'info', p);
    g.stats.nicks = (g.stats.nicks || 0) + 1;
    return p;
  };
  for (const p of P)
    if (!p.nick)
      for (const [d, text] of p.log || []) {
        if (g.t - d > 6) continue;
        const f = FROM.find(q => q[0].test(text)),
          n = f && free(f[1]);
        if (n) return give(p, n, `after what happened: ${text.charAt(0).toLowerCase() + text.slice(1)}`);
      }
  for (const p of P)
    if (!p.nick) {
      const b = best(p);
      if (b && b[1] > 0.88) {
        const n = free(CRAFT[b[0]] || []);
        if (n) return give(p, n, 'the best there is at it');
      }
    }
  const e = [...P].sort((a, b) => a.born - b.born)[0];
  if (e && !e.nick && old(e, g.t) && ageOf(e, g.t) > 68 && !used.has('the Old'))
    return give(e, 'the Old', 'who remembers more than anyone');
  return null;
}
