// The clouds of great storms, block by block: supercells, shelf clouds and the squall line behind them.
import { hash2, lerp } from './util.js';
import { mesh } from './models.js';
const THREE = window.THREE;

/** [x, y, z, size, height, shade 0..1]: a block centred on x and z. A higher shade is a paler block. */
const boil = (L, seed, wide) =>
  mesh(
    L.map(([x, y, z, s, h, v], k) => {
      const c = Math.floor(255 * (v ?? hash2(k, seed))),
        w = s * (wide || 1);
      return [x - w / 2, y, z - s / 2, w, h || s * 0.7, s, `rgb(${c},${c},${c})`, { bottom: 1 }];
    }),
    seed,
    0,
  );
const R = (i, k, s) => hash2(i, k, s),
  TAU = 6.283;
/** Where the updraft stands in the model, the same place storms.js puts it: 50 blocks to a storm radius. */
export const UP = [-17, 17];

/** The parts of a supercell. x runs ahead of the storm, z to its right, y up from the cloud base. */
export const SUPER = {
  /** The dark deck over the rain, the smooth rain-free base, the tail cloud feeding it, and the flanking line climbing up to it. */
  deck() {
    const L = [];
    for (let i = 0; i < 95; i++) {
      const a = R(i, 1, 51) * TAU,
        r = Math.sqrt(R(i, 1, 52));
      L.push([
        20 + Math.cos(a) * r * 46,
        R(i, 1, 53) * 3 + r * 3,
        -9 + Math.sin(a) * r * 34,
        11 + R(i, 1, 54) * 6,
        6 + R(i, 1, 55) * 4,
        0.25 + 0.3 * R(i, 1, 56),
      ]);
    }
    for (let x = -3; x <= 3; x++)
      for (let z = -3; z <= 3; z++) if (x * x + z * z < 11) L.push([UP[0] + x * 7, 0, UP[1] + z * 7, 7.4, 5, 0.05]);
    for (let k = 0; k < 5; k++) {
      const d = 25 + k * 12,
        h = 46 - k * 9,
        w = 13 - k * 1.5;
      for (let i = 0; i < 13 - k; i++) {
        const u = i / (12 - k),
          a = R(i, k, 61) * TAU,
          r = w * (0.35 + 0.65 * R(i, k, 62)) * (1 - u * 0.45);
        L.push([
          UP[0] - d * 0.72 + Math.cos(a) * r,
          2 + u * h,
          UP[1] + d * 0.7 + Math.sin(a) * r,
          8 + R(i, k, 63) * 4,
          7,
          0.4 + 0.5 * u,
        ]);
      }
    }
    return boil(L, 81);
  },
  tail() {
    const L = [];
    for (let i = 0; i < 20; i++) {
      const u = i / 19;
      L.push([u * 30 + 7, -8 + u * 7 + R(i, 1, 71) * 1.5, -u * 25 - 4, 7 - u * 3, 3.4 - u, 0.35]);
    }
    return boil(L, 82);
  },
  /** The wall cloud: a slowly turning drum hung beneath the base. */
  wall() {
    const L = [];
    for (let y = 0; y < 4; y++) {
      const r = 10.5 - y * 1.7,
        n = 15 - y * 2;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + y * 0.4;
        L.push([
          Math.cos(a) * r * (0.8 + 0.2 * R(i, y, 73)),
          -3.5 - y * 3.3,
          Math.sin(a) * r * (0.8 + 0.2 * R(i, y, 74)),
          6 - y * 0.5,
          4.2,
          0.2 + 0.4 * R(i, y, 75),
        ]);
      }
      L.push([0, -3.5 - y * 3.3, 0, 11 - y * 2, 4, 0.1]);
    }
    return boil(L, 83);
  },
  /** The body of the updraft: bands wound round it like the stripes on a barber's pole. It turns as one. */
  drum() {
    const L = [];
    for (let y = 0; y < 11; y++) {
      const u = y / 10,
        n = 17;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU,
          band = Math.sin(a * 2 + y * 1.15),
          r = lerp(23, 16.5, Math.pow(u, 0.6)) + band * 2.3;
        L.push([Math.cos(a) * r, 3 + y * 4.4, Math.sin(a) * r, 8.4, 4.7, 0.5 + band * 0.42]);
      }
    }
    return boil(L, 84);
  },
  /** The boiling head, and the dome that punches through the top of the anvil above the updraft. */
  head() {
    const L = [];
    for (let i = 0; i < 120; i++) {
      const u = i / 119,
        a = R(i, 3, 91) * TAU,
        r = lerp(18, 23, Math.sin(u * 3.1)) * (0.45 + 0.6 * R(i, 3, 92));
      L.push([
        UP[0] + 3 + u * 7 + Math.cos(a) * r,
        46 + u * 34,
        UP[1] - u * 5 + Math.sin(a) * r,
        9 + R(i, 3, 93) * 6,
        8,
        0.5 + 0.5 * R(i, 3, 94),
      ]);
    }
    for (let i = 0; i < 34; i++) {
      const a = R(i, 4, 91) * TAU,
        r = Math.sqrt(R(i, 4, 92)) * 15;
      L.push([
        UP[0] + 10 + Math.cos(a) * r,
        83 + (1 - (r * r) / 225) * 11,
        UP[1] - 5 + Math.sin(a) * r,
        8 + R(i, 4, 93) * 3,
        7,
        0.8 + 0.2 * R(i, 4, 94),
      ]);
    }
    return boil(L, 85);
  },
  /** The anvil, spread flat where the air will rise no further, blown far ahead and thinning. */
  anvil() {
    const L = [];
    for (let i = 0; i < 165; i++) {
      const u = Math.pow(R(i, 5, 11), 0.8),
        w = 25 + 48 * u,
        z = R(i, 5, 12) * 2 - 1,
        x = UP[0] - 22 + u * 150;
      L.push([
        x,
        78 + R(i, 5, 13) * 2 + u * 3,
        UP[1] - 5 - u * 14 + z * w,
        17 + R(i, 5, 14) * 7,
        lerp(9, 2.5, u) * (1 - 0.4 * z * z),
        0.6 + 0.4 * R(i, 5, 15),
      ]);
    }
    return boil(L, 86);
  },
  /** Mammatus: soft pouches sagging from the underside of the anvil. */
  mamma() {
    const L = [];
    for (let i = 0; i < 62; i++) {
      const x = 18 + R(i, 6, 21) * 72,
        z = (R(i, 6, 22) * 2 - 1) * (22 + x * 0.3),
        s = 6 + R(i, 6, 23) * 4;
      L.push([x, 74.5, z, s, 5, 0.55], [x, 71.4, z, s * 0.62, 3.6, 0.75]);
    }
    return boil(L, 87);
  },
};

