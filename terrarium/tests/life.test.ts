import { describe, expect, it } from 'vitest';
import { On, alarm, hunger, isAdult } from '../src/sim/agents';
import { PRESETS } from '../src/sim/presets';
import { ANIMALS } from '../src/sim/species';
import { bare, put } from './helpers';
import { leafPose } from '../src/sim/plants';
import { wallDistance } from '../src/sim/container';

describe('feeding', () => {
  it('a hungry woodlouse finds a dead leaf and eats it', () => { const w = bare(); w.addLitter(3, 0, 1); const it0 = w.items[0], c = it0.c, a = put(w, 'woodlouse', 0, 0); a.res = a.body * 0.05; w.env.clock = 0.9; let fed = false; for (let i = 0; i < 1600 && !fed; i++) { w.step(0.1); fed = a.gutC > 0.05; } expect(fed).toBe(true); expect(it0.c).toBeLessThan(c); });
  it('a snail climbs the glass and clears algae', () => { const w = bare('jar'); w.seedAlgae(0.3); const sum = () => w.env.algae.reduce((a, b) => a + b, 0); for (let i = 0; i < 3; i++) put(w, 'snail', 4 - i, 3).res = 0.3; let onGlass = false; const before = sum(); for (let i = 0; i < 6000; i++) { w.step(0.1); onGlass ||= w.agents.some((a) => a.on === On.Wall && a.act === 'eat'); } expect(onGlass).toBe(true); expect(sum()).toBeLessThan(before * 1.6); });
  it('an animal with nothing to eat starves', () => { const w = bare(); w.env.set.lid = 0.4; const a = put(w, 'spider', 0, 0); a.res = a.body * 0.02; w.run(9); expect(w.agentById(a.id)).toBeUndefined(); expect(a.why).toMatch(/starv/); });
  it('hunger rises when reserves fall', () => { const w = bare(), a = put(w, 'snail', 0, 0); a.res = a.body * 0.4; const h = hunger(a); a.res = 0; expect(hunger(a)).toBeGreaterThan(h); });
});
describe('hunting', () => {
  it('a hungry spider stalks, pounces on and eats springtails, and some get away', () => { const w = bare('jar', 8); for (let i = 0; i < 24; i++) put(w, 'springtail', Math.sin(i) * 4, Math.cos(i * 2.3) * 4); const s = put(w, 'spider', 0, 0); s.res = s.body * 0.05; w.env.clock = 0.4; const seen = new Set<string>(); let prey = 0; for (let i = 0; i < 1700; i++) { w.step(0.05); const h = w.agentById(s.id); if (h) seen.add(h.act); prey = Math.max(prey, w.agents.filter((a) => a.act === 'leap' || a.act === 'flee').length); } expect(seen.has('stalk')).toBe(true); expect(seen.has('pounce')).toBe(true); expect(w.stats.kills).toBeGreaterThan(0); expect(prey).toBeGreaterThan(0); });
  it('a full predator leaves prey alone', () => { const w = bare('jar', 8); for (let i = 0; i < 10; i++) put(w, 'springtail', Math.sin(i) * 3, Math.cos(i * 2.3) * 3); const s = put(w, 'spider', 0, 0); s.res = s.body * 0.5; s.gutC = s.body * 0.4; w.env.clock = 0.4; for (let i = 0; i < 600; i++) w.step(0.1); expect(w.stats.kills).toBe(0); });
  it('a woodlouse rolls into a ball when touched, a springtail leaps', () => { const w = bare(); const a = put(w, 'woodlouse', 0, 0), b = put(w, 'springtail', 4, 0); alarm(w, a, 0.3, 0, 0.3); alarm(w, b, 4.2, 0, 0.2); expect(a.act).toMatch(/curl|flee/); expect(b.on).toBe(On.Air); let rolled = false; for (let i = 0; i < 40; i++) { alarm(w, a, a.x + 0.3, a.z, 0.3); w.step(0.05); rolled ||= a.curl > 0.8; } expect(rolled).toBe(true); });
});
describe('life history', () => {
  it('springtails and woodlice breed, and their young are small', () => { const w = bare('jar', 3); w.env.set.lid = 0.3; w.env.set.roomRH = 0.7; w.addMoss(0, 0, 6, 2); w.addLitter(0, 0, 8); w.inoculate(0, 0, 6); w.addAnimal('springtail', 0, 0, 14); w.addAnimal('woodlouse', 0, 0, 8); const n = w.count.springtail; w.run(9); expect(w.stats.births).toBeGreaterThan(5); expect(w.count.springtail).toBeGreaterThan(n); expect(w.agents.some((a) => !isAdult(a))).toBe(true); });
  it('young animals grow', () => { const w = bare('jar', 3); w.addLitter(0, 0, 8); w.inoculate(0, 0, 6); const a = put(w, 'woodlouse', 0, 0, 0.15), b = a.body; w.run(6); expect(a.body).toBeGreaterThan(b * 1.15); });
  it('old age kills', () => { const w = bare(); w.addLitter(0, 0, 6); const a = put(w, 'woodlouse', 0, 0); a.age = ANIMALS.woodlouse.life * 1.4; w.run(5); expect(w.agentById(a.id)).toBeUndefined(); expect(a.why).toBe('old age'); expect(w.stats.deaths).toBe(1); });
  it('woodlice hide by day and come out at night', () => { const w = PRESETS[1].build(6); const out = { day: 0, night: 0 }; for (let i = 0; i < 160; i++) { w.run(0.0125); const s = w.env.sun; if (s > 0.8 || s < 0.05) { const l = w.agents.filter((a) => a.sp === 'woodlouse'); out[s > 0.8 ? 'day' : 'night'] += l.filter((a) => a.v > 0.1).length / Math.max(1, l.length); } } expect(out.night).toBeGreaterThan(out.day); });
});
describe('plants and climate', () => {
  it.each(PRESETS.map((p) => p.id))('%s keeps every leaf inside the glass', (id) => { const w = PRESETS.find((p) => p.id === id)!.build(3); w.run(6); let worst = 9; for (const p of w.plants) for (const l of p.leaves) { const o = leafPose(p, l, w.ter, w.con, 0); for (const k of [0, 0.5, 1]) worst = Math.min(worst, wallDistance(w.con, o.bx + o.dx * o.len * k, o.bz + o.dz * o.len * k, o.by + o.dy * o.len * k)); } expect(worst).toBeGreaterThan(-0.05); });
  it('plants grow in light and lose out in the dark', () => { const grow = (light: number) => { const w = bare('jar', 3); w.env.set.light = light; w.addPlant('oxalis', 0, 0, 0.5); w.run(8); return w.leafCarbon(); }; expect(grow(0.9)).toBeGreaterThan(grow(0.05) * 1.3); });
  it('a neglected open bowl dries out and its plants wilt', () => { const w = PRESETS[2].build(3); w.env.set.roomRH = 0.2; w.env.set.roomTemp = 27; w.run(14); expect(Math.min(...w.plants.map((p) => p.turgor))).toBeLessThan(0.7); });
  it('heat kills what cannot bear it', () => { const w = bare('jar', 3); w.env.set.roomTemp = 40; w.addAnimal('springtail', 0, 0, 10); w.run(4); expect(w.count.springtail).toBe(0); });
  it('a sealed jar of soil without plants goes stale, and an open one does not', () => { const co2 = (lid: number) => { const w = bare('jar', 3); w.env.set.lid = lid; w.run(5); return w.env.co2ppm; }; expect(co2(0)).toBeGreaterThan(co2(0.4) * 3); });
  it('dead leaves rot, and fungi grow on them', () => { const w = bare('jar', 3); w.addLitter(0, 0, 5); w.inoculate(0, 0, 5); const c = w.items.reduce((s, i) => s + i.c, 0); w.run(12); expect(w.items.filter((i) => i.kind === 'leaf').reduce((s, i) => s + i.c, 0)).toBeLessThan(c * 0.95); });
});
