// Electricity. A county line reaches the farm through the woods, a generator and a wind turbine back
// it up, and every span of wire can come down.
//
// The network is solved as a circuit of connected islands: each island shares whatever sources are
// still attached to it, and when demand outruns supply the whole island browns out together.

import { clamp, smooth } from './storms.js';

const N = (id, name, x, z) => ({ id, name, x, z });
export const NODES = [
  N('county', 'County line', -66, -14), N('w1', 'Far woods pole', -53, -13), N('w2', 'Woods pole', -40, -13), N('w3', 'Clearing pole', -27, -12), N('w4', 'Gate pole', -14.5, -10),
  N('house', 'House pole', -4.5, -7), N('yard', 'Yard pole', 7, -7.5), N('gen', 'Generator pole', 18, -6.5), N('e1', 'Meadow pole', 30.5, -9), N('e2', 'Ridge pole', 43.5, -12.5),
  N('mine', 'Mine pole', 56.3, -18.5), N('field', 'Field pump pole', 23.4, 2.4), N('turbine', 'Turbine pole', 35, -20),
];
const I = id => NODES.findIndex(n => n.id === id);
export const EDGES = [['county', 'w1'], ['w1', 'w2'], ['w2', 'w3'], ['w3', 'w4'], ['w4', 'house'], ['house', 'yard'], ['yard', 'gen'], ['gen', 'e1'], ['e1', 'e2'], ['e2', 'mine'], ['gen', 'field'], ['e1', 'turbine']].map(e => e.map(I));
/** What the farm runs on: kilowatts and the pole each one hangs off. */
export const LOADS = { house: { name: 'House heater', kw: 2, at: I('house') }, freezer: { name: 'Freezer', kw: .5, at: I('gen') }, pump: { name: 'Field pump', kw: .8, at: I('field') }, mine: { name: 'Mine lights, drill, pump', kw: 1.7, at: I('mine') } };
export const COUNTY = 3.5, GEN = 5, TURBINE = 3, FUEL = { coal: 60, wood: 18 }, TANK = 240;

/** Only the county's own line, as far as the gate: everything past it is yours to build. */
export function bareLine() { const p = newPower(); p.gen.none = true; p.pole.forEach((o, i) => { if (i > 4 && i < 12) { o.hp = 0; o.no = true; } }); p.wire.forEach((w, i) => { if (EDGES[i][1] > 4) { w.ok = false; w.no = true; } }); return p; }
export const newPower = () => ({ pole: NODES.map(() => ({ hp: 1, mat: 0 })), wire: EDGES.map(() => ({ ok: true, arc: 0 })), ice: 0, gen: { on: false, fuel: 0 }, turb: 0, out: 0, off: {} });

/** Kilowatts from the turbine: cubic in the wind, flat at rated speed, feathered in a gale. */
export const turbineOut = (p, wind) => p.turb > .3 ? TURBINE * clamp((Math.abs(wind) - 2.5) / 9) ** 2 * smooth(27, 24, Math.abs(wind)) : 0;

/** Find the islands and share the power. Returns level 0..1 at each pole and for each load. */
export function solve(p, wind) {
  const island = NODES.map(() => -1), sum = [];
  NODES.forEach((_, s) => {
    if (island[s] >= 0) return; const id = sum.length, todo = [s]; island[s] = id; sum.push({ have: 0, want: 0 });
    while (todo.length) { const a = todo.pop(); EDGES.forEach(([x, y], e) => { if (!p.wire[e].ok) return; const b = x === a ? y : y === a ? x : -1; if (b >= 0 && island[b] < 0) { island[b] = id; todo.push(b); } }); }
  });
  const give = (n, kw) => { sum[island[n]].have += kw; };
  if (!(p.out > 0)) give(0, COUNTY); if (p.gen.on && p.gen.fuel > 0) give(I('gen'), GEN); give(I('turbine'), turbineOut(p, wind));
  for (const k in LOADS) if (!p.off[k]) sum[island[LOADS[k].at]].want += LOADS[k].kw;
  const lvl = sum.map(s => s.have <= .05 ? 0 : clamp(s.have / Math.max(.01, s.want))), node = island.map(i => lvl[i]);
  const g = sum[island[I('gen')]];
  return { node, on: Object.fromEntries(Object.keys(LOADS).map(k => [k, p.off[k] ? 0 : node[LOADS[k].at]])), have: g.have, want: g.want, share: g.have > 0 ? clamp(g.want / g.have) : 0 };
}

