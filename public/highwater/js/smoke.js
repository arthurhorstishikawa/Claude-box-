// Smoke and mine water, at their true size. A few chimneys cannot change the weather or the
// climate, and nothing here feeds back into either. What they can do is foul one valley's own
// air when it lies still, and one river's water when it runs low.
import { clamp } from './util.js';

const STACK = { plant: 1.3, furnace: 1, engine: 0.8, kiln: 0.7, smithy: 0.25 };
const FOUL = { mine: 0.35, claypit: 0.12, colliery: 0.25, furnace: 0.2 };

/** Every fire that is burning now, and how much it smokes. */
export function stacks(buildings) {
  const out = [];
  for (const b of buildings)
    if (STACK[b.kind] && b.prog >= 1 && b.lit > 0.2)
      out.push({ x: b.x + b.w / 2, z: b.z + b.d / 2, e: STACK[b.kind] * b.lit * (1 + 0.6 * (b.lv || 0)), id: b.id });
  return out;
}
/** Smoke drifting over a spot straight from the chimneys upwind of it, thinner the harder it blows. */
export function plume(x, z, list, now) {
  const c = Math.cos(now.dir),
    s = Math.sin(now.dir),
    wash = 1 - 0.8 * clamp(now.rain * 2);
  let v = 0;
  for (const q of list) {
    const dx = x - q.x,
      dz = z - q.z,
      on = dx * c + dz * s,
      off = -dx * s + dz * c;
    if (on < 0.5 || on > 60) continue;
    const wide = 1.6 + on * 0.17;
    v +=
      (q.e * Math.exp((-off * off) / (2 * wide * wide)) * Math.exp(-on / 28) * 0.75) /
      (wide / 1.7) /
      Math.max(0.6, now.wind / 10);
  }
  return Math.min(1.5, v * wash);
}
/** How fast the valley's air is changed, per day. Fog and hard frost put a lid on it. */
export const airing = now =>
  (0.2 + 2.5 * (now.wind / 10) ** 2 + 14 * now.rain + 4 * now.snow) * (now.fog > 0.3 || now.temp < -4 ? 0.6 : 1);
/** Smoke that has nowhere to go, 0 clear to 1.5 choking. */
export function pool(haze, list, people, now, dt) {
  let e = people * 0.0035 * clamp((9 - now.temp) / 12);
  for (const q of list) e += q.e; // hearths smoke too, in the cold
  const a = airing(now),
    rest = (e * 0.2) / a;
  return clamp(rest + ((haze || 0) - rest) * Math.exp(-a * dt), 0, 1.5);
}
/** Mine water and slag in the river at a building's bank: only from upstream, and thinned by a full river. */
export function taint(b, buildings, crew, discharge) {
  let v = 0;
  for (const q of buildings) {
    const f = FOUL[q.kind],
      d = b.z - q.z;
    if (!f || q.prog < 1 || d < -2) continue;
    v += f * (q.kind === 'furnace' ? q.lit || 0 : crew(q)) * Math.exp(-Math.max(0, d) / 55);
  }
  return clamp((v * 7) / Math.max(3, discharge), 0, 1.2);
}
/** What is left of a catch in fouled water. */
export const catchIn = t => 1 - 0.55 * clamp(t);
