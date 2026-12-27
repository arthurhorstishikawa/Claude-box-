// @ts-nocheck
// Unlocking land: the same village on the same ground, with one more piece of the world round it to build on.
import { afterEach, describe, expect, it } from 'vitest';
const js = '../public/highwater/js/';
const { Realm } = await import(js + 'region.js');
const { Game } = await import(js + 'village.js');
const T = await import(js + 'terrain.js');
const P = await import(js + 'plots.js');
const { firstLand } = await import(js + 'globe.js');
const { Water } = await import(js + 'water.js');
const { risk, lay } = await import(js + 'floodworker.js');
const { KIND, CORE, resize } = T;
const O = P.PLOT;
const rng = s => () => ((s = (s * 16807) % 2147483647) / 2147483647);
const realm = seed => { const R = new Realm(seed), g = R.game; g.raidT = 999; g.weather.systems.length = 0; g.weather.head = 99; g.res.wood = 9999; return R; };
const pick = (R, f) => R.parcels().find(q => q.near && f(q));
afterEach(() => resize(CORE));

describe('unlocking land', () => {
  it('keeps everything where it stood', () => {
    const R = realm(5), g = R.game; for (let i = 0; i < 300; i++) g.update(0.1);
    const h = g.terrain.home; for (let x = h.x - 9; x < h.x - 5; x++) g.earthwork(x, h.z + 6, 'path');
    const was = { b: g.buildings.map(b => [b.kind, b.x, b.z, b.y]), p: g.people.map(p => [p.name, p.x, p.z]), w: g.works.map(w => [w.i % 128, (w.i / 128) | 0]), n: g.trees.filter(t => t.alive && !t.fall).length, vol: g.water.volume(), wood: g.res.wood, t: g.t }, base = g.terrain.base.slice();
    const q = pick(R, q => q.plots.length === 1); expect(R.unlock(q)).toBe('');
    const G = R.game; expect(T.N).toBe(192); expect(G.t).toBe(was.t); expect(G.res.wood).toBe(was.wood - q.cost.wood);
    expect(G.buildings.map(b => [b.kind, b.x - O, b.z - O, b.y])).toEqual(was.b); expect(G.people.map(p => [p.name, p.x - O, p.z - O])).toEqual(was.p);
    expect(G.works.map(w => [(w.i % 192) - O, ((w.i / 192) | 0) - O])).toEqual(was.w); for (const w of G.works) expect(w.i).toBe(w.z * 192 + w.x);
    for (let z = 0; z < 128; z += 3) for (let x = 0; x < 128; x += 3) expect(Math.abs(G.terrain.base[(z + O) * 192 + x + O] - base[z * 128 + x])).toBeLessThan(0.13);
    expect(Math.abs(G.water.volume() - was.vol) / was.vol).toBeLessThan(0.02);
    expect(G.trees.filter(t => t.x >= O && t.z >= O && t.x < O + 128 && t.z < O + 128).length).toBe(was.n);
    for (const b of G.buildings) expect(G.occ[b.z * 192 + b.x]).toBe(b.id);
  });
  it('gives only the piece asked for: there you can build and walk, next to it you cannot', () => {
    const R = realm(5), q = pick(R, q => q.plots.length === 1); R.unlock(q); const g = R.game, k = g.terrain.kind; let mine = 0;
    for (const v of k) if (v !== KIND.OFF) mine++; expect(mine).toBe(128 * 128 + 32 * 32);
    const x0 = (q.plots[0] % 6) * 32, z0 = ((q.plots[0] / 6) | 0) * 32; let ok = 0, reach = 0; const h = g.center(g.hearth);
    for (let z = z0 + 3; z < z0 + 28; z += 3) for (let x = x0 + 3; x < x0 + 28; x += 3) { if (g.canPlace('tent', x, z).ok) ok++; if (reach < 1 && g.findPath(h.x, h.z, x, z, 0, 40000)) reach++; }
    expect(ok).toBeGreaterThan(3); expect(reach).toBe(1);
    const off = P.RING.find(p => p !== q.plots[0]), ox = (off % 6) * 32 + 16, oz = ((off / 6) | 0) * 32 + 16; expect(g.canPlace('tent', ox, oz).ok).toBe(false); expect(g.earthwork(ox, oz, 'path')).toBe('edge'); expect(g.findPath(h.x, h.z, ox, oz)).toBeNull();
  });
  it('is the very ground that was to be seen there before', () => {
    const R = realm(firstLand(rng(77))), q = pick(R, q => q.plots.length === 1); R.unlock(q); const g = R.game, G = R.globe, o = {}; let n = 0, far = 0;
    const x0 = (q.plots[0] % 6) * 32, z0 = ((q.plots[0] / 6) | 0) * 32;
    for (let z = z0; z < z0 + 32; z += 3) for (let x = x0; x < x0 + 32; x += 3) { if (g.terrain.kind[z * 192 + x] === KIND.DIRT) continue; G.at(x - O + 0.5, z - O + 0.5, o); n++; if (Math.abs(T.level(o.h, o.d) - g.terrain.base[z * 192 + x]) > 0.01) far++; }
    expect(n).toBeGreaterThan(60); expect(far).toBeLessThan(n * 0.03);
  });
  it('lets the river in at the top of the new land and out at the bottom', () => {
    for (const s of [3, 5, 41]) {
      const R = realm(firstLand(rng(s * 991))); for (const top of [true, false]) { const q = pick(R, q => q.plots[0] < 6 === top && (q.plots.length > 1 || Math.abs((q.plots[0] % 6) * 32 + 16 - R.globe.riverX(0, top ? -16 : 144) - O) < 26)); expect(R.unlock(q)).toBe(''); }
      const g = R.game, W = g.water, F = g.terrain; expect([F.top, F.foot]).toEqual([0, 191]); expect(W.inCells.length).toBeGreaterThan(4);
      W.inflow = 9; W.infiltrate = false; W.sea = undefined; W.advance(260, 5000); const a = W.volOut, b = W.volIn; W.advance(60, 2000); const out = (W.volOut - a) / (W.volIn - b); expect(out).toBeGreaterThan(0.75); expect(out).toBeLessThan(1.25);
      let wet = 0, high = 0; for (let z = 0; z < 192; z++) { const x = Math.round(F.riverX(z)); let d = 0; for (let k = -3; k <= 3; k++) d = Math.max(d, W.h[z * 192 + x + k]); if (d > 0.2) wet++; } expect(wet).toBeGreaterThan(188);
      for (let i = 0; i < W.h.length; i++) if (F.kind[i] === KIND.OFF && W.h[i] > 0) high++; expect(high).toBe(0);
      const r = risk(lay(F)); expect(r.map.length).toBe(192 * 192); expect(r.stage.length).toBe(5);
    }
  }, 60000);
  it('leaves the river as it was where the new land is dry, and lets no water out over the border', () => {
    const run = T => { const L = lay(T), n = Math.sqrt(L.bed.length), w = new Water(n, L.bed); for (const k of ['inCells', 'outs', 'shut']) w[k] = L[k]; w.infiltrate = false; for (let i = 0; i < n * n; i++) w.rough[i] = T.kind[i] === KIND.BED ? 0.062 : 0.12; w.inflow = 40; w.advance(200, 5000); return { w, at: w.h[L.at] }; };
    for (const s of [5, 41]) { const R = realm(firstLand(rng(s * 7))), a = run(R.game.terrain); R.unlock(pick(R, q => q.plots.length === 1 && q.plots[0] % 6 === 0)); const b = run(R.game.terrain); expect(Math.abs(a.at - b.at)).toBeLessThan(0.06); expect(Math.abs(b.w.volIn - b.w.volOut - b.w.volume())).toBeLessThan(b.w.volIn * 0.01); for (let i = 0; i < 192 * 192; i++) if (R.game.terrain.shut[i]) expect(R.game.terrain.bed[i]).toBe(99); }
  }, 60000);
  it('can be done piece by piece, is kept in a save, and stops at the land in between', () => {
    const R = realm(205); expect(R.unlock(R.parcels().find(q => !q.near))).toMatch(/in between/); let n = 0, last = 0;
    for (let q; n < 6 && (q = pick(R, q => q.plots.length === 1)); n++) { expect(q.cost.wood).toBeGreaterThanOrEqual(last); last = q.cost.wood; expect(R.unlock(q)).toBe(''); }
    const open = [...R.game.land.open], S = Realm.load(JSON.parse(JSON.stringify(R.save()))); expect(S.game.land.open).toEqual(open); expect(Array.from(S.game.terrain.kind)).toEqual(Array.from(R.game.terrain.kind)); expect(S.game.trees.length).toBe(R.game.trees.filter(t => t.alive).length);
    for (let i = 0; i < 400; i++) S.game.update(0.1); expect(S.game.pop).toBe(8); S.game.res.wood = 0; expect(S.cannotUnlock(S.parcels().find(q => q.near))).toMatch(/wood/);
  }, 60000);
  it('leaves the roads out of the valley open', () => {
    for (const s of [5, 11, 23]) { const R = realm(firstLand(rng(s * 77))); R.game.update(0.1); const was = ['west', 'south'].filter(k => R.game.exitTo(k)); for (let k = 0; k < 20; k++) { const q = pick(R, () => true); if (!q) break; R.unlock(q); if (k % 7 === 6 || !pick(R, () => true)) for (const e of was) expect([s, k, e, !!R.game.exitTo(e)]).toEqual([s, k, e, true]); } expect(R.parcels().length).toBe(0); }
  }, 90000);
  it('a second town keeps its own size', () => {
    const R = realm(5); R.unlock(pick(R, () => true)); const d = R.game.save(); expect(T.N).toBe(192); new Game(9); expect(T.N).toBe(128); R.game.measure(); expect(T.N).toBe(192); expect(Game.load(JSON.parse(JSON.stringify(d))).terrain.base.length).toBe(192 * 192);
  });
});
