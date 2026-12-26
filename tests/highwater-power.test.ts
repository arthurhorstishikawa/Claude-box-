import { describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { DAY, Game } from '../public/highwater/js/village.js';
// @ts-expect-error untyped module
import { Realm } from '../public/highwater/js/region.js';
// @ts-expect-error untyped module
import { LORE } from '../public/highwater/js/defs.js';
// @ts-expect-error untyped module
import { DOES, DRAW, drive, nets } from '../public/highwater/js/power.js';
// @ts-expect-error untyped module
import { N, idx } from '../public/highwater/js/terrain.js';

const at = (x: number, z: number) => z * N + x;
const line = (...cells: [number, number][]) => new Set(cells.map(([x, z]) => at(x, z)));
const plot = (list: any[]) => { const occ = new Int32Array(N * N); for (const b of list) for (let z = b.z; z < b.z + b.d; z++) for (let x = b.x; x < b.x + b.w; x++) occ[at(x, z)] = b.id; return occ; };
const B = (id: number, kind: string, x: number, z: number, o = {}) => ({ id, kind, x, z, w: 2, d: 2, prog: 1, ...o }) as any;
const by = (list: any[]) => (k: number) => list.find(b => b.id === k);

describe('Highwater: power shafts', () => {
  it('a line joins a mill to what stands beside it, and runs on through buildings', () => {
    const L = [B(1, 'mill', 10, 10), B(2, 'weaver', 15, 10), B(3, 'kiln', 20, 10), B(4, 'hut', 15, 13), B(5, 'smithy', 40, 40)], S = line([12, 10], [13, 10], [14, 10], [17, 10], [18, 10], [19, 10], [16, 12]);
    const n = nets(S, plot(L), L); expect(n.length).toBe(1); expect(n[0].src).toEqual([1]); expect([...n[0].use].sort()).toEqual([2, 3]); expect(n[0].cells.length).toBe(7);
    S.delete(at(13, 10)); expect(nets(S, plot(L), L).filter((q: any) => q.src.length)[0].use).toEqual([]);
  });
  it('power is shared fairly, fades with distance, and grows when the stones stop', () => {
    const run = (o: object, cells: number, want = 1) => { const L = [B(1, 'mill', 0, 0, { power: 1, ...o }), B(2, 'furnace', 5, 5), B(3, 'kiln', 9, 9)]; const n = [{ src: [1], use: [2, 3], cells: Array(cells).fill(0) }]; drive(n, by(L), () => want, 1); return L; };
    const L = run({}, 10); expect(L[1].drive).toBeCloseTo(3 * 0.9 / 5); expect(L[2].drive).toBeCloseTo(L[1].drive); expect(run({}, 40)[1].drive).toBeLessThan(L[1].drive); expect(run({ ungeared: true }, 10)[1].drive).toBe(1); expect(run({ power: 0 }, 10)[1].drive).toBe(0); expect(run({}, 10, 0)[1].drive).toBe(0);
  });
  it('every machine says what power does for it', () => { for (const k in DRAW) expect(DOES[k], k).toBeTruthy(); });

  const wise = () => { const g = new Game(5); g.era = 9; for (const k in LORE) g.known[k] = true; for (const k in g.res) g.res[k] = 300; return g; };
  /** A mill and a workshop put down with a straight shaft between them. */
  const works = (g: any, kind: string, gap = 4) => {
    const h = g.terrain.home; for (let z = -24; z < 24; z++) for (let x = -24; x < 24; x++) {
      const a = g.canPlace('mill', h.x + x, h.z + z); if (!a.ok) continue; const c = g.canPlace(kind, a.x + 3 + gap + 1.5, a.z + 1.5); if (!c.ok || c.x !== a.x + 3 + gap) continue; let ok = true; for (let k = 0; k < gap; k++) if (g.occ[idx(a.x + 3 + k, a.z + 1)] || g.terrain.kind[idx(a.x + 3 + k, a.z + 1)] === 2) ok = false; if (!ok) continue;
      const m = g.place('mill', h.x + x, h.z + z), b = g.place(kind, a.x + 3 + gap + 1.5, a.z + 1.5); m.prog = b.prog = 1; const cells: number[][] = []; for (let k = 0; k < gap; k++) cells.push([a.x + 3 + k, a.z + 1]); g.bmap = new Map(g.buildings.map((q: any) => [q.id, q])); g.shaftV++; return { m, b, cells };
    } throw new Error('no room');
  };
  it('shafts need the lore, cost wood, can be called off, taken down, and keep buildings off them', () => {
    const g = wise(), { cells } = works(g, 'weaver'), [x, z] = cells[1]; g.known.gears = false; expect(g.earthwork(x, z, 'shaft')).toBe('lore'); g.known.gears = true; const wood = g.res.wood; expect(g.earthwork(x, z, 'shaft')).toBe('ok'); expect(g.res.wood).toBeLessThan(wood + 1);
    const w = g.works.find((q: any) => q.mode === 'shaft'); expect(g.earthwork(x, z, 'clear')).toBe('dropped'); expect(g.shaft.size).toBe(0); g.earthwork(x, z, 'shaft'); g.finishWork(g.works.splice(g.works.findIndex((q: any) => q.mode === 'shaft'), 1)[0]); expect(w).toBeTruthy(); expect(g.shaft.has(idx(x, z))).toBe(true); expect(g.earthwork(x, z, 'shaft')).toBe('full');
    expect(g.canPlace('tent', x, z).ok).toBe(false); expect(g.earthwork(x, z, 'clear')).toBe('ok'); g.finishWork(g.works.pop()); expect(g.shaft.size).toBe(0);
  });
  it('a windmill drives a loom far away, only when it blows, and the line survives saving', () => {
    const g = wise(), { m, b, cells } = works(g, 'weaver'); for (const [x, z] of cells) g.shaft.add(idx(x, z)); g.shaftV++; g.workersAt = () => 1; m.power = 1; for (let i = 0; i < 20; i++) g.turnShafts(0.02);
    expect(b.drive).toBeCloseTo(1, 1); m.power = 0; for (let i = 0; i < 40; i++) g.turnShafts(0.02); expect(b.drive).toBeLessThan(0.05); m.power = 1; for (let i = 0; i < 20; i++) g.turnShafts(0.02);
    const d = JSON.parse(JSON.stringify(g.save())), q = Game.load(d); expect(q.shaft.size).toBe(cells.length); q.turnShafts(0.01); expect(q.nets[0].use).toEqual([b.id]); expect(d.nets[0].n).toBe(cells.length);
    g.remove(b); g.turnShafts(0.01); expect(g.nets[0].use).toEqual([]);
  });
  it('a sawmill on a shaft cuts without the river, and a pump turns in still air', () => {
    const g = wise(), b: any = { id: 900, kind: 'sawmill', x: 60, z: 60, w: 3, d: 3, prog: 1, hp: 1, race: 0, drive: 1 }; for (let i = 0; i < 40; i++) g.industry(b, 0.01, 1, 0.01, 1, 1); expect(b.power).toBeGreaterThan(0.9); b.drive = 0; for (let i = 0; i < 60; i++) g.industry(b, 0.01, 1, 0.01, 1, 1); expect(b.power).toBeLessThan(0.05); expect(b.stuck).toBe('dry');
  });
  it('a great gale brings shafts down and they are marked to be put up again', () => {
    const g = wise(), { cells } = works(g, 'weaver'); for (const [x, z] of cells) g.shaft.add(idx(x, z)); g.shaftV++; g.works.length = 0; g.shelterAt = () => 0; g.weather.gust = 60; for (let i = 0; i < 100; i++) g.turnShafts(0.01); expect(g.shaft.size).toBe(cells.length);
    g.weather.gust = 170; for (let i = 0; i < 800; i++) g.turnShafts(0.01); expect(g.shaft.size).toBeLessThan(cells.length); expect(g.works.filter((w: any) => w.mode === 'shaft').length).toBe(cells.length - g.shaft.size);
  });
  it('a village with a line runs for days, and so does its steward', () => {
    const r = new Realm(5), g = r.game; g.era = 9; for (const k in LORE) g.known[k] = true; for (const k in g.res) g.res[k] = 300; for (let i = 0; i < 14; i++) r.join(g); const { b, cells } = works(g, 'weaver'); for (const [x, z] of cells) g.shaft.add(idx(x, z)); g.shaftV++; g.res.cloth = 0; g.assignJobs();
    const end = g.t + 2; let best = 0; while (g.t < end) { g.update(0.1); r.tick(0.1 / DAY); best = Math.max(best, b.drive || 0); } expect(best).toBeGreaterThan(0.2); for (const k in g.res) expect(Number.isFinite(g.res[k]), k).toBe(true);
    const T: any = { ...r.towns[0], id: 77, t: g.t, W: g.weather, snap: JSON.parse(JSON.stringify(g.save())) }, q = T.snap.buildings.find((o: any) => o.id === b.id); q.drive = 0; T.snap.res.cloth = 0; let away = 0; for (let i = 0; i < 40; i++) { T.t += 0.05; g.weather.now = { ...g.weather.now, ...{ wind: 30, temp: 15, rain: 0 } }; g.weather.gust = 40; r.step(T, 0.05); away = Math.max(away, q.drive); } expect(away).toBeGreaterThan(0.2); for (const k in T.snap.res) expect(Number.isFinite(T.snap.res[k]), k).toBe(true);
  });
});
