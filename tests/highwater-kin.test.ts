import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS game modules
import { Game } from '../public/highwater/js/village.js';
// @ts-expect-error plain JS game modules
import { SQUEEZE, care, cradles, minded } from '../public/highwater/js/kin.js';
// @ts-expect-error plain JS game modules
import { PACE, cradle, lives, mourn } from '../public/highwater/js/people.js';
// @ts-expect-error plain JS game modules
import { Rng } from '../public/highwater/js/util.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
const fine = { wind: 6, rain: 0, cloud: 0, temp: 15, hail: 0, bolt: 0, snow: 0, dust: 0, glaze: 0, jam: 0, up: 0, fog: 0 };
const village = (kinds: string[] = [], pop = 16) => {
  const g: any = new Game(5), h = g.terrain.home; g.era = 2; g.raidT = 999; g.arriveT = 999; g.weather.systems.length = 0; g.weather.head = g.weather.nextFront = 9999; g.weather.demo = { ...fine }; for (const k in g.res) g.res[k] = 90;
  const put = (k: string) => { for (let q = 5; q < 40; q++) for (let a = 0; a < 30; a++) { const b = g.place(k, h.x + Math.cos(a / 4.8) * q, h.z + Math.sin(a / 4.8) * q, 0, true); if (b) { b.prog = 1; return b; } } };
  const B = ['longhouse', ...kinds].map(put); while (g.pop < pop) g.addPerson(h.x + 1, h.z + 4); for (const b of B) if (['midwife', 'nursery'].includes(b.kind)) b.top = true; g.assignJobs(); g.bmap = new Map(g.buildings.map((b: any) => [b.id, b]));
  const run = (days: number, stop = () => false) => { const end = g.t + days; while (g.t < end && !stop()) { g.res.food = 90; g.res.wood = 90; g.spirit = 0.8; g.update(0.1); } };
  return { g, B, run };
};
const child = (g: any, age = 7) => { const p = g.addPerson(g.hearth.x + 1, g.hearth.z + 4, 'child'); p.born = g.t - age / PACE; return p; };

describe('Highwater: family life', () => {
  it('a full village keeps having children, and does not die out when its first settlers grow old', () => {
    const run = (squeeze: boolean) => { const r = new Rng(3); let t = 100, id = 1, low = 999; const P: any[] = [], add = (o: any) => P.push({ id: id++, name: 'n' + id, hp: 1, skill: {}, log: [], ...o }); for (let i = 0; i < 100; i++) add({ born: t - (17 + 26 * Math.pow(r.next(), 1.3)) / PACE });
      for (let k = 0; k < 24 * 10 * 20; k++) { t += 0.05; for (const e of lives(P, 0.05, r, { t, room: squeeze ? cradles(105, P.length) : 105 - P.length, fed: true, spirit: 0.7 })) { if (e.type === 'born') add({ born: t, par: [e.p.name, e.o.name] }); if (e.type === 'old') { P.splice(P.indexOf(e.p), 1); mourn(P, e.p, t, ''); } } low = Math.min(low, P.length); } return low; };
    expect(run(false)).toBeLessThan(60); expect(run(true)).toBeGreaterThan(90);
  });
  it('children squeeze in with their parents when every bed is taken, but not without end', () => {
    const { g } = village([], 0); while (g.pop < g.housing) g.addPerson(g.hearth.x, g.hearth.z + 4); g.assignJobs(); const p = g.people.find((q: any) => q.home), c = child(g); c.par = [p.name]; const s = g.addPerson(g.hearth.x, g.hearth.z + 4); g.assignJobs(); expect(c.home).toBe(p.home); expect(s.home).toBeFalsy();
    expect(cradles(100, 100)).toBeGreaterThan(0); expect(cradles(100, 100 * SQUEEZE)).toBe(0);
  });
  it('a midwife and a children’s house bring children sooner, as far as they reach', () => {
    const t = 100, P = Array.from({ length: 40 }, (_, i) => ({ id: i, name: 'p' + i, hp: 1, mate: 'p' + (i ^ 1), born: t - 25 / PACE })), base = { t, room: 99, fed: true, spirit: 0.8 }, none = care(() => 0, P, t), all = care(() => 1, P, t);
    expect(none.care).toBe(1); expect(all.care).toBe(1.5); expect(cradle(P, { ...base, ...all }).hope).toBeGreaterThan(cradle(P, { ...base, ...none }).hope * 1.4); expect(care(() => 1, Array.from({ length: 180 }, () => P[0]), t).care).toBeCloseTo(1.25);
  });
  it('the midwife walks to the birth, and children go to the children’s house by day', () => {
    const { g, B, run } = village(['midwife', 'nursery']); const [, m, n] = B; expect(g.assigned(m)).toBe(1); expect(g.assigned(n)).toBe(1); const c = child(g), who = g.people.find((p: any) => p.job === m.id); expect(minded(g, c)).toBe(n);
    g.t = 8.4; run(0.12, () => /^yard/.test(c.goalKey || c.goal?.key || '')); expect(c.goal.key).toMatch(/^(yard|home)/); const home = g.people.find((p: any) => p.home).home; who.call = g.t + 0.14; who.callAt = home; run(0.05); expect(who.goal.key).toBe('birth' + home);
  });
  it('a couple marries on the next fair evening with guests about the fire, and waits out the rain', () => {
    const { g, run } = village(); g.t = 8.3; const [a, b] = g.people; a.mate = b.name; b.mate = a.name; g.banns = [{ a: a.id, b: b.id, t: g.t }]; const said: string[] = []; g.on((e: string, d: any) => { if (e === 'say') said.push(d.text); });
    g.weather.demo.rain = 0.6; run(0.6); expect(g.stats.weddings).toBeUndefined(); g.weather.demo.rain = 0; run(1.2, () => !!g.wedding); expect(g.wedding.who.length).toBeGreaterThan(5); expect(said.some(s => /marry by the fire/.test(s))).toBe(true); run(0.1); const h = g.center(g.hearth), near = g.people.filter((p: any) => Math.hypot(p.x - h.x, p.z - h.z) < 7).length; expect(near).toBeGreaterThan(6);
    const L = Game.load(JSON.parse(JSON.stringify(g.save()))); expect(L.wedding.pairs).toEqual(g.wedding.pairs); run(0.4); expect(g.wedding).toBeNull(); expect(g.stats.weddings).toBeGreaterThan(0);
  });
  it('children build a snowman where snow lies, and the thaw takes it', () => {
    const { g, run } = village(); g.t = 20.42; for (let i = 0; i < 6; i++) child(g, 6 + i); Object.assign(g.weather.demo, { temp: -2 }); g.snow = 0.8; run(0.35, () => g.snowmen?.some((m: any) => m.k >= 1)); expect(g.snowmen.some((m: any) => m.k >= 1)).toBe(true); expect(g.stats.snowmen).toBe(1); g.weather.demo.temp = 9; run(1.2); expect(g.snowmen.length).toBe(0);
  });
});
