import { describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { Weather, YEAR } from '../public/highwater/js/weather.js';
// @ts-expect-error untyped module
import { coldAir, passing, setsOff, shiftOf, tellFront } from '../public/highwater/js/fronts.js';
// @ts-expect-error untyped module
import { Rng } from '../public/highwater/js/util.js';
// @ts-expect-error untyped module
import { Game } from '../public/highwater/js/village.js';

/** Every front that comes over some valleys in a few years, with its sky. */
const years = (n = 4, seeds = 6) => { const out: any[] = []; for (let s = 1; s <= seeds; s++) { const w = new Weather(s * 37), seen = new Set(); for (let t = 1; t < YEAR * n; t += 0.1) { w.ensure(t); for (const q of w.systems) if (q.fr && !q.ghost && !seen.has(q.id) && t > passing(q) + 0.35) { seen.add(q.id); const p = passing(q); out.push({ q, before: w.airTemp(p - 0.02), fell: w.sample(p - 0.05).temp - w.sample(p + 0.3).temp, season: w.season(q.t0) }); } } } return out; };

describe('Highwater: fronts', () => {
  it('what a cold front sets off depends on the air it meets', () => {
    const r = new Rng(4), of = (T: number, parch = 0.2) => { const n: Record<string, number> = {}; for (let k = 0; k < 600; k++) { const t = setsOff(r, T, parch, 0); n[t] = (n[t] || 0) + 1; } return n; };
    const hot = of(30), mild = of(10), ice = of(-4), dry = of(26, 1.1); expect((hot.squall || 0) + (hot.thunder || 0) + (hot.hail || 0)).toBeGreaterThan(400); expect(hot.snow || 0).toBe(0); expect(Object.keys(mild).sort()).toEqual(['cold', 'rain']); expect(ice.snow).toBeGreaterThan(150); expect(ice.thunder || 0).toBe(0); expect(dry.dust).toBeGreaterThan(200); expect(hot.dust || 0).toBe(0);
  });
  it('the air warms a little ahead, falls within hours, and comes back over days, without a jump', () => {
    const f = coldAir(new Rng(2), 0, 45, 1), at = (u: number) => shiftOf(f, u); expect(at(-0.02)).toBeGreaterThan(0.5); expect(at(0.1)).toBeLessThan(-3); expect(at(f.rec + 0.01)).toBeCloseTo(0, 5); expect(at(-2)).toBeCloseTo(0, 5); for (let u = -1; u < 4; u += 0.002) expect(Math.abs(at(u + 0.002) - at(u))).toBeLessThan(0.8);
  });
  it('they come over in every season, a few each year, and mostly bring a real drop', () => {
    const L = years(), cold = L.filter(x => x.q.fr.kind === 'cold'); for (let s = 0; s < 4; s++) expect(L.filter(x => x.season === s).length).toBeGreaterThan(6); expect(L.length / 24).toBeGreaterThan(2); expect(L.length / 24).toBeLessThan(8);
    expect(cold.reduce((s, x) => s + x.fell, 0) / cold.length).toBeGreaterThan(5); expect(cold.length).toBeGreaterThan(L.length / 2); for (const x of cold) if (['squall', 'thunder', 'hail'].includes(x.q.type)) expect(x.before).toBeGreaterThan(11);
  });
  it('a watcher sees one coming and what it will do to the air, and knows nothing of those beyond sight', () => {
    const w = new Weather(3); w.systems.length = 0; w.head = 99; const s = w.add('cold', 34, 0.5, 0.5); s.fr = { kind: 'cold', drop: 8, warm: 1.5, lead: 0.5, rec: 2.5, at: 0.2 }; s.eA = 0; s.eT = 0; s.eP = 0; s.sly = false; expect(tellFront(s)).toMatch(/10° colder/);
    const last = (now: number, skill: number) => w.forecast(now, skill, 3, 12).at(-1).temp, plain = (t: number) => { const f = s.fr; delete s.fr; const v = w.sample(t).temp; s.fr = f; return v; }; expect(last(31.8, 3)).toBeLessThan(plain(34.8) - 4); expect(last(31.8, 0)).toBeCloseTo(plain(34.8), 1);
  });
  it('it is told in the village, kept in a save, and leaves the sky the same after loading', () => {
    const g = new Game(5), said: string[] = []; g.weather.systems.length = 0; g.weather.head = 99; const s = g.weather.add('cold', g.t + 1, 0.5, 0.5); s.fr = { kind: 'cold', drop: 9, warm: 2, lead: 0.5, rec: 2.5, at: 0.2 }; const say = g.say; g.say = function (t: string, ...a: any[]) { said.push(t); return say.call(this, t, ...a); };
    for (let k = 0; k < 1.6 * 800; k++) g.update(0.1); expect(said.filter(t => /cold front has gone over/.test(t)).length).toBe(1); const d = Game.load(JSON.parse(JSON.stringify(g.save()))); expect(d.weather.sample(g.t + 0.3).temp).toBeCloseTo(g.weather.sample(g.t + 0.3).temp, 6);
  });
});
