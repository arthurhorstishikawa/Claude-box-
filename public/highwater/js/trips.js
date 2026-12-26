// People who travel by train: visitors who come to see the place and spend a little, and those a village sends away to safety
// when a storm is on its way. Rules only: the trains are drawn in tracks.js, and visitors with everyone else in render.js.
import { HASTE, depart, fire, office, platform, railTo } from './rails.js';
import { N } from './terrain.js';
import { grown, old } from './people.js';
import { BELL, BIG } from './weather.js';
import { clamp } from './util.js';
import { landed } from './war.js';

export const ROOM = 24; // seats on one train
const RUN = 0.16, // days from when a train is first heard of to when it stands at the platform
  SIGHTS = ['market', 'tavern', 'hall', 'memorial', 'lighthouse', 'dam', 'harbour', 'bath', 'photo', 'hearth'],
  TAKE = { market: 4, tavern: 3, bath: 2, photo: 3 }; // coins left behind, about
const up = b => b.prog >= 1;

const openLines = g => (g.lines || []).filter(l => l.kind === 'rail' && railTo(g, l.to));

// ---------------------------------------------------------------- visitors
/** How many want to come: a place with something to see draws more. */
export const draw = g =>
  1 + SIGHTS.filter(k => k !== 'hearth' && g.buildings.some(b => b.kind === k && up(b))).length * 0.5 + (g.spirit > 0.6 ? 1 : 0);

function callers(g) {
  const V = (g.guests ||= []),
    rough = g.bell || g.weather.gust > 62 || landed(g);
  if (g.coming) {
    if (g.t < g.coming.due) return;
    const c = g.coming,
      st = office(g, 'rail') || g.buildings.find(b => b.kind === 'station' && up(b));
    g.coming = null;
    if (!st) return;
    const p = platform(st),
      see = SIGHTS.map(k => g.buildings.find(b => b.kind === k && up(b))).filter(Boolean);
    for (let k = 0; k < c.n; k++) {
      const stops = [];
      for (const b of g.rng.chance(0.5) ? see : [...see].reverse()) if (stops.length < 3 && g.rng.chance(0.55)) stops.push(b.id);
      if (!stops.length) stops.push(see[0].id);
      V.push({
        id: 900000 + g.nextId++,
        from: c.to,
        x: p.x + (k - c.n / 2) * 0.5,
        z: p.z,
        y: g.ground(p.x, p.z),
        tint: g.rng.int(0, 7),
        skin: g.rng.int(0, 3),
        face: 0,
        load: true,
        stops,
        till: g.t + 0.004 * k,
      });
    }
    g.stats.visitors = (g.stats.visitors || 0) + c.n;
    if (g.stats.visitors === c.n) g.say('The first visitors have come by train', 'good', p);
    return;
  }
  if (V.length) {
    const l = V.every(v => v.done) && openLines(g).find(l => l.to === V[0].from);
    if (l && !rough) {
      depart(g, l, false, 1, { who: 1 });
      // now and then somebody finds they would rather stay
      if (g.housing > g.pop && g.spirit > 0.45 && g.rng.chance(0.14)) {
        const v = V[0],
          p = g.addPerson(v.x, v.z);
        p.tint = v.tint;
        p.skin = v.skin;
        g.say(`${p.name} came to visit by train, and has asked to stay`, 'good', p);
        g.emit('joined', { p });
      }
      g.guests = [];
      g.guestT = g.t + 0.6;
    }
    return;
  }
  if (g.t < (g.guestT ?? 0)) return;
  g.guestT = g.t + 0.06;
  const f = g.dayFrac,
    L = openLines(g);
  if (!L.length || rough || g.refuge || f < 0.28 || f > 0.6 || g.weather.now.stormK > 0.2) return;
  const l = g.rng.pick(L);
  g.coming = { to: l.to, n: clamp(Math.round(draw(g) * g.rng.range(0.5, 1.1)), 1, 6), due: g.t + RUN };
  depart(g, l, true, 1, { who: 1, due: g.coming.due });
}
function pay(g, v, b) {
  const n = TAKE[b.kind],
    F = (g.fares ||= { coin: 0, lore: 0 });
  if (n && g.known.coin) {
    const c = g.rng.int(n - 1, n + 2);
    g.gain('coin', c);
    F.coin += c;
  } else {
    g.lore += 0.15; // travellers' tales
    F.lore += 0.15;
  }
}
/** Visitors walk about as anyone does, and make for the station when the weather turns. `dt` is seconds. */
export function stroll(g, dt) {
  const V = g.guests;
  if (!V?.length) return;
  const st = g.buildings.find(b => b.kind === 'station' && up(b)),
    rough = g.bell || g.weather.gust > 62 || landed(g);
  let looks = 1;
  for (const v of V) {
    v.moving = false;
    if (v.inside) {
      if (!v.done || !st) v.inside = false;
      continue;
    }
    if (!rough && v.till > g.t) continue;
    let b = rough ? null : g.bmap.get(v.stops[0]);
    if (!b && !rough && v.stops.length) {
      v.stops.shift();
      continue;
    }
    if (b && Math.hypot(v.x - b.x - b.w / 2, v.z - b.z - b.d / 2) < Math.hypot(b.w, b.d) / 2 + 0.9) {
      v.face = Math.atan2(b.x + b.w / 2 - v.x, b.z + b.d / 2 - v.z);
      pay(g, v, b);
      v.stops.shift();
      v.path = null;
      v.till = g.t + g.rng.range(0.03, 0.08);
      continue;
    }
    b ||= st;
    if (!b) {
      v.done = v.inside = true;
      continue;
    }
    if (b === st) {
      const p = platform(st);
      if (Math.hypot(v.x - p.x, v.z - p.z) < 1.6 || v.lost > 4) {
        v.done = v.inside = true;
        v.stops = [];
        continue;
      }
    }
    if (!v.path || v.to !== b.id) {
      if (!looks || v.wait > g.t) continue;
      looks--;
      const q = b === st ? platform(st) : g.center(b);
      v.to = b.id;
      v.path = g.findPath(v.x, v.z, q.x, q.z, b.id, 5000);
      v.pi = 0;
      if (!v.path) {
        v.lost = (v.lost || 0) + 1;
        v.wait = g.t + 0.01;
        if (b !== st) v.stops.shift();
        continue;
      }
    }
    const c = v.path[v.pi];
    if (c === undefined) {
      v.path = null;
      continue;
    }
    if (g.water.h[c] > 0.35) {
      v.path = null;
      v.wait = g.t + 0.01;
      v.lost = (v.lost || 0) + 0.5;
      continue;
    }
    const dx = (c % N) + 0.5 - v.x,
      dz = ((c / N) | 0) + 0.5 - v.z,
      l = Math.hypot(dx, dz) || 1,
      m = Math.min(l, (rough ? 4 : 2.3) * dt);
    v.x += (dx / l) * m;
    v.z += (dz / l) * m;
    v.y = g.ground(v.x, v.z);
    v.face = Math.atan2(dx, dz);
    v.moving = true;
    if (l - m < 0.12) v.pi++;
  }
}

