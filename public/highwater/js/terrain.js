// The valley: a meandering river, a fertile floodplain, a safer terrace and wooded hills.
import { Rng, clamp, fbm, hash2, lerp, noise2, smooth } from './util.js';
import { NAMES, WILDS, wildOf } from './wilds.js';

/** Every valley starts as this many squares each way. */
export const CORE = 128;
/** Squares each way in the village being played, which grows when its people unlock more land (plots.js). */
export let N = CORE;
export const resize = n => {
  N = n;
};
export const idx = (x, z) => z * N + x;
export const inside = (x, z) => x >= 0 && z >= 0 && x < N && z < N;
const at = (x, z) => z * CORE + x,
  within = (x, z) => x >= 0 && z >= 0 && x < CORE && z < CORE;
/**
 * What sort of valley a seed grows. The site is carried in the seed itself (hundred-thousands),
 * so the flood map, the weather and a saved game all agree on it without being told.
 * lean: degrees warmer or colder · wide: floodplain · hill: steepness · bare: height where rock shows
 */
export const SITES = [
  { name: 'River valley', wide: 1, hill: 1, bare: 11, soil: 1, trees: 1, lean: 0, wet: 1, gale: 1 },
  { name: 'High valley', wide: 0.72, hill: 1.3, bare: 9, soil: 0.86, trees: 0.9, lean: -4.5, wet: 1.05, gale: 1.5 },
  { name: 'Low country', wide: 1.5, hill: 0.55, bare: 13, soil: 1.1, trees: 0.7, lean: 2, wet: 1.3, gale: 1.2 },
  { name: 'Dry country', wide: 0.9, hill: 0.85, bare: 8, soil: 0.92, trees: 0.2, lean: 4, wet: 0.6, gale: 1 },
  { name: 'Deep forest', wide: 0.85, hill: 0.95, bare: 12, soil: 0.98, trees: 1.6, lean: -1, wet: 1.2, gale: 0.7 },
];
export const siteOf = seed => Math.floor(seed / 1e5) % SITES.length;
/**
 * Latitude and coast ride in the seed too, above the site: 0 there means the first valley's own 45 degrees north,
 * so every seed from before there was a globe still means just what it meant.
 * Above them stands the land's character (meadows, crags, dunes...), so one number tells the whole of a land.
 */
export const codeSeed = (n, site, lat, coast, wild) =>
  n + site * 1e5 + (1 + (Math.round(lat) + 90) * 2 + (coast ? 1 : 0)) * 5e5 + (NAMES.indexOf(wild) + 1) * 2e8;
const code = seed => Math.floor(seed / 5e5) % 400;
export const latOf = seed => {
  const c = code(seed);
  return c ? ((c - 1) >> 1) - 90 : 45;
};
export const coastOf = seed => {
  const c = code(seed);
  return c > 0 && ((c - 1) & 1) === 1;
};
export const wildIn = seed => {
  const k = Math.floor(seed / 2e8),
    site = siteOf(seed),
    lat = latOf(seed);
  return k ? NAMES[k - 1] : site === 0 && lat > 30 ? 'meadow' : wildOf({ kind: 'valley', site, lat }, hash2(seed % 1e5, site, 7));
};
/** OFF is land round about that the village has not unlocked. */
export const KIND = { GRASS: 0, SAND: 1, ROCK: 2, BED: 3, DIRT: 4, OFF: 5 };

/** The lie of a valley, as sums: cheap to make, and it runs on past the edges. */
export class Shape {
  constructor(seed) {
    this.seed = seed;
    this.site = siteOf(seed);
    this.S = SITES[this.site];
    this.lat = latOf(seed);
    this.wild = wildIn(seed);
    const r = (this.r = new Rng(seed));
    this.p1 = r.range(0, 6.28);
    this.p2 = r.range(0, 6.28);
    this.a1 = r.range(9, 13);
    this.a2 = r.range(3, 5);
  }

  riverX(z) {
    return 78 + this.a1 * Math.sin(z * 0.043 + this.p1) + this.a2 * Math.sin(z * 0.105 + this.p2);
  }
  plain(z) {
    return 6 + (127 - z) * 0.022;
  }
  bank(z) {
    return this.plain(z);
  }

