// The clouds of great storms, block by block: supercells, shelf clouds and the squall line behind them.
import { hash2, lerp } from './util.js';
import { mesh } from './models.js';
const THREE = window.THREE;

/** [x, y, z, size, height, shade 0..1]: a block centred on x and z. A higher shade is a paler block. */
const boil = (L, seed, wide) => mesh(L.map(([x, y, z, s, h, v], k) => { const c = Math.floor(255 * (v ?? hash2(k, seed))), w = s * (wide || 1); return [x - w / 2, y, z - s / 2, w, h || s * 0.7, s, `rgb(${c},${c},${c})`, { bottom: 1 }]; }), seed, 0);
const R = (i, k, s) => hash2(i, k, s), TAU = 6.283;
/** Where the updraft stands in the model, the same place storms.js puts it: 50 blocks to a storm radius. */
export const UP = [-17, 17];

/** The parts of a supercell. x runs ahead of the storm, z to its right, y up from the cloud base. */
export const SUPER = {
  /** The dark deck over the rain, the smooth rain-free base, the tail cloud feeding it, and the flanking line climbing up to it. */
  deck() {
    const L = [];
    for (let i = 0; i < 95; i++) { const a = R(i, 1, 51) * TAU, r = Math.sqrt(R(i, 1, 52)); L.push([20 + Math.cos(a) * r * 46, R(i, 1, 53) * 3 + r * 3, -9 + Math.sin(a) * r * 34, 11 + R(i, 1, 54) * 6, 6 + R(i, 1, 55) * 4, 0.25 + 0.3 * R(i, 1, 56)]); }
    for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) if (x * x + z * z < 11) L.push([UP[0] + x * 7, 0, UP[1] + z * 7, 7.4, 5, 0.05]);
    for (let k = 0; k < 5; k++) { const d = 25 + k * 12, h = 46 - k * 9, w = 13 - k * 1.5; for (let i = 0; i < 13 - k; i++) { const u = i / (12 - k), a = R(i, k, 61) * TAU, r = w * (0.35 + 0.65 * R(i, k, 62)) * (1 - u * 0.45); L.push([UP[0] - d * 0.72 + Math.cos(a) * r, 2 + u * h, UP[1] + d * 0.7 + Math.sin(a) * r, 8 + R(i, k, 63) * 4, 7, 0.4 + 0.5 * u]); } }
    return boil(L, 81);
  },
  tail() { const L = []; for (let i = 0; i < 20; i++) { const u = i / 19; L.push([u * 30 + 7, -8 + u * 7 + R(i, 1, 71) * 1.5, -u * 25 - 4, 7 - u * 3, 3.4 - u, 0.35]); } return boil(L, 82); },
  /** The wall cloud: a slowly turning drum hung beneath the base. */
  wall() {
    const L = []; for (let y = 0; y < 4; y++) { const r = 10.5 - y * 1.7, n = 15 - y * 2; for (let i = 0; i < n; i++) { const a = i / n * TAU + y * 0.4; L.push([Math.cos(a) * r * (0.8 + 0.2 * R(i, y, 73)), -3.5 - y * 3.3, Math.sin(a) * r * (0.8 + 0.2 * R(i, y, 74)), 6 - y * 0.5, 4.2, 0.2 + 0.4 * R(i, y, 75)]); } L.push([0, -3.5 - y * 3.3, 0, 11 - y * 2, 4, 0.1]); }
    return boil(L, 83);
  },
  /** The body of the updraft: bands wound round it like the stripes on a barber's pole. It turns as one. */
  drum() {
    const L = []; for (let y = 0; y < 11; y++) { const u = y / 10, n = 17; for (let i = 0; i < n; i++) { const a = i / n * TAU, band = Math.sin(a * 2 + y * 1.15), r = lerp(23, 16.5, Math.pow(u, 0.6)) + band * 2.3; L.push([Math.cos(a) * r, 3 + y * 4.4, Math.sin(a) * r, 8.4, 4.7, 0.5 + band * 0.42]); } }
    return boil(L, 84);
  },
  /** The boiling head, and the dome that punches through the top of the anvil above the updraft. */
  head() {
    const L = []; for (let i = 0; i < 120; i++) { const u = i / 119, a = R(i, 3, 91) * TAU, r = lerp(18, 23, Math.sin(u * 3.1)) * (0.45 + 0.6 * R(i, 3, 92)); L.push([UP[0] + 3 + u * 7 + Math.cos(a) * r, 46 + u * 34, UP[1] - u * 5 + Math.sin(a) * r, 9 + R(i, 3, 93) * 6, 8, 0.5 + 0.5 * R(i, 3, 94)]); }
    for (let i = 0; i < 34; i++) { const a = R(i, 4, 91) * TAU, r = Math.sqrt(R(i, 4, 92)) * 15; L.push([UP[0] + 10 + Math.cos(a) * r, 83 + (1 - r * r / 225) * 11, UP[1] - 5 + Math.sin(a) * r, 8 + R(i, 4, 93) * 3, 7, 0.8 + 0.2 * R(i, 4, 94)]); }
    return boil(L, 85);
  },
  /** The anvil, spread flat where the air will rise no further, blown far ahead and thinning. */
  anvil() { const L = []; for (let i = 0; i < 165; i++) { const u = Math.pow(R(i, 5, 11), 0.8), w = 25 + 48 * u, z = (R(i, 5, 12) * 2 - 1), x = UP[0] - 22 + u * 150; L.push([x, 78 + R(i, 5, 13) * 2 + u * 3, UP[1] - 5 - u * 14 + z * w, 17 + R(i, 5, 14) * 7, lerp(9, 2.5, u) * (1 - 0.4 * z * z), 0.6 + 0.4 * R(i, 5, 15)]); } return boil(L, 86); },
  /** Mammatus: soft pouches sagging from the underside of the anvil. */
  mamma() { const L = []; for (let i = 0; i < 62; i++) { const x = 18 + R(i, 6, 21) * 72, z = (R(i, 6, 22) * 2 - 1) * (22 + x * 0.3), s = 6 + R(i, 6, 23) * 4; L.push([x, 74.5, z, s, 5, 0.55], [x, 71.4, z, s * 0.62, 3.6, 0.75]); } return boil(L, 87); },
};

