import { describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error plain JS game modules
import { Game } from '../public/highwater/js/village.js';
// @ts-expect-error untyped module
import { Realm } from '../public/highwater/js/region.js';
// @ts-expect-error untyped module
import { Globe, LAND, SEA, firstLand } from '../public/highwater/js/globe.js';
// @ts-expect-error untyped module
import { WILDS } from '../public/highwater/js/wilds.js';
// @ts-expect-error untyped module
import { KIND, Terrain, codeSeed, latOf, level, siteOf } from '../public/highwater/js/terrain.js';
// @ts-expect-error untyped module
import { Weather } from '../public/highwater/js/weather.js';

const rich = (g: any) => { for (const k in g.res) g.res[k] = 300; };
const all = (G: any, n = 14) => { const o: any[] = []; for (let z = -n; z <= n + 18; z++) for (let x = -n; x <= n; x++) o.push(G.land(x, z)); return o; };

describe('Highwater, the world beyond the valley', () => {
  it('is one world from one seed: a valley is the very ground, stone, sand and colour the land has there', () => {
    expect(latOf(5)).toBe(45); expect(siteOf(300733)).toBe(3);
    for (const [site, lat, wild] of [[0, 45, 'meadow'], [1, 46, 'crags'], [1, 44, 'lakes'], [2, 40, 'steppe'], [3, 25, 'dunes'], [3, 25, 'mesa'], [4, 10, 'karst'], [2, 50, 'fen']] as const) {
      const seed = codeSeed(1822, site, lat, false, wild), G = new Realm(seed).globe, T = new Terrain(seed), laid = new Set<number>(); expect([siteOf(seed), latOf(seed), T.wild, G.land(0, 0).wild]).toEqual([site, lat, wild, wild]);
      for (const o of T.outcrops) for (let b = -5; b <= 5; b++) for (let a = -5; a <= 5; a++) laid.add((o.z + b) * 128 + o.x + a);
      let kinds = 0, high = 0, n = 0, pools = 0; for (let i = 0; i < 16384; i += 3) { if (T.kind[i] === KIND.DIRT || laid.has(i)) continue; const X = i % 128 + 0.5, Z = ((i / 128) | 0) + 0.5, o = G.at(X, Z); n++; if (G.sort(o, X, Z) !== T.kind[i]) kinds++; high = Math.max(high, Math.abs(level(o.h, o.d) - T.base[i])); if (o.h < o.lake) pools++; }
      expect(n).toBeGreaterThan(4000); expect([kinds, high, pools], wild).toEqual([0, 0, 0]);
      const steps = (at: number) => { let s = 0; for (let k = 4; k < 124; k++) { const y = (x: number) => { const o = G.at(x + 0.5, k + 0.5); return level(o.h, o.d); }; s += Math.abs(y(at) - y(at - 1)); } return s / 120; }; // no step along the border that is not found just inside and outside it
      for (const at of [0, 128]) expect(steps(at)).toBeLessThan(1.2 + 2 * Math.max(steps(at - 5), steps(at + 5)));
    }
  });

  it('has seas, ranges, ice and valleys, with the ice near the poles', () => {
    for (const clim of [5, 77, 4242]) {
      const L = all(new Globe(clim, 5)), kinds = new Set(L.map(q => q.kind)); expect([...kinds].sort()).toEqual(['ice', 'range', 'sea', 'valley']);
      for (const q of L) { if (q.kind === 'ice') expect(Math.abs(q.lat)).toBeGreaterThanOrEqual(65); if (Math.abs(q.lat) > 75) expect(q.kind).toBe('ice'); expect(WILDS[q.wild], q.wild).toBeTruthy(); }
      expect(L.some(q => q.lat < -20)).toBe(true); expect(new Set(L.map(q => q.wild)).size).toBeGreaterThan(20);
    }
  });

  it('seldom puts two lands of the same character side by side', () => {
    const G = new Globe(5, 5); let same = 0, n = 0; for (let z = -4; z < 18; z++) for (let x = -10; x < 10; x++) for (const [a, b] of [[1, 0], [0, 1]]) { n++; if (G.land(x, z).wild === G.land(x + a, z + b).wild) same++; } expect(same / n).toBeLessThan(0.22);
  });

  it('the ground joins up: no torn edges between lands, no numbers missing, seas lie low', () => {
    const G = new Globe(77, 5); let last = NaN, cliff = 0, n = 0; for (let r = 0; r < 6; r++) for (let x = -900; x < 900; x += 1) { const o = G.at(x, -700 + r * 330), h = o.h; expect(Number.isFinite(h)).toBe(true); const c = G.paint(o, x, -700 + r * 330); expect(c.every((v: number) => Number.isFinite(v) && v >= 0)).toBe(true); if (x > -900) { n++; if (Math.abs(h - last) > 9) cliff++; } last = h; } expect(cliff / n).toBeLessThan(0.03);
    let wet = 0, m = 0; for (const L of all(G, 5)) if (L.kind === 'sea' && L.wild !== 'reef') for (let k = 0; k < 40; k++) { m++; if (G.at(L.cx * LAND + 24 + (k % 8) * 10, L.cz * LAND + 24 + Math.floor(k / 8) * 16).h < SEA) wet++; } expect(wet / m).toBeGreaterThan(0.5);
  });

  it('is warm at the equator, cold toward the poles, and the south has its summer in our winter', () => {
    const at = (lat: number, t: number) => new Weather(codeSeed(733, 0, lat, 0), { clim: 7, at: t }).baseTemp(t), year = (lat: number) => { let s = 0; for (let k = 0; k < 24; k++) s += at(lat, k + 0.5); return s / 24; };
    expect(year(0)).toBeGreaterThan(year(45) + 8); expect(year(45)).toBeGreaterThan(year(65) + 8);
    let hotN = 0, hotS = 0; for (let k = 0; k < 24; k++) { if (at(45, k + 0.5) > at(45, hotN + 0.5)) hotN = k; if (at(-45, k + 0.5) > at(-45, hotS + 0.5)) hotS = k; } expect(Math.abs(Math.abs(hotN - hotS) - 12)).toBeLessThanOrEqual(3);
  });

  it('nobody can go where nobody has been: scouts open one land at a time and come home', () => {
    const r = new Realm(5), g = r.game; for (let i = 0; i < 8; i++) r.join(g); rich(g); const pop = g.pop, heard: any[] = []; r.on((t: string, d: any) => { if (t === 'charted') heard.push(d.L); });
    expect(r.knows(0, 0)).toBe(true); expect(r.knows(0, 5)).toBe(false); expect(r.site(3, 0)).toBeFalsy(); expect(r.explore(0, 5)).toMatch(/far/i);
    let to: number[] | null = null; for (let z = -3; z < 4 && !to; z++) for (let x = -3; x < 4; x++) if (!r.knows(x, z) && r.edge(x, z) && !r.cannotScout(x, z)) { to = [x, z]; break; }
    expect(to).toBeTruthy(); expect(r.explore(to![0], to![1])).toBe(''); expect(g.pop).toBe(pop - 2); expect(r.knows(to![0], to![1])).toBe(false);
    const back = Realm.load(JSON.parse(JSON.stringify(r.save()))); expect(back.scouts).toHaveLength(1);
    r.scouts[0].at = g.t; r.tick(0); expect(r.knows(to![0], to![1])).toBe(true); expect(heard).toHaveLength(1); expect(g.pop).toBe(pop); expect(Realm.load(JSON.parse(JSON.stringify(r.save()))).knows(to![0], to![1])).toBe(true);
  });

  it('settlements saved before the world had a shape are given a place in it', () => {
    const r = new Realm(5); r.arrive({ name: 'Old', seed: 1e5 + 4000, days: 2, res: { food: 56, wood: 40, cloth: 6, stone: 12 }, people: [{ name: 'A' }, { name: 'B' }] });
    const d = JSON.parse(JSON.stringify(r.save())); for (const T of d.towns || []) delete T.cell; delete d.charted; delete d.scouts; delete d.origin;
    const b = Realm.load(d); expect(b.towns).toHaveLength(2); const [p, q] = b.towns.map((T: any) => T.cell); expect(p).not.toEqual(q); for (const c of [p, q]) expect(b.knows(c[0], c[1])).toBe(true); expect(b.towns.map((T: any) => T.seed)).toEqual(r.towns.map((T: any) => T.seed)); expect(b.gap(b.towns[0], b.towns[1])).toBeGreaterThan(0);
  });
  it('the first valley can be any kind of land at any mild latitude, and the world is laid out round it', () => {
    let q = 7; const rnd = () => (q = (q * 16807) % 2147483647) / 2147483647, sites = new Set<number>(), lats: number[] = [];
    for (let k = 0; k < 300; k++) { const s = firstLand(rnd); sites.add(siteOf(s)); lats.push(latOf(s)); expect(siteOf(firstLand(rnd, siteOf(s)))).not.toBe(siteOf(s)); }
    expect(sites.size).toBe(5); expect(Math.min(...lats)).toBeLessThan(10); expect(Math.max(...lats)).toBeGreaterThan(50); expect(Math.max(...lats)).toBeLessThan(56);
    const seed = codeSeed(777, 4, 18, false), r = new Realm(seed), L = r.globe.land(0, 0); expect([L.site, L.lat, L.seed]).toEqual([4, 18, seed]); expect(r.globe.lat(-1)).toBe(23);
    const b = Realm.load(JSON.parse(JSON.stringify(r.save()))); expect(b.game.seed).toBe(seed); expect(b.globe.land(0, -3)).toMatchObject({ kind: r.globe.land(0, -3).kind, lat: 33 });
    expect(new Globe(5).lat(0)).toBe(45);
  });
  it('weather follows latitude: no ice or frost in the tropics, jams only as a frozen river thaws', () => {
    const over = (lat: number) => { const kinds = new Set<string>(), jams: number[] = []; let sum = 0, n = 0; for (let s = 1; s <= 4; s++) { const W = new Weather(codeSeed(s * 911, 0, lat, false)), ids = new Set(); for (let t = 1; t < 97; t += 0.06) { const w = W.update(t, 0.06, t * 80); sum += w.temp; n++; if (w.storm && !ids.has(w.storm.id)) { ids.add(w.storm.id); kinds.add(w.storm.type); if (w.storm.type === 'icejam') jams.push((w.storm.t0 + W.flip) % 24); } } } return { kinds, jams, mean: sum / n }; };
    const hot = over(8), mild = over(45), south = over(-45);
    for (const k of ['icejam', 'frost', 'snow', 'blizzard', 'icestorm']) expect(hot.kinds.has(k)).toBe(false);
    expect(hot.mean).toBeGreaterThan(mild.mean + 8); expect(mild.jams.length).toBeGreaterThan(2); expect(south.jams.length).toBeGreaterThan(2);
    for (const q of [...mild.jams, ...south.jams]) expect(q > 21 || q < 5.5).toBe(true);
  }, 20000);
  it('snow and freezing rain never pool on the land, and puddles freeze away in the cold', () => {
    const run = (type: string, wet = false) => { const g = new Game(5); g.t = 21.2; g.raidT = 99; g.res.food = g.res.wood = 900; g.weather.systems.length = 0; g.weather.head = 60; const land: number[] = []; for (let i = 0; i < 16384; i++) if (g.terrain.lip[i] >= 4) land.push(i);
      g.water.soil.fill(1); if (wet) for (const i of land) g.water.h[i] = 0.15; g.weather.add(type, g.t + 0.01, 1, 0.9); const count = () => land.filter(i => g.water.h[i] > 0.035).length; let peak = 0; while (g.t < 21.9) { g.update(0.1); if (g.t > 21.7 || !wet) peak = Math.max(peak, count()); } return peak; };
    expect(run('snow')).toBe(0); expect(run('icestorm')).toBe(0); expect(run('snow', true)).toBeLessThan(20);
    const g = new Game(5); g.t = 23.5; g.raidT = 99; g.snow = 1; g.water.soil.fill(1); g.weather.demo = { wind: 6, rain: 0, cloud: 0.5, temp: 7, hail: 0, bolt: 0, snow: 0, dust: 0, glaze: 0, jam: 0, up: 0, fog: 0 }; while (g.t < 24.3) g.update(0.1); expect(g.snow).toBeLessThan(0.3);
    let pools = 0; for (let i = 0; i < 16384; i++) if (g.terrain.lip[i] >= 4 && g.water.h[i] > 0.035) pools++; expect(pools).toBe(0);
  }, 40000);
});
