import { describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { Game } from '../public/highwater/js/village.js';
// @ts-expect-error untyped module
import { Realm } from '../public/highwater/js/region.js';
// @ts-expect-error untyped module
import { aim, battle, chance, defence, force, ledgerRaid, marchOut, payOff, soldiers, stepRaid, warClock } from '../public/highwater/js/war.js';

const CALM = { wind: 12, rain: 0, cloud: 0.2, temp: 18, hail: 0, bolt: 0, snow: 0, dust: 0, glaze: 0, jam: 0, up: 0, fog: 0 };
const put = (g: any, kind: string, rot = 0, X?: number, Z?: number) => {
  for (const k in g.res) g.res[k] = 999; const h = g.terrain.home; let best: number[] | null = null, bd = 1e9;
  for (let z = -26; z < 30; z++) for (let x = -26; x < 32; x++) { const d = X === undefined ? Math.hypot(x, z) : Math.hypot(h.x + x - X, h.z + z - Z!); if (d < bd && g.canPlace(kind, h.x + x, h.z + z, rot).ok) { bd = d; best = [h.x + x, h.z + z]; } }
  const b = best && g.place(kind, best[0], best[1], rot); if (!b) throw new Error('no room for ' + kind); b.prog = b.hp = 1; g.bmap = new Map(g.buildings.map((q: any) => [q.id, q])); return b;
};
const town = ({ halls = 0, towers = 0, drill = 0, arms = 0, pop = 36, demo = {} }: any = {}) => {
  const g = new Game(5); g.era = 3; g.t = 9.4; g.weather.systems.length = 0; g.weather.head = 60; g.weather.demo = { ...CALM, ...demo };
  for (let i = 0; i < 4; i++) put(g, 'longhouse'); for (let i = 0; i < halls; i++) put(g, 'guard'); for (let i = 0; i < towers; i++) put(g, 'tower');
  while (g.pop < pop) g.addPerson(g.terrain.home.x, g.terrain.home.z + 3); g.assignJobs(); g.arms = arms; for (const p of g.people) p.drill = drill;
  for (const f of g.folk) { f.rel = 0; f.mood = 'fine'; f.moodT = 99; } for (let i = 0; i < 60; i++) g.update(0.1); Object.assign(g.res, { food: 300, wood: 200, stone: 50, cloth: 40, iron: 10 }); return g;
};
const raid = (g: any, over: any = {}) => {
  g.foe = { name: 'Crow band', side: 'west', n: 20 }; g.raid = { id: 1, by: 'camp', name: 'the Crow band', side: 'west', n: 8, at: 0, ask: { res: 'food', n: 50 }, taken: {}, slain: 0, drowned: 0, burned: 0, ...over };
  let end: any; g.on((t: string, d: any) => { if (t === 'raidover') end = d; }); for (let s = 0; s < 180 && !end; s += 0.08) g.update(0.08); return end;
};

describe('Highwater raids', () => {
  it('rob an unguarded village without wiping it out, and leave', () => {
    const g = town(), pop = g.pop, end = raid(g); expect(end.won).toBe(false); expect(g.pop).toBe(pop);
    const food = end.lost.find((l: any) => l[0] === 'food')[1]; expect(food).toBeGreaterThan(10); expect(food).toBeLessThanOrEqual(110); expect(g.raid).toBeNull(); expect(g.raidT).toBeGreaterThan(g.t + 5);
  });

  it('break on a drilled and armed guard', () => {
    const g = town({ halls: 2, drill: 1, arms: 8 }); expect(soldiers(g)).toHaveLength(8); expect(force(g)).toBeGreaterThan(18);
    const end = raid(g); expect(end.won).toBe(true); expect(end.slain).toBeGreaterThanOrEqual(4); expect(g.stats.repelled).toBe(1);
  });

  it('are scattered by hail and stopped by a river in flood, which wins no glory', () => {
    const hail = town({ demo: { hail: 2.5 } }), a = raid(hail); expect(a.won).toBe(true); expect(hail.stats.repelled).toBeUndefined();
    const g = town(), up = g.weather.update; g.weather.update = function (...q: any[]) { const r = up.apply(this, q); this.discharge = 45; return r; }; expect(raid(g, { side: 'east' }).won).toBe(true);
  });

  it('must break a wall that closes the way, while the tribe walks through it', () => {
    const g = town(), h = g.terrain.home, w = put(g, 'wall', 1, h.x - 10, h.z), side = (foe: boolean) => { g._foe = foe; const c = g.passCost(w.z * 128 + w.x, null, 0); g._foe = false; return c; };
    expect(side(true)).toBeGreaterThan(side(false) + 5); expect(side(false)).toBeLessThan(2);
    g.raid = { id: 1, side: 'west', n: 1, name: 'x', taken: {}, cap: {}, slain: 0, drowned: 0, burned: 0, t0: g.real, ex: 2, ez: 42, units: [{ id: 9999, side: 'foe', x: w.x - 0.5, z: w.z + 1.5, y: 0, hp: 1, mode: 'in', path: [(w.z + 1) * 128 + w.x], pi: 0, wait: 0, stun: 0, goal: g.hearth.id }] };
    const was = w.wall; for (let i = 0; i < 40; i++) stepRaid(g, 0.1); expect(w.wall).toBeLessThan(was);
  });

  it('can be bought off, and the band grows for it', () => {
    const g = town(); g.foe = { name: 'Crow band', side: 'west', n: 10 }; g.raid = { side: 'west', n: 6, name: 'the Crow band', at: g.t + 1, ask: { res: 'food', n: 44 } };
    expect(payOff(g)).toBe(''); expect(g.res.food).toBeCloseTo(256, 0); expect(g.raid).toBeNull(); expect(g.foe.n).toBeGreaterThan(10);
  });

  it('do not set out in a storm, and wait one out on the road', () => {
    const g = town({ demo: { wind: 90 } }); g.foe = { name: 'Crow band', side: 'west', n: 10 }; g.raidT = 0; g.raid = null; g.weather.gust = 90; warClock(g, 0.05); expect(g.raid).toBeNull();
    g.raid = { side: 'west', n: 6, name: 'x', at: g.t + 0.5, ask: { res: 'food', n: 4 } }; const at = g.raid.at; warClock(g, 0.05); expect(g.raid.at).toBeGreaterThan(at);
  });

  it('bad air spoils the bows', () => { expect(aim(CALM, false)).toBeGreaterThan(0.8); for (const w of [{ rain: 0.8 }, { wind: 60 }, { fog: 0.9 }]) expect(aim({ ...CALM, ...w }, false)).toBeLessThan(0.5); expect(chance(20, 10)).toBeGreaterThan(0.7); });
});

describe('Highwater guard abroad', () => {
  it('marches on the camp, and comes home to its own hall', () => {
    const g = town({ halls: 1, drill: 1 }); g.foe = { name: 'Crow band', side: 'west', n: 2.6, seen: true }; g.raidT = 99; expect(marchOut(g, 'camp', 9)).toBe(''); expect(marchOut(g, 'camp', 9)).toMatch(/already/);
    for (let i = 0; i < 400 && g.caravans[0]?.phase === 'out'; i++) g.update(0.1); expect(g.caravans[0].phase).toBe('away'); g.caravans[0].back = g.t; for (let i = 0; i < 1500 && g.caravans.length; i++) g.update(0.1);
    expect(g.caravans).toHaveLength(0); expect(g.people.some((p: any) => p.trip || p.away)).toBe(false); expect(soldiers(g).length).toBeGreaterThanOrEqual(3);
  });

  it('attacking a neighbour costs every friendship and brings them back in force', () => {
    const g = town({ halls: 1, drill: 1 }), c = { id: 1, to: 'hollin', war: true, held: 0 } as any; for (const f of g.folk) f.rel = 0.6; battle(g, c, soldiers(g));
    expect(g.folk[0].rel).toBe(0); expect(g.folk[1].rel).toBeCloseTo(0.35); expect(g.foe.from).toBe('hollin'); expect(g.raidT).toBeLessThan(g.t + 6); expect(defence(g, 'hollin')).toBeGreaterThan(8);
  });

  it('survives saving in the middle of a raid, and older saves have none', () => {
    const g = town({ halls: 1 }); g.foe = { name: 'Crow band', side: 'west', n: 9 }; g.raid = { id: 1, by: 'camp', name: 'the Crow band', side: 'west', n: 6, at: 0, ask: {}, taken: {}, slain: 0, drowned: 0, burned: 0 }; for (let i = 0; i < 60; i++) g.update(0.1);
    const d = JSON.parse(JSON.stringify(g.save())), q = Game.load(d); expect(q.raid.units.length).toBeGreaterThan(0); for (let i = 0; i < 1500 && q.raid; i++) q.update(0.1); expect(q.raid).toBeNull();
    for (const k of ['raid', 'raidT', 'foe', 'arms']) delete d[k]; const o = Game.load(d); for (let i = 0; i < 20; i++) o.update(0.1); expect(o.arms).toBe(0); expect(o.raidT).toBeGreaterThan(o.t); expect(o.raid ?? null).toBeNull();
  });

  it('stewards defend their own villages by the same odds, and leaving mid-raid is no escape', () => {
    const r = new Realm(5); r.arrive({ name: 'Newford', seed: 104733, days: 1, res: { food: 50, wood: 40, cloth: 6 }, people: Array.from({ length: 6 }, (_, i) => ({ name: 'P' + i })) });
    const T = r.towns[1], d = T.snap; let won = 0; for (let i = 0; i < 60; i++) { d.res.food = 100; if (ledgerRaid(d, r.game.rng, CALM, 6, T.W).won) won++; expect(d.res.food).toBeGreaterThan(60); } expect(won).toBeLessThan(10);
    const g = r.game; g.raid = { side: 'west', n: 5, units: [{ side: 'foe' }, { side: 'foe' }, { side: 'foe' }] }; g.res.food = 200; r.visit(T.id); expect(r.towns[0].snap.raid ?? null).toBeNull(); expect(r.towns[0].news[0].text).toMatch(/raiders came/);
  });
});
