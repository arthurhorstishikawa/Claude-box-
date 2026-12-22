import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module
import { TYPES, feel, sample, simulate } from '../public/seasons/storms.js';
// @ts-expect-error plain JS module
import { DIRT, STONE, at, creep, integrity, limit, needs, newBuilding, newMine, newSite, stress } from '../public/seasons/structure.js';
// @ts-expect-error plain JS module
import { bareLine, EDGES, LOADS, NODES, newPower, solve, stepPower } from '../public/seasons/power.js';

const types = Object.keys(TYPES);
const run = (type: string, cold = 0) => {
  const sim = simulate(type, { seed: 2, cold });
  const all: any[] = [];
  for (let t = 0; t <= sim.len; t += 0.25) all.push(sample(sim, t));
  return { sim, at: all, max: (k: string) => Math.max(...all.map((s) => s[k])) };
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
  it('caves in wide unpropped mine rooms but not tunnels or propped rooms', () => {
    const dig = (w: number, prop: boolean) => {
      const m = newMine(() => 0.6);
      m.t.fill(STONE);
      for (let c = 3; c < 10; c++) for (let d = 3; d < 3 + w; d++) m.t[at(c, 2, d)] = 0;
      if (prop) for (const c of [3, 5, 7, 9]) m.prop[at(c, 2, 4)] = 1;
      let fell = 0;
      for (let t = 0; t < 60; t += 0.1) fell += creep(m, 0.1).length;
      return fell;
    };
    expect(dig(1, false)).toBeLessThanOrEqual(1);
    expect(dig(3, true)).toBe(0);
    expect(dig(4, false)).toBeGreaterThan(2);
  });
  it('gives soil roofs less span than rock', () => {
    const m = newMine(() => 0.6);
    const i = at(5, 2, 5);
    m.t[at(5, 1, 5)] = DIRT;
    const soil = limit(m, i);
    m.t[at(5, 1, 5)] = STONE;
    expect(soil).toBeLessThan(limit(m, i));
  });
});

describe('power', () => {
  const blow = (p: ReturnType<typeof newPower>, wind: number, secs: number) => {
    for (let t = 0; t < secs; t += 0.1) stepPower(p, { wind, torn: 0, rain: 0 }, 10, 0.1);
    return p;
  };
  it('carries county power to every load while the line stands', () => {
    const s = solve(newPower(), 5);
    for (const k of Object.keys(LOADS)) expect(s.on[k]).toBeGreaterThan(0.5);
  });
  it('blacks out only what lies beyond a break, and a generator picks that side up', () => {
    const p = newPower();
    p.wire[3].ok = false;
    expect(solve(p, 5).on.house).toBe(0);
    p.gen.fuel = 50;
    p.gen.on = true;
    expect(solve(p, 5).on.house).toBeGreaterThan(0.5);
    p.wire[EDGES.findIndex(([, b]: number[]) => NODES[b].id === 'field')].ok = false;
    const s = solve(p, 5);
    expect(s.on.pump).toBe(0);
    expect(s.on.mine).toBeGreaterThan(0.5);
  });
  it('drops lines in a gale, more if they are iced, fewer if the poles are braced', () => {
    const down = (p: ReturnType<typeof newPower>) => p.wire.filter((w: any) => !w.ok).length;
    expect(down(blow(newPower(), 20, 60))).toBe(0);
    const plain = down(blow(newPower(), 46, 25));
    expect(plain).toBeGreaterThan(0);
    const iced = newPower();
    iced.ice = 1;
    expect(down(blow(iced, 34, 12))).toBeGreaterThan(down(blow(newPower(), 34, 12)));
    const braced = newPower();
    for (const q of braced.pole) q.mat = 1;
    expect(down(blow(braced, 46, 25))).toBeLessThan(plain);
  });
  it('takes both spans down with a pole, and burns generator fuel only under way', () => {
    const p = newPower();
    p.pole[2].hp = 0;
    const events = stepPower(p, { wind: 0, torn: 0, rain: 0 }, 10, 0.1);
    expect(events.length).toBeGreaterThan(0);
    expect(p.wire[1].ok || p.wire[2].ok).toBe(false);
    p.gen.fuel = 30;
    blow(p, 0, 5);
    expect(p.gen.fuel).toBe(30);
    p.gen.on = true;
    blow(p, 0, 5);
    expect(p.gen.fuel).toBeLessThan(30);
  });
});

describe('starting with nothing', () => {
  it('has no building up, and a roof must wait for its supports', () => {
    const b = newSite('house');
    expect(integrity(b)).toBe(0);
    expect(needs(b, 'wallL')).toBeNull();
    expect(needs(b, 'roofL')).toEqual(['west wall', 'ridge post']);
    b.parts.wallL.hp = b.parts.post.hp = 1;
    expect(needs(b, 'roofL')).toBeNull();
  });
  it('has county power at the gate only, and calm weather breaks nothing unbuilt', () => {
    const p = bareLine(), s = solve(p, 3);
    expect(s.node[4]).toBeGreaterThan(0.9);
    expect(Math.max(...s.node.slice(5))).toBe(0);
    for (let i = 0; i < 200; i++) expect(stepPower(p, { wind: 4, torn: 0, rain: 0 }, 12, 0.1)).toEqual([]);
  });
});
