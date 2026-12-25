import { describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { DAY, Game } from '../public/highwater/js/village.js';
// @ts-expect-error untyped module
import { KIND } from '../public/highwater/js/terrain.js';

const CALM = { wind: 12, rain: 0, cloud: 0.2, temp: 18, hail: 0, bolt: 0, snow: 0, dust: 0, glaze: 0, jam: 0, up: 0, fog: 0 }, N = 128;
const game = (demo = {}) => { const g = new Game(5); g.t = 9.4; g.weather.systems.length = 0; g.weather.head = 60; g.weather.demo = { ...CALM, ...demo }; g.update(0.05); for (const k in g.res) g.res[k] = 300; return g; };
const put = (g: any, kind: string, far = 0) => {
  const h = g.terrain.home; let best: number[] = [], bd = 1e9;
  for (let z = -26; z < 30; z++) for (let x = -26; x < 32; x++) { const d = Math.hypot(x, z); if (d >= far && d < bd && g.canPlace(kind, h.x + x, h.z + z).ok) { bd = d; best = [h.x + x, h.z + z]; } }
  const b = g.place(kind, best[0], best[1]); b.prog = b.hp = 1; g.bmap = new Map(g.buildings.map((q: any) => [q.id, q])); return b;
};
const street = (g: any, b: any, k: number) => { const a = g.center(b), c = g.center(g.hearth); for (const i of g.findPath(a.x, a.z, c.x, c.z, g.hearth.id)) if (!g.occ[i] && g.terrain.kind[i] !== KIND.BED) g.road[i] = k; g.countRoads(); g.refreshGround(); };

describe('Highwater roads', () => {
  it('are dug by free hands: a path is free, paving takes stone and gives it back', () => {
    const g = game(), h = g.terrain.home; let at = -1; for (let i = 0; i < N * N && at < 0; i++) { const x = i % N, z = (i / N) | 0; if (Math.hypot(x - h.x, z - h.z) < 9 && !g.occ[i] && !g.treeAt.has(i) && g.terrain.kind[i] === KIND.GRASS && g.water.h[i] < 0.05) at = i; }
    const x = at % N, z = (at / N) | 0, stone = g.res.stone, go = () => { for (let i = 0; i < 1200 && g.works.length; i++) g.update(0.1); expect(g.works).toHaveLength(0); };
    g.earthwork(x, z, 'path'); go(); expect(g.road[at]).toBe(1); expect(g.res.stone).toBeGreaterThanOrEqual(stone); expect(g.earthwork(x, z, 'path')).toBe('full');
    const before = g.res.stone; g.earthwork(x, z, 'pave'); expect(g.res.stone).toBe(before - 1); go(); expect(g.road[at]).toBe(2); expect(g.water.rough[at]).toBeLessThan(0.1);
    g.earthwork(x, z, 'clear'); go(); expect(g.road[at]).toBe(0); expect(g.laid).toBe(0);
  });

  it('carry people faster, and rain spoils a path but not a paved road', () => {
    const g = game(), i = 60 * N + 60; g.terrain.kind[i] = KIND.GRASS; g.road[i] = 0; expect(g.pace(i)).toBeCloseTo(0.8); g.road[i] = 1; expect(g.pace(i)).toBeCloseTo(1.3); g.road[i] = 2; expect(g.pace(i)).toBe(1.8);
    g.weather.demo.rain = 0.9; for (let k = 0; k < 200; k++) g.update(0.1); expect(g.mud).toBeGreaterThan(0.5); g.road[i] = 0; const grass = g.pace(i); expect(grass).toBeLessThan(0.75); g.road[i] = 1; expect(g.pace(i)).toBeLessThan(1.1); expect(g.pace(i)).toBeGreaterThan(grass); g.road[i] = 2; expect(g.pace(i)).toBe(1.8);
  });

  it('shorten the carry to the store, and never cost a village without them', () => {
    const g = game(), b = put(g, 'weaver', 16); expect(g.haul(b)).toBe(1); street(g, b, 1); g.real += 1; const path = g.haul(b); street(g, b, 2); b.haul = null; g.real += 1; const road = g.haul(b);
    expect(path).toBeGreaterThan(1.03); expect(road).toBeGreaterThan(path); expect(road).toBeLessThan(1.6); b.want = 2; g.res.cloth = 10; g.assignJobs(); expect(g.commute(b).paces).toBeGreaterThan(5);
  });

  it('wash out under fast deep water, paths long before paving', () => {
    const g = game(); for (let k = 0; k < 60; k++) { g.road[70 * N + 20 + k] = 1; g.road[75 * N + 20 + k] = 2; } g.countRoads(); g.water.h.fill(0.6); g.water.speed = () => 1.2; for (let k = 0; k < 20; k++) g.wearRoads(0.1);
    let p = 0, r = 0; for (let k = 0; k < 60; k++) { p += g.road[70 * N + 20 + k] ? 1 : 0; r += g.road[75 * N + 20 + k] ? 1 : 0; } expect(p).toBeLessThan(10); expect(r).toBe(60);
  });

  it('are worn into the grass where the same feet pass, and grow back when they stop', () => {
    const g = game(), i = 60 * N + 60; g.terrain.kind[i] = KIND.GRASS; g.water.levee[i] = 0; g.terrain.bed[i] = g.terrain.base[i]; g.occ[i] = 0; g.road[i] = 0; g.tread[i] = 4; g.wearRoads(0.05); expect(g.road[i]).toBe(0);
    g.tread[i] = 14; g.wearRoads(0.05); expect(g.road[i]).toBe(3); expect(g.pace(i)).toBeGreaterThan(0.95); expect(g.pace(i)).toBeLessThan(1.3); expect(Game.load(JSON.parse(JSON.stringify(g.save()))).road[i]).toBe(3);
    for (let k = 0; k < 200; k++) g.wearRoads(0.05); expect(g.road[i]).toBe(0);
    const v = game(), b = put(v, 'weaver', 16); b.want = 2; v.res.cloth = 10; v.assignJobs(); for (let k = 0; k < 65 * DAY; k++) { v.res.food = 100; v.res.cloth = 10; v.update(0.1); } expect(v.roads).toBeGreaterThan(5); expect(v.roads).toBeLessThan(400); expect(v.laid).toBe(0);
  });

  it('and trees both keep out of the river and off its edge', () => {
    for (const seed of [5, 7, 9, 14, 21, 33]) { const g = new Game(seed), T = g.terrain; for (const t of g.trees) { expect(T.lip[t.z * N + t.x]).toBeGreaterThanOrEqual(3); expect(g.water.h[t.z * N + t.x]).toBeLessThan(0.05); } }
    const g = game(); let bed = -1, edge = -1; for (let i = 40 * N; i < 50 * N; i++) { if (g.terrain.lip[i] === 0) bed = i; if (g.terrain.lip[i] === 1) edge = i; }
    expect(g.earthwork(bed % N, (bed / N) | 0, 'path')).toBe('deep'); g.tread[bed] = g.tread[edge] = 99; g.wearRoads(0.05); expect(g.road[bed]).toBe(0); expect(g.road[edge]).toBe(0);
  });

  it('know at once when there is no way through, and never deny one that exists', () => {
    const g = game(), h = g.terrain.home; for (let i = 0; i < 45; i++) for (const k of ['round', 'weaver']) { const x = h.x - 14 + (i * 7) % 29, z = h.z - 14 + (i * 11) % 29; g.res.wood = g.res.stone = g.res.cloth = 300; if (g.canPlace(k, x, z).ok) g.place(k, x, z).prog = 1; }
    g.bmap = new Map(g.buildings.map((q: any) => [q.id, q])); g.real += 5; const linked = g.linked; let found = 0;
    for (let i = 0; i < 160; i++) { const ax = h.x - 18 + (i * 5) % 37, az = h.z - 18 + (i * 13) % 37, bx = h.x - 18 + (i * 17) % 37, bz = h.z - 18 + (i * 3) % 37, may = g.linked(az * N + ax, bz * N + bx); g.linked = () => true; const p = g.findPath(ax + 0.5, az + 0.5, bx + 0.5, bz + 0.5, g.occ[bz * N + bx], 20000); g.linked = linked; if (p) { found++; expect(may).toBe(true); } }
    expect(found).toBeGreaterThan(40);
  });

  it('survive saving, vanish under a new building, and are absent from older saves', () => {
    const g = game(), b = put(g, 'weaver', 14); street(g, b, 2); const n = g.roads, d = JSON.parse(JSON.stringify(g.save())), q = Game.load(d); expect(q.roads).toBe(n); expect(q.road.every((v: number, k: number) => v === g.road[k])).toBe(true);
    delete d.road; delete d.muddy; delete d.tread; delete d.ease; const o = Game.load(d); expect(o.roads).toBe(0); for (let i = 0; i < 10; i++) o.update(0.1);
    const w = put(g, 'round', 3); for (let z = w.z; z < w.z + w.d; z++) for (let x = w.x; x < w.x + w.w; x++) expect(g.road[z * N + x]).toBe(0);
  });
});

describe('Highwater everyday help', () => {
  it('lists what needs a decision, worst first, and falls quiet when all is well', () => {
    const g = game(); g.res.food = 6; g.weather.demo.temp = 3; g.res.wood = 1; g.update(0.05); const n = g.needs(); expect(n[0].bad).toBe(true); expect(n.map((q: any) => q.text).join()).toMatch(/Food for only/); expect(n.map((q: any) => q.text).join()).toMatch(/Firewood/);
  });

  it('ropes every roof at once as far as the stores go', () => {
    const g = game(); g.known.brace = 1; const a = put(g, 'round', 3), b = put(g, 'round', 3); g.res.wood = 8; g.res.stone = 50; for (const q of g.buildings) if (q !== a && q !== b) q.brace = q.brace ?? 0; expect(g.unroped().length).toBeGreaterThanOrEqual(2); expect(g.ropeAll()).toBe(1); g.res.wood = 300; g.ropeAll(); expect(g.unroped()).toHaveLength(0);
  });

  it('gives everything back for a site called off before it was built', () => {
    const g = game(), h = g.terrain.home; g.res.wood = 60; const w = 60; let b: any; for (let x = 4; x < 20 && !b; x++) if (g.canPlace('round', h.x + x, h.z).ok) b = g.place('round', h.x + x, h.z); expect(g.res.wood).toBeLessThan(w); g.remove(b); expect(g.res.wood).toBe(w);
  });

  it('builds the chosen site first', () => {
    const g = game(), spots: any[] = [], h = g.terrain.home; for (let x = -20; x < 24 && spots.length < 3; x += 6) for (const z of [-8, 8]) if (spots.length < 3 && g.canPlace('round', h.x + x, h.z + z).ok) spots.push(g.place('round', h.x + x, h.z + z)); const last = spots[2]; last.first = true;
    for (let i = 0; i < 1500 && last.prog < 1; i++) g.update(0.05); expect(last.prog).toBe(1); expect(spots[0].prog).toBeLessThan(1);
  });
});
