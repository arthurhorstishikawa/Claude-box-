import { describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { Game } from '../public/highwater/js/village.js';
// @ts-expect-error untyped module
import { BUILD, mates, resist, warmOf } from '../public/highwater/js/defs.js';
// @ts-expect-error untyped module
import { rowOf } from '../public/highwater/js/rows.js';

const N = 128;
/** A village on a levelled square, so houses can be set down exactly. */
const flat = () => { const g = new Game(5), h = g.terrain.home, T = g.terrain, x0 = h.x - 9, z0 = h.z + 5; g.era = 9; for (const t of g.trees) if (t.x > x0 - 4 && t.x < x0 + 24 && t.z > z0 - 4 && t.z < z0 + 18) { t.alive = false; g.treeAt.delete(t.z * N + t.x); } for (let z = z0 - 3; z < z0 + 16; z++) for (let x = x0 - 3; x < x0 + 22; x++) { const i = z * N + x; T.bed[i] = T.base[i] = g.hearth.y; T.kind[i] = 0; g.water.h[i] = 0; }
  g.weather.systems.length = 0; g.weather.demo = { wind: 10, rain: 0, cloud: 0.2, temp: 16, hail: 0, bolt: 0, snow: 0, dust: 0, glaze: 0, jam: 0, up: 0, fog: 0 };
  const put = (kind: string, a: number, c: number, rot = 0, lv = 0) => { for (const k in g.res) g.res[k] = 200; const b = g.place(kind, x0 + a + 1.5, z0 + c + 1.5, rot); expect(b, kind).toBeTruthy(); b.prog = 1; b.lv = lv; return b; }; return { g, put, x0, z0 }; };

describe('Highwater: houses in a row', () => {
  it('houses wall to wall join, whichever way the street runs', () => {
    const { g, put } = flat(), a = put('hut', 0, 0), b = put('brickhouse', 3, 0), c = put('hut', 10, 0), d = put('hut', 10, 3), e = put('hut', 15, 0, 1), f = put('cob', 15, 3, 3); g.update(0.01);
    expect(b.row[0][0]).toBe(a.id); expect(b.row[1]).toBeNull(); expect(a.row[1][0]).toBe(b.id); expect(c.row ?? null).toBeNull(); expect(d.row ?? null).toBeNull(); // back to back is not a row
    expect(mates(e)).toBe(1); expect(mates(f)).toBe(1); expect(e.row[0][0]).toBe(f.id); expect(f.row[0][0]).toBe(e.id); // a street the other way, facing opposite sides
  });
  it('a gap, a step along the street or a tent does not join', () => { const { g, put } = flat(), a = put('hut', 0, 0), b = put('hut', 4, 0), c = put('hut', 7, 1), t = put('round', 0, 6), u = put('hut', 3, 6); g.update(0.01); for (const q of [a, b, c, t, u]) expect(mates(q)).toBe(0); });
  it('says so before it is built, and lets go when one is taken down or turned', () => {
    const { g, put, x0, z0 } = flat(), a = put('hut', 0, 0); g.bmap = new Map(g.buildings.map((q: any) => [q.id, q])); for (const k in g.res) g.res[k] = 200; const f = g.canPlace('hut', x0 + 4.5, z0 + 1.5, 0); expect(f.ok).toBe(true); expect(g.rowAt('hut', f, 0)[0][0]).toBe(a.id); expect(g.rowAt('hut', f, 1)).toBeNull(); expect(g.rowAt('field', f, 0)).toBeNull();
    const b = put('hut', 3, 0); g.update(0.01); expect(mates(a)).toBe(1); g.turn(b); expect(mates(a)).toBe(0); g.turn(b); expect(mates(a)).toBe(1); const seen: number[] = []; g.on((t: string, d: any) => { if (t === 'changed') seen.push(d.b.id); }); g.remove(b); g.update(0.01); expect(mates(a)).toBe(0); expect(seen).toContain(a.id);
  });
  it('a row is warmer and firmer, but fire crosses the shared wall', () => {
    const { g, put } = flat(), a = put('hut', 0, 0), b = put('hut', 3, 0), c = put('hut', 6, 0), far = put('hut', 12, 0); g.update(0.01); expect(warmOf(b)).toBeGreaterThan(warmOf(a)); expect(warmOf(a)).toBeGreaterThan(warmOf(far)); expect(resist(b)).toBe(resist(far) + 10);
    let spread = 0, lone = 0; for (let k = 0; k < 40; k++) { g.fires = [{ b, x: b.x + 1, z: b.z + 1, heat: 1, life: 1 }]; for (const q of [a, b, c, far]) { q.roof = q.wall = q.base = q.hp = 1; } g.water.soil.fill(1); for (let i = 0; i < 30; i++) g.updateFires(0.008); if (g.fires.some((q: any) => q.b === a || q.b === c)) spread++; if (g.fires.some((q: any) => q.b === far)) lone++; } expect(spread).toBeGreaterThan(4); expect(spread).toBeLessThan(36); expect(lone).toBe(0);
  });
  it('workshops join each other and houses, a shallow one against a deeper one too', () => {
    const { g, put } = flat(), a = put('smithy', 0, 0), b = put('weaver', 3, 0), c = put('hut', 6, 0), d = put('store', 9, 0), e = put('kiln', 12, 0); g.update(0.01);
    expect(a.row[1][0]).toBe(b.id); expect(b.row.map((q: any) => q[0])).toEqual([a.id, c.id]); expect(c.row.map((q: any) => q[0])).toEqual([b.id, d.id]); expect(d.row[1]).toBeNull(); expect(mates(e)).toBe(0); expect(resist(b)).toBe(resist({ ...b, row: null }) + 10);
  });
  it('every join is seen from both sides, for every kind and every way of facing', () => {
    const KINDS = ['hut', 'lumber', 'fisher', 'weaver', 'smithy', 'armoury', 'guard', 'school', 'warehouse', 'store', 'healer', 'bath', 'hall', 'thresher', 'sawmill', 'watermill']; let joined = 0;
    for (const k of KINDS) for (const j of KINDS) for (let rot = 0; rot < 4; rot++) for (const turn of [0, 2]) {
      const occ = new Uint16Array(N * N), mk = (id: number, kind: string, r: number, x: number, z: number) => { const D = BUILD[kind], w = r % 2 ? D.d : D.w, d = r % 2 ? D.w : D.d; for (let q = z; q < z + d; q++) for (let p = x; p < x + w; p++) occ[q * N + p] = id; return { id, kind, rot: r, x, z, w, d, y: 5, prog: 1 }; };
      const a = mk(1, k, rot, 20, 20), b = rot % 2 ? mk(2, j, (rot + turn) % 4, 20, 20 + a.d) : mk(2, j, (rot + turn) % 4, 20 + a.w, 20), by = (id: number) => [null, a, b][id], p = rowOf(a, occ, by, N), q = rowOf(b, occ, by, N); expect(!!p, `${k} ${j} ${rot} ${turn}`).toBe(!!q); if (p) joined++;
    }
    expect(joined).toBeGreaterThan(1500);
  });
});
