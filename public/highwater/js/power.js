// Shafts carry the turning of a mill to whatever needs it. Rules only: the drawing is in shafts.js.
import { N } from './terrain.js';
import { clamp, lerp } from './util.js';

/** What a mill gives at full turn: with its own stones grinding, and with them out of gear. */
export const GIVES = { mill: [3, 6], watermill: [5, 9], wheel: [6, 6], engine: [12, 12], dam: [14, 14] };
/** What each machine takes to run at full speed. */
export const DRAW = {
  weaver: 1,
  quarry: 1,
  smithy: 1,
  armoury: 1,
  well: 1,
  sawmill: 2,
  kiln: 2,
  mine: 2,
  windpump: 2,
  thresher: 2,
  furnace: 3,
  colliery: 2,
  dynamo: 4,
  watertower: 1,
  claypit: 1,
  mint: 1,
};
/** What the power does there. */
export const DOES = {
  weaver: 'Powered looms weave up to 80% more cloth.',
  quarry: 'A powered saw cuts up to 50% more stone.',
  smithy: 'The trip hammer keeps tools keener: all work goes up to 10% faster still.',
  armoury: 'The trip hammer arms guards up to 60% faster.',
  well: 'The pump draws from deep down, even in a drought, and reaches 18 paces.',
  sawmill: 'The shaft turns the saw, so it needs no river.',
  kiln: 'Bellows fire up to 60% more brick.',
  furnace: 'Bellows smelt up to 60% more iron.',
  mine: 'Pumps keep the shaft dry, and the crew digs up to 30% more.',
  colliery: 'Pumps keep the pit dry, and the crew digs up to 30% more.',
  dynamo: 'It makes electricity.',
  watertower: 'It pumps the tank full.',
  claypit: 'A chain of buckets lifts up to 50% more clay.',
  mint: 'The stamping press strikes coins up to 60% faster.',
  windpump: 'It pumps even when the wind is still.',
  thresher: 'Beats up to 25% more grain out of every harvest.',
};
/** Turning lost to every square of shaft. */
const LOSS = 0.01;

/** Groups of mills and machines joined by shafts. Shafts run on through any building that is part of the line,
 *  and a bare waterwheel drives whatever stands against it with no shaft at all. */
export function nets(shaft, occ, buildings) {
  const id = new Map(buildings.filter(b => b.prog >= 1 && (GIVES[b.kind] || DRAW[b.kind])).map(b => [b.id, b])),
    seen = new Set(),
    out = [];
  const done = new Set(),
    wheels = [...id.values()].filter(b => b.kind === 'wheel');
  for (const start of [...shaft.keys(), ...wheels]) {
    const lone = start.id;
    if (lone ? done.has(lone) : seen.has(start)) continue;
    const net = { src: [], use: [], cells: [] },
      met = new Set(),
      todo = lone ? [] : [start];
    if (!lone) seen.add(start);
    const visit = j => {
      if (shaft.has(j)) {
        if (!seen.has(j)) {
          seen.add(j);
          todo.push(j);
        }
        return;
      }
      const b = id.get(occ[j]);
      if (!b || met.has(b.id)) return;
      met.add(b.id);
      done.add(b.id);
      (GIVES[b.kind] ? net.src : net.use).push(b.id);
      const next = (x, z) => {
        const q = z * N + x;
        if (x >= 0 && x < N && (shaft.has(q) || (occ[q] && (b.kind === 'wheel' || id.get(occ[q])?.kind === 'wheel')))) visit(q);
      };
      for (let z = b.z; z < b.z + b.d; z++) for (const x of [b.x - 1, b.x + b.w]) next(x, z);
      for (let x = b.x; x < b.x + b.w; x++) for (const z of [b.z - 1, b.z + b.d]) next(x, z);
    };
    if (lone) visit(start.z * N + start.x);
    while (todo.length) {
      const i = todo.pop();
      net.cells.push(i);
      if (i % N) visit(i - 1);
      if (i % N < N - 1) visit(i + 1);
      visit(i - N);
      visit(i + N);
    }
    out.push(net);
  }
  return out;
}

/** Share the turning out. `want(b)` says how much of its draw a machine has use for just now, 0 to 1. Everyone slows alike when there is too little. */
export function drive(list, byId, want, dt) {
  for (const n of list) {
    const loss = Math.max(0.35, 1 - LOSS * (n.cells?.length ?? n.n));
    let have = 0,
      need = 0,
      spin = 0;
    const use = [];
    for (const k of n.src) {
      const b = byId(k);
      if (!b) continue;
      have += GIVES[b.kind][b.ungeared ? 1 : 0] * (b.power || 0) * loss;
      spin = Math.max(spin, b.power || 0);
    }
    for (const k of n.use) {
      const b = byId(k);
      if (!b) continue;
      const w = DRAW[b.kind] * clamp(want(b));
      need += w;
      use.push([b, w]);
    }
    const f = need > 0 ? Math.min(1, have / need) : 0;
    n.spin = spin;
    n.have = have;
    n.need = need;
    for (const [b, w] of use) {
      b.drive = lerp(b.drive || 0, w > 0 ? f : 0, Math.min(1, dt * 20));
      if (b.drive < 0.005) b.drive = 0;
    }
  }
}
/** How hard the best threshing barn is being driven. */
export const threshed = list => list.reduce((m, b) => (b.kind === 'thresher' && b.prog >= 1 ? Math.max(m, b.drive || 0) : m), 0);
