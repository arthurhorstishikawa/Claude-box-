import { describe, expect, it } from 'vitest';
// @ts-ignore plain modules
import { Game } from '../public/highwater/js/village.js';
// @ts-ignore
import { LORE } from '../public/highwater/js/defs.js';
// @ts-ignore
import { nets } from '../public/highwater/js/power.js';
// @ts-ignore
import { crafts } from '../public/highwater/js/crafts.js';
// @ts-ignore
import { KIND, N, idx } from '../public/highwater/js/terrain.js';

const wise = (seed = 5) => { const g = new Game(seed); g.era = 9; for (const k in LORE) g.known[k] = true; for (const k in g.res) g.res[k] = 300; return g; };
const spots = (g: any) => { const h = g.terrain.home, L: number[][] = []; for (let z = -28; z < 32; z++) for (let x = -28; x < 38; x++) if (g.canPlace('wheel', h.x + x, h.z + z).ok) L.push([h.x + x, h.z + z]); return L; };
const put = (g: any, s: number[]) => { const b = g.place('wheel', s[0], s[1], g.riverSide(g.canPlace('wheel', s[0], s[1]), 0)); b.prog = 1; g.bmap = new Map(g.buildings.map((q: any) => [q.id, q])); g.shaftV++; return b; };
const turn = (g: any, b: any, q = 14, temp = 15) => { g.weather.discharge = q; g.weather.now = { ...g.weather.now, temp }; for (let i = 0; i < 60; i++) crafts(g, b, 0.01, 0, 0, 1, []); };

describe('Highwater: a bare waterwheel', () => {
  it('waits for the lore, needs the stream, and hangs in it', () => {
    const raw = new Game(5); raw.era = 9; for (const k in raw.res) raw.res[k] = 300; expect(spots(raw)).toHaveLength(0);
    for (const seed of [5, 9, 21, 33]) { const g = wise(seed); for (let i = 0; i < 100; i++) g.update(0.1); const L = spots(g); expect(L.length, 'seed ' + seed).toBeGreaterThan(5); const b = put(g, L[0]), [dx, dz] = [[1, 0], [0, -1], [-1, 0], [0, 1]][b.rot], i = idx(b.x + dx * b.race, b.z + dz * b.race); expect(b.race).toBeGreaterThan(0); expect(g.terrain.kind[i]).toBe(KIND.BED); expect(b.y + 0.32 - b.big).toBeLessThan(g.terrain.bed[i] + g.water.h[i]); }
  });
  it('never stands over a dry shelf beside the river, and nor does a mill', () => {
    for (const seed of [1, 13]) { const g = wise(seed), h = g.terrain.home; for (let i = 0; i < 80; i++) g.update(0.1);
      for (const kind of ['wheel', 'watermill']) { let n = 0; for (let z = -28; z < 32; z++) for (let x = -28; x < 38; x++) { const f = g.canPlace(kind, h.x + x, h.z + z); if (!f.ok) continue; const rot = g.riverSide(f, 0), k = g.race(f, rot), [dx, dz] = [[1, 0], [0, -1], [-1, 0], [0, 1]][rot]; expect(g.water.h[idx(f.x + (f.w >> 1) + dx * k, f.z + (f.d >> 1) + dz * k)], `${kind} ${seed}`).toBeGreaterThan(0.15); n++; } expect(n).toBeGreaterThan(40); } }
  });
  it('turns with nobody at it, but not in drought, flood or hard frost', () => {
    const g = wise(), b = put(g, spots(g)[0]); turn(g, b); expect(b.power).toBeGreaterThan(0.9); for (const [q, t] of [[3, 15], [60, 15], [14, -12]]) { turn(g, b, q, t); expect(b.power).toBeLessThan(0.05); }
  });
  it('drives whatever touches it, and by shaft whatever does not', () => {
    const B = (id: number, kind: string, x: number, z: number, w = 3) => ({ id, kind, x, z, w, d: w, prog: 1 }) as any, L = [B(1, 'wheel', 10, 10, 1), B(2, 'sawmill', 11, 9), B(3, 'weaver', 14, 9), B(4, 'kiln', 5, 9), B(5, 'hut', 9, 11, 2), B(6, 'wheel', 40, 40, 1)], occ = new Int32Array(N * N);
    for (const b of L) for (let z = b.z; z < b.z + b.d; z++) for (let x = b.x; x < b.x + b.w; x++) occ[z * N + x] = b.id;
    let n = nets(new Set(), occ, L); expect(n).toHaveLength(2); expect(n[0].src).toEqual([1]); expect(n[0].use).toEqual([2]);
    n = nets(new Set([10 * N + 9, 10 * N + 8]), occ, L); expect(n).toHaveLength(2); expect([...n[0].use].sort()).toEqual([2, 4]); expect(n[0].cells).toHaveLength(2);
    L.push(B(7, 'wheel', 11, 12, 1)); occ[12 * N + 11] = 7; n = nets(new Set(), occ, L); expect([...n[0].src].sort()).toEqual([1, 7]);
  });
  it('in the game a workshop built against it runs, and stops when the wheel goes', () => {
    const g = wise(); let done = false;
    for (const s of spots(g)) { const f = g.canPlace('wheel', s[0], s[1]); for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = f.x + dx * 2, z = f.z + dz * 2, c = g.canPlace('weaver', x + 0.5, z + 0.5); const touch = c.ok && c.x <= f.x + 1 && c.x + c.w >= f.x && c.z <= f.z + 1 && c.z + c.d >= f.z && !(c.x <= f.x && f.x < c.x + c.w && c.z <= f.z && f.z < c.z + c.d) && ((f.x >= c.x && f.x < c.x + c.w) || (f.z >= c.z && f.z < c.z + c.d)); if (!touch) continue; const b = put(g, s), w = g.place('weaver', x + 0.5, z + 0.5); if (!w) { g.remove(b); continue; } w.prog = 1; g.bmap.set(w.id, w); g.shaftV++; g.wantsPower = () => 1; turn(g, b); for (let i = 0; i < 40; i++) g.turnShafts(0.01); expect(w.net).toBe(true); expect(w.drive).toBeGreaterThan(0.9); g.remove(b); g.turnShafts(0.01); expect(w.drive).toBe(0); done = true; break; } if (done) break; }
    expect(done).toBe(true);
  });
});
