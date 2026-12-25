import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS game modules
import { Game } from '../public/highwater/js/village.js';
// @ts-expect-error plain JS game modules
import { canopy, keepBest, leaveStump, plots, pour, scorch, snap, source, tendTrees, thinned, wanting } from '../public/highwater/js/forest.js';
// @ts-expect-error plain JS game modules
import { hash2 } from '../public/highwater/js/util.js';
// @ts-expect-error plain JS game modules
import { idx } from '../public/highwater/js/terrain.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
const game = (t = 9) => { const g = new Game(5); g.t = t; g.raidT = 999; g.weather.systems.length = 0; g.weather.head = 400; return g; };
const sky = (g: any, o: any) => { g.weather.now = { ...g.weather.now, temp: 20, rain: 0, hail: 0, ...o }; };
const drought = (g: any, days: number) => { sky(g, { temp: 33 }); g.weather.parch = 1.4; Object.defineProperty(g.weather, 'dryness', { value: 1.25, configurable: true }); for (let t = 0; t < days; t += 0.05) { g.water.soil.fill(0.05); tendTrees(g, 0.05); } };
const some = (g: any, f = (t: any) => t.size > 0.7 && Math.abs(hash2(t.x, t.z, 83) - 0.5) < 0.1) => g.trees.find((t: any) => t.alive && !t.dead && f(t) && g.terrain.lip[idx(t.x, t.z)] > 3);

