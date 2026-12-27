import { describe, expect, it } from 'vitest';
import { On, hunger } from '../src/sim/agents';
import { wallDistance } from '../src/sim/container';
import { DISH_FULL } from '../src/sim/decor';
import { PRESETS } from '../src/sim/presets';
import { loadWorld, saveWorld } from '../src/sim/save';
import { ANIMALS, BIRD_IDS, isBird } from '../src/sim/species';
import { World } from '../src/sim/world';
import { BirdId, birdGeometry } from '../src/render/birdBody';
import { BIRD_TRIANGLES } from '../src/ui/lod';
const aviary = (seed: number) => PRESETS.find((p) => p.id === 'aviary')!.build(seed);
const until = (w: World, days: number, f: () => boolean, dt = 0.1) => { const end = w.time + days * w.dayS; while (w.time < end) { w.step(dt); if (f()) return true; } return false; };

describe('birds from day to day', () => {
  it('fly, but never through the glass, the roof or the floor, and never to an impossible place', () => {
    const w = aviary(2); let air = 0, worst = 9, low = 9, high = 0, jump = 0; const at = new Map<number, number[]>();
    for (let i = 0; i < 2400; i++) { w.step(0.05); for (const a of w.birds) { if (a.on === On.Air) air++; worst = Math.min(worst, wallDistance(w.con, a.x, a.z, a.y)); low = Math.min(low, a.y - w.ter.ground(a.x, a.z)); high = Math.max(high, a.y); const o = at.get(a.id); if (o) jump = Math.max(jump, Math.hypot(a.x - o[0], a.y - o[1], a.z - o[2]) / 0.05); at.set(a.id, [a.x, a.y, a.z]); } }
    expect(air).toBeGreaterThan(20); expect(worst).toBeGreaterThan(0); expect(low).toBeGreaterThan(-2.5); expect(high).toBeLessThan(w.con.height); expect(jump).toBeLessThan(400);
  });
  it('a hungry finch goes to the dish and the seed goes down by what it eats', () => {
    const w = aviary(3), a = w.agents.find((x) => x.sp === 'finch')!, d = w.decor.find((x) => x.kind === 'dish')!; w.env.clock = 0.4; w.env.set.care = false; a.res *= 0.2; a.gutC = 0; const c = d.food!.c, h = hunger(a);
    expect(until(w, 0.3, () => a.act === 'eat' && a.gutC > 0)).toBe(true); w.run(0.05); expect(d.food!.c).toBeLessThan(c); expect(hunger(a)).toBeLessThan(h);
  });
  it('they hunt: small animals disappear into birds', () => { const w = aviary(4); w.run(3); expect(w.birds.reduce((s, a) => s + a.kills, 0)).toBeGreaterThan(5); expect(w.stats.kills).toBeGreaterThan(5); });
  it('sleep at night and are busy by day', () => { const w = aviary(5), n = { day: [0, 0], night: [0, 0] }; for (let i = 0; i < 120; i++) { w.run(1 / 60); const s = w.env.sun, k = s > 0.8 ? 'day' : s < 0.03 ? 'night' : null; if (k) for (const a of w.birds) { n[k][1]++; if (a.act === 'sleep') n[k][0]++; } } expect(n.night[0] / n.night[1]).toBeGreaterThan(0.6); expect(n.day[0] / n.day[1]).toBeLessThan(0.1); });
  it('starve when nobody fills the dish', () => { const w = aviary(6); w.env.set.care = false; for (const d of w.decor) if (d.food) { w.env.out.c += d.food.c; w.env.out.n += d.food.n; d.food.c = d.food.n = 0; } w.run(20); expect(w.count.finch).toBe(0); });
  it('refilling a dish never overfills it, and the seed is booked', () => { const w = aviary(1), d = w.decor.find((x) => x.kind === 'dish')!, L = w.ledger(); d.food!.c *= 0.5; d.food!.n *= 0.5; const c = d.food!.c; w.env.out.c += c; w.env.out.n += d.food!.n; w.fillDish(d); expect(d.food!.c).toBeLessThanOrEqual(DISH_FULL * 1.001); const M = w.ledger(); expect(Math.abs(M.c - L.c) / L.c).toBeLessThan(1e-6); });
});
describe('birds over the weeks', () => {
  it('pair, build, lay, hatch and fledge, while every milligram stays on the books', () => {
    const w = aviary(1), L = w.ledger(), seen = new Set<string>(), start = w.birds.length || 10; let grown = false;
    until(w, 34, () => { if (w.nests.some((n) => n.built > 0 && n.built < 1)) seen.add('building'); if (w.eggs.some((e) => isBird(e.sp))) seen.add('eggs'); if (w.birds.some((a) => a.act === 'nestling')) seen.add('chicks'); if (w.birds.some((a) => a.mum && isBird(a.sp) && a.act === 'fly')) grown = true; return seen.size === 3 && grown && w.day > 14; }, 0.2);
    expect([...seen].sort()).toEqual(['building', 'chicks', 'eggs']); expect(grown).toBe(true); expect(w.birds.length).toBeGreaterThan(start * 0.6);
    const M = w.ledger(); expect(Math.abs(M.c - L.c) / L.c).toBeLessThan(1e-6); expect(Math.abs(M.n - L.n) / L.n).toBeLessThan(1e-6); expect(Math.abs(M.w - L.w) / L.w).toBeLessThan(1e-6);
    // a nest with eggs or chicks in it survives being saved
    const v = loadWorld(saveWorld(w)); expect(v.nests.length).toBe(w.nests.length); expect(v.eggs.map((e) => e.nest)).toEqual(w.eggs.map((e) => e.nest)); const seed = (q: World) => q.decor.reduce((s, d) => s + (d.food?.c ?? 0), 0); expect(Math.abs(seed(v) / seed(w) - 1)).toBeLessThan(1e-5); const a = v.ledger(); v.run(1); const b = v.ledger(); expect(Math.abs(a.c - b.c) / a.c).toBeLessThan(1e-6); expect(v.birds.length).toBeGreaterThan(0);
    for (const k of BIRD_IDS) expect(w.count[k]).toBeLessThanOrEqual(ANIMALS[k].cap * 1.8);
  });
  it('taking down an occupied nest box does not lose anything', () => { const w = aviary(1); until(w, 20, () => w.nests.some((n) => n.kind === 'box' && n.built > 0.5), 0.2); const n = w.nests.find((q) => q.kind === 'box')!, L = w.ledger(); w.removeDecor(n.decor); expect(w.nests.includes(n)).toBe(false); w.run(0.5); const M = w.ledger(); expect(Math.abs(M.c - L.c) / L.c).toBeLessThan(1e-6); });
  it('is cheap enough to run on a phone', () => { const w = aviary(1), t = performance.now(); for (let i = 0; i < 1000; i++) w.step(0.05); expect((performance.now() - t) / 1000).toBeLessThan(3); });
});
describe('the bird model', () => {
  it('has the triangle counts quoted on the loading screen', () => { expect([1, 0.36, 0.14].map((k) => birdGeometry('finch', k).index!.count / 3)).toEqual(BIRD_TRIANGLES); });
  it.each(BIRD_IDS)('%s has no broken vertices', (k) => { const p = birdGeometry(k as BirdId, 0.36).getAttribute('position').array; expect(p.length).toBeGreaterThan(900); expect(Array.prototype.every.call(p, Number.isFinite)).toBe(true); });
});
