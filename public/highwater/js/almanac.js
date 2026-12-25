// The weather book: what the village writes down each day, the years it adds up to, and the records it keeps.
import { SEASONS, YEAR, seasonOf, yearOf } from './weather.js';
import { clamp, hash2 } from './util.js';

const KEEP = 24; // days kept in full; years and records are kept for ever
const MM = 110,
  CM = 45; // a day of the heaviest rain, mm, and of the heaviest snow, cm
/** Record keys: how to tell a better one, and how to say it. */
export const RECORDS = {
  hot: { name: 'Hottest day', icon: 'heat', of: d => d.hi, say: v => `${Math.round(v)}°`, min: 20 },
  cold: { name: 'Coldest night', icon: 'frost', of: d => -d.lo, say: v => `${Math.round(-v)}°`, min: 0 },
  rain: { name: 'Wettest day', icon: 'rain', of: d => d.rain, say: v => `${Math.round(v)} mm`, min: 20 },
  snow: { name: 'Deepest snowfall', icon: 'snow', of: d => d.snow, say: v => `${Math.round(v)} cm`, min: 5 },
  gust: { name: 'Strongest gust', icon: 'gale', of: d => d.gust, say: v => `${Math.round(v)} km/h`, min: 70 },
  hail: { name: 'Biggest hail', icon: 'hail', of: d => d.hail, say: v => `${v.toFixed(1)} cm`, min: 1 },
  river: { name: 'Highest river', icon: 'flood', of: d => d.river, say: null, min: 25 },
};

export const newBook = t => ({ from: t, day: null, days: [], years: [], rec: {}, ids: [] });
export const dateOf = (t, flip = 0) => `${SEASONS[seasonOf(t + flip)].toLowerCase()}, year ${yearOf(t) + 1}`;
const freshDay = n => ({ n, hi: -99, lo: 99, sum: 0, w: 0, rain: 0, snow: 0, gust: 0, hail: 0, river: 0 });
const freshYear = y => ({
  y,
  hi: -99,
  lo: 99,
  rain: 0,
  snow: 0,
  gust: 0,
  river: 0,
  summer: [0, 0],
  winter: [0, 0],
  hot: 0,
  kinds: {},
});
export const mean = m => (m && m[1] ? m[0] / m[1] : null);
/** Years written down from their summer through to their winter. */
export const whole = b => b.years.filter(y => y.summer[1] >= 5 && y.winter[1] >= 5);

/** Note the weather of one step. Returns what is worth telling: records broken and years closed. */
export function note(b, t, dt, now, gust, river) {
  const out = [],
    n = Math.floor(t);
  if (b.day && b.day.n !== n) out.push(...closeDay(b, t));
  const d = b.day || (b.day = freshDay(n));
  d.hi = Math.max(d.hi, now.temp);
  d.lo = Math.min(d.lo, now.temp);
  d.sum += now.temp * dt;
  d.w += dt;
  d.rain += now.rain * dt * MM;
  d.snow += now.snow * dt * CM;
  d.gust = Math.max(d.gust, gust);
  d.hail = Math.max(d.hail, now.hail);
  d.river = Math.max(d.river, river);
  const s = now.storm;
  if (s && now.stormK > 0.2 && !b.ids.includes(s.id)) {
    b.ids.push(s.id);
    if (b.ids.length > 8) b.ids.shift();
    const k = yearIn(b, yearOf(t)).kinds;
    k[s.type] = (k[s.type] || 0) + 1;
    d.kind = s.type;
  }
  return out;
}
function yearIn(b, y) {
  let q = b.years.at(-1);
  if (!q || q.y !== y) b.years.push((q = freshYear(y)));
  return q;
}