describe('Highwater forests', () => {
  it('gales and ice snap branches, which costs shade, and the crown grows back', () => {
    const g = game(); sky(g, {}); g.weather.gust = 95; for (let k = 0; k < 20; k++) snap(g, 0.03);
    const hurt = g.trees.filter((t: any) => t.crown < 0.9); expect(hurt.length).toBeGreaterThan(50); const t = hurt[0], was = canopy(t); expect(was).toBeLessThan(t.size); expect(thinned(t)).toBeGreaterThan(0.05);
    g.water.soil.fill(0.6); for (let k = 0; k < 400; k++) tendTrees(g, 0.05); expect(t.crown).toBe(1); expect(canopy(t)).toBeGreaterThan(was);
    const calm = game(); sky(calm, {}); calm.weather.gust = 40; snap(calm, 0.5); expect(calm.trees.every((q: any) => (q.crown ?? 1) === 1)).toBe(true);
  });
  it('a scorched tree mends, a badly burnt one dies, and some sprout again in spring', () => {
    const g = game(); sky(g, {}); g.water.soil.fill(0.6); const L = g.trees.filter((t: any) => t.size > 0.7 && t.type === 0), [a, b] = L; scorch(g, a, 0.6); scorch(g, b, 0.08); expect(a.char).toBeGreaterThan(0.3);
    for (let k = 0; k < 200; k++) tendTrees(g, 0.05); expect(a.dead || '').toBe(''); expect(a.char).toBe(0); expect(b.dead).toBe('fire'); expect(canopy(b)).toBe(0);
    for (const t of L.slice(2, 62)) scorch(g, t, 0); g.t = 26; for (let k = 0; k < 100; k++) tendTrees(g, 0.05); const back = L.slice(2, 62).filter((t: any) => t.alive && !t.dead).length; expect(back).toBeGreaterThan(15); expect(back).toBeLessThan(50);
  });
  it('drought browns the woods, rain in time saves them, and a long one kills', () => {
    const g = game(), t = some(g); drought(g, 2.5); expect(t.dry).toBeGreaterThan(0.4); expect(t.dead || '').toBe('');
    Object.defineProperty(g.weather, 'dryness', { value: 0, configurable: true }); g.water.soil.fill(0.9); for (let k = 0; k < 60; k++) tendTrees(g, 0.05); expect(t.dry).toBe(0);
    const bad = game(); drought(bad, 8); expect(bad.trees.filter((q: any) => q.dead === 'drought').length).toBeGreaterThan(100);
  });
  it('a bucket of water revives a tree and those beside it, and beats down a fire', () => {
    const g = game(), t = some(g); drought(g, 3); const was = t.dry; pour(g, t); expect(t.dry).toBeLessThan(was - 0.3); expect(g.water.soil[idx(t.x, t.z)]).toBeGreaterThan(0.4);
    const f: any = { t, x: t.x + 0.5, z: t.z + 0.5, heat: 0.5, life: 0.7 }; g.fires.push(f); pour(g, t); g.updateFires(0.001); expect(g.fires.length).toBe(0); expect(t.char).toBeGreaterThan(0.2); expect(t.alive && !t.dead).toBe(true);
  });
  it('standing floodwater kills trees after days, not hours', () => {
    const g = game(), t = some(g), i = idx(t.x, t.z); sky(g, {}); const wet = (d: number) => { for (let k = 0; k < d; k += 0.05) { g.water.h[i] = 0.5; tendTrees(g, 0.05); } }; wet(1); expect(t.hp).toBe(1); wet(7); expect(t.dead).toBe('flood');
  });
  it('cut broadleaves sprout from the stump, pines do not', () => {
    const g = game(3); sky(g, {}); g.water.soil.fill(0.6); g.stumps = []; const spots: number[] = []; for (const t of g.trees.slice(0, 80)) { const i = idx(t.x, t.z); t.alive = false; g.treeAt.delete(i); g.stumps.push({ i, type: spots.length % 2, t: g.t - 2 }); spots.push(i); }
    for (let k = 0; k < 160; k++) { g.t += 0.05; tendTrees(g, 0.05); } const up = (k: number) => spots.filter((i, n) => n % 2 === k && g.treeAt.get(i)?.alive).length; expect(up(0)).toBeGreaterThan(6); expect(up(1)).toBe(0);
  });
  it('free hands fetch water and carry it to the saved trees', () => {
    const run = (save: boolean) => { const g = game(8.3); g.res.food = 400; g.siesta = false; if (save) expect(keepBest(g, 15)).toBe(15); const h = g.center(g.hearth), L = save ? g.grove : [...g.trees].sort((a: any, b: any) => Math.hypot(a.x - h.x, a.z - h.z) - Math.hypot(b.x - h.x, b.z - h.z)).slice(0, 15); for (const t of g.trees) t.dry = 0.6;
      Object.defineProperty(g.weather, 'dryness', { value: 1.25, configurable: true }); g.weather.demo = { wind: 6, rain: 0, cloud: 0, temp: 29, hail: 0, bolt: 0, snow: 0, dust: 0, glaze: 0, jam: 0, up: 0, fog: 0 }; for (const p of g.people) { p.job = 0; } while (g.t < 9.6) { g.update(0.1); if (g.t < 9) for (const t of g.trees) g.water.soil[idx(t.x, t.z)] = Math.min(g.water.soil[idx(t.x, t.z)], 0.4); } return { dry: L.reduce((s: number, t: any) => s + (t.dead ? 1.2 : t.dry), 0) / L.length, poured: g.stats.poured || 0 }; };
    const a = run(true), b = run(false); expect(a.poured).toBeGreaterThan(8); expect(b.poured).toBe(0); expect(a.dry).toBeLessThan(b.dry - 0.2);
  }, 40000);
  it('water comes from the closest place that has some, and woodcutters leave saved trees alone', () => {
    const g = game(), h = g.center(g.hearth), s = source(g, h.x, h.z); expect(s).toBeTruthy(); expect([1, -1, 128, -128].some(d => g.water.h[idx(s.x | 0, s.z | 0) + d] > 0.1)).toBe(true);
    g.buildings.push({ id: 900, kind: 'cistern', prog: 1, water: 0.5, x: (h.x | 0) + 1, z: h.z | 0, w: 2, d: 2 }); g._src = null; expect(source(g, h.x, h.z).b.id).toBe(900);
    const b = { x: h.x, z: h.z }, t = g.nearestTree(b); t.keep = true; expect(g.nearestTree(b)).not.toBe(t); t.dry = 0.8; g._need = null; expect(wanting(g).L).toContain(t);
  });
  it('what trees went through survives a save', () => {
    const g = game(), [a, b, c] = g.trees; a.keep = true; a.dry = 0.4; a.crown = 0.6; scorch(g, b, 0.5); scorch(g, c, 0); g.stumps = [{ i: 77, type: 0, t: 8 }]; const d = JSON.parse(JSON.stringify(g.save())), n = Game.load(d), at = (t: any) => n.treeAt.get(idx(t.x, t.z));
    expect(at(a)).toMatchObject({ keep: true, dry: 0.4, crown: 0.6 }); expect(at(b).char).toBeCloseTo(0.5); expect(at(c).dead).toBe('fire'); expect(n.stumps).toEqual([{ i: 77, type: 0, t: 8 }]);
    delete d.hurt; delete d.stumps; expect(Game.load(d).trees.length).toBe(n.trees.length);
  });
  it('woodcutters plant the same kind where they cut, unless told not to', () => {
    const run = (on: boolean) => {
      const g = game(9.3); sky(g, { temp: 18 }); const h = g.terrain.home; let spot: number[] = [], bd = 1e9;
      for (let z = -30; z < 30; z++) for (let x = -30; x < 30; x++) { const d = Math.abs(Math.hypot(x, z) - 16); if (d < bd && g.canPlace('lumber', h.x + x, h.z + z).ok) { bd = d; spot = [h.x + x, h.z + z]; } }
      g.res.wood = 100; g.res.food = 200; const b = g.place('lumber', spot[0], spot[1]); b.prog = b.hp = 1; b.replant = on; g.assignJobs(); const was = new Set(g.trees);
      for (let k = 0; k < 900; k++) { g.res.food = 200; g.update(0.2); } const made = g.trees.filter((t: any) => !was.has(t) && t.alive);
      return { g, b, made, cut: [...was].filter((t: any) => t.cut).length };
    };
    const a = run(true), c = run(false); expect(a.cut).toBeGreaterThan(4); expect(a.g.stats.planted).toBeGreaterThan(a.cut * 0.5); expect(c.cut).toBeGreaterThan(4); expect(c.g.stats.planted || 0).toBe(0);
    expect(a.cut).toBeGreaterThan(c.cut * 0.6);
  });
  it('stumps are replanted at a tap, but not close to homes or roads', () => {
    const g = game(); const L = g.trees.filter((t: any) => t.alive && Math.hypot(t.x - g.hearth.x, t.z - g.hearth.z) > 14 && g.terrain.lip[idx(t.x, t.z)] > 3).slice(0, 6);
    for (const t of L) { t.alive = false; g.treeAt.delete(idx(t.x, t.z)); leaveStump(g, t); } const all = plots(g, 0, 0).length; expect(all).toBeGreaterThan(2);
    g.road[idx(L[0].x + 1, L[0].z)] = 1; const n = plots(g, 0, 0).length; expect(n).toBeLessThan(all); expect(g.replant()).toBe(n); expect(g.replant()).toBe(0);
    const w = g.works[0]; w.type = 1; g.finishWork(g.works.shift()); const t = g.treeAt.get(w.i); expect(t.type).toBe(1); expect(t.size).toBeCloseTo(0.2);
  });
});