// ---------------------------------------------------------------- away from the storm
/** Those a storm is hardest on. */
export const frailOnes = g =>
  g.people.filter(
    p => !p.dead && !p.trip && !p.away && !p.swept && !p.aboard && (!grown(p, g.t) || old(p, g.t) || p.hp < 0.5 || p.sick > 0),
  );
const over = (realm, to) => {
  const W = typeof to === 'number' ? realm?.town(to)?.W : realm?.village?.(to)?.W;
  return !!W?.now && (W.now.stormK > 0.25 || W.gust > 72);
};
/** Send them off by the next train. Returns why not, or nothing. */
export function sendAway(g, realm, to) {
  const L = openLines(g).filter(l => to === undefined || l.to === to);
  if (g.refuge) return 'A train is already seeing to it';
  if (!L.length) return 'No line is open';
  const l = L.find(l => !over(realm, l.to));
  if (!l) return `The storm is over ${L[0].name} too`;
  const list = frailOnes(g).slice(0, ROOM);
  if (!list.length) return 'Everyone here is grown and well';
  if (!fire(g)) return 'No coal or wood for the engine';
  const st = office(g, 'rail'),
    c = g.center(st),
    kin = g.people.filter(p => grown(p, g.t) && !old(p, g.t) && !p.trip && !p.away && !p.swept && !p.aboard && !list.includes(p));
  list.push(
    ...kin
      .sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z))
      .slice(0, Math.min(ROOM - list.length, Math.ceil(list.length / 8))),
  ); // somebody has to go with them
  g.refuge = { id: g.nextId++, to: l.to, name: l.name, phase: 'gather', st: st.id, n: list.length, till: g.t + 0.16 };
  for (const p of list) Object.assign(p, { trip: g.refuge.id, path: null, goalKey: '', at: '', think: 0 });
  g.say(`${list.length} people are called to the station, to go to ${l.name}`, 'warn', platform(st));
  return '';
}
const party = g => g.people.filter(p => p.trip === g.refuge?.id);
const free = p => Object.assign(p, { trip: 0, away: false, inside: false, goalKey: '', path: null, think: 0 });
/** Everyone back at once, as when you ride off to another settlement. */
export function callIn(g) {
  for (const p of party(g)) free(p);
  g.refuge = g.coming = null;
  g.guests = [];
}
/** What someone on their way to that train is doing. */
export function boarding(g, p) {
  const R = g.refuge,
    st = R && g.bmap.get(R.st);
  if (!R || R.id !== p.trip || !st) return null;
  const q = platform(st);
  return { key: 'refuge', x: q.x, z: q.z, act: 'board', near: 1.8 };
}
/** Is it safe to bring them home? */
export const calm = g =>
  !g.bell &&
  !g.report &&
  g.weather.now.stormK < 0.1 &&
  g.weather.discharge < 26 &&
  !g.weather.warnings(g.t, g.skill).some(u => BIG.includes(u.as) && u.eta < 0.6 && u.chance > 0.45);
