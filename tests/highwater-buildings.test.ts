import { describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { DAY, Game } from '../public/highwater/js/village.js';
// @ts-expect-error untyped module
import { Realm } from '../public/highwater/js/region.js';
// @ts-expect-error untyped module
import { BUILD, LORE, unlearned } from '../public/highwater/js/defs.js';
// @ts-expect-error untyped module
import { bees, cheer, crafts, freeze, orchard, spoil, wheelRun } from '../public/highwater/js/crafts.js';
// @ts-expect-error untyped module
import { KIND, idx } from '../public/highwater/js/terrain.js';

const CALM = { wind: 12, rain: 0, cloud: 0.2, temp: 18, hail: 0, bolt: 0, snow: 0, dust: 0, glaze: 0, jam: 0, up: 0 };
const wise = (seed = 5) => { const g = new Game(seed); g.era = 9; for (const k in LORE) g.known[k] = true; return g; };
const spot = (g: any, kind: string) => {
  const h = g.terrain.home; let best: number[] | null = null, bd = 1e9; for (const k in g.res) g.res[k] = 300;
  for (let z = -28; z < 32; z++) for (let x = -28; x < 38; x++) { const d = Math.hypot(x, z); if (d < bd && g.canPlace(kind, h.x + x, h.z + z).ok) { bd = d; best = [h.x + x, h.z + z]; } }
  return best;
};
const put = (g: any, kind: string) => { const s = spot(g, kind), b = s && g.place(kind, s[0], s[1]); if (!b) throw new Error('no room for ' + kind); b.prog = 1; g.bmap = new Map(g.buildings.map((q: any) => [q.id, q])); return b; };
const under = (g: any, w: object) => { g.weather.now = { ...g.weather.now, ...CALM, ...w }; g.weather.gust = (w as any).gust ?? 15; g.weather.cells = []; };
const step = (g: any, b: any, days: number, n = 1) => { for (let i = 0; i < days * 100; i++) crafts(g, b, 0.01, n, n * 0.01, 1, []); };

describe('Highwater: buildings that rest on what the tribe knows', () => {
  it('nobody builds on stilts before learning how, and then they can', () => {
    const g = new Game(5), h = g.terrain.home; for (const k in g.res) g.res[k] = 300;
    expect(unlearned(g.known, 'pile')).toBe('stilts'); expect(spot(g, 'pile')).toBe(null); expect(g.canPlace('pile', h.x + 6, h.z + 6).why).toContain('Houses on stilts');
    expect(g.place('pile', h.x + 6, h.z + 6)).toBeFalsy(); g.lore = 99; g.learn('stilts'); expect(put(g, 'pile').kind).toBe('pile');
  });
  it('every lore a building asks for can be learned, and says so in its own words', () => {
    for (const k in BUILD) if (BUILD[k].lore) { expect(LORE[BUILD[k].lore], k).toBeTruthy(); expect(LORE[BUILD[k].lore].desc).toMatch(/build/i); }
    for (const k of ['pile', 'raft', 'icehouse', 'windpump']) expect(BUILD[k].lore, k).toBeTruthy();
  });
});

describe('Highwater: what the new buildings do', () => {
  const year = (w: (day: number) => object) => { const b: any = { age: 1, health: 1, grow: 0 }; let got = 0; for (let i = 0; i < 2400 && !got; i++) got = orchard(b, 0.01, 1, { temp: 18, gust: 15, hail: 0, soil: 0.4, bees: 1, ...w(b.grow) }); return got; };
  it('an orchard bears once grown, and frost in blossom or a gale in fruit takes the crop', () => {
    const young: any = {}; for (let i = 0; i < 300; i++) orchard(young, 0.01, 1, { temp: 18, gust: 0, hail: 0, soil: 0.4, bees: 1 }); expect(young.age).toBeLessThan(1); expect(young.grow).toBe(0);
    const good = year(() => ({})); expect(good).toBeGreaterThan(120);
    let cold = 0, blow = 0; expect(year(g => ({ temp: g > 0.1 && g < 0.34 && cold++ < 50 ? -5 : 18 }))).toBeLessThan(good * 0.6); expect(year(g => ({ gust: g > 0.8 && blow++ < 60 ? 95 : 15 }))).toBeLessThan(good * 0.7);
  });
  it('hives help what grows near them and nothing far away', () => {
    const list = [{ kind: 'hive', prog: 1, x: 10, z: 10 }]; expect(bees(list, { x: 14, z: 12 })).toBeCloseTo(1.2); expect(bees(list, { x: 40, z: 12 })).toBe(1);
    const g = wise(), b = put(g, 'hive'); g.t = 1.5; g.res.food = 10; under(g, { temp: 22, wind: 4, cloud: 0 }); step(g, b, 1); const honey = g.res.food - 10; expect(honey).toBeGreaterThan(2); expect(honey).toBeLessThan(6);
    under(g, { temp: 22, rain: 0.6 }); step(g, b, 0.5); expect(g.res.food - 10 - honey).toBeLessThan(0.05);
  });
  it('a water mill turns in a middling river only', () => {
    expect(wheelRun(12, 15, false)).toBeGreaterThan(0.9); expect(wheelRun(3, 15, false)).toBe(0); expect(wheelRun(60, 15, false)).toBe(0); expect(wheelRun(12, -12, false)).toBe(0); expect(wheelRun(12, 15, true)).toBe(0);
    const g = wise(), b = put(g, 'watermill'); g.weather.discharge = 14; under(g, {}); step(g, b, 0.5); expect(b.power).toBeGreaterThan(0.8); step(g, b, 0.5, 0); expect(b.power).toBeLessThan(0.05);
  });
  it('a mill is turned to face the river, and its wheel hangs down into the stream', () => {
    for (const seed of [5, 9, 21, 33, 47]) {
      const g = wise(seed); for (let i = 0; i < 200; i++) g.update(0.1); const s = spot(g, 'watermill')!, f = g.canPlace('watermill', s[0], s[1]), b = g.place('watermill', s[0], s[1], g.riverSide(f, 0)), [dx, dz] = [[1, 0], [0, -1], [-1, 0], [0, 1]][b.rot];
      const i = idx(b.x + 1 + dx * b.race, b.z + 1 + dz * b.race), top = g.terrain.bed[i] + g.water.h[i], foot = b.y + 0.32 - b.big; expect(b.race).toBeGreaterThan(1); expect(b.race).toBeLessThan(6); expect(g.terrain.kind[i]).toBe(KIND.BED); expect(g.water.h[i]).toBeGreaterThan(0.3); expect(foot, 'dips in').toBeLessThan(top); expect(foot, 'clears the bed').toBeGreaterThan(g.terrain.bed[i] - 0.1);
    }
  });
  it('a wheel turned away from the river stands still', () => {
    const g = wise(), b = put(g, 'watermill'); g.weather.discharge = 14; under(g, {}); b.race = 0; step(g, b, 0.5); expect(b.power).toBeLessThan(0.01); expect(b.stuck).toBe('dry');
  });
  it('a wind pump dries the land round it when the wind blows, and leaves the river alone', () => {
    const wet = (wind: number) => {
      const g = wise(), b = put(g, 'windpump'), T = g.terrain, c = g.center(b); under(g, { wind }); let left = 0, bed = 0, was = 0; const cells: number[] = [], river: number[] = [];
      for (let z = -9; z <= 9; z++) for (let x = -9; x <= 9; x++) { const i = idx((c.x + x) | 0, (c.z + z) | 0); if (T.kind[i] === 1 || T.lip[i] < 3) river.push(i); else { cells.push(i); g.water.h[i] = 0.25; } }
      was = river.reduce((s, i) => s + g.water.h[i], 0); step(g, b, 0.5); left = cells.reduce((s, i) => s + g.water.h[i], 0) / cells.length; bed = river.reduce((s, i) => s + g.water.h[i], 0); expect(bed).toBeCloseTo(was, 3); return left;
    };
    expect(wet(0)).toBeCloseTo(0.25, 2); expect(wet(45)).toBeLessThan(0.05);
  });
  it('an ice house fills in frost, lasts into summer, and slows the rot', () => {
    let ice = 0; for (let i = 0; i < 400; i++) ice = freeze(ice, -9, 0.01, false); expect(ice).toBe(1);
    for (let i = 0; i < 1000; i++) ice = freeze(ice, 22, 0.01, false); expect(ice).toBeGreaterThan(0.2); let never = 0; for (let i = 0; i < 2400; i++) never = freeze(never, 12, 0.01, false); expect(never).toBe(0);
    expect(spoil(30, [{ kind: 'icehouse', prog: 1, ice }])).toBeLessThan(spoil(30, []) / 2);
  });
  it('a bathhouse burns wood to stay hot, and is worth most in the cold', () => {
    const g = wise(), b = put(g, 'bath'); under(g, {}); step(g, b, 1); expect(g.res.wood).toBeLessThan(300); expect(b.lit).toBe(1); expect(cheer(g.buildings, -5)).toBeGreaterThan(cheer(g.buildings, 20)); g.res.wood = 5; step(g, b, 1); expect(b.lit).toBe(0); expect(g.res.wood).toBe(5);
  });
  it('a teacher gathers lore, a warehouse holds more, a hall takes in the crowd', () => {
    const g = wise(), b = put(g, 'school'); under(g, {}); const was = g.lore; step(g, b, 1); expect(g.lore).toBeGreaterThan(was + 0.2);
    const cap = g.capacity; put(g, 'warehouse'); expect(g.capacity).toBe(cap + 460); const h = put(g, 'hall'); let n = 0; for (const p of g.people) { p.x = h.x; p.z = h.z; if (g.hide(p, true).target === h.id) n++; } expect(n).toBe(Math.min(40, g.people.length));
  });
  it('a moored house rides up on the flood and stays dry where a hut would not', () => {
    const g = wise(), b = put(g, 'raft'); under(g, {}); for (let z = b.z; z < b.z + b.d; z++) for (let x = b.x; x < b.x + b.w; x++) g.water.h[idx(x, z)] = 1.4; step(g, b, 0.3); expect(b.lift).toBeGreaterThan(1); expect(g.floodIn(b)).toBe(0); expect(g.floodIn({ ...b, kind: 'hut' })).toBeGreaterThan(0.8);
    for (let z = b.z; z < b.z + b.d; z++) for (let x = b.x; x < b.x + b.w; x++) g.water.h[idx(x, z)] = 0; step(g, b, 0.3); expect(b.lift).toBeLessThan(0.05);
  });
  it('all of them run for days in the village, survive saving, and carry on under a steward', () => {
    const r = new Realm(5), g = r.game; g.era = 9; for (const k in LORE) g.known[k] = true; for (let i = 0; i < 20; i++) r.join(g);
    const kinds = ['cob', 'raft', 'orchard', 'hive', 'watermill', 'icehouse', 'windpump', 'bath', 'hall', 'school', 'warehouse']; for (const k of kinds) put(g, k); g.assignJobs();
    const end = g.t + 3; while (g.t < end) { g.update(0.1); r.tick(0.1 / DAY); }
    for (const k in g.res) expect(Number.isFinite(g.res[k]), k).toBe(true); expect(Number.isFinite(g.lore)).toBe(true); expect(Number.isFinite(g.spirit)).toBe(true);
    const d = JSON.parse(JSON.stringify(g.save())), W = g.weather, C: any[] = [], gain = (k: string, n: number) => { expect(Number.isFinite(n), k).toBe(true); };
    for (const b of d.buildings) if (kinds.includes(b.kind)) expect(r.crafts(b, d, W.now, W, C, 12, 1, 0.05, 0.05, 1, gain), b.kind).toBe(true);
    expect(r.crafts({ kind: 'store' }, d, W.now, W, C, 12, 1, 0.05, 0.05, 1, gain)).toBe(false);
  });
});