function closeDay(b, t) {
  const d = b.day,
    out = [],
    y = yearIn(b, yearOf(d.n)),
    m = d.w ? d.sum / d.w : (d.hi + d.lo) / 2,
    r = (v, k = 10) => Math.round(v * k) / k;
  for (const k of ['hi', 'lo', 'rain', 'snow', 'gust', 'hail', 'river']) d[k] = r(d[k]);
  y.hi = Math.max(y.hi, d.hi);
  y.lo = Math.min(y.lo, d.lo);
  y.rain = r(y.rain + d.rain);
  y.snow = r(y.snow + d.snow);
  y.gust = Math.max(y.gust, d.gust);
  y.river = Math.max(y.river, d.river);
  if (d.hi >= 30) y.hot++;
  const s = seasonOf(d.n + (b.flip || 0));
  if (s === 1 || s === 3) {
    const q = s === 1 ? y.summer : y.winter;
    q[0] = r(q[0] + m, 100);
    q[1]++;
  }
  // a record means something only once there is a year behind it
  const old = d.n - b.from >= YEAR;
  for (const k in RECORDS) {
    const R = RECORDS[k],
      v = R.of(d),
      was = b.rec[k];
    if (v < R.min || (was && v <= was.v)) continue;
    b.rec[k] = { v, t: d.n + 0.5 };
    if (old && was) out.push({ kind: 'record', text: `${R.name} on record${R.say ? `, ${R.say(v)}` : ''}. +1 lore` });
  }
  b.days.push({ n: d.n, hi: d.hi, lo: d.lo, rain: d.rain, snow: d.snow, gust: d.gust, kind: d.kind });
  while (b.days.length > KEEP) b.days.shift();
  b.day = null;
  if (yearOf(t) !== y.y) {
    const g = tags(b, y).filter(q => q !== 'Twister year');
    out.push({
      kind: 'year',
      text: `Year ${y.y + 1} is in the weather book: ${Math.round(y.hi)}° at its hottest, ${Math.round(y.lo)}° at its coldest${g.length ? `. ${g[0]} yet` : ''}`,
    });
  }
  return out;
}

/** What a year will be remembered for, against the others in the book. */
export function tags(b, y) {
  const all = whole(b),
    out = [];
  if (y.kinds.twister) out.push('Twister year');
  if (all.length < 2 || !all.includes(y)) return out;
  const top = (f, name) => {
    const v = f(y);
    if (all.every(q => q === y || f(q) < v)) out.push(name);
  };
  top(q => q.river, 'Highest flood');
  top(q => mean(q.summer), 'Hottest summer');
  top(q => -mean(q.winter), 'Coldest winter');
  top(q => -q.rain, 'Driest year');
  top(q => q.rain, 'Wettest year');
  top(q => -mean(q.summer), 'Coolest summer');
  top(q => mean(q.winter), 'Mildest winter');
  return out;
}

/** How this summer or winter compares so far with the same season in the other whole years. */
export function versus(b, t) {
  const s = seasonOf(t + (b.flip || 0)),
    k = s === 1 ? 'summer' : s === 3 ? 'winter' : null,
    y = b.years.at(-1);
  if (!k || !y || y.y !== yearOf(t) || y[k][1] < 2) return null;
  const o = whole(b).filter(q => q !== y);
  if (!o.length) return null;
  return { season: k, d: mean(y[k]) - o.reduce((a, q) => a + mean(q[k]), 0) / o.length };
}

/** A guess at the coming summer or winter. It takes two years of records, and it gets truer with every year after. */
export function outlook(b, W, t) {
  const n = whole(b).length;
  if (n < 2) return null;
  t += b.flip || 0;
  const yr = t - yearOf(t) * YEAR,
    season = yr < 6 || yr >= 18 ? 'summer' : 'winter',
    y = yearOf(t) + (yr >= 18 ? 1 : 0),
    i = season === 'summer' ? 0 : 1;
  const miss = (hash2(W.seed + i * 91, y, 41) + hash2(W.seed + i * 91, y, 42) - 1) * 2,
    err = 4.5 / Math.sqrt(n);
  return { season, est: W.yearHeat(y, i) + miss * err, sure: clamp(1 - err / 4.5), n };
}