/** A shelf cloud along an arc: smooth tiers stepping up and back from a low lip, with a torn dark mouth beneath. */
export function shelf(bend, half, seed, gap = 6, side = 0) {
  const L = [], reach = Math.asin(Math.min(0.97, half / bend)), at = (q, r) => [Math.cos(q) * (bend + r) - bend, Math.sin(q) * (bend + r)], n = Math.round(reach * 2 * bend / gap);
  const tiers = [[0, -19, 3.4, 1], [-2.6, -15.8, 2.6, 0.12], [-4.4, -13.4, 3.6, 0.9], [-8.4, -10, 2.8, 0.1], [-10.8, -7.4, 4.2, 0.8], [-16, -3.4, 3, 0.1], [-19, -0.6, 5, 0.7]];
  for (let i = 0; i <= n; i++) {
    const q = -reach + i / n * reach * 2, end = 1 - Math.pow(Math.abs(q / reach), 4), wave = Math.sin(i * 0.33 + seed) * 1.1 + Math.sin(i * 0.11) * 1.6;
    if (end < 0.12 || q * side < 0) continue; for (const [r, y, h, v] of tiers) { const [x, z] = at(q, (r + wave) * (0.5 + 0.5 * end)); L.push([x, y + (1 - end) * 9, z, gap * 1.45, h, v]); }
    if (i % 2) { const [x, z] = at(q, -21 - R(i, seed, 31) * 14); L.push([x, -9 + R(i, seed, 32) * 5, z, 9 + R(i, seed, 33) * 4, 5, 0.08]); }
  }
  return boil(L, seed);
}
/** The wall of storms that follows the shelf in a squall, in three parts: the wall itself, the towers, and their one long anvil. */
export function rank(bend, half, seed, part) {
  const L = [], reach = Math.asin(Math.min(0.97, half / bend)), at = (q, r) => [Math.cos(q) * (bend + r) - bend, Math.sin(q) * (bend + r)];
  const n = Math.round(reach * 2 * bend / 9); if (part === 0) for (let i = 0; i <= n; i++) { const q = -reach + i / n * reach * 2; for (let y = 0; y < 3; y++) { const [x, z] = at(q, -25 - y * 5 - R(i, y, 41) * 4); L.push([x, -1 + y * 7, z, 12 + R(i, y, 42) * 3, 8, 0.12 + y * 0.12 + 0.1 * R(i, y, 43)]); } } // the unbroken wall just behind the shelf
  if (part === 1) for (let k = 0; k < 13; k++) { const q = (k / 12 * 2 - 1) * reach * 0.95, tall = 40 + R(k, seed, 46) * 22; for (let i = 0; i < 20; i++) { const u = i / 19, [x, z] = at(q + (R(i, k, 47) - 0.5) * 0.15 * (1 - u * 0.4), -46 + (R(i, k, 48) - 0.5) * 24); L.push([x - u * 5, 12 + u * tall, z, 10 + R(i, k, 49) * 6, 8, 0.45 + 0.55 * R(i, k, 50)]); } }
  if (part === 2) for (let i = 0; i < 130; i++) { const [x, z] = at((R(i, seed, 51) * 2 - 1) * reach, 14 - R(i, seed, 52) * 85); L.push([x, 66 + R(i, seed, 53) * 4, z, 17 + R(i, seed, 54) * 7, 4.5, 0.7 + 0.3 * R(i, seed, 55)]); } // one long anvil over them all
  return boil(L, seed);
}
/** A curtain of rain along the same arc. */
export function curtain(bend, half, top) { const reach = Math.asin(Math.min(0.97, half / bend)), g = new THREE.CylinderGeometry(bend - 30, bend - 26, top, 48, 1, true, Math.PI / 2 - reach, reach * 2); g.translate(-bend, top / 2, 0); return g; }
