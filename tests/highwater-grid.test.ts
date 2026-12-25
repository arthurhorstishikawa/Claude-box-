import { describe, expect, it } from 'vitest';
// @ts-ignore plain modules
import { DAY, Game } from '../public/highwater/js/village.js';
// @ts-ignore
import { Realm } from '../public/highwater/js/region.js';
// @ts-ignore
import { BUILD, LORE, retire, unlearned } from '../public/highwater/js/defs.js';
// @ts-ignore
import { airing, CELL, chill, cooling, groups, joinNote, riverRun, riverStuck, share, tank, volted } from '../public/highwater/js/grid.js';
// @ts-ignore
import { echoAt, echoes, readout } from '../public/highwater/js/radar.js';

const fair = { cloud: 0, dust: 0, fog: 0, rain: 0, snow: 0, wind: 20, temp: 18 };
const B = (id: string, kind: string, x: number, z = 0, more = {}) => ({ id, kind, x, z, w: 2, d: 2, prog: 1, roof: 1, hp: 1, flood: 0, ...more });
const town = (buildings: any[], frac = 0.5, temp = 15) => ({ buildings, grids: [], dayFrac: frac, t: 3 + frac, known: { cool: true }, stats: {}, warned: {}, weather: { now: { ...fair, temp } }, isNight: frac > 0.75, byId: (i: string) => buildings.find(b => b.id === i), center: (b: any) => b, say: () => {} }) as any;