  riverDist(x, z) {
    // Distance to the centreline, good enough by looking a little up and down the valley.
    let best = 1e9;
    for (let k = -14; k <= 14; k += 2) {
      const dx = this.riverX(z + k) - x,
        d = dx * dx + k * k;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }

  /** How far the floodplain reaches from the river here. */
  wide(x, z, west) {
    return ((west ? 21 : 14) + (noise2(x * 0.035, z * 0.035, this.seed & 1023) - 0.5) * 16) * this.S.wide;
  }
  /** How far out in the country a point is: steps from the middle of the valley, give or take, so that nothing follows the edge of the map. */
  far(x, z) {
    return Math.hypot(x - 64, z - 64) + (noise2(x * 0.031, z * 0.031, (this.seed & 1023) + 70) - 0.5) * 34;
  }
  /** The valley as height() has it, falling away again to open country beyond its shoulders. */
  bare(x, z, d, west, F) {
    const v = this.height(x, z, d < 96 ? d : 96 + (1 - Math.exp((96 - d) / 40)) * 34, west, F);
    return d < 84 ? v : F + 2 + (v - F - 2) * (1 - [0.55, 0.2, 0.82, 0.66, 0.55][this.site] * smooth(84, 140, d));
  }

  /**
   * The ground at any point, on the map or beyond it: the valley, and rising through it the shape of the land it lies in.
   * What the river has levelled stays level. `o` hears how far the land's character shows (free), how far out this is, and of any lake.
   */
  ground(x, z, d, west, F, o) {
    const v = this.bare(x, z, d, west, F),
      W = WILDS[this.wild],
      m = (o.far = this.far(x, z)),
      wide = this.wide(x, z, west),
      k = (o.free = smooth(38, 92, m) * smooth(wide - 3, wide + 24, d));
    o.lake = -99;
    if (k <= 0) return v;
    let g = W.ground(x, z, F, d, (this.seed & 1023) + 11, o);
    if (o.lake > -50) {
      const open = smooth(108, 122, m) * smooth(0.97, 1, k);
      g = Math.max(g, o.lake + 0.6 - 7 * open);
      if (!open) o.lake = -99;
    } // lakes lie only out in the country
    g -= v;
    if (g > 0) {
      const c = 6 + 74 * smooth(58, 116, m);
      g = c * Math.tanh(g / c);
    }
    return v + g * k; // tall rocks stay low where people live
  }
  /** What a square is made of. `h` is its height as it is drawn. */
  sort(x, z, h, d, F, far) {
    const s = this.seed & 1023,
      up = h - F,
      open = smooth(62, 118, far);
    if (up < -0.7 && d < 9) return KIND.BED;
    if (d < 7 && noise2(x * 0.3, z * 0.3, s + 2) > 0.45) return KIND.SAND;
    if (up > this.S.bare + noise2(x * 0.15, z * 0.15, s) * 5 + (fbm(x * 0.045, z * 0.045, s + 62, 3) - 0.42) * 14 + open * 40)
      return KIND.ROCK;
    return this.site === 3 && up > 1 && noise2(x * 0.07, z * 0.07, s + 61) > lerp(0.6, 0.1, open) ? KIND.SAND : KIND.GRASS;
  }
  /** Does a tree grow on this square? 0, or 1 to 4: broad, needle, and a cousin of each. Asked with whole numbers. */
  tree(x, z, h, d, F, free, far) {
    const s = this.seed & 1023,
      few = lerp(1, 0.3, smooth(68, 124, far)),
      r = hash2(x, z, s + 40),
      up = h - F;
    if (r > 0.62 * few || up < -0.5 || (this.lat && 25.58 - 0.0072 * this.lat * this.lat - Math.max(0, h - 10) * 0.3 < -5))
      return 0;
    const g = fbm(x * 0.075, z * 0.075, s + 21, 3),
      thin = WILDS[this.wild].tree[0],
      p =
        up > 3
          ? smooth(0.42, 0.6, g) * 0.3
          : up > 1.2
            ? smooth(0.5, 0.64, g) * 0.24
            : smooth(0.56, 0.7, g) * 0.1 + (d < 9 ? 0.05 : 0);
    const q = free > 0 ? smooth(thin - 0.05, thin + 0.09, fbm(x * 0.03, z * 0.03, s + 22, 3)) * 0.22 : 0;
    if (r >= lerp(Math.min(0.62, p * this.S.trees), q, free) * few) return 0; // woods thin out where nobody walks
    const type = (up > 6 && hash2(x, z, s + 41) > 0.3) || hash2(x, z, s + 41) > (this.site === 1 ? 0.2 : 0.72) ? 1 : 0;
    return 1 + type + cousin(x, z, type);
  }
  /** Smaller things that grow or lie here: the name of one, or nothing. */
  thing(x, z, free) {
    let r = hash2(x, z, (this.seed & 1023) + 43) * 16;
    if (free < 0.35 || r > 1) return null;
    for (const [k, p] of WILDS[this.wild].props) {
      if (r < p) return k;
      r -= p;
    }
    return null;
  }
  /** Which four models stand for the trees of this land (numbers into models.js forest()). */
  get woods() {
    if (this._w) return this._w;
    const A = Math.abs(this.lat),
      k = WILDS[this.wild].tree.slice(1),
      broad = k.filter(v => v !== 1 && v !== 3),
      pine = k.filter(v => v === 1 || v === 3),
      dry = this.site === 3 ? 5 : 4;
    let w = [
      broad[0] ?? 0,
      pine[0] ?? 1,
      broad[1] ?? (broad[0] > 3 ? broad[0] : 2),
      pine[1] ?? (pine[0] === 3 ? 3 : pine.length ? 1 : 3),
    ];
    if (!pine.length && broad[0] > 3) w[1] = w[3] = broad[broad.length - 1];
    if (A < 24) w = [w[0], ...[w[1], w[2], w[3]].map(v => (v < 4 ? dry : v))];
    else if (A > 57) w = w.map(v => (v === 0 ? 2 : v === 1 ? 3 : v));
    return (this._w = w); // palms toward the equator, birch and spruce toward the pole
  }

  /** Continuous height of the valley alone, on the map or beyond it. */
  height(x, z, d = this.riverDist(x, z), west = x < this.riverX(z), F = this.plain(z)) {
    const s = this.seed & 1023;
    const wide = this.wide(x, z, west);
    let h = F + 0.012 * d + (fbm(x * 0.07, z * 0.07, s + 3, 3) - 0.5) * 1.1;
    // an old oxbow: a low swale that floods first
    const ox = Math.abs(d - wide * 0.62) / 2.6;
    if (ox < 1) h -= (1 - ox * ox) * 0.55 * smooth(0.45, 0.7, noise2(z * 0.05, 3.1, s + 9));
    h += smooth(wide, wide + 5, d) * 1.7;
    const hill = Math.max(0, d - wide - (west ? 22 : 9));
    h += Math.pow(hill, 1.18) * 0.17 * this.S.hill * (0.45 + 1.1 * fbm(x * 0.028, z * 0.028, s + 5, 4));
    h += smooth(6, 40, hill) * (fbm(x * 0.05, z * 0.05, s + 8, 4) - 0.35) * 9;
    const half = 3.6 + (noise2(z * 0.06, 1.7, s + 4) - 0.5) * 1.6;
    if (d < half + 1.6) h = lerp(F - 1.75, Math.min(h, F + 0.2), smooth(half - 1.1, half + 1.6, d));
    return h;
  }
}

export class Terrain extends Shape {
  constructor(seed) {
    super(seed);
    this.base = new Float32Array(CORE * CORE); // natural ground
    this.bed = new Float32Array(CORE * CORE); // ground with ditches and levees; what water sees
    this.kind = new Uint8Array(CORE * CORE);
    this.fert = new Float32Array(CORE * CORE);
    this.dist = new Float32Array(CORE * CORE); // distance from the river's middle
    this.generate(this.r);
  }

