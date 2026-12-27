// More land. A village starts on the 128 by 128 squares in the middle of its valley. Around that lie plots of 32 by 32 which can
// be unlocked one at a time. A plot is the very ground that could be seen there before: it comes from the world map (globe.js).
// Land still locked stays scenery. Nobody walks on it and no water is worked out there, so it costs next to nothing.
import { CORE, KIND, Terrain, level, makeTree, margin, sizeOf, N } from './terrain.js';
import { LAND, SEA } from './globe.js';
import { clamp, hash2, lerp, smooth, packBytes, unpackBytes } from './util.js';

export const PLOT = 32,
  WIDE = CORE + 2 * PLOT,
  SIDE = WIDE / PLOT;
const SHUT = 99; // ground no water can climb
/** Is this one of the plots a village starts with? Plots are numbered row by row, north to south. */
export const first = p => {
  const x = p % SIDE,
    z = (p / SIDE) | 0;
  return x > 0 && z > 0 && x < SIDE - 1 && z < SIDE - 1;
};
export const RING = Array.from({ length: SIDE * SIDE }, (_, p) => p).filter(p => !first(p));
/** The plots round a valley as they can be unlocked: one by one, but those the river runs through go together, for it must come in and out somewhere. */
export function parcels(globe, cell) {
  const wet = { 0: [], [SIDE - 1]: [] };
  for (const row of [0, SIDE - 1])
    for (let k = 0; k <= PLOT; k += 2) {
      const x = globe.riverX(cell[0], cell[1] * LAND - PLOT + row * PLOT + k) - cell[0] * LAND + PLOT;
      for (const d of [-9, 9]) {
        const p = row * SIDE + clamp(((x + d) / PLOT) | 0, 0, SIDE - 1);
        if (!wet[row].includes(p)) wet[row].push(p);
      }
    }
  const out = [];
  for (const p of RING) {
    const G = wet[(p / SIDE) | 0];
    if (!G?.includes(p)) out.push([p]);
    else if (Math.min(...G) === p) out.push([...G].sort((a, b) => a - b));
  }
  return out;
}
const beside = p => {
  const x = p % SIDE,
    z = (p / SIDE) | 0;
  return [x ? p - 1 : -1, x < SIDE - 1 ? p + 1 : -1, z ? p - SIDE : -1, z < SIDE - 1 ? p + SIDE : -1].filter(q => q >= 0);
};
/** Does a parcel share a side with land that is the village's already? */
export const joins = (parcel, open) => parcel.some(p => beside(p).some(q => first(q) || open.includes(q)));
/** Wood for the boundary posts and for clearing a way in. Each plot costs a little more than the last. */
export const priceOf = (parcel, open) => ({ wood: Math.min(160, 40 + 15 * open.length) * (parcel.length > 1 ? 1.5 : 1) });

/** What a parcel is like, in a few words. */
export function describe(globe, cell, parcel) {
  const o = {};
  let n = 0,
    steep = 0,
    low = 0,
    trees = 0,
    rock = 0,
    sea = 0;
  for (const p of parcel) {
    const x0 = (p % SIDE) * PLOT - PLOT + cell[0] * LAND,
      z0 = ((p / SIDE) | 0) * PLOT - PLOT + cell[1] * LAND;
    for (let b = 2; b < PLOT; b += 4)
      for (let a = 2; a < PLOT; a += 4) {
        const X = x0 + a + 0.5,
          Z = z0 + b + 0.5;
        globe.at(X, Z, o);
        const h = o.h,
          F = o.plain,
          k = globe.sort(o, X, Z),
          L = o.look.land,
          S = globe.shape(L);
        n++;
        if (h < SEA + 0.3) sea++;
        if (h - F < 1.2) low++;
        if (k === KIND.ROCK) rock++;
        if (k === KIND.GRASS)
          for (let q = 0; q < 4; q++)
            if (S.tree(Math.floor(X) + q - L.cx * LAND, Math.floor(Z) - L.cz * LAND, h, o.d, F, o.look.free, o.look.far))
              trees += 0.25;
        if (Math.abs(globe.at(X + 4, Z, o).h - h) > 2 || Math.abs(globe.at(X, Z + 4, o).h - h) > 2) steep++;
      }
  }
  const s = [];
  if (sea / n > 0.15) s.push('partly under the sea');
  if (parcel.length > 1) s.push('both banks of the river');
  s.push(steep / n > 0.5 ? 'steep hills' : steep / n > 0.2 ? 'rolling ground' : 'mostly flat');
  if (low / n > 0.4) s.push('low enough to flood');
  if (trees / n > 0.09) s.push('thick woods');
  else if (trees / n > 0.03) s.push('some trees');
  if (rock / n > 0.2) s.push('bare rock');
  return s.join(', ').replace(/^./, c => c.toUpperCase());
}

