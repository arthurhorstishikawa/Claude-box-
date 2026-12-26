import { describe, expect, it } from 'vitest';
// @ts-ignore plain modules
import { N } from '../public/highwater/js/terrain.js';
// @ts-ignore
import { Realm } from '../public/highwater/js/region.js';
// @ts-ignore
import { rooms, resist } from '../public/highwater/js/defs.js';
// @ts-ignore
import { countLinks, hitch, join, linksOf, near, noPair, pairs, spanAt } from '../public/highwater/js/spans.js';

/** Two houses on a level field, `gap` paces apart. */
const pair = (gap = 3, la = 1, lb = 1, kinds = ['brickhouse', 'brickhouse'], dz = 0) => {
  const r = new Realm(5), g = r.game, T = g.terrain, h = T.home; g.era = 3; for (const k in g.res) g.res[k] = 500;
  let at: any; for (let z = 12; z < N - 20 && !at; z++) for (let x = 12; x < N - 24 && !at; x++) { let ok = Math.hypot(x - h.x, z - h.z) > 9; for (let j = -1; j < 9 && ok; j++) for (let i = -1; i < 16; i++) { const c = (z + j) * N + x + i; if (g.occ[c] || g.water.h[c] > 0 || Math.abs(T.base[c] - T.base[z * N + x]) > 2) { ok = false; break; } } if (ok) at = { x, z }; }
  const y = T.base[at.z * N + at.x]; for (let j = -1; j < 9; j++) for (let i = -1; i < 16; i++) { const c = (at.z + j) * N + at.x + i; T.base[c] = T.bed[c] = y; const t = g.treeAt.get(c); if (t) { t.alive = false; g.treeAt.delete(c); } }
  const A = g.place(kinds[0], at.x, at.z, 0, true), B = g.place(kinds[1], at.x + A.w + gap, at.z + dz, 0, true); A.prog = B.prog = 1; A.lv = la; B.lv = lb; g.bmap = new Map(g.buildings.map((b: any) => [b.id, b]));
  const tick = () => { g.rowN = 0; g.update(0.05); }; return { r, g, A, B, at, tick };
};

describe('Highwater: bridge rooms', () => {
  it('both houses must have two floors', () => {
    for (const [a, b] of [[0, 0], [1, 0], [0, 1]]) { const { g, A, B } = pair(3, a, b); expect(join(g, A, B)).toMatch(/both need two floors/i); expect(g.count('link')).toBe(0); expect(near(g, A)[0].f.why).toMatch(/two floors/); }
    const { g, A, B } = pair(), wood = g.res.wood; expect(join(g, A, B)).toBe(''); expect(g.res.wood).toBe(wood - 24); expect(linksOf(g, B)).toHaveLength(1); expect(near(g, A).find((e: any) => e.b === B)).toBeUndefined(); expect(join(g, A, B)).not.toBe('');
  });
  it('hangs clear of the ground, which stays open to walk through but not to build on', () => {
    const { g, A, B, tick } = pair(); join(g, A, B); const l = linksOf(g, A)[0]; expect([l.w, l.x]).toEqual([3, A.x + A.w]); expect(l.y - A.y).toBeCloseTo(1.58, 1); tick();
    for (let z = l.z; z < l.z + l.d; z++) for (let x = l.x; x < l.x + l.w; x++) expect(g.occ[z * N + x]).toBe(0);
    expect(g.findPath(l.x + 1.5, A.z - 0.5, l.x + 1.5, A.z + A.d + 0.5).length).toBeLessThan(8); expect(g.canPlace('well', l.x + 1, l.z, 0).why).toMatch(/hangs over/);
    g.water.h[l.z * N + l.x] = 1; expect(g.floodIn(l)).toBe(0);
  });
  it('people build it, and then both houses gain beds, warmth and strength', () => {
    const { g, A, B, tick } = pair(); const beds = rooms(A, 'house'), was = resist(A); join(g, A, B); const l = linksOf(g, A)[0]; for (let k = 0; k < 9000 && l.prog < 1; k++) { g.weather.gust = 0; g.update(0.05); } expect(l.prog).toBe(1); tick();
    for (const b of [A, B]) { expect(rooms(b, 'house')).toBe(beds + 2); expect(b.tied).toBe(1); } expect(resist(A)).toBe(was + 4);
    g.remove(l); tick(); expect(rooms(A, 'house')).toBe(beds); expect(resist(A)).toBe(was);
  });
  it('falls when a house loses its upper floor or goes', () => {
    for (const lose of [(g: any, A: any) => { A.lv = 0; }, (g: any, A: any) => g.remove(A)]) { const { g, A, B, tick } = pair(); join(g, A, B); linksOf(g, A)[0].prog = 1; tick(); expect(B.tied).toBe(1); lose(g, A); tick(); expect(g.count('link') + g.buildings.filter((b: any) => b.kind === 'link').length).toBe(0); expect(B.tied).toBe(0); expect(B.extra).toBe(0); }
    const a = { id: 1, kind: 'hut', y: 0, lv: 1, prog: 1 }, l = { id: 3, kind: 'link', a: 1, b: 2, y: 1.5 }; expect(countLinks([a, l])).toEqual([l]);
  });
  it('says why not: too far, uneven floors, something between', () => {
    expect(spanAt(pair(6).g, ...(Object.values(pair(6)).slice(2, 4) as [any, any]))).toBeNull(); let q = pair(3, 1, 1, ['hut', 'longhouse'], 0); expect(spanAt(q.g, q.A, q.B).why || '').not.toMatch(/two floors/);
    q = pair(); q.B.y += 0.8; expect(spanAt(q.g, q.A, q.B).why).toMatch(/not level/); q = pair(); q.g.place('well', q.A.x + 4, q.A.z + 1, 0, true); expect(spanAt(q.g, q.A, q.B).why).toMatch(/something stands/);
  });
  it('the Build menu knows which homes can be joined, and why others cannot', () => {
    let q = pair(3, 0, 1); expect(pairs(q.g)).toEqual([]); expect(hitch(q.g, q.A)).toMatch(/only one floor/); expect(noPair(q.g)).toMatch(/2 floors each/);
    q = pair(); const P = pairs(q.g); expect(P).toHaveLength(1); expect([P[0].a, P[0].b]).toEqual([q.A, q.B]); expect(P[0].f.look).toBe('brick'); join(q.g, q.A, q.B); expect(linksOf(q.g, q.A)[0].look).toBe('brick'); expect(pairs(q.g)).toEqual([]);
  });
  it('is there after a save', () => { const { r, g, A, B, tick } = pair(); join(g, A, B); linksOf(g, A)[0].prog = 1; tick(); const L = Realm.load(JSON.parse(JSON.stringify(r.save()))); const l = L.game.buildings.find((b: any) => b.kind === 'link'); expect([l.a, l.b]).toEqual([A.id, B.id]); L.game.update(0.05); expect(L.game.byId(A.id).tied).toBe(1); });
});
