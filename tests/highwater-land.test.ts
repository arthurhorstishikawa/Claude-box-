import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS game modules
import { DAY, Game } from '../public/highwater/js/village.js';
// @ts-expect-error plain JS game modules
import { BEASTS, lieFallow, mendSoil, reaped, runout, sicken, slip, slopes, tend, watchHills } from '../public/highwater/js/land.js';
// @ts-expect-error plain JS game modules
import { N } from '../public/highwater/js/terrain.js';
// @ts-expect-error plain JS game modules
import { Rng } from '../public/highwater/js/util.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
const day = { temp: 16, rain: 0, wet: 0.4, snow: 0, hands: 1, bell: false, gust: 10, hail: 0, flood: 0, season: 1, year: 0 };
const run = (b: any, e: any, days: number, feed = (n: number) => n) => { const o = { food: 0, wool: 0, lost: 0 }; for (let t = 0; t < days; t += 0.02) { const r = tend(b, { ...day, ...e }, 0.02, feed); o.food += r.food; o.wool += r.wool; o.lost += r.lost; } return o; };
const spot = (g: any, k: string) => { const h = g.terrain.home; let best: any = null, bd = 1e9; for (let z = 4; z < N - 6; z++) for (let x = 4; x < N - 6; x++) { const d = Math.hypot(x - h.x, z - h.z); if (d < bd && g.canPlace(k, x, z).ok) { bd = d; best = [x, z]; } } return best; };

describe('Highwater soil', () => {
  it('harvests wear a field out, and a rest under clover brings it back and sows it again', () => {
    const b: any = { fert: 0.9, want: 2, grow: 0.5 }; for (let k = 0; k < 4; k++) reaped(b); expect(b.fert).toBeLessThan(0.55);
    lieFallow(b); expect(b.want).toBe(0); let days = 0; while (!mendSoil(b, 0.05, false) && days < 20) days += 0.05;
    expect(days).toBeGreaterThan(2); expect(days).toBeLessThan(8); expect(b.rest).toBe(false); expect(b.want).toBe(2);
  });
});

describe('Highwater flocks', () => {
  it('a tended flock gives milk, wool in spring and lambs; an untended one gives nothing', () => {
    const a: any = {}, s = run(a, { season: 0 }, 6); expect(s.food).toBeGreaterThan(0.5); expect(s.wool).toBeGreaterThan(3); expect(a.herd).toBeGreaterThan(BEASTS.sheep.start);
    const u: any = {}, t = run(u, { season: 0, hands: 0 }, 6); expect(t.food).toBe(0); expect(t.wool).toBe(0);
  });
  it('summer hay carries it through the snow, and without hay or grain it starves', () => {
    const b: any = { herd: 12 }; run(b, {}, 7); expect(b.hay).toBeGreaterThan(4); const before = b.herd;
    expect(run(b, { season: 3, temp: -4, snow: 0.8 }, 5, () => 0).lost).toBe(0); expect(b.herd).toBe(before);
    expect(run({ herd: 12, hay: 0 }, { season: 3, temp: -4, snow: 0.8 }, 8, () => 0).lost).toBeGreaterThan(3);
  });
  it('a flood drowns many, and a herder saves most of them', () => {
    expect(run({ herd: 12 }, { flood: 0.8, hands: 0 }, 0.4).lost).toBeGreaterThan(run({ herd: 12 }, { flood: 0.8 }, 0.4).lost);
  });
});

describe('Highwater fever', () => {
  const plague = (e: any) => { const o: any = { bug: 0, people: Array.from({ length: 40 }, (_, id) => ({ id, hp: 1, born: -72 })) }, r = new Rng(4), ever = new Set(); for (let t = 0; t < 14; t += 0.02) { sicken(o, { foul: t < 1 ? 0.9 : 0, clean: 0, heal: 0, t, ...e }, 0.02, r, (p: any, n: number) => { p.hp -= n; }); for (const p of o.people) if (p.sick > 0) ever.add(p.id); } return { ever: ever.size, low: Math.min(...o.people.map((p: any) => p.hp)), bug: o.bug, still: o.people.filter((p: any) => p.sick > 0).length }; };
  it('comes with fouled water, spares the healthy, and passes', () => {
    const p = plague({}); expect(p.ever).toBeGreaterThan(6); expect(p.low).toBeGreaterThan(0.2); expect(p.still).toBeLessThan(5); expect(p.bug).toBeLessThan(0.05);
    expect(plague({ foul: 0 }).ever).toBe(0);
  });
  it('clean water and a healer hold it down', () => { expect(plague({ clean: 0.8, heal: 1 }).ever).toBeLessThan(plague({}).ever * 0.5); });
});

