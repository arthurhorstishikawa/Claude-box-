import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS game modules
import { Weather } from '../public/highwater/js/weather.js';
// @ts-expect-error plain JS game modules
import { codeSeed } from '../public/highwater/js/terrain.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
const storm = (type: string, power: number, lat = 40) => {
  const w = new Weather(codeSeed(1822, 0, lat, false)); w.systems.length = 0; w.head = 900; const t0 = (w.flip ? 20 : 8) + 0.4;
  const s = w.add(type, t0, type === 'squall' ? 0.25 : 0.55, power); s.dir = 0; if (s.cells) { s.cells.length = 1; Object.assign(s.cells[0], { side: 0, rad: 50 }); } return { w, s, at: (u: number) => { w.update(t0 + s.dur * u, 1e-6, 1); return w; } };
};
describe('Highwater storm structure', () => {
  it('brings anvil, rain, hail and then the quiet base over a spot on the storm\'s right', () => {
    const { at } = storm('hail', 0.9), seen: string[] = []; for (let u = 0.02; u < 0.98; u += 0.01) { const p = at(u).over(64, 70)?.part; if (p && seen.at(-1) !== p) seen.push(p); }
    const order = ['anvil', 'rain', 'hail', 'past'].map(p => seen.indexOf(p)); expect(order.every(i => i >= 0)).toBe(true); expect([...order].sort((a, b) => a - b)).toEqual(order);
    const right: string[] = []; for (let u = 0.02; u < 0.98; u += 0.01) { const p = at(u).over(64, 81)?.part; if (p && right.at(-1) !== p) right.push(p); } expect(right.indexOf('base')).toBeGreaterThan(right.indexOf('rain'));
  });
  it('holds rain and hail up under the base and drops them ahead of it', () => {
    const w = storm('hail', 0.9).at(0.52), c = w.cells[0]; expect(c.form).toBe('super');
    expect(w.rainAt(c.base.x, c.base.z, w.now, w.cells)).toBeLessThan(w.rainAt(c.rain.x, c.rain.z, w.now, w.cells) * 0.4);
    expect(w.hailAt(c.base.x, c.base.z, w.now, w.cells)).toBeLessThan(w.hailAt(c.hail.x, c.hail.z, w.now, w.cells) * 0.3);
  });
  it('hangs the twister from the base, on the right of the storm in the north and the left in the south', () => {
    for (const lat of [40, -36]) { const w = storm('twister', 0.8, lat).at(0.55), c = w.cells[0], T = w.twister; expect(Math.hypot(T.x - c.base.x, T.z - c.base.z)).toBeLessThan(2); expect(Math.sign(c.base.z - c.z)).toBe(lat > 0 ? 1 : -1); }
  });
  it('strikes with wind first in a squall, then rain, as the shelf cloud passes', () => {
    const { at } = storm('squall', 0.8); let wind = 0, rain = 0; for (let u = 0; u < 0.5; u += 0.005) { const n = at(u).now; if (!wind && n.wind > 60) wind = u; if (!rain && n.rain > 0.4) rain = u; }
    expect(wind).toBeGreaterThan(0); expect(rain).toBeGreaterThan(wind); expect(at(-0.4).over(64, 64).part).toBe('shelf'); expect(at(0.1).line.a).toBeGreaterThan(0);
  });
  it('leaves weak thunderstorms as plain thunderheads', () => { const w = storm('thunder', 0.4).at(0.5); expect(w.cells[0].form).toBe('multi'); expect(w.cells[0].base).toBeUndefined(); });
});
