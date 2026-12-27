import { describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { DAY, Game } from '../public/highwater/js/village.js';
// @ts-expect-error untyped module
import { BUILD, LORE, unlearned } from '../public/highwater/js/defs.js';
// @ts-expect-error untyped module
import { KEEP, STALLS, level, money, priceOf, shut, standAt } from '../public/highwater/js/market.js';

/** A village of about thirty with a kept market, in fair weather. */
const town = (coin: boolean, seed = 5) => {
  const g = new Game(seed); g.era = 2; for (const k in g.res) g.res[k] = 300; g.res.coin = 0; if (coin) { g.lore = 99; g.learn('coin'); } while (g.pop < 30) g.addPerson(g.hearth.x + 1, g.hearth.z + 4);
  const h = g.terrain.home; let b: any = null; for (let z = -16; z < 16 && !b; z++) for (let x = -16; x < 16 && !b; x++) if (g.canPlace('market', h.x + x, h.z + z).ok) b = g.place('market', h.x + x, h.z + z, 1); b.prog = 1; g.bmap = new Map(g.buildings.map((q: any) => [q.id, q])); g.assignJobs(); return { g, b };
};
const calm = (g: any) => { const w = g.weather, was = w.update.bind(w); w.update = (...a: any[]) => { const r = was(...a); Object.assign(w.now, { rain: 0, snow: 0, dust: 0, wind: 8, temp: 18, bolt: 0, glaze: 0 }); w.gust = 12; w.cells = []; w.twister = null; return r; }; };
const run = (g: any, days: number, each?: () => void) => { for (let k = 0; k < days * DAY * 10; k++) { g.res.food = Math.max(g.res.food, 300); g.update(0.1); each?.(); } };

describe('Highwater: market days', () => {
  it('people stand on both sides of the stalls and deals are struck', () => {
    const { g, b } = town(false); calm(g); let sell = 0, buy = 0, far = 0; run(g, 1.6, () => { for (const p of g.people) if (p.at === 'shop' && p.visit) { p.visit.role === 'sell' ? sell++ : buy++; if (p.x < b.x - 0.6 || p.x > b.x + b.w + 0.6 || p.z < b.z - 0.6 || p.z > b.z + b.d + 0.6) far++; } });
    expect(sell).toBeGreaterThan(50); expect(buy).toBeGreaterThan(30); expect(far).toBe(0); expect(g.stats.deals).toBeGreaterThan(1); expect(g.bustle).toBeGreaterThan(0); expect(g.deals.length).toBeLessThanOrEqual(5);
  });
  it('coin finds far more people what they want than swapping does', () => {
    const rate = (coin: boolean) => { let came = 0, done = 0; for (const seed of [5, 11]) { const { g } = town(coin, seed); calm(g); let day = -1, last = { came: 0, done: 0 }; run(g, 1.8, () => { if (g.fairs && g.fairs.day !== day) { came += last.came; done += last.done; day = g.fairs.day; } if (g.fairs) last = { ...g.fairs }; }); came += last.came; done += last.done; } return done / came; };
    const swap = rate(false), pay = rate(true); expect(swap).toBeGreaterThan(0.05); expect(pay).toBeGreaterThan(swap * 1.4);
  });
  it('trade moves coins about and never makes or loses any', () => {
    const { g } = town(true); calm(g); g.caravans = []; expect(g.res.coin).toBe(200); g.res.coin = 800; const was = money(g), pop = g.pop; g.arriveT = 1e9; run(g, 2); expect(g.pop).toBeGreaterThanOrEqual(pop); expect(money(g)).toBeCloseTo(was, 5); expect(g.res.coin).toBeLessThan(800); expect(g.res.coin).toBeGreaterThanOrEqual(KEEP - 0.01); expect(g.stats.deals).toBeGreaterThan(5); expect(g.paid).toBeGreaterThan(0);
  });
  it('storms, dark, danger and an empty post shut the stalls and send everyone away', () => {
    const { g, b } = town(true); g.weather.now = { ...g.weather.now, rain: 0, snow: 0, dust: 0, temp: 18 }; g.weather.gust = 10; g.t = Math.floor(g.t) + 0.5; expect(shut(g, b)).toBe('');
    g.weather.now.rain = 0.6; expect(shut(g, b)).toContain('Rained'); g.weather.now.rain = 0; g.weather.gust = 60; expect(shut(g, b)).toContain('windy'); g.weather.gust = 10; g.bell = true; expect(shut(g, b)).toContain('danger'); const p = g.people[0]; p.visit = { m: b.id, role: 'sell', k: 0, side: 0 }; g.mart = { open: [b.id] }; expect(standAt(g, p)).toBeNull(); expect(p.visit).toBeNull(); g.bell = false;
    for (const q of g.people) if (q.job === b.id) q.job = 0; expect(shut(g, b)).toContain('keeps'); });
  it('scarce goods and too much coin both raise prices', () => { const { g } = town(true); const base = priceOf(g, 'cloth'); g.res.cloth = 4; expect(priceOf(g, 'cloth')).toBeGreaterThan(base); g.res.cloth = 300; for (const p of g.people) p.purse = 120; expect(level(g)).toBeGreaterThan(4); expect(priceOf(g, 'cloth')).toBeGreaterThan(base * 4); });
  it('the mint waits for the lore, and coin opens new trade abroad', () => {
    expect(unlearned({}, 'mint')).toBe('coin'); expect(LORE.coin.cost).toBeGreaterThan(5); const { g } = town(false); expect(g.canPlace('mint', g.terrain.home.x, g.terrain.home.z).ok).toBe(false); expect(g.folk[0].offers.some((o: any) => o.give === 'coin' || o.get === 'coin')).toBe(false);
    g.lore = 99; g.learn('coin'); for (const f of g.folk) { expect(f.offers.some((o: any) => o.get === 'coin' && o.b > 5)).toBe(true); expect(f.offers.some((o: any) => o.give === 'coin' && o.b >= 1)).toBe(true); } });
  it('every stall has room inside the square, whichever way it is turned', () => {
    const { g, b } = town(true); g.mart = { open: [b.id] }; for (let rot = 0; rot < 4; rot++) { b.rot = rot; b.w = BUILD.market[rot % 2 ? 'd' : 'w']; b.d = BUILD.market[rot % 2 ? 'w' : 'd']; for (let k = 0; k < STALLS.length; k++) for (const [role, side] of [['sell', 0], ['buy', -1], ['buy', 1]]) { const q = standAt(g, { visit: { m: b.id, role, k, side } }); expect(q.x).toBeGreaterThan(b.x); expect(q.x).toBeLessThan(b.x + b.w); expect(q.z).toBeGreaterThan(b.z); expect(q.z).toBeLessThan(b.z + b.d); } }
  });
  it('purses, pay and deals survive a save', () => { const { g } = town(true); g.people[0].purse = 7.5; g.wage = 3; g.deals = [{ t: 1, to: 'A', from: 'B', k: 'food', price: 2 }]; const d = Game.load(JSON.parse(JSON.stringify(g.save()))); expect(d.people[0].purse).toBe(7.5); expect(d.wage).toBe(3); expect(d.res.coin).toBe(200); expect(d.deals[0].price).toBe(2); });
});
