// The river post: a painted staff on the bank that reads the real water beside it, says how fast it is rising, rings the bell
// at a height you choose, and keeps a mark for the highest floods. Heights are in paces above the foot of the post.
import { KIND, N, idx } from './terrain.js';
import { clamp } from './util.js';

export const ALARMS = [-1, -0.5, 0, 0.5];
const REACH = 5;
/** The river's height beside the post, measured from its foot. */
export function level(g, b) {
  const W = g.water,
    T = g.terrain;
  let top = -99;
  for (let z = b.z - REACH; z <= b.z + REACH; z++)
    for (let x = b.x - REACH; x <= b.x + REACH; x++) {
      if (x < 0 || z < 0 || x >= N || z >= N) continue;
      const i = idx(x, z);
      if (T.kind[i] === KIND.BED && W.h[i] > 0.05) top = Math.max(top, T.bed[i] + W.h[i]);
    }
  return top > -90 ? top - b.y : -3;
}
export function read(g, b, dt) {
  const v = level(g, b),
    was = b.v ?? v,
    k = Math.min(1, dt * 40);
  b.v = was + (v - was) * k; // ripples smoothed out
  b.rise = clamp((b.rise || 0) + ((b.v - was) / Math.max(1e-6, dt) - (b.rise || 0)) * Math.min(1, dt * 14), -20, 20);
  // one mark for each flood, cut once the water has begun to fall; it must rise again before there can be another
  if (b.peak === undefined || b.peak === null) {
    b.low = Math.min(b.low ?? b.v, b.v);
    if (b.v > b.low + 0.35) b.peak = b.v;
  }
  if (b.v >= (b.peak ?? 99)) {
    b.peak = b.v;
    b.peakT = g.t;
  } else if (b.v < (b.peak ?? -99) - 0.35) {
    if (b.peak > 0.05) {
      const m = { v: Math.round(b.peak * 100) / 100, t: Math.round((b.peakT ?? g.t) * 10) / 10 };
      b.marks = [...(b.marks || []), m].sort((a, c) => c.v - a.v).slice(0, 4);
      if (b.marks[0] === m && b.marks.length > 1) g.say('A new highest mark was cut on the river post', 'info', b);
    }
    b.peak = null;
    b.low = b.v;
  }
  const at = b.alarm ?? -0.5;
  if (b.mute) return;
  if (b.v > at && !b.rung) {
    b.rung = true;
    g.say(
      `The river is ${at < 0 ? `${(-at * 2).toFixed(0)} m below the foot of` : at ? `${(at * 2).toFixed(0)} m up` : 'at the foot of'} the river post`,
      'warn',
      b,
    );
    if (!g.bell) {
      g.ring();
      b.rang = true;
    }
  } else if (b.rung && b.v < at - 0.15) {
    b.rung = false;
    if (b.rang && g.bell && !g.danger()) g.ring();
    b.rang = false;
  }
}
/** Hours until the water is at the foot of the post, at the pace it is rising now, or null. */
export const hoursLeft = b => (b.v < 0 && b.rise > 0.25 ? (-b.v / b.rise) * 24 : null);
