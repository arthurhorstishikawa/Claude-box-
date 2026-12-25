// The anatomy of a storm: which kind it is, and what stands where inside it.
// Distances are in storm radii, `f` ahead in the direction it moves and `g` to its right (to its left
// south of the equator, where everything turns the other way).
import { smooth, clamp } from './util.js';

/** Where each part of a supercell stands. Rain falls ahead of the updraft, hail beside it, and the twister forms under its rear. */
export const PART = { rain: [0.36, -0.18], hail: [0.04, -0.1], base: [-0.34, 0.34] };
/** A single great turning storm: the strong thunderstorms, real hailstorms, and everything that makes a twister. */
export const turns = s =>
  !!s.cells && (s.type === 'twister' || (s.type === 'hail' && s.power > 0.4) || (s.type === 'thunder' && s.power > 0.72));

/** Fill in where the parts of a cell stand on the map. */
export function dress(c, main, hand) {
  const s = c.sys,
    x = Math.cos(s.dir),
    z = Math.sin(s.dir),
    R = c.rad,
    at = ([f, g]) => ({ x: c.x + (x * f - z * g * hand) * R, z: c.z + (z * f + x * g * hand) * R });
  c.hand = hand;
  c.form = main && turns(s) ? 'super' : 'multi';
  if (c.form === 'super') {
    c.rain = at(PART.rain);
    c.hail = at(PART.hail);
    c.base = at(PART.base);
  }
  return c;
}
/** Where a spot lies in a storm's own frame, in radii. */
export function inside(c, x, z) {
  const a = Math.cos(c.sys.dir),
    b = Math.sin(c.sys.dir),
    dx = (x - c.x) / c.rad,
    dz = (z - c.z) / c.rad;
  return [dx * a + dz * b, (dz * a - dx * b) * (c.hand || 1)];
}

/** A squall comes as one long line. How far its front still has to come (negative) or has gone past. */
export function lineAt(systems, t) {
  for (const s of systems) {
    if (s.type !== 'squall' || s.ghost) continue;
    const a = (t - s.t0 - 0.05 * s.dur) * 620;
    if (a > -250 && a < 230) return { a, dir: s.dir, p: s.power, sys: s, k: smooth(-250, -190, a) * (1 - smooth(150, 230, a)) };
  }
  return null;
}
/** In a squall the wind strikes first, under the shelf cloud; the rain follows, hard and then thinning. */
export const squallWind = u => smooth(0.02, 0.14, u) * (1 - smooth(0.55, 1, u));
export const squallRain = u => smooth(0.05, 0.2, u) * (1 - 0.5 * smooth(0.45, 0.7, u)) * (1 - smooth(0.78, 1, u));

const SIDE = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
export const bearing = (dx, dz) => SIDE[((Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) % 8) + 8) % 8];

/** What part of a storm stands over a spot, in words a watcher would use. Null when there is none about. */
export function overhead(cells, line, now, x, z) {
  if (line) {
    if (line.a < -20)
      return {
        part: 'shelf',
        text: `A shelf cloud is rolling in from the ${bearing(-Math.cos(line.dir), -Math.sin(line.dir))}. The wind strikes as it passes over, and the rain just after.`,
      };
    if (line.a < 60) return { part: 'gust', text: 'The shelf cloud is overhead. This is the worst of the wind.' };
    return { part: 'trail', text: 'Behind the shelf cloud. The rain is thinning as the squall moves off.' };
  }
  let best = null,
    bd = 4.2;
  for (const c of cells) {
    const d = Math.hypot(x - c.x, z - c.z) / c.rad;
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  if (!best) return null;
  const [f, g] = inside(best, x, z),
    near = p => Math.hypot(f - PART[p][0], g - PART[p][1]),
    from = bearing(best.x - x, best.z - z);
  if (best.form === 'super') {
    if (near('base') < 0.36)
      return {
        part: 'base',
        text: 'Under the dark, rain-free base, where the storm draws in its breath. It is quiet, but this is where twisters come down.',
      };
    if (near('hail') < 0.34 && now.hail > 0.3) return { part: 'hail', text: 'In the hail core, right beside the updraft.' };
    if (near('rain') < 0.8) return { part: 'rain', text: 'In the forward rain. Hail comes after it, if it comes.' };
    if (f > 0)
      return {
        part: 'anvil',
        text: `Under the anvil of a turning storm to the ${from}. The rain comes first, then the hail, then the base.`,
      };
    return { part: 'past', text: `The turning storm has gone by and stands to the ${from}.` };
  }
  if (bd < 0.85) return { part: 'rain', text: 'Under the storm itself. Rain and gusts together.' };
  return f > 0
    ? { part: 'anvil', text: `A thunderhead stands to the ${from}, spreading its anvil ahead of it.` }
    : { part: 'past', text: `The thunderhead has gone by, to the ${from}.` };
}
