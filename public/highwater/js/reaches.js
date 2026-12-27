// The river outside the valley. In the valley the water is worked out square by square; out here it runs down a single line of
// boxes, each filling from the one above and emptying into the one below, and spilling on to the land beside it when it is full.
// What comes down from the hills can be seen on its way before it arrives, and whatever leaves the valley, be it a flood, a
// trickle past shut gates or a lake let loose, goes on down to the neighbours. Rules only: outland.js draws it.
import { Weather } from './weather.js';
import { clamp } from './util.js';

/** Boxes on each side of the valley, and how many paces of river lie in one. */
export const BOXES = 81,
  LONG = 4;
/** Depth of the channel up to the plain, how wide it is, and how wide the land that floods. */
export const DEEP = 1.6;
const WIDE = 8,
  PLAIN = 40,
  K = 1.83,
  CREST = 1320; // CREST: paces a flood crest travels in a day
const pace = d => K * Math.cbrt(d * d);
/** River carried at a depth, the water held in a pace of river at that depth, and the other way about. */
export const flowAt = d => WIDE * d * pace(d) + (d > DEEP ? PLAIN * (d - DEEP) * pace(d - DEEP) * 0.5 : 0);
const holds = d => WIDE * d + PLAIN * Math.max(0, d - DEEP),
  depthOf = a => (a < WIDE * DEEP ? a / WIDE : DEEP + (a - WIDE * DEEP) / (WIDE + PLAIN));
export function depthFor(q) {
  let a = 0,
    b = 6;
  for (let k = 0; k < 18; k++) {
    const m = (a + b) / 2;
    if (flowAt(m) < q) a = m;
    else b = m;
  }
  return (a + b) / 2;
}

/** Hydraulic seconds in a day, the same as the valley's own water runs at. */
export const RATE = 440;
/** Bring the river below the valley up to the present. It keeps its own clock, so it does not matter how often it is asked. */
export function below(g) {
  const W = g.water,
    L = (g.low ||= {
      a: new Float32Array(BOXES).fill(holds(depthFor(g.weather.discharge))),
      out: W.volOut,
      q: g.weather.discharge,
      t: g.t,
    });
  const s = clamp((g.t - (L.t ?? g.t)) * RATE, 0, 60);
  L.t = g.t;
  if (!(s > 0)) return L;
  L.wait = (L.wait || 0) + s;
  if (W.volOut !== L.out || L.wait > 4) {
    L.q += (Math.max(0, W.volOut - L.out) / L.wait - L.q) * Math.min(1, L.wait / 3);
    L.out = W.volOut;
    L.wait = 0;
  } // the valley's water is worked out elsewhere, and its news comes in lumps
  const n = Math.min(60, Math.ceil(s / 0.6)),
    e = s / n / LONG,
    A = L.a;
  for (let k = 0; k < n; k++) {
    let q = L.q;
    for (let i = 0; i < BOXES; i++) {
      const o = Math.min((A[i] / e) * 0.9, flowAt(depthOf(A[i])));
      A[i] = Math.max(0, A[i] + (q - o) * e);
      q = o;
    }
  }
  L.last = flowAt(depthOf(A[BOXES - 1]));
  return L;
}
/** What is already on its way down from the hills: the river at each distance above the valley. */
export function above(g) {
  const W = g.weather,
    H = (g.high ||= { t: -9, q: [] });
  if (Math.abs(g.t - H.t) < 0.02) return H;
  H.t = g.t;
  const st = { quick: W.quick, wet: W.wet, pack: W.pack, dam: W.dam, discharge: W.discharge },
    each = 0.025;
  H.q = [W.discharge];
  H.each = each;
  for (let k = 1; k <= 12; k++) {
    Weather.catchment(st, W.sample(g.t + k * each), each);
    H.q.push(st.discharge);
  }
  return H;
}
/** Height of the river over the plain at box `i`, above the valley (side -1) or below it (side 1). The tide holds it up near the sea. */
export function height(g, side, i) {
  if (side > 0) {
    const L = g.low || below(g),
      h = depthOf(L.a[Math.min(BOXES - 1, i)]) - DEEP;
    return g.water.sea ? Math.max(h, g.water.sea - 6) : h;
  }
  const H = above(g),
    u = clamp((i * LONG) / CREST / H.each, 0, H.q.length - 1.001),
    k = u | 0;
  return depthFor(H.q[k] + (H.q[k + 1] - H.q[k]) * (u - k)) - DEEP;
}