describe('Highwater hillsides', () => {
  const g = new Game(100733), S = slopes(g);
  const start = [...S.list].sort((a: number, b: number) => S.score[b] - S.score[a]).find((i: number) => runout(g.terrain, i).length > 6) as number;
  it('steep bare ground can slip, planted ground holds, and the soil only ever runs downhill', () => {
    expect(S.list.length).toBeGreaterThan(50); const P = runout(g.terrain, start); for (let k = 1; k < P.length; k++) expect(g.terrain.base[P[k]]).toBeLessThan(g.terrain.base[P[k - 1]] + 0.051);
    const h = new Game(100733), x = start % N, z = (start / N) | 0; for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) if (h.canPlant(x + a, z + b)) h.trees.push({ x: x + a, z: z + b, size: 1, alive: true, type: 0 });
    expect(slopes(h).score[start]).toBeLessThan(S.score[start] * 0.4);
  });
  it('a slip moves the ground, buries what is below, and is still there after a save', () => {
    const was = g.terrain.base.slice(), R = slip(g, start, 1); expect(R).toBeTruthy(); expect(g.terrain.base[start]).toBeLessThan(was[start]); expect(g.scars.length).toBeGreaterThan(5);
    const k = Game.load(JSON.parse(JSON.stringify(g.save()))); expect(k.scars.length).toBe(g.scars.length); expect(k.terrain.kind[g.scars[0][0]]).toBe(4); expect(Math.abs(k.terrain.base[start] - g.terrain.base[start])).toBeLessThan(0.2);
    expect(Number.isFinite(k.pop)).toBe(true); for (let i = 0; i < 40; i++) k.update(0.1);
  });
  it('gives warning before the hill above a building goes', () => {
    const h = new Game(100733), T = slopes(h).threat; let at: any = null; for (let z = 6; z < N - 8 && !at; z++) for (let x = 6; x < N - 8 && !at; x++) if (T[z * N + x] > 0.6 && h.canPlace('tent', x, z).ok) at = [x, z];
    expect(at).toBeTruthy(); const b = h.place('tent', at[0], at[1]); b.prog = 1; h._hill = null; const heard: any[] = []; h.on((t: string, d: any) => { if (t === 'creak') heard.push(d.b.kind); });
    for (let k = 0; k < 60; k++) watchHills(h, 0.02, 0.9, 0); expect(heard).toEqual(['tent']);
  });
  it('dry hills never move', () => { const h = new Game(100733); let slid = 0; h.on((t: string) => { if (t === 'slide') slid++; }); h.soak = 0.3; for (let i = 0; i < 40; i++) h.livingLand(0.01); expect(slid).toBe(0); });
});

describe('Highwater living land in play', () => {
  it('a fold can be built, worked, swapped, saved and loaded, and people plant trees', () => {
    const g = new Game(3); g.res.wood = 200; g.res.food = 200; const [x, z] = spot(g, 'fold'), b = g.place('fold', x, z); b.prog = 1; g.assignJobs();
    const t = g.t; for (let q = 6; q < N - 6 && g.works.length < 3; q++) for (let a = 6; a < N - 6 && g.works.length < 3; a++) if (Math.hypot(a - g.hearth.x, q - g.hearth.z) < 14) g.earthwork(a, q, 'plant');
    expect(g.works.length).toBe(3); while (g.t < t + 1) g.update(DAY / 400); expect(b.herd).toBeGreaterThan(0); expect(g.stats.planted).toBeGreaterThan(0);
    expect(g.swapHerd(b, 'cattle')).toBe(true); expect(b.herd).toBeLessThanOrEqual(BEASTS.cattle.max);
    const k = Game.load(JSON.parse(JSON.stringify(g.save()))); expect(k.buildings.find((q: any) => q.kind === 'fold').beast).toBe('cattle');
  });
});
