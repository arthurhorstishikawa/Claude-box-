import { describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { Weather, YEAR } from '../public/highwater/js/weather.js';
// @ts-expect-error untyped module
import { airWord, dawn, feelsLike, layOf, waves } from '../public/highwater/js/airs.js';

const calm = (seed = 3) => {
  const w = new Weather(seed);
  w.systems.length = 0;
  w.head = 900;
  w.nextFront = 900;
  return w;
};
const front = (w: any, t: number, fr: object, type = 'cold') => {
  const s = w.add(type, t, 0.5, 0.5);
  s.fr = { lead: 0.5, rec: 2.5, at: 0.2, ...fr };
  s.sly = false;
  s.dir = 0.2;
  return s;
};

describe('Highwater: the character of the air', () => {
  it('heat feels worse when damp and easier when dry, and wind bites only in the cold', () => {
    expect(feelsLike(34, 0.9)).toBeGreaterThan(36);
    expect(feelsLike(34, 0.1)).toBeLessThan(32);
    expect(feelsLike(18, 0.9, 40)).toBe(18);
    expect(feelsLike(-5, 0.5, 40)).toBeLessThan(-12);
    expect(feelsLike(-5, 0.5, 0)).toBe(-5);
    for (let t = -20; t < 42; t += 0.25) expect(feelsLike(t + 0.25, 0.7, 30)).toBeGreaterThan(feelsLike(t, 0.7, 30)); // never colder for being warmer
    expect(airWord(30, 0.8)).toBe('muggy');
    expect(airWord(30, 0.2)).toBe('dry');
  });

  it('rain comes in waves that average out, so rivers fill as they did', () => {
    let sum = 0,
      lo = 9,
      hi = 0;
    const n = 20000;
    for (let i = 0; i < n; i++) {
      const v = waves(i * 0.011, 5);
      sum += v;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    expect(sum / n).toBeGreaterThan(0.95);
    expect(sum / n).toBeLessThan(1.05);
    expect(lo).toBeLessThan(0.55);
    expect(lo).toBeGreaterThan(0);
    expect(hi).toBeGreaterThan(1.45);
  });

  it('a cold front has its roll of cloud, and behind it the sky breaks, the glass climbs and the wind goes round', () => {
    const w = calm(),
      T = 40,
      s = front(w, T, { kind: 'cold', drop: 9, warm: 1.5 }),
      edge = s.t0 + 0.2,
      with_ = (u: number) => w.sample(edge + u),
      without = (u: number) => {
        const L = w.systems;
        w.systems = [];
        const o = w.sample(edge + u);
        w.systems = L;
        return o;
      };
    expect(with_(-0.1).sky.band).toBe(1);
    expect(with_(-0.1).sky.at).toBeCloseTo(-0.1, 5);
    expect(with_(-0.9).sky.band).toBe(0);
    const after = with_(0.7),
      plain = without(0.7);
    expect(after.pressure).toBeGreaterThan(plain.pressure + 5);
    expect(after.dir).toBeGreaterThan(plain.dir + 0.5);
    expect(after.damp).toBeLessThan(plain.damp);
    expect(with_(2.6).sky.fresh).toBe(0);
  });

  it('high cloud and a ring around the sun run ahead of a warm front, and a forecast knows no more than its watchers', () => {
    const w = calm(),
      s = front(w, 40, { kind: 'warm', rise: 4, at: 0.5 }, 'warm');
    expect(w.sample(s.t0 + 0.5 - 0.7).sky.veil).toBeGreaterThan(0.9);
    expect(w.sample(s.t0 + 0.5 - 1.3).sky.veil).toBe(0);
    expect(layOf(w.systems, s.t0 - 0.2, () => null).veil).toBe(0);
  });

  it('mist and frost come only at the end of still, clear nights', () => {
    const o = { wind: 5, cloud: 0.2, rain: 0, snow: 0, dust: 0, damp: 0.7, temp: 8 };
    expect(dawn(o, 33.25, 45, 3).mist).toBeGreaterThan(0.4);
    expect(dawn(o, 33.55, 45, 3)).toEqual({ mist: 0, rime: 0 });
    expect(dawn({ ...o, wind: 25 }, 33.25, 45, 3).mist).toBe(0);
    expect(dawn({ ...o, cloud: 0.9 }, 33.25, 45, 3).mist).toBe(0);
    expect(dawn({ ...o, damp: 0.2 }, 33.25, 45, 3).mist).toBe(0);
    const cold = dawn({ ...o, temp: -3 }, 33.25, 45, 3);
    expect(cold.rime).toBeGreaterThan(0.8);
    expect(cold.mist).toBeLessThan(0.1);
  });

  it('years of it stay in bounds, and some mornings are misty and some white', () => {
    let mist = 0,
      rime = 0,
      days = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const w = new Weather(seed * 53);
      for (let t = 1; t < YEAR * 3; t += 0.05) {
        const o = w.update(t, 0.05, t * 80);
        for (const k of ['rain', 'snow', 'damp', 'rime', 'cloud']) {
          expect(o[k]).toBeGreaterThanOrEqual(0);
          expect(o[k]).toBeLessThanOrEqual(1);
        }
        expect(Number.isFinite(o.temp + o.wind + o.dir + o.pressure + o.fog)).toBe(true);
      }
      const v = new Weather(seed * 53);
      for (let d = 2; d < YEAR * 3; d++, days++) {
        v.ensure(d);
        let m = 0,
          r = 0;
        for (let u = 0.12; u < 0.4; u += 0.03) {
          const o = v.sample(d + u);
          if (o.fog > 0.12 && o.fog <= 0.3) m = 1;
          if (o.rime > 0.4) r = 1;
        }
        mist += m;
        rime += r;
      }
    }
    expect(mist / days).toBeGreaterThan(0.06);
    expect(mist / days).toBeLessThan(0.5);
    expect(rime / days).toBeGreaterThan(0.02);
    expect(rime / days).toBeLessThan(0.35);
  });
});
