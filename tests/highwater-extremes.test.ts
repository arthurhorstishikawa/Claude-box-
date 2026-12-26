import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS game modules
import { Weather, YEAR, called } from '../public/highwater/js/weather.js';
// @ts-expect-error plain JS game modules
import { codeSeed } from '../public/highwater/js/terrain.js';
// @ts-expect-error plain JS game modules
import { Game } from '../public/highwater/js/village.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('Highwater: the rare extremes', () => {
  it('come once in several years, in their season, far beyond the common run', () => {
    const all: any[] = [], usual = { hi: -99, q: 0 }, seeds = 8, years = 10;
    for (let s = 1; s <= seeds; s++) {
      const W = new Weather(codeSeed(s * 911, 0, 40, false)), ids = new Map();
      for (let t = 1; t < YEAR * years; t += 0.05) {
        const now = W.update(t, 0.05, t * 80), G = W.extremeNow(t);
        if (!G) { usual.hi = Math.max(usual.hi, now.temp); usual.q = Math.max(usual.q, W.discharge); continue; }
        const e = ids.get(G.id) || { type: G.type, fr: G.fr, t, season: W.season(t), hi: -99, lo: 99, q: 0 };
        e.hi = Math.max(e.hi, now.temp); e.lo = Math.min(e.lo, now.temp); e.q = Math.max(e.q, W.discharge); ids.set(G.id, e);
      }
      const mine = [...ids.values()]; all.push(...mine);
      for (let k = 1; k < mine.length; k++) expect(mine[k].t - mine[k - 1].t).toBeGreaterThan(10);
    }
    const kind = (k: string) => all.filter(e => (e.fr ? 'cold' : e.type) === k);
    for (const k of ['heat', 'cold', 'deluge']) { expect(kind(k).length).toBeGreaterThan(1); expect(kind(k).length / (seeds * years)).toBeLessThan(0.25); }
    for (const e of all) expect(e.t).toBeGreaterThan(YEAR * 1.4);
    for (const e of kind('heat')) { expect(e.season).toBe(1); expect(e.hi).toBeGreaterThan(38); expect(e.hi).toBeLessThan(51); }
    for (const e of kind('cold')) { expect(e.season).not.toBe(1); expect(e.lo).toBeGreaterThan(-35); }
    for (const e of kind('deluge')) expect(e.q).toBeGreaterThan(usual.q + 15);
  }, 60000);
  it('look like any other from far off, are told apart up close, and survive a save', () => {
    const W = new Weather(3); W.systems.length = 0; W.head = 99; const s = W.add('deluge', 40, 2.4, 0.9); s.great = true; s.sly = false; s.eA = s.eT = s.eP = 0;
    const see = (now: number) => W.warnings(now, 1).find((u: any) => u.s === s);
    expect(see(39.8).great).toBe(true); expect(called('deluge', true)).toBe('Extreme rain'); expect(called('deluge', false)).toBe('Great rain'); const far = see(38.6); if (far) expect(far.great).toBe(false);
    W.greats = { deluge: 40 }; const B = Weather.load(JSON.parse(JSON.stringify(W.save()))); expect(B.greats.deluge).toBe(40); expect(B.systems.find((q: any) => q.id === s.id).great).toBe(true);
  });
  it('an arctic front is told once, leaves bitter cold for days, and is remembered in the report', () => {
    const g: any = new Game(5), said: string[] = [], rep: any[] = []; g.t = 14; g.raidT = 99; g.weather.systems.length = 0; g.weather.head = 99; for (const k in g.res) g.res[k] = 300;
    const s = g.weather.add('cold', 14.2, 0.5, 0.9); s.great = true; s.fr = { kind: 'cold', drop: 23, warm: 2, lead: 0.5, rec: 4, at: 0.2, great: true }; g.on((e: string, d: any) => { if (e === 'say') said.push(d.text); if (e === 'report') rep.push(d); });
    let lo = 99; while (g.t < 18.6) { g.update(0.1); lo = Math.min(lo, g.weather.now.temp); }
    expect(lo).toBeLessThan(-10); expect(said.filter(t => /from the pole/.test(t)).length).toBe(1); expect(rep[0]?.name).toBe('Arctic front'); expect(rep[0].lo).toBeLessThan(-10);
  }, 30000);
});
