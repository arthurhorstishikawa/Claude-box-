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
    P('back', 'Back wall', 'wall', [[-76, 0], [76, 0], [76, -62], [-76, -62]]),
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
export const integrity = b => { const v = Object.values(b.parts); return v.reduce((a, p) => a + p.hp, 0) / v.length; };
export const worst = b => Object.entries(b.parts).sort((a, c) => a[1].hp - c[1].hp)[0][0];

/** How well a building keeps weather out, 0..1 for rain and for wind. */
export function cover(b) {
  const h = id => Math.min(1, (b.parts[id]?.hp ?? 0) * 1.6);
  const roof = b.kind === 'house' ? (h('roofL') + h('roofR')) / 2 : h('roof');
  const walls = (h('wallL') + h('wallR') + h('back')) / 3;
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

// ---- The mine: the same idea underground. Open rock needs something to rest on. ----

export const MW = 24, MH = 11;
export const OPEN = 0, DIRT = 1, STONE = 2, COAL = 3, IRON = 4, ROCK = 5;
export const HARD = [0, .45, .9, .8, 1.6, 1e9];

export function newMine(rnd) {
  const t = [];
  for (let r = 0; r < MH; r++) for (let c = 0; c < MW; c++) {
    if (r === 0 || c === 0 || c === MW - 1 || r === MH - 1) { t.push(ROCK); continue; }
    if (r === 1 && c <= 3) { t.push(OPEN); continue; }
    const x = rnd(), deep = (r + c * .22) / 12;
    t.push(x < .05 + deep * .17 ? IRON : x < .3 ? COAL : x < .72 ? STONE : DIRT);
  }
  return { t, prop: t.map(() => 0), str: t.map(() => 0), water: 0 };
}
const solid = v => v !== OPEN;

/** Unsupported roof span at an open tile: tiles without a prop between walls or props. */
export function span(m, c, r) {
  const i = r * MW + c;
  if (solid(m.t[i]) || m.prop[i] || !solid(m.t[i - MW])) return 0;
  let n = 1;
  for (const d of [-1, 1]) for (let k = c + d; ; k += d) { const j = r * MW + k; if (solid(m.t[j]) || m.prop[j] || !solid(m.t[j - MW])) break; n++; }
  return n;
}

/** Rock creeps when a span is over three tiles; storms overhead soak and shake it. */
export function creep(m, dt, wet = 0) {
  const fell = [];
  for (let r = 2; r < MH - 1; r++) for (let c = 1; c < MW - 1; c++) {
    const i = r * MW + c, n = span(m, c, r);
    if (n > 3) {
      m.str[i] += dt * (n - 3) * .022 * (1 + wet * 1.5) * (1 + ((i * 7919) % 13) / 13);
      if (m.str[i] >= 1) { m.t[i] = DIRT; m.str[i] = 0; fell.push(i); }
    } else m.str[i] = Math.max(0, m.str[i] - dt * .2);
  }
  return fell;
}