/** A shelf cloud along an arc: low layers leaning back from a lip, with a torn dark mouth beneath. */
export function shelf(bend, half, seed, gap = 6) {
  const L = [],
    reach = Math.asin(Math.min(0.97, half / bend)),
    at = (q, r) => [Math.cos(q) * (bend + r) - bend, Math.sin(q) * (bend + r)],
    n = Math.round((reach * 2 * bend) / gap);
  const tiers = [
    [0, -9, 4, 0.34],
    [-2.5, -6.2, 4, 0.24],
    [-6, -3.4, 4.4, 0.42],
    [-11, -0.4, 5, 0.36],
  ];
  for (let i = 0; i <= n; i++) {
    const q = -reach + (i / n) * reach * 2,
      end = 1 - Math.pow(Math.abs(q / reach), 4),
      wave = Math.sin(i * 0.33 + seed) * 1.1 + Math.sin(i * 0.11) * 1.6;
    if (end < 0.12) continue;
    for (const [r, y, h, v] of tiers) {
      const [x, z] = at(q, (r + wave) * (0.5 + 0.5 * end));
      L.push([x, y + (1 - end) * 6 + R(i, r + 40, seed) * 1.2, z, gap * 1.5 + 2, h, v + (R(i, r + 41, seed) - 0.5) * 0.14]);
    }
    if (i % 2) {
      const [x, z] = at(q, -21 - R(i, seed, 31) * 14);
      L.push([x, -5 + R(i, seed, 32) * 4, z, 9 + R(i, seed, 33) * 4, 5, 0.08]);
    }
  }
  return boil(L, seed);
}
/** How a squall line lies: bowed, wandering, and never quite the same height. `s` runs along it from the middle. */
const BOW = 620,
  wave = (s, k) => Math.sin(s * 0.021 + k) * 0.6 + Math.sin(s * 0.053 + k * 2.3) * 0.3 + Math.sin(s * 0.117 + k * 4.1) * 0.16;