/** Where a road leaves the first valley, and the line it takes from there. */
function* wayOut(T0, globe, cell, side) {
  const [ex, ez] = T0.exits[side],
    R = !cell[0] && !cell[1] && globe.roads()[{ west: 0, east: 1, south: 2 }[side]];
  if (!R) {
    const [dx, dz] = { west: [-1, 0], east: [1, 0], south: [0, 1] }[side];
    for (let k = 0; k < PLOT + 4; k += 0.5) yield [ex + dx * k, ez + dz * k];
    return;
  }
  const l = Math.hypot(R[1][0] - R[0][0], R[1][1] - R[0][1]);
  for (let k = 0; k < PLOT * 2.5; k += 0.5) yield globe.along(R, k / l);
}

/**
 * A valley with the land in `open` (numbers of plots) added to it. All that is asked of it is asked in squares of the wider map, on
 * which the first valley lies PLOT squares in from the north and the west.
 */
export function widen(seed, open, globe, cell) {
  const T0 = new Terrain(seed),
    n = WIDE,
    m = n * n,
    O = PLOT,
    T = Object.create(T0),
    [cx, cz] = cell,
    X0 = cx * LAND - O,
    Z0 = cz * LAND - O,
    own = z => Math.abs(z - O - CORE / 2) <= 88;
  T.pad = O;
  T.open = open;
  for (const k of ['base', 'bed', 'fert', 'dist', 'free', 'out']) T[k] = new Float32Array(m);
  T.kind = new Uint8Array(m).fill(KIND.OFF);
  for (let z = 0; z < CORE; z++)
    for (const k of ['base', 'fert', 'dist', 'free', 'out', 'kind'])
      T[k].set(T0[k].subarray(z * CORE, (z + 1) * CORE), (z + O) * n + O);
  T.riverX = z => (own(z) ? T0.riverX(z - O) + O : globe.riverX(cx, z + Z0) - X0);
  T.plain = z => {
    if (own(z)) return T0.plain(z - O);
    const b = z - O - CORE / 2,
      w = 1 - 0.5 * smooth(88, 160, Math.abs(b)),
      o = cz + (b > 0 ? 1 : -1);
    return lerp(globe.shape(globe.land(cx, o)).plain(clamp(z + Z0 - o * LAND, -96, 224)), T0.plain(z - O), w);
  };
  T.bank = T.plain;
  T.riverDist = (x, z) => (own(z) ? T0.riverDist(x - O, z - O) : globe.riverDist(cx, x + X0, z + Z0));
  T.height = (x, z) => T0.height(x - O, z - O);
  T.thing = (x, z, free) => T0.thing(x - O, z - O, free);
  const at = p => [(p % SIDE) * PLOT, ((p / SIDE) | 0) * PLOT],
    o = {},
    s = seed & 1023,
    young = [];
  for (const p of RING) {
    const [x0, z0] = at(p),
      mine = open.includes(p),
      step = mine ? 1 : 4; // locked land is only looked at, and a rough idea of it will do
    for (let z = z0; z < z0 + PLOT; z += step)
      for (let x = x0; x < x0 + PLOT; x += step) {
        const X = x + X0 + step / 2,
          Z = z + Z0 + step / 2,
          i = z * n + x;
        globe.at(X, Z, o);
        const h = level(o.lake > -50 ? Math.max(o.h, o.lake + 0.5) : o.h, o.d);
        if (!mine) {
          for (let b = 0; b < step; b++) T.base.fill(h, i + b * n, i + b * n + step);
          continue;
        }
        const k = globe.sort(o, X, Z);
        T.base[i] = h;
        T.dist[i] = o.d;
        T.free[i] = o.look.free;
        T.out[i] = o.look.far;
        T.kind[i] = k < 0 ? (h < SEA + 0.7 ? KIND.SAND : KIND.GRASS) : k;
        T.fert[i] = T0.S.soil * clamp(1.05 - Math.max(0, h - o.plain) * 0.12 + (hash2(x - O, z - O, s) - 0.5) * 0.08, 0.35, 1.1);
        if (T.kind[i] === KIND.GRASS && h > SEA + 0.7 && o.d > 7.5) {
          const t = T0.tree(x - O, z - O, h, o.d, o.plain, o.look.free, o.look.far);
          if (t) young.push([x, z, t]);
        }
      }
  }
  T.home = { x: T0.home.x + O, z: T0.home.z + O };
  T.crossing = { x: T0.crossing.x + O, z: T0.crossing.z + O };
  T.outcrops = T0.outcrops.map(q => ({ x: q.x + O, z: q.z + O }));
  const mine = (x, z) => x >= 0 && z >= 0 && x < n && z < n && T.kind[(z | 0) * n + (x | 0)] !== KIND.OFF;
  // the roads run on over the new land to its far side
  T.exits = {};
  for (const side in T0.exits) {
    const [ex, ez] = T0.exits[side];
    let e = [ex + O, ez + O],
      y = T.base[(e[1] | 0) * n + (e[0] | 0)],
      held = 0;
    const lay = [];
    for (const [u, v] of wayOut(T0, globe, cell, side)) {
      const x = u + O,
        z = v + O;
      if (!mine(x, z)) break;
      const i = (z | 0) * n + (x | 0);
      if (T.kind[i] === KIND.BED || T.dist[i] < 6) break; // no road runs into the river
      held -= 0.5;
      const want = T.base[i];
      if (held <= 0 && Math.abs(want - y) >= 0.5) {
        y += Math.sign(want - y) * 0.5;
        held = 1;
      }
      lay.push([x | 0, z | 0, y]);
      e = [x, z];
    }
    for (const [x, z, h] of lay)
      for (let b = -1; b <= 1; b++)
        for (let a = -1; a <= 1; a++) {
          const i = (z + b) * n + x + a,
            old = x + a >= O && z + b >= O && x + a < n - O && z + b < n - O;
          if (old || !mine(x + a, z + b) || T.kind[i] === KIND.BED) continue;
          T.base[i] = h;
          T.kind[i] = KIND.DIRT;
        }
    // stand a pace inside the land, not on its very edge
    for (const [a, b] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ])
      if (!mine(e[0] + a, e[1] + b)) e = [e[0] - a, e[1] - b];
    T.exits[side] = [Math.floor(e[0]) + 0.5, Math.floor(e[1]) + 0.5];
  }
  const L = globe.land(cx, cz);
  if (L.mark) T.mark = { x: L.mx - X0, z: L.mz - Z0 }; // the landmark of this land may stand on a plot
  T.lip = margin(T.kind, n);
  T.trees = T0.trees.map(t => ({ ...t, x: t.x + O, z: t.z + O }));
  for (const [x, z, t] of young) {
    const i = z * n + x;
    if (T.kind[i] === KIND.GRASS && T.lip[i] > 2 && x > 0 && z > 0 && x < n - 1 && z < n - 1)
      T.trees.push(makeTree(x, z, (t - 1) & 1, sizeOf(x - O, z - O, s)));
  }
  T.shut = T.kind.map(k => (k === KIND.OFF ? 1 : 0));
  T.bed.set(T.base);
  for (let i = 0; i < m; i++) if (T.shut[i]) T.bed[i] = SHUT;
  // the rows by which the river comes in and goes out
  const row = (from, to, d) => {
    for (let z = from; z !== to; z += d) if (mine(T.riverX(z + 0.5), z)) return z;
    return from;
  };
  T.top = row(0, n, 1);
  T.foot = row(n - 1, -1, -1);
  T.inflowCells = () => {
    const out = [],
      r = T.top;
    for (let x = 0; x < n; x++)
      if (mine(x, r) && T.dist[r * n + x] < 12 && T.base[r * n + x] - T.plain(r) < -0.4) out.push(r * n + x, (r + 1) * n + x);
    return out;
  };
  /** The lowest square of each column of land, where water runs off it to the south. */
  T.outs = [];
  for (let x = 0; x < n; x++)
    for (let z = n - 1; z >= 0; z--)
      if (mine(x, z)) {
        T.outs.push(z * n + x);
        break;
      }
  return T;
}