const vary = i => .76 + ((i * 7919 + 13) % 31) / 31 * .5;
const CAP = [730, 1180];
export const poleHolds = m => Math.sqrt(CAP[m] * .75 / .6);

/** Bring one span down. A live wire arcs until its fuse blows. */
export function snap(p, e, live = 0) { const w = p.wire[e]; if (!w.ok) return false; w.ok = false; w.arc = live > .05 ? 7 : 0; return true; }

/** Advance weather damage and fuel. Returns events: { pole } or { wire } or { county } or { fuel }. */
export function stepPower(p, { wind, torn, rain }, temp, dt) {
  const ev = [], s = solve(p, wind), v = Math.abs(wind), down = (e) => { const [a, b] = EDGES[e]; if (snap(p, e, Math.max(s.node[a], s.node[b]))) ev.push({ wire: e }); };
  p.ice = clamp(p.ice + dt * (rain * smooth(-5, -2, temp) * smooth(2, .5, temp) * .012 - Math.max(0, temp - 1) * .004));
  const pull = NODES.map(() => 0); EDGES.forEach((e, i) => { if (!p.wire[i].ok && !p.wire[i].no) for (const n of e) pull[n] += .1; });
  // Hills and trees shelter some poles from the very worst gusts
  const gust = i => .6 * Math.min(v, 34 + 20 * ((i * 5 + 3) % 13) / 13) ** 2 * (1 + p.ice * .8), q = .6 * Math.min(v, 46) ** 2 * (1 + p.ice * .8);
  p.pole.forEach((o, i) => {
    if (o.hp > 0) {
      // A pole with a slack span on one side is dragged over by the other
      const over = gust(i) * (1 + Math.min(.2, pull[i])) / (CAP[o.mat] * vary(i) * (.72 + .28 * o.hp)) - .75;
      o.hp = clamp(o.hp - dt * ((over > 0 ? .05 * over ** 1.3 : 0) + torn * .13 * (.35 + ((i * 5 + 3) % 13) / 13) * (o.mat ? .5 : 1)));
      if (o.hp < .03) { o.hp = 0; ev.push({ pole: i }); }
    }
    if (o.hp <= 0) EDGES.forEach((e, k) => { if (e.includes(i) && p.wire[k].ok) down(k); });
  });
  p.wire.forEach((w, i) => { if (w.arc > 0) w.arc = Math.max(0, w.arc - dt); if (w.ok) { const over = q / (980 * vary(i + 5)) - .8; if (over > 0) { w.wear = (w.wear || 0) + dt * .07 * over; if (w.wear > 1) down(i); } } });
  if (p.turb > 0 && (v > 40 || torn > .1)) { const o = p.turb; p.turb = Math.max(0, o - dt * ((Math.max(0, v - 40)) * .004 + torn * .2)); if (o > .3 && p.turb <= .3) ev.push({ turbine: 1 }); }
  if (p.out > 0) { p.out -= dt; if (p.out <= 0) { p.out = 0; ev.push({ back: 1 }); } }
  else if (v > 33 || torn > .2) { p.out = 130; ev.push({ county: 1 }); }
  if (p.gen.on) { p.gen.fuel = Math.max(0, p.gen.fuel - dt * (.35 + .65 * s.share)); if (p.gen.fuel <= 0) { p.gen.on = false; ev.push({ fuel: 1 }); } }
  return ev;
}

/** Spans within r metres of a point: for falling trees and lightning. */
export const spansNear = (x, z, r) => EDGES.flatMap(([a, b], i) => {
  const A = NODES[a], B = NODES[b], dx = B.x - A.x, dz = B.z - A.z, t = clamp(((x - A.x) * dx + (z - A.z) * dz) / (dx * dx + dz * dz));
  return Math.hypot(A.x + dx * t - x, A.z + dz * t - z) < r ? [i] : [];
});
