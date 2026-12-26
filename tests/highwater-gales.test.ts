import { describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { Weather, YEAR } from '../public/highwater/js/weather.js';

describe('Highwater gales', () => {
  it('are now and then, mostly in autumn, and seldom a false alarm', () => {
    const years = 40, seen = new Map(), season = [0, 0, 0, 0]; let real = 0, ghost = 0, all = 0;
    for (let seed = 1; seed <= 12; seed++) { const w = new Weather(seed * 41); for (let t = 0; t < YEAR * years; t += 1) { w.ensure(t); for (const s of w.systems) seen.set(`${seed}/${s.id}`, [s, w]); } }
    for (const [s, w] of seen.values()) { if (!s.ghost) all++; if (s.type !== 'gale') continue; if (s.ghost) ghost++; else { real++; season[w.season(s.t0)]++; } }
    const perYear = real / years / 12; expect(perYear).toBeGreaterThan(0.3); expect(perYear).toBeLessThan(1.1); expect(real / all).toBeLessThan(0.09); expect(ghost).toBeLessThan(real * 0.6); expect(season[2]).toBeGreaterThan(season[1] * 3);
  });
});