// ---------------------------------------------------------------- questions the rest of the game asks
/** Is this square off the village's land, or within `m` squares of its edge? */
export function off(T, x, z, m = 0) {
  if (x < m || z < m || x > N - 1 - m || z > N - 1 - m) return true;
  if (!T.pad) return false;
  for (const [a, b] of m
    ? [
        [-m, -m],
        [m, -m],
        [-m, m],
        [m, m],
      ]
    : [[0, 0]])
    if (T.kind[((z + b) | 0) * N + ((x + a) | 0)] === KIND.OFF) return true;
  return false;
}

// ---------------------------------------------------------------- a saved village, moved on to the wider map
/** Every place written down in a save moves with the first valley. `d` is changed. */
function shift(d) {
  const O = PLOT,
    n0 = CORE,
    n = WIDE,
    I = i => (((i / n0) | 0) + O) * n + (i % n0) + O,
    move = L => {
      for (const o of L || []) {
        o.x += O;
        o.z += O;
      }
    },
    grid = (s, fill) => {
      const a = unpackBytes(s, n0 * n0),
        b = new Uint8Array(n * n).fill(fill);
      for (let z = 0; z < n0; z++) b.set(a.subarray(z * n0, (z + 1) * n0), (z + O) * n + O);
      return packBytes(b);
    };
  for (const [k, v] of Object.entries({ base: 80, cut: 80, h: 0, soil: 35, silt: 0, hp: 0, levee: 0, price: 0 }))
    if (d[k]) d[k] = grid(d[k], v);
  for (const L of [d.buildings, d.people, d.guests, d.snowmen, d.works, d.movers?.who, d.raid?.units]) move(L);
  for (const b of d.buildings) if (b.g0 !== undefined) ((b.g0 += O), (b.g1 += O));
  for (const w of d.works || []) w.i = I(w.i);
  for (const s of d.scars || []) s[0] = I(s[0]);
  for (const l of d.lines || []) if (l.cells) l.cells = l.cells.map(I);
  if (d.movers?.path) d.movers.path = d.movers.path.map(I);
  if (d.shaft) d.shaft = d.shaft.map(I);
  if (d.road) d.road = d.road.map(v => I(v >> 2) * 4 + (v & 3));
  const every = (L, step) => L && L.forEach((v, k) => k % step || (L[k] = I(v)));
  every(d.tread, 2);
  every(d.trees, 3);
  every(d.hurt, 8);
  every(d.stumps, 3);
}
/** Unlock plots in a saved village. `land` is { open, cell, clim, home }, all that is needed to find the same ground again. */
export function unlock(d, plots, land) {
  if (!d.land) {
    shift(d);
    d.land = { ...land, open: [] };
  }
  d.land.open = [...d.land.open, ...plots].sort((a, b) => a - b);
  d.land.fresh = plots; // whose trees and river the save knows nothing of yet
  return d;
}
