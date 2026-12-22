// Structural damage. Buildings are pieces that hold each other up.
//
// Wind loads a piece with the real dynamic pressure 0.6 v². A piece wears once the load nears its
// material's capacity, and a worn piece is weaker, so damage runs away in a long gale. When a wall
// or the back is breached the wind gets inside and pushes the roof up too; when a support fails,
// its share of the load moves to whatever is left. That is what makes a collapse cascade.

import { clamp } from './storms.js';

export const MATS = [
  { name: 'Timber', cap: 620, hail: 1,  cost: { wood: 3 } },
  { name: 'Stone', cap: 1750, hail: .3, cost: { stone: 4 } },
  { name: 'Iron-braced', cap: 3300, hail: .12, cost: { stone: 2, iron: 2 } },
];
/** Wind speed (m/s) at which a sound piece of this material starts to fail. */
export const holds = m => Math.sqrt(MATS[m].cap * .75 / .6);

const P = (id, name, kind, poly, on = [], side = 0) => ({ id, name, kind, poly, on, side });
export const PLANS = {
  house: { name: 'House', half: 88, pieces: [
    P('back', 'North wall', 'wall', [[8, 0], [74, 0], [74, -62], [8, -62]]),
    P('front', 'Door wall', 'wall', [[-74, 0], [-8, 0], [-8, -62], [-74, -62]]),
    P('post', 'Ridge post', 'post', [[-5, 0], [5, 0], [5, -102], [-5, -102]]),
    P('wallL', 'West wall', 'wall', [[-88, 0], [-75, 0], [-75, -62], [-88, -62]], [], -1),
    P('wallR', 'East wall', 'wall', [[75, 0], [88, 0], [88, -62], [75, -62]], [], 1),
    P('chimney', 'Chimney', 'chimney', [[42, -66], [62, -66], [62, -130], [42, -130]], ['roofR']),
    P('roofL', 'West roof', 'roof', [[-106, -54], [0, -116], [0, -99], [-96, -46]], ['wallL', 'post'], -1),
    P('roofR', 'East roof', 'roof', [[106, -54], [0, -116], [0, -99], [96, -46]], ['wallR', 'post'], 1),
  ] },
  shed: { name: 'Food shed', half: 42, pieces: [
    P('back', 'Back wall', 'wall', [[-36, 0], [36, 0], [36, -50], [-36, -44]]),
    P('wallL', 'West wall', 'wall', [[-42, 0], [-34, 0], [-34, -46], [-42, -46]], [], -1),
    P('wallR', 'East wall', 'wall', [[34, 0], [42, 0], [42, -56], [34, -56]], [], 1),
    P('roof', 'Roof', 'roof', [[-52, -44], [52, -60], [52, -70], [-52, -54]], ['wallL', 'wallR']),
  ] },
  fence: { name: 'Windbreak', half: 40, pieces: [0, 1, 2, 3].map(i =>
    P('p' + i, 'Panel ' + (i + 1), 'wall', [[-40 + i * 20, 0], [-22 + i * 20, 0], [-22 + i * 20, -44], [-40 + i * 20, -44]], [], i < 2 ? -1 : 1)) },
};

export const newBuilding = kind => ({ kind, parts: Object.fromEntries(PLANS[kind].pieces.map(p => [p.id, { hp: 1, mat: 0 }])) });
/** A building site: nothing standing yet. */
export const newSite = kind => { const b = newBuilding(kind); for (const k in b.parts) b.parts[k].hp = 0; return b; };
/** What must stand before this piece can go up. */
export const needs = (b, id) => { const on = PLANS[b.kind].pieces.find(p => p.id === id).on; return on.some(k => b.parts[k].hp <= 0) ? on.filter(k => b.parts[k].hp <= 0).map(k => PLANS[b.kind].pieces.find(p => p.id === k).name.toLowerCase()) : null; };
export const integrity = b => { const v = Object.values(b.parts); return v.reduce((a, p) => a + p.hp, 0) / v.length; };
export const worst = b => Object.entries(b.parts).sort((a, c) => a[1].hp - c[1].hp)[0][0];

/** How well a building keeps weather out, 0..1 for rain and for wind. */
export function cover(b) {
  const h = id => Math.min(1, (b.parts[id]?.hp ?? 0) * 1.6);
  const roof = b.kind === 'house' ? (h('roofL') + h('roofR')) / 2 : h('roof');
  const ids = ['wallL', 'wallR', 'back', 'front'].filter(id => b.parts[id]), walls = ids.reduce((a, id) => a + h(id), 0) / ids.length;
  return { rain: roof, wind: roof * .3 + walls * .7 };
}

