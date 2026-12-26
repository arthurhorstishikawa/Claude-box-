import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS game modules
import { Realm } from '../public/highwater/js/region.js';
// @ts-expect-error plain JS game modules
import { DAY } from '../public/highwater/js/village.js';
// @ts-expect-error plain JS game modules
import { appeal, call, callCost, cannotCall, mostCalled } from '../public/highwater/js/moves.js';
// @ts-expect-error plain JS game modules
import { PACE, birthRate, cradle, yearLine } from '../public/highwater/js/people.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
const start = (homes = 4, seed = 5) => {
  const r: any = new Realm(seed), g = r.game, h = g.terrain.home; let n = 0; g.raidT = 999;
  for (let q = 5; q < 40 && n < homes; q++) for (let a = 0; a < 30 && n < homes; a++) { const b = g.place('longhouse', h.x + Math.cos(a / 4.8) * q, h.z + Math.sin(a / 4.8) * q, 0, true); if (b) { b.prog = 1; n++; } }
  g.bmap = new Map(g.buildings.map((b: any) => [b.id, b])); for (const k in g.res) g.res[k] = 80; g.t = 8.35;
  const run = (days: number, stop = () => false) => { const end = g.t + days; while (g.t < end && !stop()) { g.weather.systems.length = 0; g.weather.head = g.weather.nextFront = 9999; g.res.food = Math.max(g.res.food, 80); g.res.wood = 80; g.spirit = 0.9; g.update(0.1); r.tick(0.1 / DAY); } };
  return { r, g, run };
};

describe('Highwater: inviting people', () => {
  it('someone walks to a neighbour, is away for days, and comes back with people that the neighbour loses', () => {
    const { r, g, run } = start(); g.arriveT = 999; const V = r.village('saltmere'); V.pop = 60; V.mood = 'flood'; g.folk.find((f: any) => f.id === 'saltmere').rel = 0.8; const food = g.res.food, ids = new Set(g.people.map((p: any) => p.id));
    expect(call(g, r, 'saltmere', 4)).toBe(''); expect(g.res.food).toBe(food - callCost(4).food); const c = g.caravans[0], who = g.people.find((p: any) => p.trip === c.id); expect(who.name).toBe(c.call.who); expect(cannotCall(g, 'far', 2)).toMatch(/still on the road/);
    run(2, () => who.away); expect(who.away).toBe(true); const was = V.pop, t = g.t; run(8, () => !g.caravans.length); expect(g.t - t).toBeGreaterThan(0.8); expect(who.away).toBe(false); expect(who.trip).toBe(0);
    const came = g.people.filter((p: any) => !ids.has(p.id) && /^Came from Saltmere/.test(p.log[0]?.[1])); expect(came.length).toBeGreaterThan(0); expect(came.length).toBeLessThanOrEqual(4); expect(V.pop).toBeLessThanOrEqual(was - came.length + 2); expect(cannotCall(g, 'saltmere', 2)).toMatch(/Asked lately/);
  }, 60000);
  it('distant lands can be asked too, and a save in the middle loses nobody', () => {
    const { r, g } = start(); expect(call(g, r, 'far', 3)).toBe(''); const L: any = Realm.load(JSON.parse(JSON.stringify(r.save()))), q = L.game; expect(q.caravans[0].call.n).toBe(3); expect(q.calls.far).toBeCloseTo(g.t, 1);
    const pop = q.pop; q.arriveT = 999; for (let k = 0; k < 9 * DAY * 10 && q.caravans.length; k++) { q.weather.systems.length = 0; q.weather.head = q.weather.nextFront = 9999; q.res.food = 80; q.res.wood = 80; q.spirit = 0.9; q.update(0.1); L.tick(0.1 / DAY); } expect(q.caravans.length).toBe(0); expect(q.pop).toBeGreaterThan(pop);
  }, 60000);
  it('needs homes, food and open gates, and a poor life convinces few', () => {
    const { r, g } = start(); const good = appeal(g, r, 'far'); g.res.food = 5; g.spirit = 0.1; expect(appeal(g, r, 'far')).toBeLessThan(good); expect(cannotCall(g, 'far', 3)).toMatch(/food/); g.res.food = 80; g.laws = ['closed']; expect(cannotCall(g, 'far', 3)).toMatch(/gates/); g.laws = []; expect(cannotCall(g, 'far', 3)).toBe('');
    while (g.pop < g.housing) g.addPerson(g.hearth.x, g.hearth.z + 4); expect(mostCalled(g)).toBe(0); expect(call(g, r, 'far', 3)).toMatch(/home/);
  });
});

describe('Highwater: counting births', () => {
  it('works out births for every hundred people in a year, and says nothing from too little', () => {
    const s: any = {}, e = yearLine(s, 30); expect(e.y).toBe(1); expect(birthRate(e)).toBeNull(); e.pd = 50 * 24; e.born = 3; expect(birthRate(e)).toBeCloseTo(6); expect(yearLine(s, 47)).toBe(e); expect(yearLine(s, 48)).not.toBe(e); expect(birthRate({ y: 0, born: 4, died: 0, came: 0 })).toBeNull();
  });
  it('sorts couples by what keeps them from having a child, and names what stops everyone', () => {
    const t = 100, P = (id: number, name: string, age: number, more = {}) => ({ id, name, born: t - age / PACE, hp: 1, ...more }), L = [P(1, 'A', 25, { mate: 'B' }), P(2, 'B', 25, { mate: 'A' }), P(3, 'C', 30, { mate: 'D' }), P(4, 'D', 30, { mate: 'C' }), P(5, 'E', 0.5, { par: ['C', 'D'] }), P(6, 'F', 50, { mate: 'G' }), P(7, 'G', 40, { mate: 'F' }), P(8, 'H', 20)], at = { t, room: 5, fed: true, spirit: 0.8 };
    const c = cradle(L, at); expect([c.pairs, c.able, c.nursing, c.old, c.single]).toEqual([3, 1, 1, 1, 1]); expect(c.hope).toBeGreaterThan(1); expect(cradle(L, { ...at, room: 0 }).stop).toEqual(['room']); expect(cradle(L, { ...at, fed: false, spirit: 0.3 }).stop).toEqual(['food', 'spirit']); expect(cradle(L, { ...at, room: 0 }).hope).toBe(0);
  });
  it('the forecast is close to what really happens, and the year adds up', () => {
    let hope = 0, born = 0; for (const seed of [5, 9, 12]) { const { g, run } = start(8, seed); g.arriveT = g.moveT = 999; g.laws = ['closed']; for (const p of g.people) p.born = g.t - 22 / PACE; g.people.slice(0, 8).forEach((p: any, i: number, a: any[]) => { p.mate = a[i ^ 1]?.name; }); const c = cradle(g.people, g.lot); hope += c.hope / 3; const was = g.stats.born || 0; run(8); born += (g.stats.born || 0) - was; const e = g.stats.census; expect(e.reduce((s: number, q: any) => s + q.born, 0)).toBe(g.stats.born || 0); expect(e.reduce((s: number, q: any) => s + q.pd, 0)).toBeGreaterThan(7 * 8); }
    expect(born).toBeGreaterThan(hope * 0.4); expect(born).toBeLessThan(hope * 2);
  }, 90000);
});