function refuge(g, realm) {
  const R = g.refuge;
  if (!R) {
    if (
      g.fleeing &&
      g.t > (g.fleeT ?? 0) &&
      g.weather
        .warnings(g.t, g.skill)
        .some(u => (BELL.includes(u.as) || u.as === 'deluge') && u.eta > 0.12 && u.eta < 0.6 && u.chance > 0.55 && u.p > 0.45)
    ) {
      g.fleeT = g.t + 0.1;
      if (openLines(g).length) sendAway(g, realm);
    }
    return;
  }
  const L = party(g),
    l = railTo(g, R.to);
  if (R.phase === 'gather') {
    if (!l || !g.bmap.get(R.st)) {
      for (const p of L) free(p);
      g.refuge = null;
      g.say(`The line to ${R.name} is shut. Nobody could leave.`, 'bad');
      return;
    }
    if (!L.every(p => p.away) && g.t < R.till) return;
    for (const p of L) if (!p.away) free(p); // the train will not wait for ever
    const on = L.filter(p => p.away).length;
    if (!on) {
      g.refuge = null;
      return;
    }
    R.n = on;
    R.phase = 'away';
    R.back = g.t + Math.max(0.25, l.days * HASTE);
    depart(g, l, false, 2, { who: 1 });
    g.stats.saved = (g.stats.saved || 0) + on;
    g.say(`The train is away with ${on} aboard. They will be safe at ${R.name}.`, 'good');
  } else if (R.phase === 'away') {
    if (g.t < R.back || (!R.call && (!calm(g) || g.dayFrac < 0.2 || g.dayFrac > 0.72))) return;
    if (!l) {
      if (!R.told) g.say(`They cannot come home from ${R.name} until the line is clear`, 'warn');
      R.told = true;
      return;
    }
    R.phase = 'home';
    R.due = g.t + RUN;
    depart(g, l, true, 2, { who: 1, due: R.due });
  } else if (g.t >= R.due) {
    const st = g.bmap.get(R.st) || g.hearth,
      q = platform(st);
    L.forEach((p, k) => {
      free(p);
      p.x = q.x + ((k % 7) - 3) * 0.45;
      p.z = q.z + ((k / 7) | 0) * 0.35;
      p.y = g.ground(p.x, p.z);
    });
    g.refuge = null;
    g.fleeT = g.t + 0.5;
    g.spirit = clamp(g.spirit + 0.04);
    g.say(`The train is back from ${R.name}. All ${L.length} are home.`, 'good', q);
  }
}
/** Called every hundredth of a day or so. */
export function trips(g, realm) {
  refuge(g, realm);
  callers(g);
}
export const tripWords = g => {
  const R = g.refuge;
  return !R
    ? ''
    : R.phase === 'gather'
      ? `${party(g).filter(p => p.away).length} of ${R.n} aboard`
      : R.phase === 'away'
        ? `${R.n} are safe at ${R.name}`
        : 'On their way home';
};
