import { beforeAll, describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { Game } from '../public/highwater/js/village.js';
// @ts-expect-error untyped module
import { KIND } from '../public/highwater/js/terrain.js';

const N = 128; let M: any;
beforeAll(async () => { (globalThis as any).window ??= {}; // @ts-expect-error untyped module
  M = await import('../public/highwater/js/marks.js'); });
const game = () => { const g = new Game(5); g.weather.systems.length = 0; g.weather.head = 60; g.update(0.05); for (const k in g.res) g.res[k] = 300; g.earth = 40; return g; };
/** A run of open grass three squares long. */
const run = (g: any, skip = 0) => { const ok = (i: number) => !g.occ[i] && !g.treeAt.has(i) && !g.road[i] && g.terrain.kind[i] === KIND.GRASS && g.water.h[i] < 0.02 && !g.works.some((w: any) => w.i === i); for (let i = N * 20; i < N * (N - 20); i++) if (i % N > 10 && i % N < N - 14 && ok(i) && ok(i + 1) && ok(i + 2) && skip-- <= 0) return i; return -1; };
const draw = (g: any, i: number, mode: string) => [0, 1, 2].map(k => g.earthwork((i + k) % N, (i / N) | 0, mode));

describe('Highwater ground marks', () => {
  it('show planned work at once, in ordinary play too, with one outline round a run', () => {
    const g = game(), i = run(g); expect(M.marks(g, false)).toHaveLength(0); expect(draw(g, i, 'path')).toEqual(['ok', 'ok', 'ok']);
    const L = M.marks(g, false); expect(L.map((m: any) => m[0])).toEqual([i, i + 1, i + 2]); expect(L.every((m: any) => m[2] === 1)).toBe(true); expect(L.map((m: any) => m[3])).toEqual([[1, 0, 1, 1], [0, 0, 1, 1], [0, 1, 1, 1]]);
    expect(M.tally(g, 'path')).toEqual({ done: 0, todo: 3 });
  });
  it('show every kind of finished work when asked, but not worn trails or the river bed', () => {
    const g = game(), at: Record<string, number> = {}; for (const k of ['path', 'pave', 'ditch', 'levee']) { at[k] = run(g, 5); expect(draw(g, at[k], k)).toEqual(['ok', 'ok', 'ok']); }
    while (g.works.length) g.finishWork(g.works.shift());
    for (const k in at) { expect(M.laidAt(g, at[k])).toBe(k); expect(M.tally(g, k)).toEqual({ done: 3, todo: 0 }); }
    expect(M.marks(g, false)).toHaveLength(0); expect(M.marks(g, true)).toHaveLength(12);
    const q = run(g); g.road[q] = 3; expect(M.laidAt(g, q)).toBe(null); expect(M.marks(g, true)).toHaveLength(12);
  });
  it('call off work not started, and give back what it would have used', () => {
    const g = game(), a = run(g); g.earth = 40; const stone = g.res.stone; draw(g, a, 'levee'); expect(g.earth).toBe(34); const b = run(g, 5); draw(g, b, 'pave'); expect(g.res.stone).toBe(stone - 3);
    expect(draw(g, a, 'clear')).toEqual(['dropped', 'dropped', 'dropped']); expect(draw(g, b, 'clear')).toEqual(['dropped', 'dropped', 'dropped']);
    expect(g.works).toHaveLength(0); expect(g.earth).toBe(40); expect(g.res.stone).toBe(stone); expect(M.marks(g, true)).toHaveLength(0);
  });
  it('let a path cross bare ground without gaps', () => {
    const g = game(); let i = -1; for (let k = 0; k < N * N && i < 0; k++) if (k % N > 2 && k % N < N - 3 && k > N * 3 && k < N * (N - 3) && g.terrain.kind[k] === KIND.DIRT && !g.occ[k] && !g.road[k] && g.water.h[k] < 0.02) i = k;
    expect(i).toBeGreaterThan(0); expect(g.earthwork(i % N, (i / N) | 0, 'path')).toBe('ok');
  });
});
