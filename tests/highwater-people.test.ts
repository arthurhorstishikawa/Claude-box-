import { describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { Game } from '../public/highwater/js/village.js';
// @ts-expect-error untyped module
import { Realm } from '../public/highwater/js/region.js';
// @ts-expect-error untyped module
import { Rng } from '../public/highwater/js/util.js';
// @ts-expect-error untyped module
import { PACE, TRAITS, ageOf, appetite, childrenOf, grown, learn, lives, nameFor, pack, settle, worth } from '../public/highwater/js/people.js';

const CALM = { wind: 12, rain: 0, cloud: 0.2, temp: 18, hail: 0, bolt: 0, snow: 0, dust: 0, glaze: 0, jam: 0, up: 0, fog: 0 };
const game = (demo = {}) => { const g = new Game(5); g.t = 9.4; for (const p of g.people) p.born += 9.4 - 1.28; g.raidT = 999; g.weather.systems.length = 0; g.weather.head = 60; g.weather.demo = { ...CALM, ...demo }; g.update(0.05); for (const k in g.res) g.res[k] = 90; return g; };
const put = (g: any, kind: string) => { const h = g.terrain.home; for (let r = 4; r < 26; r++) for (let a = 0; a < 6.28; a += 0.2) { const x = h.x + Math.cos(a) * r, z = h.z + Math.sin(a) * r; if (!g.canPlace(kind, x, z).ok) continue; for (const k in g.res) g.res[k] = 90; const b = g.place(kind, x, z); if (b) { b.prog = b.hp = 1; g.bmap = new Map(g.buildings.map((q: any) => [q.id, q])); return b; } } throw new Error('no room for ' + kind); };
const child = (g: any, years: number) => { const [a, b] = g.people, q = g.addPerson(g.terrain.home.x, g.terrain.home.z + 3, 'born'); Object.assign(q, { born: g.t - years / PACE, up: false, par: [a.name, b.name] }); return settle(q, g.seed, g.t); };
const years = (g: any, p: any, n: number) => { p.born = g.t - n / PACE; };

describe('Highwater people', () => {
  it('arrive as grown folk with a nature and a story, in pairs', () => {
    const g = game(); for (const p of g.people) { expect(grown(p, g.t)).toBe(true); expect(ageOf(p, g.t)).toBeLessThan(45); expect(TRAITS[p.trait]).toBeTruthy(); expect(p.log.length).toBeGreaterThan(0); }
    expect(g.people.filter((p: any) => p.mate)).toHaveLength(4); expect(new Set(g.people.map((p: any) => p.name)).size).toBe(8);
  });

  it('children play, eat less, hold no job, and come of age knowing something of a parent’s trade', () => {
    const g = game(), a = g.people[0], q = child(g, 13.9); a.skill = { fire: 0.8 }; put(g, 'weaver'); g.assignJobs(); expect(q.job).toBe(0); expect(g.setJob(q, 'weaver')).toBe(false); expect(g.mouths).toBeCloseTo(8.6);
    for (let i = 0; i < 20; i++) g.update(0.05); expect(q.goal.act).toMatch(/play|home/);
    for (let i = 0; i < 80; i++) g.live(0.05); g.t += 0.5; g.live(0.05); expect(q.up).toBe(true); expect(q.skill.fire).toBeCloseTo(0.4); expect(g.stats.grown).toBe(1); expect(childrenOf(a, g.people)).toContain(q);
  });

  it('have children only with room, food and heart', () => {
    const r = new Rng(3), P: any[] = [0, 1].map(i => settle({ id: i + 1, name: 'AB'[i], hp: 1, born: -25 / PACE }, 5, 0)); P[0].mate = 'B'; P[1].mate = 'A';
    const count = (o: any) => { let n = 0; for (let k = 0; k < 2000; k++) n += lives(P, 0.05, r, { t: 0, room: 9, fed: true, spirit: 0.7, ...o }).filter((e: any) => e.type === 'born').length; return n; };
    expect(count({})).toBeGreaterThan(3); expect(count({ room: 0 })).toBe(0); expect(count({ fed: false })).toBe(0); expect(count({ spirit: 0.2 })).toBe(0);
  });

  it('never pair with close kin, and leave someone behind who remembers them', () => {
    const r = new Rng(3), mk = (id: number, name: string, par?: string[]) => settle({ id, name, hp: 1, par, born: -20 / PACE }, 5, 0), P = [mk(1, 'A', ['X', 'Y']), mk(2, 'B', ['Y', 'Z'])];
    for (let k = 0; k < 800; k++) expect(lives(P, 0.05, r, { t: 0, room: 0, fed: true, spirit: 1 }).some((e: any) => e.type === 'pair')).toBe(false);
    const g = game(), a = g.people[0], b = g.people.find((p: any) => p.name === a.mate); g.hurt(a, 5, 'flood'); expect(b.mate).toBeUndefined(); expect(b.log.at(-1)[1]).toMatch(/Lost .* to the flood/);
  });

  it('get better with practice, up to about half as much again', () => {
    const p = settle({ id: 1, name: 'A', born: -30 / PACE, trait: 'deft' }, 5, 0), q = settle({ id: 2, name: 'B', born: -30 / PACE, trait: 'quick' }, 5, 0); expect(worth(q, 'smithy', 0)).toBe(1); expect(worth(p, 'smithy', 0)).toBeCloseTo(1.2);
    let master = 0; for (let k = 0; k < 400; k++) if (learn(p, 'smithy', 0.05)) master++; expect(master).toBe(1); expect(worth(p, 'smithy', 0)).toBeGreaterThan(1.5); expect(worth(p, 'smithy', 0)).toBeLessThan(1.63); expect(worth(p, 'lumber', 0)).toBe(1);
  });

  it('go where they are best, or where they are told', () => {
    const g = game(), b = put(g, 'weaver'); b.want = 1; for (const p of g.people) { p.trait = 'quick'; p.skill = {}; } const m = g.people[5]; m.skill.craft = 1; g.assignJobs(); expect(m.job).toBe(b.id);
    const o = g.people[2]; expect(g.setJob(o, 'weaver')).toBe(true); expect(o.job).toBe(b.id); expect(g.setJob(o, '')).toBe(true); g.assignJobs(); expect(o.job).toBe(0);
  });

  it('the very old and very young suffer most in heat, and a well helps', () => {
    const g = game({ temp: 39 }), [a, b] = g.people; years(g, a, 78); years(g, b, 30); a.trait = b.trait = 'quick'; g.weather.now.temp = 39; for (let k = 0; k < 6; k++) g.live(0.05); expect(a.hp).toBeLessThan(0.9); expect(b.hp).toBeGreaterThan(0.9); expect(1 - b.hp).toBeLessThan((1 - a.hp) * 0.5);
    const dry = 1 - a.hp; a.hp = 1; put(g, 'well'); for (let k = 0; k < 6; k++) g.live(0.05); expect(1 - a.hp).toBeLessThan(dry * 0.6);
  });

  it('grow old and die without it counting as a loss to the weather', () => {
    const g = game(), a = g.people[0], lost = g.stats.lost; years(g, a, 110); for (let k = 0; k < 400 && !a.dead; k++) g.live(0.05); expect(a.dead).toBe(true); expect(g.stats.lost).toBe(lost); expect(g.stats.aged).toBeGreaterThan(0);
  });

  it('keep their lives through saving, and older villages are given ages', () => {
    const g = game(); child(g, 6); const d = JSON.parse(JSON.stringify(g.save())), q = Game.load(d); expect(q.people.map((p: any) => [p.name, p.born, p.trait, p.mate, p.par, p.log])).toEqual(JSON.parse(JSON.stringify(g.people)).map((p: any) => [p.name, p.born, p.trait, p.mate, p.par, p.log]));
    for (const p of d.people) for (const k of ['born', 'trait', 'skill', 'par', 'mate', 'log', 'up', 'rest']) delete p[k]; const o = Game.load(d); for (const p of o.people) expect(grown(p, o.t)).toBe(true); for (let i = 0; i < 40; i++) o.update(0.1);
  });

  it('live, learn and have families under a steward too, and carry it all to a new valley', () => {
    const r = new Realm(5), A = r.game.people[0], moved = pack(Object.assign(A, { skill: { fire: 0.7 } })); expect(moved.skill.fire).toBe(0.7); expect(moved.id).toBeUndefined();
    r.arrive({ name: 'Newford', seed: 104733, days: 1, res: { food: 400, wood: 300, cloth: 6 }, people: Array.from({ length: 8 }, (_, i) => (i ? { name: 'P' + i } : moved)) }); const T = r.towns[1], d = T.snap; expect(d.people.find((p: any) => p.name === A.name).skill.fire).toBe(0.7);
    d.people[1].mate = 'P2'; d.people[2].mate = 'P1'; for (const p of d.people.slice(1, 3)) p.born = T.t - 22 / PACE; let n = 0; for (let k = 0; k < 3000 && !n; k++) { d.spirit = 0.7; d.res.food = 400; const was = d.people.length; r.families(T, d, 0.04, r.game.rng, { room: 5 }); n = d.people.length - was; }
    expect(n).toBe(1); const q = d.people.at(-1); expect(q.par).toHaveLength(2); expect(grown(q, T.t)).toBe(false); r.visit(T.id); for (let i = 0; i < 30; i++) r.game.update(0.1);
  });

  it('never run out of names', () => { const r = new Rng(1), P: any[] = []; for (let i = 0; i < 900; i++) P.push({ name: nameFor(P, r) }); expect(new Set(P.map(p => p.name)).size).toBe(900); expect(appetite([], 0)).toBe(0); });
});
