import { describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { Game } from '../public/highwater/js/village.js';
// @ts-expect-error untyped module
import { allot, cutEarly, ration, standing, weigh, whyEmpty } from '../public/highwater/js/work.js';

const res = (o = {}) => ({ food: 100, wood: 60, stone: 40, cloth: 20, clay: 20, ore: 5, brick: 10, iron: 5, ...o });
const how = (o: any = {}) => ({ days: 9, season: 0, mild: 16, cap: 220, pop: 12, hurt: 0, raid: false, building: false, ...o, res: res(o.res) });
let id = 1; const B = (kind: string, o = {}) => ({ id: id++, kind, prog: 1, want: 2, x: 0, z: 0, w: 2, d: 2, grow: 0.3, ...o }) as any;
const folk = (n: number) => Array.from({ length: n }, (_, k) => ({ id: k + 1, job: 0, born: -99, hp: 1 })) as any[];
const share = (people: any[], list: any[], o = {}) => { const s = standing(how(o)); allot(people, list, s, 1, { drop: (p: any) => { p.job = 0; }, take: (p: any, b: any) => { p.job = b.id; } }); return (b: any) => people.filter(p => p.job === b.id).length; };

describe('Highwater: who works where', () => {
  it('a mine gets hands before the fields get their second pair', () => {
    const F = [B('field'), B('field'), B('field')], rest = [B('fisher'), B('lumber'), B('sky', { want: 1 }), B('quarry'), B('claypit')], m = B('mine'), at = share(folk(12), [...F, ...rest, m]); expect(at(m)).toBeGreaterThan(0); for (const f of F) expect(at(f)).toBeGreaterThan(0);
  });
  it('a workplace marked to be filled first is, even with very few people', () => {
    const list = [B('field'), B('field'), B('fisher'), B('lumber'), B('quarry')], m = B('mine'), P = folk(3); expect(share(P, [...list, m])(m)).toBe(0); m.top = true; expect(share(P, [...list, m])(m)).toBe(2); m.top = false; expect(share(P, [...list, m])(m)).toBeLessThan(2);
  });
  it('people move to food when it runs short, and back again', () => {
    const f = B('fisher'), F = B('field'), m = B('mine'), q = B('quarry'), w = B('weaver'), L = [m, q, w, f, F], P = folk(7); let at = share(P, L, { days: 14 }); expect(at(m) + at(q) + at(w)).toBeGreaterThan(2); at = share(P, L, { days: 1.2 }); expect(at(f)).toBe(2); expect(at(F)).toBe(2); expect(at(m) + at(q) + at(w)).toBe(0); at = share(P, L, { days: 14 }); expect(at(m) + at(q) + at(w)).toBeGreaterThan(2);
  });
  it('nobody fells for a full store, tends frozen ground, or fires an empty kiln, and the reason is given', () => {
    const full = standing(how({ res: { wood: 220 } })), lum = B('lumber'); expect(weigh(lum, 0, full)).toBeLessThan(0.3); expect(whyEmpty(lum, 0, full)).toContain('full of wood');
    const ice = standing(how({ season: 3, mild: -4 })), f = B('field', { grow: 0 }); expect(weigh(f, 0, ice)).toBeLessThan(0.3); expect(whyEmpty(f, 0, ice)).toContain('cold'); expect(whyEmpty(B('kiln'), 0, standing(how({ res: { clay: 0 } })))).toContain('clay');
    expect(weigh(lum, 0, standing(how({ season: 3, res: { wood: 2 } })))).toBeGreaterThan(4);
  });
  it('someone you put to a trade yourself stays there', () => { const m = B('mine'), P = folk(5); P[0].job = m.id; P[0].set = true; const at = share(P, [m, B('field'), B('fisher'), B('fold')], { days: 1 }); expect(P[0].job).toBe(m.id); expect(at(m)).toBe(1); });
  it('settled work does not shuffle from one hour to the next', () => { const L = ['field', 'field', 'mine', 'quarry', 'lumber', 'fisher', 'weaver'].map(k => B(k)), P = folk(9); share(P, L); const was = P.map(p => p.job); for (let k = 0; k < 5; k++) share(P, L, { days: 9 - k * 0.1 }); expect(P.map(p => p.job)).toEqual(was); });
  it('grain is cut before the frost can take it, and meals shrink as stores do', () => { expect(cutEarly({ grow: 0.7 }, 2, 3)).toBe(true); expect(cutEarly({ grow: 0.7 }, 0, 3)).toBe(false); expect(cutEarly({ grow: 0.2 }, 2, 3)).toBe(false); expect(ration(20)).toBe(1); expect(ration(1)).toBeLessThan(0.8); });
  it('in a real village the mine is manned when asked for, and survives saving', () => {
    const g = new Game(5), h = g.terrain.home, put = (kind: string) => { for (const k in g.res) g.res[k] = 150; let best: number[] | null = null, bd = 1e9; for (let z = -30; z < 30; z++) for (let x = -30; x < 34; x++) { const d = Math.hypot(x, z); if (d < bd && g.canPlace(kind, h.x + x, h.z + z).ok) { bd = d; best = [h.x + x, h.z + z]; } } const b = g.place(kind, best![0], best![1]); b.prog = 1; return b; };
    g.era = 1; for (const k of ['field', 'field', 'field', 'fisher', 'lumber', 'quarry', 'weaver', 'sky']) put(k); const m = put('mine'); g.assignJobs(); m.top = true; g.assignJobs(); expect(g.assigned(m)).toBe(2); const q = Game.load(JSON.parse(JSON.stringify(g.save()))); q.assignJobs(); expect(q.assigned(q.byId(m.id))).toBe(2); expect(q.byId(m.id).top).toBe(true);
  });
});
