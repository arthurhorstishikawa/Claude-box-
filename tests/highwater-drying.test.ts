import { describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { Game, drying } from '../public/highwater/js/village.js';
// @ts-expect-error untyped module
import { KIND, N, idx } from '../public/highwater/js/terrain.js';

const day = (g: any, o: any, days: number) => { g.weather.systems.length = 0; g.weather.demo = { wind: 12, rain: 0, cloud: 0.2, temp: 18, hail: 0, bolt: 0, snow: 0, dust: 0, glaze: 0, jam: 0, up: 0, fog: 0, ...o }; g.raidT = 99; const end = g.t + days; while (g.t < end) g.update(0.1); };
/** A walled hollow on high ground, holding water that cannot run off. */
const hollow = (o = {}, days = 1, soaked = 1) => {
  const g = new Game(5), T = g.terrain, W = g.water; g.t = 9.4; let at = [0, 0]; for (let z = 40; z < 90 && !at[0]; z++) for (let x = 12; x < N - 12; x++) { let ok = true; for (let a = -4; a <= 4 && ok; a++) for (let b = -4; b <= 4; b++) { const i = idx(x + a, z + b); if (g.occ[i] || g.treeAt.has(i) || T.kind[i] !== KIND.GRASS || W.h[i] > 0 || T.bed[i] - T.plain(z) < 0.3) { ok = false; break; } } if (ok) { at = [x, z]; break; } }
  expect(at[0]).toBeGreaterThan(0); const cells: number[] = [], low = Math.min(...[-2, -1, 0, 1, 2].flatMap(a => [-2, -1, 0, 1, 2].map(b => T.bed[idx(at[0] + a, at[1] + b)]))) - 1; g.refreshGround(); for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const i = idx(at[0] + a, at[1] + b); T.bed[i] = low; W.h[i] = 0.4; W.soil[i] = soaked; cells.push(i); }
  W.touch(); const sum = () => cells.reduce((s, i) => s + W.h[i], 0) / cells.length, was = sum(); day(g, o, days); return was - sum();
};
describe('Highwater: how water dries', () => {
  it('wind dries, still air is slow', () => { expect(drying(16)).toBeCloseTo(1); expect(drying(0)).toBeLessThan(0.6); expect(drying(50)).toBeGreaterThan(1.8); expect(drying(200)).toBeLessThan(2.3); });
  it('a pool falls faster in wind than in still air, and slower in frost', () => { const calm = hollow({ wind: 2 }), blow = hollow({ wind: 48 }), ice = hollow({ temp: 1 }); expect(calm).toBeGreaterThan(0.03); expect(blow).toBeGreaterThan(calm * 1.4); expect(ice).toBeLessThan(calm); expect(blow).toBeLessThan(0.3); });
  it('soaked high ground drains to what it can hold and no further, and ground under the river never does', () => {
    const g = new Game(5), W = g.water; W.soil.fill(1); W.h.fill(0); for (let k = 0; k < 200; k++) W.drain(0.05, g.leak); let high = -1, bed = -1; for (let i = 0; i < N * N; i++) { if (g.leak[i] === 1) high = i; if (g.terrain.kind[i] === KIND.BED) bed = i; } expect(W.soil[high]).toBeGreaterThanOrEqual(0.55); expect(W.soil[high]).toBeLessThan(0.57); expect(W.soil[bed]).toBe(1);
    W.soil.fill(1); W.drain(0.1, g.leak, 0.15); const slow = 1 - W.soil[high]; W.soil.fill(1); W.drain(0.1, g.leak); expect(1 - W.soil[high]).toBeGreaterThan(slow * 4);
  });
});
