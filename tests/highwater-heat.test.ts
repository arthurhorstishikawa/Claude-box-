import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS game modules
import { Game } from '../public/highwater/js/village.js';
// @ts-expect-error plain JS game modules
import { feltAt, feltBy, noonRest, shadeAt, swelter, toil, watered } from '../public/highwater/js/heat.js';
// @ts-expect-error plain JS game modules
import { tend } from '../public/highwater/js/land.js';
// @ts-expect-error plain JS game modules
import { codeSeed, makeTree, N, idx } from '../public/highwater/js/terrain.js';
// @ts-expect-error plain JS game modules
import { Weather } from '../public/highwater/js/weather.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
const hot = (g: any, temp: number) => { g.weather.now = { ...g.weather.now, temp, rain: 0 }; };
const plant = (g: any, x: number, z: number) => { const t = makeTree(x, z, 0, 1); g.trees.push(t); g.treeAt.set(idx(x, z), t); };

describe('Highwater heat', () => {
  it('work slows as it gets hotter, less under trees, more by a furnace, and not at all down a mine', () => {
    expect(toil(24)).toBe(1); expect(toil(38)).toBeLessThan(0.75); expect(toil(45)).toBeGreaterThan(0.35);
    const g = new Game(5), b = { kind: 'field', x: 30, z: 30, w: 4, d: 4 }; for (const [x, z] of [...g.treeAt.keys()].map((i: number) => [i % N, (i / N) | 0])) if (Math.hypot(x - 32, z - 32) < 9) g.treeAt.delete(idx(x, z));
    expect(feltAt(g, b, 38)).toBe(38); expect(feltAt(g, { ...b, kind: 'furnace' }, 38)).toBeGreaterThan(40); expect(feltAt(g, { ...b, kind: 'mine' }, 38)).toBeLessThan(20);
    for (const [x, z] of [[29, 31], [29, 32], [34, 31], [34, 32], [31, 29], [32, 29], [31, 34], [32, 34]]) plant(g, x, z);
    expect(shadeAt(g, 29.5, 31.5)).toBeGreaterThan(0.6); expect(feltAt(g, b, 38)).toBeLessThan(35);
  });
  it('the old suffer before the strong, a well helps, and a long spell is worse than a short one', () => {
    const run = (days: number, well: boolean) => { const g = new Game(5); hot(g, 41); g.swelt = days; if (well) g.buildings.push({ id: 99, kind: 'well', prog: 1, x: 5, z: 5, w: 1, d: 1 }); const [a, b] = g.people; g.people.length = 2; a.born = g.t - 24 * 7.2; b.born = g.t - 24 * 2.5; for (const p of [a, b]) { p.inside = false; p.x = p.z = 64; p.at = ''; g.treeAt.clear(); } const s = [0, 0]; swelter(g, 0.1, (p: any, n: number) => { s[p === a ? 0 : 1] += n; }); return s; };
    const bare = run(0, false); expect(bare[0]).toBeGreaterThan(bare[1]); expect(bare[1]).toBeGreaterThan(0);
    expect(run(0, true)[0]).toBeLessThan(bare[0] * 0.5); expect(run(5, false)[0]).toBeGreaterThan(bare[0] * 1.8);
  });
  it('people stop at midday in great heat, unless told not to, and are cooler indoors', () => {
    const g = new Game(5); g.t = 8.6; hot(g, 36); expect(noonRest(g)).toBe(true); g.siesta = false; expect(noonRest(g)).toBe(false); g.siesta = true; g.t = 8.3; expect(noonRest(g)).toBe(false); g.t = 8.6; hot(g, 27); expect(noonRest(g)).toBe(false);
    const p = g.people[0]; p.inside = false; p.at = 'work'; const out = feltBy(g, p, 38); p.inside = true; expect(feltBy(g, p, 38)).toBeLessThan(out - 3);
  });
  it('in a hot noon the village really does lie down in the shade, then goes back to work', () => {
    const g = new Game(5); g.t = 8.4; g.raidT = 99; g.weather.systems.length = 0; g.weather.head = 60; g.res.food = 200; g.weather.demo = { wind: 6, rain: 0, cloud: 0, temp: 37, hail: 0, bolt: 0, snow: 0, dust: 0, glaze: 0, jam: 0, up: 0, fog: 0 };
    const idle = () => g.people.filter((p: any) => p.at === 'rest' || p.inside).length; while (g.t < 8.65) g.update(0.1); expect(idle()).toBeGreaterThan(g.pop * 0.7); g.weather.demo.temp = 28; while (g.t < 8.8) g.update(0.1); expect(g.people.some((p: any) => p.at === 'rest')).toBe(false);
  });
  it('animals with no water die of thirst in a heatwave, and with it they do not', () => {
    const day = { temp: 38, rain: 0, wet: 0.2, snow: 0, hands: 1, bell: false, gust: 8, hail: 0, flood: 0, season: 1, year: 0 }, run = (e: any) => { const b: any = { herd: 12, hay: 5 }; let lost = 0; for (let t = 0; t < 4; t += 0.02) lost += tend(b, { ...day, ...e }, 0.02, (n: number) => n).lost; return lost; };
    expect(run({ water: 0 })).toBeGreaterThan(2); expect(run({ water: 1 })).toBe(0); expect(run({ water: 0, temp: 18 })).toBe(0);
    const g = new Game(5); expect(watered(g, { x: 5, z: 5, w: 5, d: 4 }, true)).toBeLessThan(0.1);
  });
  it('once in a few years the heat sits for days on end, always in summer', () => {
    let n = 0; for (let s = 1; s <= 6; s++) { const W = new Weather(codeSeed(s * 911, 0, 40, false)), ids = new Set(); for (let t = 1; t < 24 * 10; t += 0.08) { W.update(t, 0.08, t * 80); const q = W.heatSpell(t); if (q && !ids.has(q.id)) { ids.add(q.id); n++; expect(W.season(q.t0 + 0.6)).toBe(1); expect(q.dur).toBeGreaterThan(3); } } }
    expect(n / 60).toBeGreaterThan(0.07); expect(n / 60).toBeLessThan(0.34);
  }, 30000);
});
