// Levelling: pick a height, mark out a piece of ground, and folk dig or fill every square of it until it matches.
import { N, KIND, inside } from './terrain.js';
import { YEAR } from './weather.js';

/** Widest box that can be marked out at once, in paces. */
export const REACH = 32;
/** Ground moves half a pace at a time: how much comes off or goes on next, and the earth that is. */
const next = d => Math.sign(d) * Math.min(0.5, Math.abs(d)),
  loads = m => Math.round(Math.abs(m) * 4);
const LABOUR = 0.015;

/** Why this square cannot be levelled, or ''. */
export function bar(g, i) {
  const x = i % N,
    z = (i / N) | 0;
  if (!inside(x, z) || x < 3 || z < 3 || x > N - 4 || z > N - 4) return 'edge';
  if (g.occ[i] || g.under?.has(i)) return 'built';
  if (g.shaft.has(i)) return 'shaft';
  if (g.terrain.kind[i] === KIND.BED || g.water.h[i] > 0.4) return 'river';
  return g.treeAt.get(i)?.keep ? 'kept' : '';
}
/** What bringing a box of ground to height `to` would take. box: [x0, z0, x1, z1], both ends included. */
export function survey(g, [x0, z0, x1, z1], to) {
  const p = { cells: [], dig: 0, fill: 0, earth: 0, skip: 0, why: {} };
  for (let z = z0; z <= z1; z++)
    for (let x = x0; x <= x1; x++) {
      const i = z * N + x,
        no = bar(g, i);
      if (no) {
        p.skip++;
        p.why[no] = (p.why[no] || 0) + 1;
        continue;
      }
      const d = to - g.terrain.bed[i];
      if (Math.abs(d) < 0.05) continue;
      p.cells.push(i);
      if (d < 0) {
        p.dig++;
        if (g.terrain.kind[i] !== KIND.ROCK) p.earth += loads(d);
      } else {
        p.fill++;
        p.earth -= loads(d);
      }
    }
  return p;
}
/** Put a surveyed box on the list of ground work, digging first so there is earth to fill with. */
export function order(g, box, to) {
  const p = survey(g, box, to),
    had = new Map(g.works.map(w => [w.i, w])),
    T = g.terrain,
    digs = [],
    fills = [];
  let n = 0;
  for (const i of p.cells) {
    const w = had.get(i);
    if (w) {
      if (w.mode === 'level' && w.to !== to) {
        w.to = to;
        n++;
      }
      continue;
    }
    n++;
    (to < T.bed[i] ? digs : fills).push({ i, x: i % N, z: (i / N) | 0, mode: 'level', to, steps: 1, left: toll(g, i, to) });
  }
  g.works.push(...digs, ...fills);
  return n;
}
const toll = (g, i, to) => LABOUR * (g.terrain.kind[i] === KIND.ROCK && to < g.terrain.bed[i] ? 3 : 1);
/** Earth a pair of hands digs in a day at an earth pit, and the heap that is enough for each pit besides what levelling still lacks. */
export const SPADE = 1.9,
  HEAP = 60;
/** Diggers in one small pit get in each other's way: each one after the first adds far less. */
export const crowd = n => (n > 1 ? (1 + 0.4 * (n - 1)) / n : 1);
export const plenty = (earth, pits, lacks = 0) => earth >= HEAP * Math.max(1, pits) + lacks;
/** Dig for a while. Earth is counted in whole loads, so what is left over waits for next time. */
export function delve(b, n) {
  b.dug = (b.dug || 0) + n;
  const k = Math.floor(b.dug);
  b.dug -= k;
  return k;
}

/** Can anyone get on with this square now, or must it wait for earth? */
export const ready = (g, w) => {
  if (w.mode !== 'level') return true;
  const d = w.to - g.terrain.bed[w.i];
  return d <= 0 || g.earth >= loads(next(d));
};
/** Earth still wanted before every marked square could be filled, once all the digging is done. */
export function short(g) {
  let n = g.earth;
  for (const w of g.works)
    if (w.mode === 'level') {
      const d = w.to - g.terrain.bed[w.i];
      if (d > 0) n -= loads(d);
      else if (g.terrain.kind[w.i] !== KIND.ROCK) n += loads(d);
    }
  return Math.max(0, -n);
}

/** Take off or put on one layer. True once the square stands at its height, or nothing more can be done there. */
export function layer(g, w) {
  const T = g.terrain,
    W = g.water,
    i = w.i,
    d = w.to - T.bed[i],
    m = next(d);
  if (bar(g, i)) return true;
  if (Math.abs(m) > 0.01) {
    if (!ready(g, w)) {
      w.left = 0.001;
      return false;
    }
    if (m > 0) g.earth -= loads(m);
    else if (T.kind[i] === KIND.ROCK) g.gain('stone', 1);
    else g.earth += loads(m);
    const t = g.treeAt.get(i);
    if (t) {
      t.alive = false;
      g.treeAt.delete(i);
      g.gain('wood', 1);
      g.treesDirty = true;
    }
    const bank = W.levee[i] > 0;
    T.base[i] = T.bed[i] = T.bed[i] + m;
    W.levee[i] = 0;
    W.leveeHp[i] = 0;
    if (bank) g.syncLevees();
    if (g.road[i] === 3) g.road[i] = 0;
    g.tread[i] = 0;
    if (T.kind[i] === KIND.GRASS || T.kind[i] === KIND.SAND) {
      (g.scars ||= []).push([i, Math.round((g.t - YEAR * 0.9 + 4) * 10) / 10, T.kind[i]]);
      T.kind[i] = KIND.DIRT;
    } // bare earth, green again in a week or two
    g.terrainDirty.add(i);
  }
  if (Math.abs(w.to - T.bed[i]) > 0.05) {
    w.left = toll(g, i, w.to);
    return false;
  }
  g.stats.level = (g.stats.level || 0) + 1;
  g.refreshGround();
  if (g._hill) g._hill.stale = true;
  return true;
}
