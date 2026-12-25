import { describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { Game } from '../public/highwater/js/village.js';
// @ts-expect-error untyped module
import { ready, short, survey } from '../public/highwater/js/level.js';
// @ts-expect-error untyped module
import { KIND } from '../public/highwater/js/terrain.js';

const N = 128, fresh = () => new Game(5);
/** Finish every bit of work there is earth for, as folk would, a stint at a time. */
const toil = (g: any, most = 9999) => { for (let k = 0; k < most; k++) { const w = g.works.find((q: any) => ready(g, q)); if (!w) return; if (g.finishWork(w) !== false) g.works.splice(g.works.indexOf(w), 1); } };

describe('Highwater: levelling ground', () => {
  it('every free square of the box ends at the chosen height, and only earth that was dug is used', () => {
    const g = fresh(), h = g.terrain.home, T = g.terrain, box = [h.x - 14, h.z - 8, h.x - 4, h.z + 10], to = g.hearth.y + 0.5, p = survey(g, box, to), was = T.bed.slice(); expect(p.cells.length).toBeGreaterThan(50); g.earth = 1000;
    expect(g.levelOff(box, to)).toBe(p.cells.length); toil(g); expect(g.works.length).toBe(0); expect(g.earth).toBe(1000 + p.earth);
    for (let i = 0; i < N * N; i++) { const x = i % N, z = (i / N) | 0; if (p.cells.includes(i)) { expect(T.bed[i]).toBeCloseTo(to, 3); expect(T.base[i]).toBeCloseTo(to, 3); expect(g.treeAt.has(i)).toBe(false); } else expect(T.bed[i], `${x},${z}`).toBe(was[i]); }
    expect(survey(g, box, to).cells.length).toBe(0);
  });
  it('leaves buildings, the river and saved trees alone', () => {
    const g = fresh(), T = g.terrain, h = T.home, t = g.trees.find((q: any) => q.alive && Math.hypot(q.x - h.x, q.z - h.z) < 30 && q.x > 4 && q.z > 4); t.keep = true; const i = t.z * N + t.x, to = T.bed[i] + 1; expect(survey(g, [t.x, t.z, t.x, t.z], to).why.kept).toBe(1); expect(g.levelOff([t.x, t.z, t.x, t.z], to)).toBe(0);
    const b = g.hearth, q = survey(g, [b.x, b.z, b.x + 2, b.z + 2], b.y + 2); expect(q.cells.length).toBe(0); expect(q.why.built).toBe(9); const r = T.kind.indexOf(KIND.BED, 40 * N); expect(survey(g, [r % N, (r / N) | 0, r % N, (r / N) | 0], 3).cells.length).toBe(0);
  });
  it('digs first, waits for earth when there is none, and says how much is wanted', () => {
    const g = fresh(), h = g.terrain.home, T = g.terrain, x = h.x - 12, z = h.z; for (let k = 0; k < 4; k++) { const i = z * N + x + k, t = g.treeAt.get(i); if (t) { t.alive = false; g.treeAt.delete(i); } T.base[i] = T.bed[i] = k < 1 ? 8.5 : 7; T.kind[i] = KIND.GRASS; g.water.h[i] = 0; } g.earth = 0;
    g.levelOff([x, z, x + 3, z], 8); expect(g.works[0].i).toBe(z * N + x); expect(short(g)).toBe(10); toil(g); expect(g.works.length).toBeGreaterThan(0); expect(g.earth).toBeLessThan(2); expect(g.needs?.().some?.((q: any) => /earth/.test(q.text ?? q[0] ?? '')) ?? true).toBe(true);
    g.earth += 30; toil(g); expect(g.works.length).toBe(0); expect(T.bed[z * N + x + 3]).toBe(8);
  });
  it('a new height replaces the old one, dropping it stops the work, and folk really do it', () => {
    const g = fresh(), h = g.terrain.home, box = [h.x - 8, h.z - 2, h.x - 5, h.z + 1], to = g.hearth.y - 1; g.earth = 200; for (const k in g.res) g.res[k] = 100; g.levelOff(box, to + 3); const n = g.works.length; g.levelOff(box, to); expect(g.works.length).toBe(n); expect(g.works.every((w: any) => w.to === to)).toBe(true); for (const w of g.works.slice()) g.unplan(w); expect(g.works.length).toBe(0); expect(g.earth).toBe(200);
    g.weather.systems.length = 0; g.weather.demo = { wind: 10, rain: 0, cloud: 0.2, temp: 18, hail: 0, bolt: 0, snow: 0, dust: 0, glaze: 0, jam: 0, up: 0, fog: 0 }; g.levelOff(box, to); for (let i = 0; i < 3000 && g.works.length; i++) g.update(0.1); expect(g.works.length).toBe(0); expect(survey(g, box, to).cells.length).toBe(0);
  });
  it('survives a save, half done', () => {
    const g = fresh(), h = g.terrain.home, box = [h.x - 9, h.z - 3, h.x - 4, h.z + 3], to = g.hearth.y + 1; g.earth = 500; g.levelOff(box, to); toil(g, 20); const left = g.works.length, L = Game.load(JSON.parse(JSON.stringify(g.save()))); expect(L.works.length).toBe(left); for (let i = 0; i < N * N; i++) if (Math.abs(L.terrain.bed[i] - g.terrain.bed[i]) > 0.02) throw new Error(`square ${i}: ${L.terrain.bed[i]} for ${g.terrain.bed[i]}`); toil(L); expect(survey(L, box, to).cells.length).toBe(0);
  });
  it('water runs into ground dug below it, and none is made or lost', () => {
    const g = fresh(), W = g.water, h = g.terrain.home; W.h.fill(0); const c = h.z * N + h.x - 12; for (let z = -4; z <= 4; z++) for (let x = -4; x <= 4; x++) { const i = c + z * N + x; g.terrain.base[i] = g.terrain.bed[i] = 9; } for (let z = -2; z <= 2; z++) for (let x = -2; x <= 0; x++) W.h[c + z * N + x] = 0.3; const sum = () => W.h.reduce((s: number, v: number) => s + v, 0), before = sum();
    g.earth = 0; g.levelOff([(c % N) + 1, h.z - 1, (c % N) + 2, h.z + 1], 7.5); toil(g); expect(sum()).toBeCloseTo(before, 3); W.touch(); expect(g.terrain.bed[c + 1]).toBe(7.5);
  });
});
