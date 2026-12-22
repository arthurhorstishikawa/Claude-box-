import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module
import { TYPES, feel, sample, simulate } from '../public/seasons/storms.js';
// @ts-expect-error plain JS module
import { DIRT, MW, creep, integrity, newBuilding, newMine, span, stress } from '../public/seasons/structure.js';

const types = Object.keys(TYPES);
const run = (type: string, cold = 0) => {
  const sim = simulate(type, { seed: 2, cold });
  const at: any[] = [];
  for (let t = 0; t <= sim.len; t += 0.25) at.push(sample(sim, t));
  return { sim, at, max: (k: string) => Math.max(...at.map((s) => s[k])) };
};

describe('seasons: storm life cycles', () => {
  it.each(types)('%s is born from nothing, passes every stage in order, and ends at nothing', (type) => {
    const { sim, at } = run(type);
    for (const s of [at[0], at[at.length - 1]]) for (const k of ['body', 'av', 'rain', 'pool', 'funnel']) expect(s[k]).toBeLessThan(0.02);
    for (let i = 1; i < sim.marks.length; i++) expect(sim.marks[i]).toBeGreaterThan(sim.marks[i - 1]);
  });

  it.each(types)('%s changes smoothly: no jumps in state or felt weather', (type) => {
    const { at } = run(type);
    const dt = 1 / 4;
    for (let i = 1; i < at.length; i++) {
      for (const k of ['body', 'av', 'rain', 'line', 'meso', 'funnel', 'hail', 'erode']) expect(Math.abs(at[i][k] - at[i - 1][k])).toBeLessThan(0.3 * dt);
      for (const u of [-6, 0, 3]) {
        const a = feel(at[i - 1], u), b = feel(at[i], u);
        expect(Math.abs(a.rain - b.rain)).toBeLessThan(0.4 * dt);
        expect(Math.abs(a.wind - b.wind)).toBeLessThan(16 * dt);
      }
    }
  });

  it('gives each storm its own character', () => {
    const p = run('pulse'), q = run('squall'), s = run('strong'), c = run('supercell');
    const mature = (r: any) => r.sim.marks[3] - r.sim.marks[2];
    expect(mature(p)).toBeLessThan(mature(q) / 4); // rain smothers the unsheared storm
    expect(p.max('gust')).toBeLessThan(q.max('gust'));
    expect(q.max('gust') + 5).toBeLessThan(s.max('gust'));
    expect(q.max('line')).toBeGreaterThan(0.8);
    expect(c.max('line')).toBeLessThan(0.05);
    expect(c.max('funnel')).toBeGreaterThan(0.8);
    for (const o of [p, q, s]) expect(o.max('funnel')).toBeLessThan(0.05);
    expect(c.max('hail')).toBeGreaterThan(s.max('hail'));
    expect(run('squall', 1).max('H')).toBeLessThan(q.max('H')); // snow squalls are shallow
  });
});

describe('seasons: structural damage', () => {
  const blow = (mat: number, wind: number, secs: number, prep?: (b: any) => void) => {
    const b = newBuilding('house');
    for (const p of Object.values<any>(b.parts)) p.mat = mat;
    prep?.(b);
    for (let t = 0; t < secs; t += 0.05) stress(b, { wind }, 0.05);
    return b;
  };
  it('shrugs off a breeze and holds longer with better materials', () => {
    expect(integrity(blow(0, 15, 60))).toBe(1);
    expect(integrity(blow(0, 42, 20))).toBeLessThan(integrity(blow(1, 42, 20)));
    expect(integrity(blow(1, 74, 8))).toBeLessThan(integrity(blow(2, 74, 8)));
  });
  it('drops a roof whose supports are gone, and the chimney with it', () => {
    const b = blow(1, 0, 3, (h) => { h.parts.wallR.hp = 0; h.parts.post.hp = 0; });
    expect(b.parts.roofR.hp).toBe(0);
    expect(b.parts.chimney.hp).toBe(0);
    expect(b.parts.wallL.hp).toBe(1);
  });
  it('caves in wide unpropped mine spans but not propped ones', () => {
    const dig = (prop: boolean) => {
      const m = newMine(() => 0.6);
      for (let c = 3; c < 10; c++) m.t[4 * MW + c] = 0;
      if (prop) for (const c of [5, 8]) m.prop[4 * MW + c] = 1;
      let fell = 0;
      for (let t = 0; t < 40; t += 0.1) fell += creep(m, 0.1).length;
      return { m, fell };
    };
    expect(span(dig(true).m, 4, 4)).toBe(2);
    expect(dig(true).fell).toBe(0);
    const bad = dig(false);
    expect(bad.fell).toBeGreaterThan(0);
    expect(bad.m.t.slice(4 * MW + 3, 4 * MW + 10)).toContain(DIRT);
  });
});