  generate(r) {
    const s = this.seed & 1023;
    const o = {};
    this.free = new Float32Array(CORE * CORE);
    this.out = new Float32Array(CORE * CORE);
    for (let z = 0; z < CORE; z++) {
      const F = this.plain(z + 0.5),
        rx = this.riverX(z + 0.5);
      for (let x = 0; x < CORE; x++) {
        const i = at(x, z),
          d = this.riverDist(x + 0.5, z + 0.5),
          h = level(this.ground(x + 0.5, z + 0.5, d, x + 0.5 < rx, F, o), d),
          above = h - F;
        this.base[i] = h;
        this.dist[i] = d;
        this.free[i] = o.free;
        this.out[i] = o.far;
        this.kind[i] = this.sort(x + 0.5, z + 0.5, h, d, F, o.far);
        this.fert[i] = this.S.soil * clamp(1.05 - Math.max(0, above) * 0.12 + (hash2(x, z, s) - 0.5) * 0.08, 0.35, 1.1);
      }
    }
    // village heart: flat ground on the terrace, a short walk from the water
    let best = -1e9;
    this.home = { x: 40, z: 64 };
    for (let z = 44; z < 84; z += 1)
      for (let x = 24; x < 74; x += 1) {
        const c = this.base[at(x, z)],
          above = c - this.plain(z),
          d = this.dist[at(x, z)];
        if (above < 1.5 || above > 3.2 || x > this.riverX(z)) continue;
        let flat = 0,
          room = 0;
        for (let b = -8; b <= 8; b += 2)
          for (let a = -8; a <= 8; a += 2) {
            const q = Math.abs(this.base[at(clamp(x + a, 0, 127), clamp(z + b, 0, 127))] - c);
            if (q < 0.6) room++;
            if (Math.abs(a) < 4 && Math.abs(b) < 4) flat += q;
          }
        const sc = room * 0.6 - flat * 3 - Math.abs(d - 26 * Math.max(1, this.S.wide * 1.1)) * 0.8 - Math.abs(z - 64) * 0.15;
        if (sc > best) {
          best = sc;
          this.home = { x, z };
        }
      }
    // rock outcrops within reach for quarrying
    this.outcrops = [];
    let guard = 0;
    while (this.outcrops.length < 4 && guard++ < 400) {
      const a = r.range(0, 6.28),
        dd = r.range(14, 34);
      const x = Math.round(this.home.x + Math.cos(a) * dd),
        z = Math.round(this.home.z + Math.sin(a) * dd);
      if (x < 6 || z < 6 || x > CORE - 7 || z > CORE - 7) continue;
      const above = this.base[at(x, z)] - this.plain(z);
      if (above < 1.2 || this.dist[at(x, z)] < 16) continue;
      if (this.outcrops.some(o => Math.hypot(o.x - x, o.z - z) < 12)) continue;
      this.outcrops.push({ x, z });
      for (let b = -4; b <= 4; b++)
        for (let c = -4; c <= 4; c++) {
          const q = Math.hypot(b, c) + (hash2(x + c, z + b, s) - 0.5) * 2.2;
          if (q < 3.4) {
            const i = at(x + c, z + b);
            this.kind[i] = KIND.ROCK;
            this.base[i] += q < 1.4 ? 1.5 : q < 2.4 ? 1 : 0.5;
          }
        }
    }
    this.roads(r);
    this.bed.set(this.base);
    this.lip = margin(this.kind, CORE);
    // trees
    this.trees = [];
    for (let z = 1; z < CORE - 1; z++)
      for (let x = 1; x < CORE - 1; x++) {
        const i = at(x, z);
        if (this.kind[i] !== KIND.GRASS || this.lip[i] < 3) continue; // the river keeps its banks clear
        const dh = Math.hypot(x - this.home.x, z - this.home.z);
        if (dh < 9) continue;
        const k = this.tree(x, z, this.base[i], this.dist[i], this.plain(z + 0.5), this.free[i], this.out[i]);
        if (k && (dh > 16 || hash2(x, z, s + 44) < 0.4)) this.trees.push(makeTree(x, z, (k - 1) & 1, sizeOf(x, z, s)));
      }
  }

