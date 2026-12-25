import { beforeAll, describe, expect, it } from 'vitest';
// @ts-ignore the library as text: it is a plain script that expects a page around it
import three from '../public/highwater/vendor/three-0.160.0.min.js?raw';

let M: any, BUILD: any, TALL: string[];
beforeAll(async () => {
  const w = globalThis as any; w.window ||= w; const m = { exports: {} as any }; new Function('module', 'exports', three)(m, m.exports); w.THREE = m.exports;
  M = await import('../public/highwater/js/models.js' as string); ({ BUILD, TALL } = (await import('../public/highwater/js/defs.js' as string)) as any);
});
const model = (kind: string, o = {}) => { const g = M.building({ kind, w: BUILD[kind].w, d: BUILD[kind].d, rot: 0, prog: 1, hp: 1, id: 3, lv: 0, sails: true, ...o }); g.computeBoundingBox(); return g; };
const HOUSES = ['hut', 'pile', 'longhouse', 'round', 'brickhouse', 'cob', 'store', 'weaver', 'guard', 'armoury', 'school', 'warehouse', 'granary', 'smithy', 'fisher', 'court'];

describe('Highwater: building models', () => {
  it('houses in a row meet at the edge of the plot and nowhere cross it, and a taller one keeps its own eaves above', () => {
    for (const k of ['hut', 'longhouse', 'brickhouse', 'town', 'cob', 'pile', 'lumber', 'fisher', 'weaver', 'smithy', 'armoury', 'mint', 'guard', 'school', 'warehouse', 'store', 'granary', 'healer', 'bath', 'hall', 'thresher']) { const e = BUILD[k].w / 2, b = model(k, { row: [null, [9, 99, 99]] }).boundingBox; expect(b.max.x, k).toBeCloseTo(e, 1); expect(b.min.x, k).toBeLessThan(-0.8); const c = model(k, { row: [[9, 99, 99], [8, 99, 99]] }).boundingBox; expect(c.min.x, k).toBeCloseTo(-e, 1); expect(c.max.x, k).toBeCloseTo(e, 1); } for (const k of ['sawmill', 'watermill']) expect(model(k, { row: [[9, 99, 99], null] }).boundingBox.min.x, k).toBeCloseTo(-1.5, 1);
    expect(model('hut', { lv: 2, row: [null, [9, 1.48, 2.48]] }).boundingBox.max.x).toBeGreaterThan(1.55); expect(model('hut', { lv: 0, row: [null, [9, 1.48, 2.48]] }).boundingBox.max.x).toBeCloseTo(1.5, 1);
  });
  it('each new floor lifts the roof by one storey and hardly widens the house', () => {
    for (const k of HOUSES) { expect(TALL).toContain(k); const h = [0, 1, 2, 5].map(lv => model(k, { lv }).boundingBox), top = h.map(b => b.max.y); expect(top[1] - top[0], k).toBeCloseTo(1.1, 0); expect(top[3] - top[2], k).toBeCloseTo(3.3, 0); for (const b of h) { expect(b.max.x, k).toBeLessThan(h[0].max.x + 0.3); expect(b.max.z, k).toBeLessThan(Math.max(h[0].max.z, BUILD[k].d / 2) + 0.3); } }
  });
  it('every kind can be drawn half built, whole, tall and battered', () => { for (const k in BUILD) for (const o of [{ prog: 0.1 }, { prog: 0.6 }, {}, { lv: 14 }, { hp: 0.3, wall: 0.3, roof: 0.2, lv: 2 }]) { const g = model(k, o); expect(g.index.count, k).toBeGreaterThan(0); expect(Number.isFinite(g.boundingBox.max.y), k).toBe(true); expect(g.index.count / 3, k).toBeLessThan(14000); } });
  it('a house goes up from the ground', () => { const at = [0.2, 0.5, 0.8].map(prog => model('hut', { prog }).index.count); expect(at[1]).toBeGreaterThan(at[0]); expect(at[2]).toBeGreaterThan(at[1]); });
});
