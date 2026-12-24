import { describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { Game } from '../public/highwater/js/village.js';
// @ts-expect-error untyped module
import { catchIn, plume, pool, stacks, taint } from '../public/highwater/js/smoke.js';

const AIR = { dir: 0, wind: 6, rain: 0, snow: 0, fog: 0, temp: 5 };
const works = (n: number) => Array.from({ length: n }, () => ({ x: 0, z: 0, e: 1 }));
const settle = (list: any[], people: number, now: any, days = 6) => { let h = 0; for (let t = 0; t < days; t += 0.05) h = pool(h, list, people, now, 0.05); return h; };

describe('Highwater smoke and mine water', () => {
  it('never reaches the weather: a valley of furnaces has the same sky as an empty one', () => {
    const sky = (dirty: boolean) => {
      const g = new Game(5), out: number[] = [];
      for (let i = 0; i < 400; i++) { if (dirty) { g.haze = 1.5; g.sooty = 1; } g.weather.update(1.3 + i * 0.02, 0.02, i); const n = g.weather.now; out.push(n.temp, n.wind, n.rain, g.weather.discharge); }
      return out;
    };
    expect(sky(true)).toEqual(sky(false));
  });

  it('pools only in still air, more with more fires, and wind or rain clears it', () => {
    expect(settle(works(1), 20, AIR)).toBeLessThan(0.4);
    expect(settle(works(7), 150, AIR)).toBeGreaterThan(0.7);
    expect(settle(works(7), 150, { ...AIR, wind: 40 })).toBeLessThan(0.1);
    expect(settle(works(7), 150, { ...AIR, rain: 0.6 })).toBeLessThan(0.2);
    expect(settle([], 40, { ...AIR, temp: 20 })).toBe(0);
    expect(pool(undefined, [], 0, AIR, 0.1)).toBe(0); // an older save has no haze in it
  });

  it('drifts downwind, thins with distance, and cold hearths make none', () => {
    const one = works(1); expect(plume(8, 0, one, AIR)).toBeGreaterThan(plume(30, 0, one, AIR));
    expect(plume(-8, 0, one, AIR)).toBe(0); expect(plume(8, 20, one, AIR)).toBeLessThan(0.01);
    const kiln = { kind: 'kiln', prog: 1, lit: 0, x: 0, z: 0, w: 2, d: 2, id: 1 }; expect(stacks([kiln])).toHaveLength(0); expect(stacks([{ ...kiln, lit: 1 }])).toHaveLength(1);
  });

  it('a worked mine spoils fishing downstream only, and less in a full river', () => {
    const mine = { kind: 'mine', prog: 1, z: 40 }, crew = () => 2, t = (z: number, q: number, c = crew) => taint({ z }, [mine], c, q);
    expect(t(50, 5)).toBeGreaterThan(0.3); expect(t(20, 5)).toBe(0); expect(t(50, 30)).toBeLessThan(t(50, 5) / 3); expect(t(50, 5, () => 0)).toBe(0);
    expect(catchIn(5)).toBeGreaterThan(0.4); expect(catchIn(0)).toBe(1);
  });
});