describe('Highwater: electricity', () => {
  it('a river turbine wants a good stream, and stands still in drought, hard frost and a great flood', () => {
    expect(riverRun(20, 12, false)).toBeGreaterThan(0.95); expect(riverRun(6, 12, false)).toBeLessThan(0.3); expect(riverRun(3, 12, false)).toBe(0); expect(riverRun(20, -15, false)).toBe(0); expect(riverRun(75, 12, false)).toBe(0); expect(riverRun(20, 12, true)).toBe(0);
    expect(riverStuck(3, 12, false)).toBe('low'); expect(riverStuck(80, 12, false)).toBe('flood'); expect(riverStuck(20, -15, false)).toBe('frost'); expect(riverStuck(20, 12, false)).toBe(''); expect(cooling(12, 15)).toBe(1); expect(cooling(3, 15)).toBeLessThan(0.3); expect(cooling(12, 41)).toBeLessThan(0.75);
  });
  it('poles join what stands near enough, and a fallen line cuts it in two', () => {
    const L = [B('a', 'hydro', 0), B('b', 'pylon', 20), B('c', 'pylon', 52), B('d', 'cell', 74), B('e', 'hydro', 200)]; expect(groups(L).map((g: any) => g.length).sort()).toEqual([1, 4]);
    expect(groups(L.map(b => (b.id === 'c' ? { ...b, down: 1 } : b))).map((g: any) => g.length).sort()).toEqual([1, 1, 2]);
  });
  it('in a shortage the water comes first and the lamps last', () => {
    const w = B('w', 'watertower', 4, 4, { water: 0.2 }), c = B('c', 'coldstore', 8), r = B('r', 'radar', 4, -4), g = town([B('t', 'hydro', 0, 0, { make: 1.6 }), w, c, r, B('h', 'hut', 8, 4)], 0.9); share(g, 0.01);
    expect(volted(w)).toBe(true); expect(volted(c)).toBe(false); expect(volted(r)).toBe(false); expect(g.grids[0].lamp).toBeLessThan(0.1); expect(g.grids[0].short).toBe('cold store');
  });
  it('batteries never give back more than went in', () => {
    const c = B('c', 'cell', 4), s = B('s', 'hydro', 0, 0, { make: 4 }), k = B('k', 'coldstore', 8), g = town([s, c, k]); let made = 0, used = 0; const step = (n: number) => { for (let q = 0; q < n; q++) { share(g, 0.005); made += (s as any).make * 0.005; used += (k as any).volt * 2 * 0.005; } };
    step(120); expect((c as any).charge).toBeGreaterThan(0.3); (s as any).make = 0; step(400); expect((c as any).charge).toBeLessThan(0.01); expect(volted(k)).toBe(false); expect(used).toBeLessThanOrEqual(made + 0.05); expect(used).toBeGreaterThan(made * 0.8 - CELL * 0.02);
  });
  it('fans run only in the heat', () => {
    const L = () => [B('s', 'hydro', 0, 0, { make: 4 }), B('h', 'hut', 8)]; const a = town(L(), 0.5, 20), b = town(L(), 0.5, 36); share(a, 0.01); share(b, 0.01); expect(a.fans).toBe(0); expect(b.fans).toBeCloseTo(1);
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
  it('new buildings stay locked until their lore is known', () => { for (const k of ['dryer', 'watertower', 'pylon', 'hydro', 'plant', 'cell', 'coldstore', 'radio', 'radar']) { expect(LORE[BUILD[k].lore], k).toBeTruthy(); expect(unlearned(new Game(3).known, k), k).toBeTruthy(); } });
  it('runs for days on the river, and comes back the same from a save', () => {
    const { r, g, put } = build(), s = put('hydro'), c = put('cell'), k = put('coldstore'), w = put('watertower'), d = put('dryer'); put('pylon'); let made = 0, cold = 0;
    for (let q = 0; q < DAY * 10 * 1.5; q++) { g.update(0.1); r.tick(0.1 / DAY); made = Math.max(made, s.make || 0); cold = Math.max(cold, k.cool || 0); }
    expect(s.race).toBeGreaterThan(0); expect(made).toBeGreaterThan(0.5); expect(made).toBeLessThanOrEqual(5); for (const n in g.res) expect(Number.isFinite(g.res[n]), n).toBe(true); expect(d.dried || d.hung).toBeGreaterThanOrEqual(0);
    const back = Realm.load(JSON.parse(JSON.stringify(r.save()))).game, B2 = back.byId(k.id); expect(B2.cool).toBeCloseTo(k.cool, 1); expect(back.byId(c.id).charge ?? 0).toBeCloseTo(c.charge ?? 0, 1); expect(back.byId(w.id).water ?? 0).toBeCloseTo(w.water ?? 0, 1); expect(back.byId(s.id).race).toBe(s.race);
    expect(joinNote(g, 'coldstore', { x: s.x + 3, z: s.z, w: 3, d: 3 })).toContain('Joins'); expect(joinNote(g, 'hut', { x: 1, z: 1, w: 2, d: 2 })).toBe('');
  });
  it('a power station burns coal as the lines ask, and goes out without any', () => {
    const { r, g, put } = build(), p = put('plant'); const L = ['coldstore', 'radar', 'hut', 'hut'].map(k => put(k)); put('pylon'); put('pylon'); g.assignJobs(); const run = (n: number) => { for (let q = 0; q < n * DAY * 10; q++) { g.res.food = 300; g.update(0.1); r.tick(0.1 / DAY); } };
    for (const k in g.res) g.res[k] = 300; const had = g.res.coal; run(0.6); const burnt = had - g.res.coal; expect(g.assigned(p)).toBeGreaterThan(0); expect(p.make).toBeGreaterThan(0.5); expect(burnt).toBeGreaterThan(0.1); expect(L.length).toBe(4);
    g.res.coal = 0; g.res.wood = 0; for (let q = 0; q < DAY * 3; q++) { g.res.coal = 0; g.res.wood = 0; g.update(0.1); } expect(p.make).toBeLessThan(0.3);
  });
  it('a village saved with wind turbines or sun panels loads, and gets what they cost back', () => {
    const { r, g, put } = build(), h = put('hut'), w = put('coldstore'); const d = JSON.parse(JSON.stringify(r.save())); const snap = d.towns.find((T: any) => T.id === d.here).snap, iron = snap.res.iron; snap.buildings.find((b: any) => b.id === h.id).kind = 'turbine'; snap.buildings.find((b: any) => b.id === w.id).kind = 'solar'; snap.known = { ...snap.known, vane: true, solar: true }; delete snap.known.hydro; delete snap.known.plant;
    const back = Realm.load(d); expect(back.game.byId(h.id)).toBeFalsy(); expect(back.game.res.iron).toBeCloseTo(iron + 40, 0); expect(back.game.known.hydro).toBeTruthy(); expect(back.game.known.plant).toBeTruthy(); for (let q = 0; q < 50; q++) { back.game.update(0.1); back.tick(0.1 / DAY); } expect(retire({ buildings: [], known: {} }).buildings).toEqual([]);
  });
});
