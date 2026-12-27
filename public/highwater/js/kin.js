// Family life: midwives, children's houses, weddings, and what children do in the snow. Rules only.
import { N, KIND, idx, inside } from './terrain.js';
import { PACE, ageOf, grown } from './people.js';
import { clamp } from './util.js';
import { landed } from './war.js';

export const SQUEEZE = 1.25, // a full village still raises children: families make room, up to a quarter over the beds
  PLACES = 14, // children one children's house can mind
  REACH = 90, // people one midwife can look after
  MOST = 8;
const FAR = 30, // paces a child will walk from home to be minded
  WAITS = 6, // days a couple will wait for fair weather
  GUESTS = 26;

/** Room for one more cradle, in beds. */
export const cradles = (beds, pop) => Math.floor(beds * SQUEEZE) - pop;
/** What midwives and children's houses do for young families. `staffed` counts the houses of a kind with someone at work. */
export function care(staffed, people, t) {
  const kids = people.reduce((n, p) => n + (ageOf(p, t) >= 1 && !grown(p, t)), 0);
  return {
    care: 1 + 0.5 * Math.min(1, (staffed('midwife') * REACH) / Math.max(1, people.length)),
    ease: Math.min(1, (staffed('nursery') * PLACES) / Math.max(1, kids)),
  };
}

// ---------------------------------------------------------------- weddings
const calm = g => {
  const n = g.weather.now;
  return (
    !g.danger() &&
    !g.fires.length &&
    !landed(g) &&
    !g.fest &&
    n.rain < 0.25 &&
    n.snow < 0.3 &&
    n.wind < 45 &&
    n.temp > -8 &&
    n.temp < 34
  );
};
/** Two people have chosen each other. They marry on the next fair evening. */
export const promise = (g, p, o) => {
  if (g.era < 1) return;
  (g.banns ||= []).push({ a: p.id, b: o.id, t: g.t });
  if (g.banns.length > 12) g.banns.shift();
};
function weddings(g) {
  const W = g.wedding;
  if (W) {
    if (g.t > W.till || g.danger() || landed(g)) {
      if (g.t <= W.till) g.say('The wedding has broken up in a hurry', 'warn', g.center(g.hearth));
      g.wedding = null;
    }
    return;
  }
  if (!g.banns?.length) return;
  const f = g.dayFrac;
  if (f < 0.56 || f > 0.64) return;
  const by = new Map(g.people.filter(p => !p.dead).map(p => [p.id, p])),
    here = p => p && !p.trip && !p.away && !p.sea && p.hp > 0.4;
  g.banns = g.banns.filter(q => {
    const a = by.get(q.a),
      b = by.get(q.b);
    return a && b && a.mate === b.name && g.t - q.t < WAITS;
  });
  const L = g.banns.filter(q => here(by.get(q.a)) && here(by.get(q.b))).slice(0, 3);
  if (!L.length || g.foodDays < 2.5 || !calm(g)) return;
  g.banns = g.banns.filter(q => !L.includes(q));
  const pairs = L.map(q => [by.get(q.a), by.get(q.b)]),
    own = new Set(pairs.flat().map(p => p.id)),
    names = new Set(pairs.flat().flatMap(p => [p.name, ...(p.par || [])])),
    near = p =>
      (names.has(p.name) || p.par?.some(n => names.has(n)) ? -50 : 0) + Math.hypot(p.x - pairs[0][0].x, p.z - pairs[0][0].z),
    who = g.people
      .filter(p => !own.has(p.id) && here(p) && !(p.sick > 0) && ageOf(p, g.t) >= 3)
      .map(p => [near(p), p.id])
      .sort((a, b) => a[0] - b[0])
      .slice(0, GUESTS)
      .map(q => q[1]);
  g.wedding = { pairs: pairs.map(q => q.map(p => p.id)), who, till: Math.floor(g.t) + 0.8 };
  g.res.food -= Math.min(g.res.food * 0.1, who.length * 0.2);
  g.spirit = clamp(g.spirit + Math.min(0.06, (1.5 * pairs.length) / Math.max(20, g.pop)));
  g.stats.weddings = (g.stats.weddings || 0) + pairs.length;
  for (const p of g.people) if (own.has(p.id) || who.includes(p.id)) p.think = 0;
  g.say(
    `${pairs.map(q => `${q[0].name} and ${q[1].name}`).join(', and ')} marry by the fire this evening`,
    'good',
    g.center(g.hearth),
  );
  g.emit('wedding', { at: g.center(g.hearth) });
}
/** Where someone stands at a wedding: the couple by the fire, everyone else in rings around them. */
export function atWedding(g, p) {
  const W = g.wedding;
  if (!W) return null;
  const h = g.center(g.hearth),
    n = W.pairs.findIndex(q => q.includes(p.id)),
    at = (key, a, r, near) => {
      const x = h.x + Math.cos(a) * r,
        z = h.z + Math.sin(a) * r;
      return free(g, x, z) ? { key, x, z, act: 'play', near } : null;
    };
  if (n >= 0) return at('wed' + n, 1.2 + n * 0.9 + W.pairs[n].indexOf(p.id) * 0.32, 2.3, 0.35);
  const k = W.who.indexOf(p.id);
  if (k < 0) return null;
  const beat = Math.floor(g.t * 26 + k * 0.4) % 2;
  return at('guest' + beat, k * 2.39 + beat * 0.12, 3.5 + (k % 3) * 0.9, 0.6);
}
const free = (g, x, z) => {
  if (!inside(x | 0, z | 0)) return false;
  const i = idx(x | 0, z | 0);
  return !g.occ[i] && g.water.h[i] < 0.05 && g.terrain.kind[i] !== KIND.BED;
};