export const lie = s => (-s * s) / BOW + wave(s, 1.3) * 11;
/** Steps along the line: fine in the middle, where it passes overhead, and coarser towards the far ends. */
const along = (reach, gap) => {
  const S = [0];
  for (let s = 0; s < reach;) {
    s += gap * (1 + s / 110);
    S.push(s, -s);
  }
  return S.map(s => [s, gap * (1 + Math.abs(s) / 110)]);
};
/**
 * The squall line in parts. 0 and 1: the shelf cloud, one leaning wedge of cloud whose faint layers pinch out and
 * run together, with torn scud under it. 2: the dark mass behind. 3: the heads boiling out of that. 4: the anvil over all.
 */
export function squall(part) {
  const L = [],
    reach = 340;
  if (part < 2)
    for (const [s, g] of along(reach, 3.6)) {
      if (part ? s < 0 : s >= 0) continue;
      const x0 = lie(s),
        low = -13 + wave(s, 5) * 3,
        i = Math.round(s * 7);
      for (let k = 0; k < 9; k++) {
        // up the leaning face: steep at the lip, then laid back
        const u = k / 8,
          y = low + u * 24,
          back = Math.pow(u, 1.4) * 31 + wave(s * 1.6, 9 + k * 0.8) * 2.6 * (0.4 + u) + (R(i, k, 25) - 0.5) * 1.6,
          band = Math.sin(u * 12 + wave(s, 3) * 3),
          v = 0.33 + 0.2 * band * (1 - 0.55 * u) + 0.14 * u + (R(i, k, 21) - 0.5) * 0.12;
        L.push([x0 - back - 4, y + (R(i, k, 22) - 0.5) * 1.2, s, g * 1.25 + 2.2 + u * 2, 5.2, v]);
      }
      if (R(i, 1, 23) < 0.6)
        L.push([
          x0 - 10 - R(i, 2, 23) * 16,
          low - 1 + R(i, 3, 23) * 6,
          s,
          5 + R(i, 4, 23) * 5,
          3.5 + R(i, 5, 23) * 2.5,
          0.04 + 0.1 * R(i, 6, 23),
        ]);
    }
  if (part === 2)
    for (const [s, g] of along(reach, 8))
      for (let k = 0; k < 4; k++) {
        const i = Math.round(s * 7);
        L.push([
          lie(s) - 34 - k * 11 - R(i, k, 31) * 7,
          0 + k * 6 + R(i, k, 32) * 5,
          s,
          g * 1.3 + 7,
          13,
          0.18 + k * 0.07 + 0.14 * R(i, k, 33),
        ]);
      }
  if (part === 3)
    for (let k = 0; k < 17; k++) {
      const c = ((k / 16) * 2 - 1) * reach * 0.94 + (R(k, 1, 41) - 0.5) * 22,
        tall = 32 + R(k, 2, 41) * 26,
        w = 15 + R(k, 3, 41) * 7;
      for (let i = 0; i < 20; i++) {
        const u = i / 19,
          a = R(i, k, 42) * TAU,
          r = w * (1 - u * 0.35) * (0.35 + 0.65 * R(i, k, 43));
        L.push([
          lie(c) - 58 + Math.cos(a) * r * 0.8 + u * 7,
          16 + u * tall,
          c + Math.sin(a) * r,
          12 + R(i, k, 44) * 6,
          10,
          0.4 + 0.3 * u + 0.3 * R(i, k, 45),
        ]);
      }
    }
  if (part === 4)
    for (let j = -22; j <= 22; j++)
      for (let k = 0; k < 6; k++) {
        const s = j * 15,
          g = 11,
          i = j,
          u = k / 5;
        L.push([
          lie(s) - 78 + u * 96 + (R(i, k, 51) - 0.5) * 9,
          66 + u * 4 + R(i, k, 52) * 2.5,
          s + (R(i, k, 53) - 0.5) * 8,
          g * 1.15 + 15,
          7.5 - u * 4.5,
          0.62 + 0.3 * R(i, k, 54),
        ]);
      }
  return boil(L, 90 + part);
}
/** Its curtain of rain, hanging along the same line. */
export function curtain(top) {
  const P = [],
    U = [],
    Nn = [],
    I = [],
    n = 70;
  for (let i = 0; i <= n; i++) {
    const s = ((i / n) * 2 - 1) * 330,
      x = lie(s) - 30;
    for (const y of [0, 1]) {
      P.push(x, y * top, s);
      U.push(i / n, y);
      Nn.push(1, 0, 0);
    }
    if (i) {
      const b = i * 2;
      I.push(b - 2, b, b - 1, b - 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
  g.setIndex(I);
  return g;
}
