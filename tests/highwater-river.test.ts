import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS game modules
import { KIND, Terrain, codeSeed, N } from '../public/highwater/js/terrain.js';
// @ts-expect-error plain JS game modules
import { Water } from '../public/highwater/js/water.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Biggest gap between a river cell and the average of the four around it: a smooth river has almost none. */
const saw = (w: any) => { let m = 0; for (let z = 2; z < N - 2; z++) for (let x = 2; x < N - 2; x++) { const i = z * N + x, L = [i - 1, i + 1, i - N, i + N]; if (w.h[i] < 0.3 || L.some(j => w.h[j] < 0.3)) continue; const s = (j: number) => w.bed[j] + w.h[j]; m = Math.max(m, Math.abs(s(i) - L.reduce((a, j) => a + s(j), 0) / 4)); } return m; };

describe('Highwater river surface', () => {
  for (const site of [0, 1, 2, 3, 4]) it(`stays smooth in land ${site}, low or high, whatever the frame rate`, () => {
    const T = new Terrain(codeSeed(911, site, 45, false)); let k = 7; const rnd = () => (k = (k * 16807) % 2147483647) / 2147483647;
    for (const [q, frame] of [[7, () => 0.33], [22, () => 0.06 + 0.25 * rnd()], [32, () => (rnd() < 0.2 ? 0.33 : 0.09)]] as const) {
      const w = new Water(N, T.bed); w.inCells = T.inflowCells(); w.infiltrate = false; for (let i = 0; i < N * N; i++) w.rough[i] = T.kind[i] === KIND.BED ? 0.062 : 0.12; w.inflow = q;
      for (let t = 0, c = 0; t < 170; t += c) w.advance(c = frame(), 24); let m = 0; for (let r = 0; r < 12; r++) { w.advance(frame(), 24); m = Math.max(m, saw(w)); } expect(m).toBeLessThan(0.2);
      const held = w.h.reduce((a: number, h: number) => a + h, 0); expect(Math.abs(held - (w.volIn - w.volOut - w.volSoil)) / held).toBeLessThan(1e-3);
    }
  }, 30000);
});
