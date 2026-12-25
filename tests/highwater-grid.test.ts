import { describe, expect, it } from 'vitest';
// @ts-ignore plain modules
import { DAY, Game } from '../public/highwater/js/village.js';
// @ts-ignore
import { Realm } from '../public/highwater/js/region.js';
// @ts-ignore
import { BUILD, LORE, unlearned } from '../public/highwater/js/defs.js';
// @ts-ignore
import { airing, bladeRun, CELL, chill, groups, joinNote, share, sunOn, tank, volted } from '../public/highwater/js/grid.js';
// @ts-ignore
import { echoAt, echoes, readout } from '../public/highwater/js/radar.js';

const fair = { cloud: 0, dust: 0, fog: 0, rain: 0, snow: 0, wind: 20, temp: 18 };
const B = (id: string, kind: string, x: number, z = 0, more = {}) => ({ id, kind, x, z, w: 2, d: 2, prog: 1, roof: 1, hp: 1, flood: 0, ...more });
const town = (buildings: any[], frac = 0.5, temp = 15) => ({ buildings, grids: [], dayFrac: frac, t: 3 + frac, known: { cool: true }, stats: {}, warned: {}, weather: { now: { ...fair, temp } }, isNight: frac > 0.75, byId: (i: string) => buildings.find(b => b.id === i), center: (b: any) => b, say: () => {} }) as any;

describe('Highwater: electricity', () => {
  it('the sun gives nothing at night, less under cloud and next to nothing under snow; a turbine wants wind and brakes in a gale', () => {
    expect(sunOn(3.02, 45, fair)).toBe(0); const noon = sunOn(12.53, 45, fair); expect(noon).toBeGreaterThan(0.6);
    expect(sunOn(12.53, 45, { ...fair, cloud: 1 })).toBeLessThan(noon * 0.25); expect(sunOn(12.53, 45, fair, 0.5)).toBeLessThan(noon * 0.1);
    expect(bladeRun(8, false, 0)).toBe(0); expect(bladeRun(50, false, 0)).toBeCloseTo(1); expect(bladeRun(28, false, 0)).toBeLessThan(0.6); expect(bladeRun(95, true, 0)).toBe(0); expect(bladeRun(50, false, 0.8)).toBe(0);
  });
  it('poles join what stands near enough, and a fallen line cuts it in two', () => {
    const L = [B('a', 'turbine', 0), B('b', 'pylon', 20), B('c', 'pylon', 52), B('d', 'cell', 74), B('e', 'solar', 200)]; expect(groups(L).map((g: any) => g.length).sort()).toEqual([1, 4]);
    expect(groups(L.map(b => (b.id === 'c' ? { ...b, down: 1 } : b))).map((g: any) => g.length).sort()).toEqual([1, 1, 2]);
  });
  it('in a shortage the water comes first and the lamps last', () => {
    const w = B('w', 'watertower', 4, 4, { water: 0.2 }), c = B('c', 'coldstore', 8), r = B('r', 'radar', 4, -4), g = town([B('t', 'turbine', 0, 0, { make: 1.6 }), w, c, r, B('h', 'hut', 8, 4)], 0.9); share(g, 0.01);
    expect(volted(w)).toBe(true); expect(volted(c)).toBe(false); expect(volted(r)).toBe(false); expect(g.grids[0].lamp).toBeLessThan(0.1); expect(g.grids[0].short).toBe('cold store');
  });
  it('batteries never give back more than went in', () => {
    const c = B('c', 'cell', 4), s = B('s', 'solar', 0, 0, { make: 4 }), k = B('k', 'coldstore', 8), g = town([s, c, k]); let made = 0, used = 0; const step = (n: number) => { for (let q = 0; q < n; q++) { share(g, 0.005); made += (s as any).make * 0.005; used += (k as any).volt * 2 * 0.005; } };
    step(120); expect((c as any).charge).toBeGreaterThan(0.3); (s as any).make = 0; step(400); expect((c as any).charge).toBeLessThan(0.01); expect(volted(k)).toBe(false); expect(used).toBeLessThanOrEqual(made + 0.05); expect(used).toBeGreaterThan(made * 0.8 - CELL * 0.02);
  });
  it('fans run only in the heat', () => {
    const L = () => [B('s', 'solar', 0, 0, { make: 4 }), B('h', 'hut', 8)]; const a = town(L(), 0.5, 20), b = town(L(), 0.5, 36); share(a, 0.01); share(b, 0.01); expect(a.fans).toBe(0); expect(b.fans).toBeCloseTo(1);
  });
});