/** Advance damage by dt. Returns events: pieces that broke. */
export function stress(b, { wind = 0, hail = 0, torn = 0 }, dt) {
  const plan = PLANS[b.kind], q = .6 * wind * wind, broke = [];
  const open = b.kind === 'fence' ? 0 : 1 - cover(b).wind;
  for (const p of plan.pieces) {
    const s = b.parts[p.id];
    if (s.hp <= 0) continue;
    const m = MATS[s.mat];
    const windward = p.side * wind < 0;
    let load = { wall: p.side ? (windward ? .9 : .55) : .4, post: .3, chimney: .8, roof: windward || !p.side ? 1 : .8 }[p.kind];
    if (p.kind === 'roof') load += open * .7;
    let held = 1;
    if (p.on.length) held = p.on.reduce((a, id) => a + Math.min(1, b.parts[id].hp * 2.5), 0) / p.on.length;
    let rate = 0;
    if (held <= .02) rate = 1.6; // nothing underneath: it comes down
    else {
      const over = q * load / Math.max(.4, held) / (m.cap * (.4 + .6 * s.hp)) - .75;
      if (over > 0) rate += .055 * over ** 1.3;
    }
    if (p.kind === 'roof') rate += hail * .012 * m.hail;
    rate += torn * .05 * (1 - s.mat * .3); // flying debris
    s.hp = clamp(s.hp - rate * dt);
    if (s.hp < .02) { s.hp = 0; broke.push(p); }
  }
  return broke;
}

export function repairCost(part) {
  const c = {}, k = part.hp <= 0 ? 1 : .5;
  for (const [r, n] of Object.entries(MATS[part.mat].cost)) c[r] = Math.max(1, Math.round(n * k));
  return c;
}

// ---- The mine: the same idea underground, in three dimensions. A roof needs something to rest on. ----

export const MW = 14, MD = 12, MH = 6; // blocks east, blocks south, levels down
export const OPEN = 0, DIRT = 1, STONE = 2, COAL = 3, IRON = 4, ROCK = 5;
export const HARD = [0, .4, .8, .7, 1.4, 1e9];
export const DOOR = { c: 1, d: 6 };
export const at = (c, r, d) => (r * MD + d) * MW + c;
/** The block at a place; anything outside the claim is bedrock. */
export const block = (m, c, r, d) => c < 0 || d < 0 || r < 0 || c >= MW || d >= MD || r >= MH ? ROCK : m.t[at(c, r, d)];

export function newMine(rnd) {
  const t = [];
  for (let r = 0; r < MH; r++) for (let d = 0; d < MD; d++) for (let c = 0; c < MW; c++) t.push(c === 0 || d === 0 || c === MW - 1 || d === MD - 1 ? ROCK : rnd() < .62 ? STONE : DIRT);
  const vein = (kind, r, wide, tall) => {
    const x = 1 + rnd() * (MW - 2), z = 1 + rnd() * (MD - 2), a = rnd() * Math.PI, s = Math.sin(a), k = Math.cos(a);
    for (let R = 0; R < MH; R++) for (let d = 1; d < MD - 1; d++) for (let c = 1; c < MW - 1; c++) {
      const u = c - x, v = d - z; if (((u * k + v * s) / wide) ** 2 + ((v * k - u * s) / (wide * .5)) ** 2 + ((R - r) / tall) ** 2 < 1) t[at(c, R, d)] = kind;
    }
  };
  // Coal lies in flat seams near the surface; iron runs in steep veins, richer with depth.
  for (let i = 0; i < 10; i++) vein(COAL, i % 4, 2 + rnd() * 1.4, .6);
  for (let i = 0; i < 9; i++) vein(IRON, .4 + i * .6, 1.3 + rnd() * .8, 1.3);
  for (let c = 1; c < 4; c++) t[at(c, 0, DOOR.d)] = OPEN;
  t[at(4, 0, DOOR.d - 1)] = COAL; t[at(3, 0, DOOR.d + 1)] = COAL;
  return { t, prop: t.map(() => 0), str: t.map(() => 0), water: 0 };
}

/** Roof span at an open block. A roof carries across its short side, and long tunnels add a little. */
export function span(m, i) {
  const c = i % MW, d = (i / MW | 0) % MD, r = i / (MW * MD) | 0;
  const free = (C, D) => block(m, C, r, D) === OPEN && !m.prop[at(C, r, D)] && block(m, C, r - 1, D) !== OPEN;
  if (!free(c, d)) return 0;
  const run = (x, z) => { let n = 1; for (const s of [-1, 1]) for (let k = 1; k < 6 && free(c + x * k * s, d + z * k * s); k++) n++; return n; };
  const a = run(1, 0), b = run(0, 1);
  let near = 0; for (const [x, z, w] of [[1, 0, .9], [-1, 0, .9], [0, 1, .9], [0, -1, .9], [1, 1, .65], [1, -1, .65], [-1, 1, .65], [-1, -1, .65]]) if (m.prop[at(c + x, r, d + z)]) near += w;
  return Math.min(a, b) - near + .3 * (Math.max(Math.min(a, b), Math.min(6, Math.max(a, b))) - Math.min(a, b));
}
/** The widest span this roof can stand: soil gives way sooner than rock. */
export const limit = (m, i) => (i >= MW * MD && m.t[i - MW * MD] === DIRT ? 1.7 : 2.7);

/** Rock creeps when a span is too wide; storms overhead soak and shake it. */
export function creep(m, dt, wet = 0) {
  const fell = [];
  for (let i = 0; i < m.t.length; i++) {
    if (m.t[i] !== OPEN) { m.str[i] = 0; continue; }
    const over = span(m, i) - limit(m, i);
    if (over > 0) {
      m.str[i] += dt * over * .02 * (1 + wet * 1.5) * (1 + ((i * 7919) % 13) / 13);
      if (m.str[i] >= 1) { m.t[i] = DIRT; m.str[i] = 0; fell.push(i); }
    } else m.str[i] = Math.max(0, m.str[i] - dt * .2);
  }
  return fell;
}
