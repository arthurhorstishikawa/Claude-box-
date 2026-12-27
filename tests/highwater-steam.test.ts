import { describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { DAY, Game } from '../public/highwater/js/village.js';
// @ts-expect-error untyped module
import { BUILD, LORE, unlearned } from '../public/highwater/js/defs.js';
// @ts-expect-error untyped module
import { gate, hoses, lateShift, litAt, merry, rowers, setGate, stoke } from '../public/highwater/js/engines.js';
// @ts-expect-error untyped module
import { HORIZON } from '../public/highwater/js/weather.js';
// @ts-expect-error untyped module
import { KIND, N, idx } from '../public/highwater/js/terrain.js';

const wise = (seed = 5) => { const g = new Game(seed); g.era = 9; for (const k in LORE) g.known[k] = true; for (const k in g.res) g.res[k] = 400; while (g.pop < 24) g.addPerson(g.hearth.x + 1, g.hearth.z + 4); return g; };
const put = (g: any, kind: string) => { const h = g.terrain.home; for (let r = 2; r < 50; r++) for (let a = 0; a < 40; a++) { const x = h.x + Math.cos(a / 40 * 6.283) * r, z = h.z + Math.sin(a / 40 * 6.283) * r; if (!g.canPlace(kind, x, z).ok) continue; for (const k in g.res) g.res[k] = Math.max(400, g.res[k]); const b = g.place(kind, x, z); b.prog = 1; g.bmap = new Map(g.buildings.map((q: any) => [q.id, q])); return b; } throw new Error('no room for ' + kind); };
const man = (g: any, b: any, n = 1) => { const L = g.people.filter((p: any) => !p.job && !p.up === false || !p.job).slice(0, n); for (const p of L) p.job = b.id; };
/** A dry trench on high ground with a gate in the middle of it. */
const trench = (g: any) => { const T = g.terrain, h = T.home; for (let z = 6; z < N - 6; z++) for (let x = 6; x < N - 12; x++) { let ok = Math.abs(x - h.x) + Math.abs(z - h.z) > 14; for (let b = -2; b <= 2 && ok; b++) for (let a = -2; a <= 8 && ok; a++) { const i = idx(x + a, z + b); ok = !g.occ[i] && T.kind[i] === KIND.GRASS && T.base[i] === T.base[idx(x, z)] && T.bed[i] === T.base[i] && g.water.h[i] < 0.01; } if (!ok) continue; for (let a = 0; a < 7; a++) T.bed[idx(x + a, z)] = T.base[idx(x, z)] - 1.5; g.water.touch(); const b = g.place('sluice', x + 3, z); b.prog = 1; g.bmap = new Map(g.buildings.map((q: any) => [q.id, q])); return { b, x, z }; } throw new Error('no flat ground'); };
const sum = (g: any, x: number, z: number, a: number, b: number) => { let s = 0; for (let k = a; k <= b; k++) s += g.water.h[idx(x + k, z)]; return s; };

describe('Highwater: steam, light and gates', () => {
  it('each new building waits for its lore, and lore builds on lore', () => {
    for (const [k, l] of Object.entries({ engine: 'steam', dynamo: 'spark', sluice: 'gate', balloon: 'balloon', dome: 'cement' })) expect(unlearned({}, k)).toBe(l);
    const g = new Game(5); g.lore = 200; expect(g.learn('spark')).toBe(false); expect(g.learn('steam')).toBe(false); expect(g.lore).toBe(200); expect(g.learn('gears') && g.learn('steam') && g.learn('spark')).toBe(true);
  });
  it('an engine turns a shaft in calm and frost on coal, then wood, then not at all', () => {
    const g = wise(), b = put(g, 'engine'); man(g, b); const step = (o = {}) => { Object.assign(g.weather.now, { wind: 0, temp: -20 }, o); for (let k = 0; k < 60; k++) g.economy(0.006); }; g.res.coal = 50; step(); expect(b.power).toBeGreaterThan(0.8); expect(g.res.coal).toBeLessThan(50);
    expect(stoke({ coal: 0, wood: 400 }, 1)).toBe(true); expect(stoke({ coal: 0, wood: 21 }, 1)).toBe(false); g.res.coal = 0; g.res.wood = 10; step({ temp: 20 }); expect(b.power).toBeLessThan(0.1); expect(b.lack).toBeTruthy();
  });
  it('a closed gate holds water back on one side, an open one lets it level out, and neither loses any', () => {
    const g = wise(), { b, x, z } = trench(g), W = g.water; W.infiltrate = false; expect(b.top).toBeGreaterThanOrEqual(b.land + 1); b.mode = 'shut'; g.workGate(b); for (let k = 0; k < 3; k++) W.h[idx(x + k, z)] = 1.2; const was = sum(g, x, z, 0, 6); W.touch(); W.inflow = 0; W.advance(40, 400);
    expect(sum(g, x, z, 4, 6)).toBeLessThan(0.01); expect(sum(g, x, z, 0, 2)).toBeCloseTo(was, 1); b.mode = 'open'; g.workGate(b); W.advance(120, 900); expect(sum(g, x, z, 4, 6)).toBeGreaterThan(was * 0.3); expect(sum(g, x, z, 0, 6)).toBeCloseTo(was, 1);
    const all = sum(g, x, z, 0, 6); setGate(g, b, true); expect(sum(g, x, z, 0, 6)).toBeCloseTo(all, 5); expect(W.h[idx(x + 3, z)]).toBe(0); g.remove(b); expect(g.terrain.bed[idx(x + 3, z)]).toBe(b.low);
  });
  it('left to itself a gate drops before the banks are full and lifts once the water is down', () => { const g = wise(), { b, x, z } = trench(g), i = idx(x + 2, z); g.water.h[i] = 1.4; gate(g, b); expect(b.shut).toBe(true); g.water.h[i] = 1; gate(g, b); expect(b.shut).toBe(true); g.water.h[i] = 0.5; gate(g, b); expect(b.shut).toBe(false); });
  it('a gate needs a ditch, and a shut one survives a save', () => { const g = wise(); expect(g.canPlace('sluice', g.terrain.home.x + 6, g.terrain.home.z).ok).toBe(false); const { b, x, z } = trench(g); b.mode = 'shut'; g.workGate(b); const d = Game.load(JSON.parse(JSON.stringify(g.save()))), q = d.buildings.find((o: any) => o.kind === 'sluice'); expect(q.shut).toBe(true); expect(d.terrain.bed[idx(x + 3, z)]).toBeCloseTo(b.top, 0); });
  it('light lets workshops run late, and ice brings its lines down until they are mended', () => {
    const g = wise(), d = put(g, 'dynamo'), s = put(g, 'weaver'), p = g.people[0]; d.drive = 1; d.on = true; p.job = s.id; expect(litAt(g, s.x, s.z)).toBe(true); const at = (f: number) => { g.t = Math.floor(g.t) + f; return lateShift(g, p); }; expect(Math.abs(g.dayFrac - (g.t % 1))).toBeLessThan(1e-6); expect(at(0.93)).toBe(true); expect(at(0.99)).toBe(false); expect(at(0.05)).toBe(false); expect(at(0.14)).toBe(true); d.on = false; expect(at(0.93)).toBe(false);
    g.t = Math.floor(g.t) + 0.5; g.ice = 1.4; for (let k = 0; k < 400 && !d.down; k++) { g.weather.gust = 20; g.economy(0.006); } expect(d.down).toBeGreaterThan(0); g.ice = 0; for (let k = 0; k < 400 && d.down; k++) { g.t = Math.floor(g.t) + 0.5; g.weather.gust = 20; g.economy(0.006); } expect(d.down).toBe(0);
  });
  it('a balloon adds a step to the forecasters’ skill, and there is an answer for every step', () => { expect(HORIZON.length).toBe(5); for (let k = 1; k < 5; k++) expect(HORIZON[k]).toBeGreaterThan(HORIZON[k - 1]); const g = wise(); put(g, 'sky'); const was = g.skill, b = put(g, 'balloon'); expect(g.skill).toBe(was); b.flown = g.t; expect(g.skill).toBe(was + 1); expect(g.weather.forecast(g.t, 4, 3, 12).length).toBe(37); g.t += 2; expect(g.skill).toBe(was); });
  it('fire hands kill a fire that buckets would not', () => {
    const burn = (hall: boolean) => { const g = wise(), h = put(g, 'hut'), c = g.center(h); if (hall) man(g, put(g, 'firehall'), 2); g.weather.now.rain = g.weather.now.snow = 0; g.weather.now.temp = 15; g.fires = []; g.ignite({ b: h, x: c.x, z: c.z }); let k = 0; for (; k < 60 && g.fires.length; k++) g.updateFires(0.006); return [k, h.hp]; };
    const a = burn(false), b = burn(true); expect(b[0]).toBeLessThan(60); expect(b[1]).toBeGreaterThan(a[1]); const g = wise(); expect(hoses(g, { x: 1, z: 1 })).toBe(0); });
  it('rowers fetch someone from the river alive', () => { const g = wise(), b = put(g, 'boathouse'); man(g, b); const p = g.people.find((q: any) => !q.job), T = g.terrain; p.swept = true; p.x = T.riverX(b.z + 8); p.z = b.z + 8; g.weather.gust = 20; let k = 0; for (; k < 900 && !g.stats.rescued; k++) rowers(g, 0.05); expect(g.stats.rescued).toBe(1); expect(p.swept || p.aboard || p.boat).toBeFalsy(); expect(Math.hypot(p.x - b.x, p.z - b.z)).toBeLessThan(8); expect(k * 0.05).toBeLessThan(DAY / 2); expect(g.boats.length).toBe(0); });
  it('a tavern cheers most in foul weather, and coal spares the woodpile', () => { expect(merry([{ kind: 'tavern', prog: 1, open: 2 }])).toBeGreaterThan(merry([{ kind: 'tavern', prog: 1, open: 1 }])); const cold = (coal: number) => { const g = wise(); g.res.coal = coal; Object.assign(g.weather.now, { temp: -10, rain: 0, snow: 0 }); for (let k = 0; k < 40; k++) g.economy(0.006); return 400 - g.res.wood; }; expect(cold(200)).toBeLessThan(cold(0)); });
  it('a dome outlasts any gale', () => { for (const k in BUILD) if (BUILD[k].house && k !== 'dome') expect(BUILD.dome.resist).toBeGreaterThan(BUILD[k].resist + 60); });
});
