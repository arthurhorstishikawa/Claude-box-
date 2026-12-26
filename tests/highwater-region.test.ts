import { describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { DAY, Game } from '../public/highwater/js/village.js';
// @ts-expect-error untyped module
import { Realm } from '../public/highwater/js/region.js';
// @ts-expect-error untyped module
import { BUILD, BUILD_ORDER, LORE } from '../public/highwater/js/defs.js';
// @ts-expect-error untyped module
import { KIND, N, Terrain, siteOf } from '../public/highwater/js/terrain.js';
// @ts-expect-error untyped module
import { Weather } from '../public/highwater/js/weather.js';

const CALM = { wind: 12, rain: 0, cloud: 0.2, temp: 18, hail: 0, bolt: 0, snow: 0, dust: 0, glaze: 0, jam: 0, up: 0 };
const rich = (g: any) => { for (const k in g.res) g.res[k] = 300; };
const put = (g: any, kind: string) => {
  const h = g.terrain.home; let best: number[] | null = null, bd = 1e9; rich(g);
  for (let z = -28; z < 32; z++) for (let x = -28; x < 38; x++) { const d = Math.hypot(x, z); if (d < bd && g.canPlace(kind, h.x + x, h.z + z).ok) { bd = d; best = [h.x + x, h.z + z]; } }
  const b = best && g.place(kind, best[0], best[1]); if (!b) throw new Error('no room for ' + kind); b.prog = 1; g.bmap = new Map(g.buildings.map((q: any) => [q.id, q])); return b;
};
const crowd = (r: any, n: number) => { for (let i = 0; i < n; i++) r.join(r.game); r.game.assignJobs(); };
const run = (r: any, days: number) => { const end = r.game.t + days; while (r.game.t < end) { r.game.update(0.1); r.tick(0.1 / DAY); } };

describe('Highwater houses and workshops', () => {
  it('every building can stand somewhere in the valley, and is listed once', () => {
    const g = new Game(5); g.era = 9; for (const k in LORE) g.known[k] = true;
    for (const k of BUILD_ORDER) if (!['bridge', 'dam', 'link'].includes(k) && !BUILD[k].coast) { if (k === 'sluice') { const T = g.terrain, h = T.home; for (let x = 4; x < 38; x++) { const i = h.z * N + h.x + x; if (!g.occ[i] && T.kind[i] === KIND.GRASS) { T.bed[i] = T.base[i] - 1; break; } } } put(g, k); } // a floodgate wants a ditch to stand in
    expect(new Set(BUILD_ORDER).size).toBe(BUILD_ORDER.length);
    expect(Object.keys(BUILD).filter(k => !BUILD[k].hidden).sort()).toEqual([...BUILD_ORDER].sort());
  });

  it('clay and ore become brick and iron, and only while there is something to burn', () => {
    const g = new Game(5), kiln = put(g, 'kiln'), furnace = put(g, 'furnace'); g.weather.demo = CALM;
    for (const p of g.people) p.job = 0; g.people[0].job = kiln.id; g.people[1].job = furnace.id; g.t = 1.4;
    Object.assign(g.res, { wood: 80, clay: 40, ore: 40, brick: 0, iron: 0, food: 200 }); for (let i = 0; i < 4.7 * DAY; i++) g.update(0.1);
    expect(g.res.brick).toBeGreaterThan(1); expect(g.res.iron).toBeGreaterThan(0); expect(g.res.clay).toBeLessThan(40); expect(kiln.lit).toBeGreaterThan(0.5);
    g.res.clay = 0; g.res.ore = 0; const { brick, iron } = g.res; for (let i = 0; i < 60; i++) g.update(0.1);
    expect(g.res.brick).toBe(brick); expect(g.res.iron).toBe(iron); expect(kiln.lack).toBe('clay');
  });

  it('long rain drowns a mine, and dry days with a crew drain it', () => {
    const g = new Game(5), m = put(g, 'mine'); g.weather.demo = { ...CALM, rain: 0.9 };
    g.weather.now = { ...g.weather.now, ...g.weather.demo }; for (let i = 0; i < 120; i++) g.industry(m, 0.01, 0, 0, 1, 1);
    expect(m.water).toBeGreaterThan(0.6); g.weather.now = { ...g.weather.now, ...CALM };
    for (let i = 0; i < 250; i++) g.industry(m, 0.01, 2, 0, 1, 1); expect(m.water).toBeLessThan(0.1);
  });

  it('thick walls save firewood, and granaries keep food from spoiling', () => {
    const g = new Game(5); expect(g.warmth).toBe(0); expect(g.kept).toBe(0);
    for (let i = 0; i < 3; i++) put(g, 'turf'); put(g, 'granary'); g.res.food = 100;
    expect(g.warmth).toBeGreaterThan(0.3); expect(g.kept).toBe(1);
  });

  it('a lightning rod takes the strike meant for the house beside it', () => {
    const g = new Game(5), hut = put(g, 'hut'), at = { x: hut.x + 1, z: hut.z + 1, b: hut, y: hut.y };
    g.strike({ ...at }); expect(hut.roof).toBeLessThan(1); const roof = hut.roof;
    put(g, 'rod'); for (let i = 0; i < 5; i++) g.strike({ ...at });
    expect(hut.roof).toBe(roof); expect(g.stats.rod).toBe(5);
  });
});

describe('Highwater, turning buildings', () => {
  it('a door can face any of four ways, before and after it is built', () => {
    const g = new Game(5), h = g.terrain.home; rich(g); let spot: any = null; for (let z = -20; z < 20 && !spot; z++) for (let x = -20; x < 20; x++) if ([0, 1, 2, 3].every(r => g.canPlace('hut', h.x + x, h.z + z, r).ok)) { spot = [h.x + x, h.z + z]; break; }
    const b = g.place('hut', spot[0], spot[1], 3); expect(b.rot).toBe(3); const at = [b.x, b.z]; for (const want of [0, 1, 2, 3]) { expect(g.turn(b)).toBe(''); expect(b.rot).toBe(want); } expect([b.x, b.z]).toEqual(at);
    expect(Game.load(JSON.parse(JSON.stringify(g.save()))).buildings.find((q: any) => q.id === b.id).rot).toBe(3);
  });

  it('a long house takes its ground with it, or turns right about where there is no room', () => {
    const g = new Game(5), b = put(g, 'longhouse'), mine = () => { const o: number[] = []; g.occ.forEach((v: number, i: number) => { if (v === b.id) o.push(i); }); return o; }, was = b.rot, w = b.w; g.turn(b); expect(mine()).toHaveLength(b.w * b.d); for (const i of mine()) { const x = i % 128, z = (i / 128) | 0; expect(x >= b.x && x < b.x + b.w && z >= b.z && z < b.z + b.d).toBe(true); }
    expect((b.rot - was + 4) % 4).toBe(b.w === w ? 2 : 1);
    const real = g.canPlace; g.canPlace = () => ({ ok: false, why: 'Something stands here' }); const box = [b.x, b.z, b.w, b.d], r0 = b.rot; expect(g.turn(b)).toBe(''); expect([b.x, b.z, b.w, b.d]).toEqual(box); expect((b.rot - r0 + 4) % 4).toBe(2); expect(mine()).toHaveLength(b.w * b.d); g.canPlace = real;
  });
});

describe('Highwater settlements', () => {
  it('each kind of valley has its own ground and climate', () => {
    const of = (site: number) => { const T = new Terrain(site * 1e5 + 733); return { rock: T.kind.filter((k: number) => k === 2).length, trees: T.trees.length, temp: new Weather(site * 1e5 + 733, { clim: 7, at: 30 }).baseTemp(40) }; };
    const [river, high, , dry, forest] = [0, 1, 2, 3, 4].map(of);
    expect(high.rock).toBeGreaterThan(river.rock * 2); expect(high.temp).toBeLessThan(dry.temp - 6); expect(dry.trees).toBeLessThan(river.trees / 2); expect(forest.trees).toBeGreaterThan(river.trees);
  });

  it('settlers leave, found a village, and both live on through visits and saves', () => {
    const r = new Realm(5), g = r.game; for (let z = -4; z < 6; z++) for (let x = -4; x < 5; x++) r.charted.add(x + ',' + z);
    r.scout().sort((a: any, b: any) => a.days - b.days); expect(r.settle(r.scout()[0], 6, 'Early')).toMatch(/people/);
    crowd(r, 14); rich(g); const all = r.pop, c = r.scout()[1]; expect(new Set(r.scout().map((q: any) => q.site)).size).toBeGreaterThan(2);
    expect(r.settle(c, 6, '  Newford  ')).toBe(''); expect(g.pop).toBe(all - 6); expect(r.pop).toBe(all);
    r.parties[0].at = g.t; r.tick(0); const T = r.towns[1];
    expect(T.name).toBe('Newford'); expect(siteOf(T.seed)).toBe(c.site); expect(T.snap.buildings.some((b: any) => b.kind === 'field')).toBe(true); expect(r.pop).toBe(all);
    g.t += 3; r.tick(0); expect(T.t).toBeGreaterThan(g.t - 0.1);
    // over there, the first village becomes the one in a steward's hands
    const wood = Math.floor(T.snap.res.wood); expect(r.send(1, T.id, 'wood', 25)).toBe(''); g.known.brace = true;
    const n = r.visit(T.id); expect(n.known.brace).toBe(true); expect(n.res.wood).toBeGreaterThanOrEqual(wood - 1); expect(r.towns[0].snap.people.length).toBe(all - 6); expect(n.t).toBeCloseTo(g.t, 0);
    const back = Realm.load(JSON.parse(JSON.stringify(r.save()))); expect(back.home.name).toBe('Newford'); expect(back.towns.length).toBe(2); expect(back.loads.length).toBe(1); expect(back.clim).toBe(r.clim);
    back.loads[0].at = back.game.t; const had = back.game.res.wood; back.tick(0); expect(back.game.res.wood).toBeGreaterThan(had + 20);
    run(back, 0.1); back.visit(1); run(back, 0.1); expect(back.game.pop).toBe(all - 6); expect(back.game.over).toBe(false);
  });

  it('a steward weathers the years: storms do damage, homes are rebuilt, nobody unseen dies out', () => {
    const r = new Realm(3); r.game.t = 26; const said: string[] = []; r.game.on((t: string, d: any) => { if (t === 'say') said.push(d.text); });
    for (let s = 0; s < 5; s++) r.arrive({ name: 'S' + s, seed: s * 1e5 + 4000 + s * 77, days: 2, res: { food: 56, wood: 40, cloth: 6, stone: 12 }, people: Array.from({ length: 6 }, (_, i) => ({ name: 'P' + i })) });
    for (let k = 0; k < 12; k++) { r.game.t += 6; r.tick(0); }
    expect(r.towns.length).toBe(6); expect(said.some(s => /took|damaged/.test(s))).toBe(true);
    for (const T of r.towns.slice(1)) { expect(T.snap.people.length).toBeGreaterThan(0); for (const k in T.snap.res) expect(T.snap.res[k]).toBeGreaterThanOrEqual(0); expect(Number.isFinite(T.snap.res.food + T.snap.spirit + T.W.discharge)).toBe(true); }
  });

  it('a village saved before there were settlements becomes the first of them', () => {
    const g = new Game(9), d = JSON.parse(JSON.stringify(g.save())); delete d.weather.clim; delete d.sharp; for (const k of ['clay', 'ore', 'brick', 'iron']) delete d.res[k];
    const r = Realm.load(d); expect(r.towns).toHaveLength(1); expect(r.game.pop).toBe(8); expect(r.game.res.iron).toBe(0); expect(r.clim).toBe(9); run(r, 0.05); expect(Number.isFinite(r.game.res.food)).toBe(true);
  });

  it('the tribe outlives one of its villages', () => {
    const r = new Realm(5); r.arrive({ name: 'Newford', seed: 104733, days: 1, res: { food: 50, wood: 40, cloth: 6 }, people: [{ name: 'Ama' }, { name: 'Bero' }] });
    r.game.over = true; expect(r.fall()).toBe(true); r.visit(r.towns[0].id); expect(r.game.pop).toBe(2); expect(r.home.name).toBe('Newford'); expect(Realm.load(JSON.parse(JSON.stringify(r.save()))).towns).toHaveLength(1);
  });
});
