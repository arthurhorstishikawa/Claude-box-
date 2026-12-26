import { describe, expect, it } from 'vitest';
import { PRESETS } from '../src/sim/presets';
describe('long runs', () => {
  it('populations in the tank rise and fall rather than sit still, and never blow up', () => {
    const w = PRESETS[1].build(21); w.run(25); const spring = w.history.map((h) => h.n[0]); expect(Math.max(...spring) - Math.min(...spring)).toBeGreaterThan(8); expect(w.agents.length).toBeLessThan(420); expect(w.stats.births).toBeGreaterThan(10); expect(w.stats.deaths).toBeGreaterThan(5); expect(w.plants.length).toBeGreaterThan(5); expect(w.env.o2pct).toBeGreaterThan(10);
  }, 90000);
});