describe('Highwater: what runs on it', () => {
  it('a tank fills when pumped, is drunk down when not, and holds still when frozen', () => {
    let w = 0; for (let k = 0; k < 100; k++) w = tank(w, 1, 30, 10, 0.01); expect(w).toBe(1); for (let k = 0; k < 100; k++) w = tank(w, 0, 30, 10, 0.01); expect(w).toBeCloseTo(0.82, 1); expect(tank(w, 1, 30, -15, 0.1)).toBe(w);
  });
  it('a cold store warms sooner in summer than in winter', () => { expect(chill(1, 0, 30, 0.2)).toBeLessThan(chill(1, 0, 0, 0.2)); expect(chill(0, 1, 30, 0.4)).toBe(1); });
  it('racks dry on a fine breezy day and not in rain', () => { expect(airing(fair)).toBeGreaterThan(0.5); expect(airing({ ...fair, rain: 0.3 })).toBe(0); expect(airing({ ...fair, wind: 3 })).toBeLessThan(airing(fair)); });
  it('the radar shows storms that are there, and none that are only feared', () => {
    const W: any = { systems: [{ type: 'squall', id: 3, t0: 5.2, dur: 0.2, dir: 0, power: 0.8 }], cellsAt: () => [] }; expect(readout(W, 5)).toHaveLength(1); let top = 0; for (let x = -230; x < 360; x += 5) top = Math.max(top, echoAt(echoes(W, 5), x, 64)[0]); expect(top).toBeGreaterThan(0.4);
    W.systems[0].ghost = true; expect(readout(W, 5)).toHaveLength(0);
  });
});

describe('Highwater: electricity in the village', () => {
  const build = () => {
    const r = new Realm(5), g = r.game; g.era = 6; for (const k in LORE) g.known[k] = true; const fill = () => { for (const k in g.res) g.res[k] = 400; }; fill(); while (g.pop < 14) g.addPerson(g.hearth.x + 1, g.hearth.z + 4);
    const put = (k: string) => { const h = g.terrain.home; for (let q = 2; q < 50; q++) for (let a = 0; a < 40; a++) { fill(); const x = h.x + Math.cos(a / 40 * 6.283) * q, z = h.z + Math.sin(a / 40 * 6.283) * q; if (!g.canPlace(k, x, z).ok) continue; const b = g.place(k, x, z); b.prog = 1; return b; } throw new Error(k); };
    return { r, g, put };
  };
  it('new buildings stay locked until their lore is known', () => { for (const k of ['dryer', 'watertower', 'pylon', 'turbine', 'solar', 'cell', 'coldstore', 'radio', 'radar']) { expect(LORE[BUILD[k].lore], k).toBeTruthy(); expect(unlearned(new Game(3).known, k), k).toBeTruthy(); } });
  it('runs for days on wind and sun, and comes back the same from a save', () => {
    const { r, g, put } = build(), t = put('turbine'), s = put('solar'), c = put('cell'), k = put('coldstore'), w = put('watertower'), d = put('dryer'); put('pylon'); let wind = 0, sun = 0, cold = 0;
    for (let q = 0; q < DAY * 10 * 1.5; q++) { g.update(0.1); r.tick(0.1 / DAY); wind = Math.max(wind, t.make || 0); sun = Math.max(sun, s.make || 0); cold = Math.max(cold, k.cool || 0); }
    expect(sun).toBeGreaterThan(0.5); expect(cold).toBeGreaterThan(0.35); expect(w.water).toBeGreaterThan(0.05); expect(d.dried || d.hung).toBeGreaterThanOrEqual(0); expect(wind).toBeLessThanOrEqual(5); for (const n in g.res) expect(Number.isFinite(g.res[n]), n).toBe(true);
    const back = Realm.load(JSON.parse(JSON.stringify(r.save()))).game, B2 = back.byId(k.id); expect(B2.cool).toBeCloseTo(k.cool, 1); expect(back.byId(c.id).charge ?? 0).toBeCloseTo(c.charge ?? 0, 1); expect(back.byId(w.id).water).toBeCloseTo(w.water, 1);
    expect(joinNote(g, 'coldstore', { x: s.x + 3, z: s.z, w: 3, d: 3 })).toContain('Joins'); expect(joinNote(g, 'hut', { x: 1, z: 1, w: 2, d: 2 })).toBe('');
  });
});