// ---------------------------------------------------------------- midwives and children
/** A child is born: the midwife goes to the house. */
export function send(g, p, home) {
  const m = g.people.find(q => !q.dead && q !== p && !q.trip && g.bmap?.get(q.job)?.kind === 'midwife' && !(q.call > g.t));
  if (!m || !home) return;
  m.call = g.t + 0.14;
  m.callAt = home;
  m.think = 0;
}
export function onCall(g, p) {
  if (!(p.call > g.t)) return null;
  const b = g.bmap.get(p.callAt);
  if (!b) return null;
  const c = g.center(b);
  return { key: 'birth' + b.id, x: c.x, z: c.z, target: b.id, act: 'home' };
}
/** The children's house this child goes to by day, if a minder is there and it is not too far. */
export function minded(g, p) {
  const h = (p.home && g.bmap.get(p.home)) || g.hearth;
  let best = null,
    d = FAR;
  for (const b of g.buildings)
    if (b.kind === 'nursery' && b.prog >= 1 && b.hp > 0.3 && g.assigned(b) && g.floodIn(b) < 0.08) {
      const q = Math.hypot(b.x - h.x, b.z - h.z);
      if (q < d) [d, best] = [q, b];
    }
  return best;
}
/** What a child does on a dry day: builds a snowman, plays in the yard of the children's house, or runs about the fire. */
export function childsPlay(g, p) {
  const b = minded(g, p),
    c = b ? g.center(b) : g.center(g.hearth),
    man = (g.snowmen || []).find(m => m.k < 1 && !m.old && Math.hypot(m.x - c.x, m.z - c.z) < 12);
  if (man && p.id % 3) {
    const a = p.id * 2.39;
    return { key: 'snowman' + man.id, x: man.x + Math.cos(a) * 0.95, z: man.z + Math.sin(a) * 0.95, act: 'play', near: 0.5, man };
  }
  if (!b) return null;
  const k = Math.floor(g.t * 30 + p.id * 0.61);
  for (let n = 0; n < 4; n++) {
    const a = (p.id * 2.1 + k * 1.9 + n * 1.3) % 6.283,
      r = 2.9 + ((p.id + k + n) % 3) * 0.6,
      x = c.x + Math.cos(a) * r,
      z = c.z + Math.sin(a) * r;
    if (free(g, x, z)) return { key: 'yard' + b.id + ',' + k, x, z, act: 'play', near: 0.7 };
  }
  return { key: 'home' + b.id, x: c.x, z: c.z, target: b.id, act: 'home' };
}
/** Snowmen go up while snow lies and children are about, and sink away in the thaw. */
function snowmen(g, dt) {
  const now = g.weather.now,
    L = (g.snowmen ||= []);
  if (L.length) {
    const warm = Math.max(0, now.temp - 0.5) * 0.22 + now.rain * 1.5;
    for (const m of L) {
      if (m.k < 1 && !m.old) {
        const n = g.people.reduce((s, p) => s + (p.goal?.man === m && !p.inside && Math.hypot(p.x - m.x, p.z - m.z) < 1.8), 0);
        m.k = Math.min(1, m.k + n * dt * 4);
        if (m.k >= 1) {
          g.stats.snowmen = (g.stats.snowmen || 0) + 1;
          if (g.warned.snowman !== Math.floor(g.t / 24)) {
            g.warned.snowman = Math.floor(g.t / 24);
            g.murmur('The children have built a snowman', 'good', m);
          }
        }
      }
      if (warm > 0) {
        m.k -= warm * dt;
        m.old = true;
      }
      const i = idx(m.x | 0, m.z | 0);
      if (g.occ[i] || g.water.h[i] > 0.1) m.k = 0; // built over, or washed away
    }
    g.snowmen = L.filter(m => m.k > 0.02);
  }
  if (g.t < (g.snowT || 0)) return;
  g.snowT = g.t + 0.12;
  if (
    (g.snow || 0) < 0.3 ||
    now.temp > 0 ||
    now.temp < -6 ||
    now.wind > 42 ||
    now.snow > 0.35 ||
    g.isNight ||
    g.bell ||
    g.snowmen.length >= MOST
  )
    return;
  if (g.snowmen.some(m => m.k < 1 && !m.old)) return;
  const kids = g.people.filter(p => !p.inside && !p.dead && ageOf(p, g.t) >= 3 && !grown(p, g.t));
  if (kids.length < 2) return;
  const h = g.rng.pick(kids);
  for (let n = 0; n < 8; n++) {
    const a = g.rng.range(0, 6.283),
      r = g.rng.range(1.5, 4.5),
      x = Math.floor(h.x + Math.cos(a) * r) + 0.5,
      z = Math.floor(h.z + Math.sin(a) * r) + 0.5;
    if (
      !free(g, x, z) ||
      g.terrain.kind[idx(x | 0, z | 0)] === KIND.OFF ||
      g.road[idx(x | 0, z | 0)] ||
      g.snowmen.some(m => Math.hypot(m.x - x, m.z - z) < 2.5) ||
      x < 1 ||
      z < 1 ||
      x > N - 2 ||
      z > N - 2
    )
      continue;
    g.snowmen.push({ id: g.nextId++, x, z, k: 0.04, face: g.rng.range(0, 6.283) });
    return;
  }
}
/** Called with every step of the village. `dt` is days. */
export function kin(g, dt) {
  weddings(g);
  snowmen(g, dt);
}
/** The lasting pace of births that makes up for old age: about one in seven people dies of it each year. */
export const EVEN = Math.round((100 * PACE * 24) / 72);