  /** Trodden roads out of the valley, graded so carriers can always walk them when dry. */
  roads(r) {
    const h = this.home,
      zb = clamp(h.z + r.int(-6, 6), 12, 116),
      rx = this.riverX(zb);
    this.crossing = { x: Math.round(rx), z: zb };
    const west = [0, clamp(h.z + r.int(-20, 20), 10, 116)],
      south = [clamp(h.x + r.int(-14, 4), 8, 100), CORE - 1],
      east = [CORE - 1, clamp(zb + r.int(-14, 14), 10, 116)];
    this.exits = { west: [1.5, west[1] + 0.5], south: [south[0] + 0.5, CORE - 1.5], east: [CORE - 1.5, east[1] + 0.5] };
    const was = this.base.slice(); // grade against the untouched ground, not the road just laid
    const lay = (x0, z0, x1, z1, bend) => {
      const len = Math.hypot(x1 - x0, z1 - z0),
        nx = -(z1 - z0) / len,
        nz = (x1 - x0) / len;
      let y = this.base[at(clamp(Math.round(x0), 0, CORE - 1), clamp(Math.round(z0), 0, CORE - 1))],
        hold = 0;
      for (let k = 0; k <= len; k += 0.5) {
        const u = k / len,
          off = Math.sin(u * Math.PI) * bend + Math.sin(u * 9) * 1.2 * Math.sin(u * Math.PI);
        const x = x0 + (x1 - x0) * u + nx * off,
          z = z0 + (z1 - z0) * u + nz * off;
        const xi = clamp(Math.round(x), 0, CORE - 1),
          zi = clamp(Math.round(z), 0, CORE - 1),
          want = was[at(xi, zi)];
        hold -= 0.5;
        if (hold <= 0 && Math.abs(want - y) >= 0.5) {
          y += Math.sign(want - y) * 0.5;
          hold = 1;
        }
        for (let b = -1; b <= 1; b++)
          for (let a = -1; a <= 1; a++) {
            const cx = xi + a,
              cz = zi + b;
            if (!within(cx, cz) || (Math.abs(a) + Math.abs(b) === 2 && hash2(cx, cz, this.seed & 255) > 0.35)) continue;
            const i = at(cx, cz);
            if (this.kind[i] === KIND.BED) continue;
            this.base[i] = y;
            this.kind[i] = KIND.DIRT;
          }
      }
    };
    lay(h.x - 3, h.z, west[0], west[1], r.range(-7, 7));
    lay(h.x - 1, h.z + 3, south[0], south[1], r.range(-6, 6));
    lay(h.x + 3, h.z, rx - 6, zb, r.range(-2, 2));
    lay(rx + 6, zb, east[0], east[1], r.range(-5, 5));
  }

