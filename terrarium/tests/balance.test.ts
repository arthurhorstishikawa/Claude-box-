import { describe, expect, it } from 'vitest';
import { PRESETS, emptyWorld } from '../src/sim/presets';
import { loadWorld, saveWorld } from '../src/sim/save';
import { CONTAINERS, ContainerId } from '../src/sim/container';
import { bare, drift } from './helpers';

describe('nothing appears or disappears', () => {
  it.each(PRESETS.map((p) => p.id))('%s keeps its carbon, nitrogen and water for three days', (id) => {
    const w = PRESETS.find((p) => p.id === id)!.build(11), d = drift(w, () => w.run(3)); expect(d.c).toBeLessThan(1e-4); expect(d.n).toBeLessThan(1e-4); expect(d.w).toBeLessThan(1e-6);
  });
  it('books everything the keeper adds, moves or removes', () => {
    const w = PRESETS[1].build(4); const d = drift(w, () => {
      w.brush('soil', 2, 2, 3, 0.8); w.brush('dig', -4, 1, 2, 0.6); w.brush('sand', 6, 0, 2, 0.4); w.brush('pond', 0, 4, 2, 1); w.pour(0, 0, 20); w.run(0.02); w.mist(10); w.drain(6); w.wipeGlass(); w.addMoss(3, 3, 2); w.addLitter(0, 0, 4); w.inoculate(1, 1); w.seedAlgae(0.02); w.addPlant('fern', 5, 2); w.addAnimal('snail', 1, 1); w.remove(w.agents[0].id); w.remove(w.plants[0].id); const r = w.addDecor('rock', 2, 1); w.changeDecor(r.id, { x: 4, size: 3 }); w.remove(r.id); w.run(0.3);
    }); expect(d.c).toBeLessThan(1e-4); expect(d.n).toBeLessThan(1e-4); expect(d.w).toBeLessThan(1e-6);
  });
});
describe('saving', () => {
  it('brings back the same terrarium, which lives on in the same way', () => {
    const w = PRESETS[1].build(9); w.run(1.3); const json = saveWorld(w), v = loadWorld(json); expect(v.agents.length).toBe(w.agents.length); expect(v.plants.map((p) => p.leaves.length)).toEqual(w.plants.map((p) => p.leaves.length)); expect(v.count).toEqual(w.count); expect(v.day).toBeCloseTo(w.day, 5); expect(v.env.rh).toBeCloseTo(w.env.rh, 4); expect(v.decor).toHaveLength(w.decor.length);
    const a = w.ledger(), b = v.ledger(); expect(b.c / a.c).toBeCloseTo(1, 5); expect(b.w).toBeCloseTo(a.w, 2); const d = drift(v, () => v.run(0.5)); expect(d.c).toBeLessThan(1e-4); expect(v.agents.every((q) => Number.isFinite(q.x + q.y + q.z + q.health))).toBe(true);
  });
  it('refuses a file from another version', () => { expect(() => loadWorld('{"v":99}')).toThrow(/version/); });
});
describe('containers', () => {
  it.each(Object.keys(CONTAINERS) as ContainerId[])('%s holds a mixed crowd without losing anyone through the glass', (id) => {
    const w = emptyWorld(id, 2), E = w.extent(); w.addMoss(0, 0, 4); w.addLitter(0, 0, 3); for (const sp of ['springtail', 'woodlouse', 'worm', 'snail', 'spider', 'centipede'] as const) w.addAnimal(sp, 1, 1, 3); w.run(0.7);
    for (const a of w.agents) { expect(Math.abs(a.x)).toBeLessThanOrEqual(E.x + 0.01); expect(Math.abs(a.z)).toBeLessThanOrEqual(E.z + 0.01); expect(a.y).toBeGreaterThan(-0.01); expect(a.y).toBeLessThan(w.con.height); }
  });
});
describe('water', () => {
  it('poured water sinks in, and fills a lined pool', () => {
    const w = bare(); w.brush('pond', 0, 0, 3, 1.6); w.pour(0, 0, 20); w.pour(8, 0, 6); w.run(0.1); const at = (x: number, z: number) => w.env.surf[w.ter.cell(x, z)]; expect(at(0, 0)).toBeGreaterThan(0.3); expect(at(8, 0)).toBeLessThan(0.05); let high = 0; for (const i of w.ter.cells) high = Math.max(high, w.env.surf[i]); expect(high).toBeLessThan(2.5);
  });
  it('an open lid dries the soil faster than a closed one', () => { const wet = (lid: number) => { const w = bare('jar'); w.env.set.lid = lid; w.env.set.roomRH = 0.3; w.run(4); return w.ter.cells.reduce((s, i) => s + w.env.wet(i), 0); }; expect(wet(1)).toBeLessThan(wet(0) * 0.97); });
  it('a sealed jar fogs at night', () => { const w = PRESETS[0].build(3); let peak = 0; for (let i = 0; i < 40; i++) { w.run(0.025); peak = Math.max(peak, w.env.wallW.reduce((a, b) => a + b, 0)); } expect(peak).toBeGreaterThan(0); });
});
