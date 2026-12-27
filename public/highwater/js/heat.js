// Great heat, and what people do about it: slower work, a rest in the shade at midday, and water within reach.
import { feelsLike } from './airs.js';
import { clamp, smooth } from './util.js';
import { N, KIND, idx, inside } from './terrain.js';
import { warmOf, BUILD } from './defs.js';
import { frail } from './people.js';
import { canopy } from './forest.js';

const OPEN_AIR = ['field', 'orchard', 'fold', 'fisher', 'quarry', 'claypit', 'earthpit', 'lumber'],
  AT_FIRES = ['kiln', 'furnace', 'smithy'];
const COOLER = 6; // degrees a full tree crown takes off how hot it feels

/** How deep the shade is on a spot, 0 to 1, from the trees that stand over it. */
export function shadeAt(g, x, z) {
  let n = 0;
  const X = x | 0,
    Z = z | 0;
  for (let b = -2; b <= 2; b++)
    for (let a = -2; a <= 2; a++) {
      const d = a * a + b * b;
      if (d < 8 && inside(X + a, Z + b)) {
        const t = g.treeAt.get(idx(X + a, Z + b));
        if (t && t.alive && !t.fall) n += canopy(t) * (d < 3 ? 1 : 0.45);
      }
    }
  return clamp(n / 1.4);
}
/** Shade on the four sides of a building. */
export const shadeOn = (g, b) =>
  (shadeAt(g, b.x - 1, b.z + b.d / 2) +
    shadeAt(g, b.x + b.w, b.z + b.d / 2) +
    shadeAt(g, b.x + b.w / 2, b.z - 1) +
    shadeAt(g, b.x + b.w / 2, b.z + b.d)) /
  4;
/** What is left of a day's pace when it feels this hot. */
export const toil = felt => 1 - 0.6 * smooth(28, 42, felt);
/** How hot the work feels at a building: under trees less, by a fire more, down a mine not at all. */
export function feltAt(g, b, temp) {
  if (b.kind === 'mine' || b.kind === 'colliery') return Math.min(temp, 18);
  return (
    temp -
    COOLER * (b.kind === 'lumber' ? 0.7 : shadeOn(g, b)) +
    (AT_FIRES.includes(b.kind) ? 4 : OPEN_AIR.includes(b.kind) ? 0 : -5)
  );
}
/** And how hot it is for one person where they are. Thick walls keep a house cool. */
export function feltBy(g, p, temp) {
  if (p.inside) {
    const h = g.bmap?.get(p.home),
      D = h && BUILD[h.kind];
    return temp - 5 - 5 * (h ? warmOf(h) : 0) - (D?.cool || 0) - (h ? 3 * shadeOn(g, h) : 0);
  }
  return (
    temp -
    COOLER * shadeAt(g, p.x, p.z) -
    (p.at === 'rest' ? 1 : 0) +
    (p.at === 'work' || p.at === 'build' || p.at === 'dig' ? 2 : 0)
  );
}

export const hasWater = g =>
  g.lakeful > 0.15 ||
  g.buildings.some(b => b.prog >= 1 && ((b.kind === 'well' && g.wells > 0.25) || (b.kind === 'cistern' && b.water > 0.1)));
/** Harm from heat. The very young and the old feel it first, everyone in the end, and each hot day on end makes it worse. */
export function swelter(g, dt, hurt) {
  const T = feelsLike(g.weather.now.temp, g.weather.now.damp); // damp heat is the worst of it
  g.swelt = clamp((g.swelt || 0) + (T > 29 ? 1 : -0.8) * dt, 0, 6);
  if (T < 32) return;
  const relief =
      (hasWater(g) ? 0.35 : 1) *
      (g.buildings.some(b => b.kind === 'icehouse' && b.prog >= 1 && b.ice > 0.02) ? 0.5 : 1) *
      (1 - 0.5 * (g.fans || 0)),
    worn = (1 + 0.25 * g.swelt) * (1 + 0.12 * Math.max(0, T - 40));
  for (const p of g.people)
    if (!p.dead && !p.away) {
      const over = feltBy(g, p, T) - (frail(p, g.t) > 1 ? 32 : 37);
      if (over > 0) hurt(p, over * 0.085 * relief * worn * dt);
    }
}

/** Whether work stops for the middle of the day. Starts at a felt height, and holds until the hour has passed. */
export function noonRest(g) {
  const f = g.t - Math.floor(g.t),
    T = g.weather.now.temp;
  return g.siesta !== false && f > 0.47 && f < 0.72 && !g.raid?.units?.length && T > (g.noon ? 31 : 33.5);
}
/** A shady spot close to where somebody works, or nothing if no tree is near. */
export function restSpot(g, p) {
  const b = (p.job && g.bmap?.get(p.job)) || g.hearth,
    day = Math.floor(g.t);
  if (b._cool?.day !== day) {
    const L = [],
      cx = b.x + (b.w >> 1),
      cz = b.z + (b.d >> 1);
    for (let z = cz - 8; z <= cz + 8; z++)
      for (let x = cx - 8; x <= cx + 8; x++) {
        if (!inside(x, z)) continue;
        const i = idx(x, z);
        if (g.occ[i] || g.treeAt.has(i) || g.water.h[i] > 0.05 || g.terrain.kind[i] === KIND.BED) continue;
        const s = shadeAt(g, x, z);
        if (s > 0.45) L.push([s * 6 - Math.hypot(x - cx, z - cz), x, z]);
      }
    L.sort((a, c) => c[0] - a[0]);
    Object.defineProperty(b, '_cool', {
      value: { day, L: L.slice(0, 10) },
      configurable: true,
      writable: true,
      enumerable: false,
    });
  }
  const L = b._cool.L;
  return L.length ? L[p.id % L.length] : null;
}

/** How well a fold is watered, 0 to 1: a river close by, or a herder with a well or cistern to carry from. */
export function watered(g, b, tended) {
  for (let z = b.z - 6; z < b.z + b.d + 6; z++)
    for (let x = b.x - 6; x < b.x + b.w + 6; x++)
      if (x >= 0 && z >= 0 && x < N && z < N && g.terrain.kind[idx(x, z)] === KIND.BED && g.water.h[idx(x, z)] > 0.08) return 1;
  let best = 0;
  for (const q of g.buildings)
    if (q.prog >= 1 && Math.hypot(q.x - b.x - 2, q.z - b.z - 1.5) < 13)
      best = Math.max(best, q.kind === 'cistern' && q.water > 0.05 ? 1 : q.kind === 'well' ? smooth(0.1, 0.45, g.wells) : 0);
  return best * (tended ? 1 : 0.5);
}