  /** Upstream channel cells where the river comes in. */
  inflowCells() {
    const out = [];
    for (let x = 0; x < CORE; x++) if (this.base[at(x, 0)] - this.plain(0) < -0.4) out.push(at(x, 0), at(x, 1));
    return out;
  }
}

/** Heights are drawn in half steps, and in quarter steps by the water. */
export const level = (h, d) => (d < 5 ? Math.round(h * 4) / 4 : Math.round(h * 2) / 2);
/** Every third tree or so is a cousin of its kind: birch among oak, spruce among pine. */
export const cousin = (x, z, type) => (hash2(x, z, 71) > (type ? 0.6 : 0.68) ? 2 : 0);
export const sizeOf = (x, z, s) => 0.75 + hash2(x, z, s + 42) * 0.5;
export const makeTree = (x, z, type, size) => ({ x, z, type, size, hp: 1, fall: 0, dir: 0, alive: true });

/** Steps from the river's bed, up to 4: 0 is the bed itself, 1 the water's edge. */
export function margin(kind, n) {
  const lip = new Uint8Array(n * n).fill(4);
  let ring = [];
  for (let i = 0; i < n * n; i++)
    if (kind[i] === KIND.BED) {
      lip[i] = 0;
      ring.push(i);
    }
  for (let k = 1; k < 4; k++) {
    const next = [];
    for (const i of ring)
      for (let b = -1; b <= 1; b++)
        for (let a = -1; a <= 1; a++) {
          const x = (i % n) + a,
            z = ((i / n) | 0) + b,
            j = z * n + x;
          if (x >= 0 && z >= 0 && x < n && z < n && lip[j] > k) {
            lip[j] = k;
            next.push(j);
          }
        }
    ring = next;
  }
  return lip;
}
