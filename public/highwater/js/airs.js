// The character of the air: how damp it is and how warm it feels, the sky a front draws after it, showers and sun behind the
// cold, mist at dawn, white frost, and rain that comes in waves. Each is worked out from the time alone, so that a forecast
// and the day itself always tell the same story.
import { halfDay } from './climate.js';
import { passing } from './fronts.js';
import { clamp, hash2, lerp, smooth, wobble } from './util.js';

const WARNED = 1.15; // days ahead that high cloud runs before a warm front

/**
 * What the fronts about do to the sky at time t.
 * veil: thin high cloud ahead of warm air. fresh: how clean and broken the sky is behind the cold. soft: warm, damp air.
 * band: the long roll of cloud along a cold front, with `at` how far it still has to come in days (negative is not yet here).
 */
export function layOf(systems, t, see = null) {
  const L = { veil: 0, fresh: 0, soft: 0, band: 0, at: 0, dir: 0, id: 0, drop: 0 };
  for (const s of systems) {
    if (!s.fr || s.ghost) continue;
    let late = 0;
    if (see) {
      const w = see(s);
      if (!w || w.as !== s.type) continue;
      late = w.shift;
    }
    const u = t - passing(s) - late;
    if (s.fr.kind === 'warm') {
      const v = smooth(-WARNED, -0.75, u) * smooth(0.05, -0.1, u);
      if (v > L.veil) {
        L.veil = v;
        L.id = s.id;
      }
      L.soft = Math.max(L.soft, smooth(-0.2, 0.2, u) * (1 - smooth(s.fr.rec * 0.5, s.fr.rec, u)));
      continue;
    }
    L.soft = Math.max(L.soft, 0.6 * smooth(-s.fr.lead, -0.1, u) * smooth(0.02, -0.04, u));
    L.fresh = Math.max(L.fresh, smooth(0.08, 0.3, u) * (1 - smooth(1, 1.8, u)));
    L.drop = Math.max(L.drop, u > 0 && u < 1.8 ? s.fr.drop : 0);
    const b = smooth(-0.5, -0.3, u) * (1 - smooth(0.22, 0.4, u));
    if (b > L.band) Object.assign(L, { band: b, at: u, dir: s.dir });
  }
  return L;
}

/** Rain is never even: it comes over in waves, now heavy and now nearly done. Averages one. */
export const waves = (t, seed) => 1 + 0.55 * wobble(t * 15, seed + 61) + 0.3 * wobble(t * 41, seed + 67);

/** Showers in the cold, clean air behind a front, with bright sky between them. 0 to 1. */
export const showers = (L, t, seed) =>
  L.fresh > 0.2 && L.drop > 5 ? L.fresh * smooth(0.3, 0.55, wobble(t * 7, seed + 71)) * smooth(5, 8, L.drop) : 0;

/** How damp the air is, 0 bone dry to 1 dripping. Half is an ordinary day. */
export function dampness(o, L, t, seed, arid, parch) {
  const day = 0.5 + wobble(t * 0.7, seed + 83) * 0.16 - 0.2 * arid - 0.16 * smooth(0.4, 1, parch);
  return clamp(day + 0.3 * L.soft - 0.26 * L.fresh + 0.4 * (o.rain + o.snow) + 0.4 * o.fog - 0.3 * o.dust);
}

/** How warm it feels: damp air makes heat worse and dry air eases it, and wind bites in the cold. */
export function feelsLike(temp, damp = 0.5, wind = 0) {
  if (temp >= 24) return temp + (damp - 0.5) * 11 * smooth(24, 33, temp);
  if (temp > 10 || wind < 5) return temp;
  const v = Math.pow(wind, 0.16),
    chill = 13.12 + 0.6215 * temp - 11.37 * v + 0.3965 * temp * v;
  return lerp(Math.min(temp, chill), temp, smooth(5, 10, temp));
}
/** One word for the air. */
export const airWord = (temp, damp) =>
  damp > 0.72 ? (temp > 23 ? 'muggy' : temp > 8 ? 'damp' : 'raw') : damp < 0.3 ? 'dry' : damp < 0.42 ? 'fresh' : '';

/** Still, clear nights over damp ground end in mist along the valley, or in white frost where it freezes. */
export function dawn(o, t, lat, seed) {
  const day = t - Math.floor(t),
    rise = 0.53 - halfDay(t, lat),
    k = smooth(rise - 0.14, rise, day) * (1 - smooth(rise + 0.04, rise + 0.15, day));
  if (k <= 0) return { mist: 0, rime: 0 };
  const still = smooth(18, 10, o.wind) * smooth(0.62, 0.35, o.cloud) * smooth(0.06, 0, o.rain + o.snow + o.dust);
  return {
    mist:
      k *
      still *
      smooth(0.42, 0.58, o.damp) *
      smooth(-4, 1, o.temp) *
      smooth(24, 17, o.temp) *
      (0.6 + 0.4 * hash2(seed, Math.floor(t), 97)),
    rime: k * still * smooth(2.5, -1, o.temp),
  };
}
