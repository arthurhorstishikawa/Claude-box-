// Fronts: the edge between two kinds of air. A front is carried by whatever weather it sets off, or by a plain passing of its own.
// Cold air drives in low and fast and throws warm air up, so what it brings depends on what it meets: over hot ground a squall or
// thunder, over mild ground a band of rain, over frozen ground a burst of snow, and over parched ground a wall of dust.
// Warm air slides up slowly over cold, with long soft rain ahead of it and milder days behind.
import { clamp, lerp, smooth } from './util.js';

/** How many days pass from one front to the next in spring, summer, autumn and winter, in the middle latitudes. */
const GAP = [
  [2.6, 4.4],
  [4.8, 7.6],
  [2.4, 4],
  [2.8, 4.8],
];
export const gapOf = (r, season, lat) => r.range(...GAP[season]) * (1 + 1.6 * smooth(35, 12, Math.abs(lat))); // the tropics hardly see them

/** When the edge itself is overhead, for the weather that carries it. */
export const passing = s => s.t0 + s.fr.at;
/** Degrees the air is changed by one front, `u` days after its edge went over. */
export function shiftOf(f, u) {
  if (f.kind === 'warm') return f.rise * smooth(-0.12, 0.45, u) * (1 - smooth(f.rec * 0.45, f.rec, u));
  const ahead = f.warm * smooth(-f.lead, -f.lead * 0.25, u);
  if (u <= 0) return ahead; // the last of the warm air is drawn up before it
  return lerp(f.warm, -f.drop, smooth(0, 0.07, u)) * (1 - smooth(f.rec * 0.35, f.rec, u));
}
/** What all the fronts about do to the air at time t. `see` bends it for a forecaster, who may not know of one. */
export function airOf(systems, t, see = null) {
  let up = 0,
    down = 0,
    floor = -13;
  for (const s of systems) {
    if (!s.fr || s.ghost || t < s.t0 - 1.2 || t > s.t0 + s.fr.at + s.fr.rec + 0.6) continue;
    let late = 0;
    if (see) {
      const w = see(s);
      if (!w || w.as !== s.type) continue;
      late = w.shift;
    }
    const d = shiftOf(s.fr, t - passing(s) - late);
    if (d > 0) up = Math.max(up, d);
    else {
      down += d;
      if (s.fr.great) floor = Math.min(floor, d - 3);
    }
  }
  return Math.max(floor, down) + up;
}
/** The front whose edge is nearest to going over, or went over not long ago. */
export function nearest(systems, t, back = 0.35, on = 0) {
  let best = null,
    bd = 9;
  for (const s of systems)
    if (s.fr && !s.ghost) {
      const u = t - passing(s);
      if (u < back && u > -on && Math.abs(u) < bd) {
        bd = Math.abs(u);
        best = s;
      }
    }
  return best;
}

/** A new cold front: how much colder the air behind it is, and how long the land takes to warm again. */
export function coldAir(r, season, lat) {
  const far = clamp(Math.abs(lat) / 45, 0.35, 1.15),
    drop = r.range(4, 9.5) * far * (season === 1 ? 0.95 : season === 3 ? 1.1 : 1);
  return { kind: 'cold', drop, warm: r.range(0.8, 2.6) * far, lead: 0.5, rec: r.range(1.5, 3), at: 0 };
}
export const warmAir = (r, lat) => ({
  kind: 'warm',
  rise: r.range(2.5, 5.5) * clamp(Math.abs(lat) / 45, 0.35, 1.1),
  rec: r.range(1.6, 2.8),
  at: 0,
});
/** How far into its weather the edge comes over. */
export const AT = {
  squall: 0.3,
  thunder: 0.6,
  hail: 0.62,
  dust: 0.3,
  gale: 0.35,
  rain: 0.55,
  snow: 0.35,
  blizzard: 0.3,
  cold: 0.42,
  warm: 0.7,
};

/** What a cold front sets off in air of this warmth over ground this dry. */
export function setsOff(r, T, parch, arid, blow = 0) {
  const p = r.next();
  if (T > 13 && parch > (arid ? 0.55 : 0.8) && p < 0.5) return 'dust';
  const q = r.next();
  if (T >= 23) return q < 0.42 ? 'squall' : q < 0.7 ? 'thunder' : q < 0.84 ? 'hail' : 'cold';
  if (T >= 17) return q < 0.18 ? 'squall' : q < 0.5 ? 'thunder' : q < 0.7 ? 'rain' : 'cold';
  if (T >= 3) return q < 0.34 ? 'rain' : q < 0.34 + blow ? 'gale' : 'cold';
  return q < 0.4 ? 'snow' : q < 0.5 ? 'blizzard' : 'cold';
}
/** What the edge does as it goes over, 0 to 1. */
export const edge = (s, t, late = 0) => {
  const u = t - passing(s) - late;
  return Math.exp(-((u / (s.fr.kind === 'warm' ? 0.3 : 0.07)) ** 2));
};
/** In words, for the watchers. */
export function tellFront(s) {
  const f = s.fr;
  if (f.kind === 'warm') return `A warm front: about ${Math.round(f.rise)}° milder behind it.`;
  return `${s.type === 'cold' ? '' : 'It comes with a cold front: '}${s.type === 'cold' ? 'About' : 'about'} ${Math.round(f.drop + f.warm)}° colder within hours.`;
}
