import { beforeAll, describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { DAY, Game } from '../public/highwater/js/village.js';
// @ts-expect-error untyped module
import { RENT, free, hint, priceAll, priceAt, priceUnder, pull, rentOf, right, tierOf, worthOf } from '../public/highwater/js/rents.js';
// @ts-expect-error untyped module
import { money } from '../public/highwater/js/market.js';
// @ts-expect-error untyped module
import { BUILD } from '../public/highwater/js/defs.js';

let marks: any;
beforeAll(async () => { (globalThis as any).window ??= {}; // @ts-expect-error untyped module
  ({ marks } = await import('../public/highwater/js/marks.js')); });
const N = 128;
const town = (n = 4, coin = true) => {
  const g = new Game(5), h = g.terrain.home; if (coin) { g.known.coin = true; g.res.coin = 400; g.wage = 6; } g.arriveT = 1e9;
  const put = (k: string, ok = (_: any) => true) => { for (const r in g.res) if (r !== 'coin') g.res[r] = 400; for (let q = 4; q < 45; q++) for (let a = 0; a < 60; a++) { const x = h.x + Math.cos(a / 9.5) * q, z = h.z + Math.sin(a / 9.5) * q, f = g.canPlace(k, x, z); if (f.ok && ok(f)) { const b = g.place(k, x, z); b.prog = 1; return b; } } throw new Error('no room for ' + k); };
  const huts = Array.from({ length: n }, () => put('hut')); return { g, put, huts };
};
const run = (g: any, days: number) => { for (let k = 0; k < days * DAY * 10; k++) { g.res.food = 300; g.res.wood = 200; g.weather.systems.length = 0; g.update(0.1); } };
const homes = (g: any) => g.buildings.filter((b: any) => BUILD[b.kind].house);

describe('Highwater: what a home costs', () => {
  it('needs coinage, and homes are free until a price is set', () => {
    const { g, huts } = town(2, false); expect(priceAt(g, 40, 40, 2)).toBe(false); expect(priceAll(g)).toBe(false); expect(rentOf(g, huts[0])).toBe(0);
    const t = town(2); expect(rentOf(t.g, t.huts[0])).toBe(0); expect(priceUnder(t.g, t.huts[0], 2)).toBe(true); expect(rentOf(t.g, t.huts[0])).toBe(RENT[2]); expect(tierOf(t.g, t.huts[1])).toBe(1); free(t.g); expect(rentOf(t.g, t.huts[0])).toBe(0);
  });
  it('hints say cheap where it floods, and worth more where it is dry and near the market', () => {
    const { g, put } = town(1); g.risk = new Float32Array(N * N); const at = { x: Math.round(g.hearth.x + 3), z: Math.round(g.hearth.z + 5), w: 3, d: 3 }, dry = worthOf(g, at).v; put('market'); put('well');
    for (let z = at.z; z < at.z + 3; z++) for (let x = at.x; x < at.x + 3; x++) g.risk[z * N + x] = 0.95; const h = hint(g, at); expect(h.tier).toBe(0); expect(h.text).toMatch(/cheap.*floods in most wet years/); expect(worthOf(g, at).v).toBeLessThan(dry); g.risk.fill(0); expect(hint(g, at).tier).toBeGreaterThan(0);
    const stilt = { ...at, kind: 'pile', stilts: true }; g.risk.fill(0.95); expect(worthOf(g, stilt).v).toBeGreaterThan(worthOf(g, at).v + 0.5);
  });
  it('rent moves coins from purses to the store, and none are made or lost', () => {
    const { g } = town(5); for (const p of g.people) p.purse = 20; priceAll(g); g.wage = 0; const all = money(g), store = g.res.coin; run(g, 1.5); expect(money(g)).toBeCloseTo(all, 4); expect(g.res.coin).toBeGreaterThan(store + 5); for (const p of g.people) expect(p.purse).toBeGreaterThanOrEqual(0);
  });
  it('whoever cannot pay moves somewhere cheaper, and nobody is put out in the open', () => {
    const { g, huts } = town(4); for (const b of homes(g)) priceUnder(g, b, 2); priceUnder(g, huts[0], 0); priceUnder(g, huts[1], 0); g.wage = 0; for (const p of g.people) { p.purse = 0; p.home = 0; } let k = 0; for (const p of g.people) p.home = huts[2 + (k++ >> 2) % 2].id; g.assignJobs(); const poor = () => g.people.filter((p: any) => tierOf(g, g.byId(p.home)) === 0).length, was = poor();
    run(g, 5); expect(poor()).toBeGreaterThan(was + 2); expect(g.people.every((p: any) => p.home)).toBe(true); const full = new Map(); for (const p of g.people) full.set(p.home, (full.get(p.home) || 0) + 1); for (const b of homes(g)) expect(full.get(b.id) || 0).toBeLessThanOrEqual(BUILD[b.kind].house);
  });
  it('dear homes on poor ground sour people, cheap beds draw newcomers', () => {
    const mood = (tier: number) => { const { g } = town(4); for (const p of g.people) p.purse = 60; g.risk = new Float32Array(N * N).fill(0.95); for (const b of homes(g)) priceUnder(g, b, tier); run(g, 0.3); return g.rentMood; }; expect(mood(2)).toBeLessThan(-0.05); expect(mood(0)).toBeGreaterThanOrEqual(0);
    const { g } = town(4); expect(pull(g)).toBe(1); for (const b of homes(g)) priceUnder(g, b, 2); expect(pull(g)).toBeGreaterThan(1); for (const b of homes(g)) priceUnder(g, b, 0); expect(pull(g)).toBeLessThan(1);
  });
  it('pricing it all gives each home the price it is worth, and it shows on the ground and survives a save', () => {
    const { g } = town(5); priceAll(g); for (const b of homes(g)) expect(tierOf(g, b)).toBe(right(worthOf(g, b).v)); priceAt(g, 40, 60, 2); expect(marks(g, true, null, true).length).toBeGreaterThan(10); expect(marks(g, false, null, false).length).toBe(0);
    const kinds = new Set(marks(g, true, null, true).map((q: any) => q[1])); priceAt(g, 90, 60, 1); expect(tierOf(g, { x: 90, z: 60, w: 1, d: 1 })).toBe(1); for (const m of marks(g, true, null, true)) kinds.add(m[1]); expect(kinds.size).toBeGreaterThanOrEqual(2);
    const d = Game.load(JSON.parse(JSON.stringify(g.save()))); expect(d.rents).toBe(true); expect(Array.from(d.price)).toEqual(Array.from(g.price)); for (const b of homes(g)) expect(rentOf(d, d.byId(b.id))).toBe(rentOf(g, b));
  });
});
