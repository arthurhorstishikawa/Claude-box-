// Where folk go when the bell rings, and what they do when the way there is shut.
import { BUILD, rooms } from './defs.js';
import { leave } from './laws.js';
import { N, KIND, idx } from './terrain.js';
import { clamp } from './util.js';

/** Buildings with a real roof and walls that take in anyone caught out, and how many each. A pit, a mast or a market stall is no cover. */
export const ROOF = {
  store: 8,
  warehouse: 16,
  weaver: 6,
  bath: 10,
  tavern: 14,
  firehall: 10,
  school: 14,
  nursery: 20,
  midwife: 6,
  thresher: 10,
  mint: 6,
  healer: 10,
  granary: 6,
  sawmill: 6,
  watermill: 5,
  mill: 4,
  engine: 5,
  dynamo: 5,
  plant: 8,
  smithy: 5,
  guard: 8,
  armoury: 6,
  station: 10,
  telegraph: 6,
  press: 9,
  photo: 5,
  lighthouse: 4,
  boathouse: 6,
  icehouse: 6,
  sky: 3,
  cell: 3,
};
const SHUN = 0.12; // days before a way that was shut is tried again
/** Floors that stand over the water, or ride on it: folk go in by ladder or plank whatever runs beneath. */
export const above = b => !!b && (b.stilts || !!BUILD[b.kind].floats);
const sound = (g, b) => !!b && b.prog >= 1 && b.hp > 0.15 && g.floodIn(b) <= 0.08;
const room = b => BUILD[b.kind].refuge || (BUILD[b.kind].house ? rooms(b, 'house') + 3 : ROOF[b.kind] || 0);

/** The roof this person should be under. It holds from one thought to the next, so nobody turns back halfway. Null when no roof can be reached. */
export function coverFor(g, p, alarm) {
  const shut = b => p.shun?.[b.id] > g.t,
    way = b => {
      const c = g.center(b);
      return g.linked(
        idx(clamp(p.x | 0, 0, N - 1), clamp(p.z | 0, 0, N - 1)),
        idx(clamp(c.x | 0, 0, N - 1), clamp(c.z | 0, 0, N - 1)),
      );
    };
  const deep = b => !!BUILD[b.kind].refuge && g.cellarWet(b),
    fit = b => sound(g, b) && !shut(b) && !deep(b),
    far = b => {
      const c = g.center(b);
      return Math.hypot(c.x - p.x, c.z - p.z);
    };
  const home = p.home && g.byId(p.home),
    old = p.cover && p.cover.alarm === alarm && g.byId(p.cover.id);
  if (old && fit(old) && (old !== home || !leave(g, home)) && ((p.goal?.target === old.id && (p.path || p.inside)) || way(old)))
    return old;
  const take = b => {
      p.cover = { id: b.id, alarm };
      return b;
    },
    full = new Map();
  for (const q of g.people) if (q !== p && q.cover) full.set(q.cover.id, (full.get(q.cover.id) || 0) + 1);
  const free = b => (full.get(b.id) || 0) < room(b),
    sort = L =>
      L.map(b => [far(b), b])
        .sort((a, b) => a[0] - b[0])
        .map(q => q[1]);
  if (alarm) {
    // under the ground first, then the great beams of the hall
    const deepest = sort(g.buildings.filter(b => BUILD[b.kind].refuge && fit(b) && free(b) && far(b) < 40)).sort(
      (a, b) => (a.kind === 'hall') - (b.kind === 'hall'),
    );
    for (const b of deepest) if (way(b)) return take(b);
  }
  // home, even squeezed in between its neighbours; if that way proves shut it is shunned for a while
  if (home && fit(home) && !leave(g, home) && (way(home) || !cutOff(g, home))) return take(home);
  const roofs = sort(
    g.buildings.filter(b => (BUILD[b.kind].house || ROOF[b.kind] || b.kind === 'hall') && fit(b) && !leave(g, b)),
  );
  for (const b of roofs) if (free(b) && way(b)) return take(b);
  for (const b of roofs) if (way(b)) return take(b); // better a crowd than the open
  p.cover = null;
  return null;
}
/** Water too deep to wade stands all round it. */
function cutOff(g, b) {
  for (let z = b.z - 1; z <= b.z + b.d; z++)
    for (let x = b.x - 1; x <= b.x + b.w; x++) {
      if (x >= b.x && x < b.x + b.w && z >= b.z && z < b.z + b.d) continue;
      if (g.depth(clamp(x, 0, N - 1) + 0.5, clamp(z, 0, N - 1) + 0.5) < 0.45) return false;
    }
  return true;
}
/** The way there was tried and is shut: look elsewhere for a while. */
export function shun(g, p, id) {
  const S = (p.shun ||= {});
  for (const k in S) if (S[k] <= g.t) delete S[k];
  S[id] = g.t + SHUN;
  p.cover = null;
  p.think = 0;
}

/** No roof within reach: the highest dry ground that can be walked to. */
export function perch(g, p) {
  const T = g.terrain.bed,
    s = idx(clamp(p.x | 0, 0, N - 1), clamp(p.z | 0, 0, N - 1));
  let best = s,
    by = T[s] + 0.4 - (g.water.h[s] > 0.05 ? 9 : 0);
  if (p.perch >= 0 && g.water.h[p.perch] < 0.05 && !g.occ[p.perch] && T[p.perch] > by - 0.4) return p.perch;
  for (let k = 0; k < 48; k++) {
    const a = (k % 16) * 0.3927,
      q = [2, 5, 10][(k / 16) | 0],
      x = Math.round(p.x + Math.cos(a) * q),
      z = Math.round(p.z + Math.sin(a) * q);
    if (x < 1 || z < 1 || x > N - 2 || z > N - 2) continue;
    const i = idx(x, z);
    if (!g.occ[i] && g.terrain.kind[i] !== KIND.OFF && g.water.h[i] < 0.05 && T[i] > by && g.linked(s, i)) {
      by = T[i];
      best = i;
    }
  }
  return (p.perch = best);
}
