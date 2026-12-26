import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS game modules
import { Realm } from '../public/highwater/js/region.js';
// @ts-expect-error plain JS game modules
import { Game } from '../public/highwater/js/village.js';
// @ts-expect-error plain JS game modules
import { codeSeed } from '../public/highwater/js/terrain.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** A realm with settlements so many lands east and south of the first. */
const realm = (cells: number[][], seed = codeSeed(977, 0, 45, false)) => {
  const R = new Realm(seed); R.game.t = 30; R.game.weather.systems.length = 0; R.game.weather.head = 30.5;
  cells.forEach((cell, k) => { const g = new Game(codeSeed(2000 + k, 0, 45, false), { t: 30, clim: R.clim }); const T: any = { id: R.nextId++, name: `Town ${k + 1}`, seed: g.seed, days: 1, cell }; R.store(T, g); R.towns.push(T); R.tie(T); }); return R;
};
const run = (R: any, to: number, each = (_t: number) => {}) => { const logs = R.towns.map(() => new Map()); for (let t = R.game.t; t < to; t += 0.1) { R.towns.forEach((T: any, k: number) => { const W = R.sky(T); W.update(t, 0.1, t * 80); for (const s of W.systems) logs[k].set(s.id, { ...s }); }); R.game.t = t; each(t); } return logs.map((m: any) => [...m.values()].filter((s: any) => s.t0 < to - 1)); };
const twin = (home: any[], s: any) => home.find(q => q.id === s.kin);

describe('Highwater sky', () => {
  it('is one sky: a neighbour gets most of the same storms, a little later downwind, and a far land its own', () => {
    const [home, near, far] = run(realm([[1, 0], [14, 9]]), 260);
    const wide = near.filter((s: any) => ['rain', 'deluge', 'gale'].includes(s.type) && !s.ghost), kin = wide.filter((s: any) => s.kin !== undefined); expect(kin.length / wide.length).toBeGreaterThan(0.75);
    for (const s of near.filter((q: any) => q.kin !== undefined)) { const m = twin(home, s); if (!m) continue; const late = s.t0 - m.t0; expect(Math.abs(late)).toBeLessThan(0.14); expect(late > 0).toBe(Math.cos(m.dir) > 0); }
    expect(far.filter((s: any) => s.kin !== undefined).length).toBeLessThan(far.length * 0.15);
    const real = (L: any[]) => L.filter(s => !s.ghost).length; expect(real(near) / real(home)).toBeGreaterThan(0.75); expect(real(near) / real(home)).toBeLessThan(1.3); expect(real(far) / real(home)).toBeGreaterThan(0.75);
  });
  it('comes back from a save exactly, in every settlement, in the middle of storms too', () => {
    const R = realm([[1, 0], [2, 1]]); let n = 0;
    run(R, 70, t => { if (Math.round(t * 10) % 37) return; n++; const Q = Realm.load(JSON.parse(JSON.stringify(R.save()))); for (const T of R.towns) { const a = R.sky(T), b = Q.sky(Q.town(T.id)); for (const w of [a, b]) w.ensure(t); const sig = (w: any) => w.systems.filter((s: any) => s.t0 > t - 1).map((s: any) => [s.id, s.type, s.t0, s.power, s.kin].join()); expect(sig(b)).toEqual(sig(a)); expect(b.sample(t).dust).toBeCloseTo(a.sample(t).dust, 6); } });
    expect(n).toBeGreaterThan(8);
  });
  it('keeps the storms already on their way when you ride to the other settlement and back', () => {
    const R = realm([[1, 0]]); run(R, 40); const ids = R.sky(R.towns[1]).systems.map((s: any) => [s.type, s.t0].join()); R.game.t = 40; R.visit(R.towns[1].id); R.game.weather.ensure(40);
    expect(R.game.weather.systems.map((s: any) => [s.type, s.t0].join())).toEqual(expect.arrayContaining(ids.slice(1))); const home = R.towns[0]; expect(home.W.lead).toBe(null); expect(home.W.met).toBe(null);
    R.visit(home.id); expect(R.game.weather.lead).toBe(null); expect(typeof R.towns[1].W.lead).toBe('function');
  });
  it('a settlement upwind lights signal fires, and the forecast is sure from then on', () => {
    const R = realm([[1, 0]]), said: string[] = []; R.visit(R.towns[1].id); R.game.say = (s: string) => said.push(s); let sure = 0;
    run(R, 160, t => { R.signals(t); for (const s of R.game.weather.systems) if (s.told) { sure++; expect(s.eA).toBe(0); } }); const L = said.filter(s => s.startsWith('Signal fires from Highwater')); expect(L.length).toBeGreaterThan(5); expect(sure).toBeGreaterThan(0); expect(L[0]).toMatch(/about \d+ hours?\./);
  });
});
