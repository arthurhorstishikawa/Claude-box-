/** Rocks, branches and bark. The simulation and the renderer share these exact meshes. */
import { Rng, clamp, fbm3, hash, noise3 } from './rng';

export type DecorKind = 'rock' | 'slate' | 'pebbles' | 'branch' | 'bark' | 'tree' | 'nestbox' | 'dish';
export interface Decor { id: number; kind: DecorKind; x: number; y: number; z: number; rot: number; tilt: number; size: number; seed: number; /** seed left in a dish, mg C and N */ food?: { c: number; n: number } }
export interface RawMesh { pos: number[]; uv: number[]; idx: number[] }

export const DECOR: Record<DecorKind, { name: string; blurb: string; size: number }> = {
  rock: { name: 'Fieldstone', blurb: 'Weathered stone with lichen', size: 2.3 },
  slate: { name: 'Flat slate', blurb: 'A slab with a hollow beneath', size: 2.6 },
  pebbles: { name: 'Pebbles', blurb: 'A few river pebbles', size: 0.8 },
  branch: { name: 'Branch', blurb: 'A forked twig to climb', size: 8 },
  bark: { name: 'Bark arch', blurb: 'Shelter for anything that hates light', size: 5 },
  tree: { name: 'Perching tree', blurb: 'A bare crown with twigs for every foot', size: 56 },
  nestbox: { name: 'Nest box', blurb: 'On a post, open at the front. Finches breed in it', size: 34 },
  dish: { name: 'Food dish', blurb: 'Seed and egg food for the birds', size: 5.4 },
};
export const BIRD_DECOR: DecorKind[] = ['tree', 'nestbox', 'dish'];
export const DISH_FULL = 42000, SEED_NC = 0.105;

function rockMesh(seed: number, sx: number, sy: number, sz: number, n: number, cuts: number, rough: number, out: RawMesh, ox = 0, oy = 0, oz = 0) {
  const r = new Rng(seed * 7919 + 11), planes: number[][] = [];
  for (let i = 0; i < cuts; i++) {
    const a = r.range(0, 6.283), y = r.range(-0.9, 1), q = Math.sqrt(Math.max(0, 1 - y * y));
    planes.push([Math.cos(a) * q, y, Math.sin(a) * q, r.range(0.66, 0.96)]);
  }
  const base = out.pos.length / 3;
  // A cube-sphere spreads vertices evenly, with no poles.
  for (let f = 0; f < 6; f++) for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const a = Math.tan((i / n - 0.5) * 1.5708), b = Math.tan((j / n - 0.5) * 1.5708);
    let d = f === 0 ? [1, b, -a] : f === 1 ? [-1, b, a] : f === 2 ? [a, 1, -b] : f === 3 ? [a, -1, b] : f === 4 ? [a, b, 1] : [-a, b, -1];
    const l = 1 / Math.hypot(d[0], d[1], d[2]); d = [d[0] * l, d[1] * l, d[2] * l];
    let s = 1; // smooth minimum of the cutting planes gives worn facets
    for (const p of planes) {
      const c = d[0] * p[0] + d[1] * p[1] + d[2] * p[2];
      if (c > 0.05) { const h = p[3] / c, k = 0.09, t = clamp(0.5 + 0.5 * (h - s) / k); s = h * (1 - t) + s * t - k * t * (1 - t); }
    }
    s *= 1 + rough * (fbm3(d[0] * 1.7, d[1] * 1.7, d[2] * 1.7, 5, seed) * 0.34 + Math.abs(noise3(d[0] * 5, d[1] * 5, d[2] * 5, seed + 5)) * 0.045);
    out.pos.push(ox + d[0] * s * sx, oy + d[1] * s * sy, oz + d[2] * s * sz); out.uv.push(i / n, j / n);
  }
  for (let f = 0; f < 6; f++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = base + f * (n + 1) * (n + 1) + j * (n + 1) + i, b = a + n + 1;
    out.idx.push(a, a + 1, b + 1, a, b + 1, b);
  }
}

function tube(pts: number[][], rad: number[], seg: number, seed: number, out: RawMesh) {
  const base = out.pos.length / 3; let nx = 0, ny = 1, nz = 0, len = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], p = pts[i];
    let t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const l = 1 / Math.hypot(t[0], t[1], t[2]); t = t.map((q) => q * l);
    const d = nx * t[0] + ny * t[1] + nz * t[2]; nx -= t[0] * d; ny -= t[1] * d; nz -= t[2] * d;
    const m = 1 / (Math.hypot(nx, ny, nz) || 1); nx *= m; ny *= m; nz *= m;
    const bx = t[1] * nz - t[2] * ny, by = t[2] * nx - t[0] * nz, bz = t[0] * ny - t[1] * nx;
    if (i) len += Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]);
    for (let j = 0; j <= seg; j++) {
      const th = (j / seg) * 6.28318, c = Math.cos(th), s = Math.sin(th);
      const k = rad[i] * (1 + 0.16 * noise3(c * 1.6 + len * 0.5, s * 1.6, len * 1.1, seed) + 0.09 * noise3(c * 4, s * 4, len * 4, seed + 3));
      out.pos.push(p[0] + (nx * c + bx * s) * k, p[1] + (ny * c + by * s) * k, p[2] + (nz * c + bz * s) * k);
      out.uv.push(j / seg, len);
    }
  }
  for (let i = 0; i < pts.length - 1; i++) for (let j = 0; j < seg; j++) {
    const a = base + i * (seg + 1) + j, b = a + seg + 1; out.idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
}

/** Centre lines of a branch, in local space. */
function branchPaths(d: Decor): { pts: number[][]; rad: number[] }[] {
  const r = new Rng(d.seed * 131 + 7), L = d.size, res: { pts: number[][]; rad: number[] }[] = [];
  const grow = (x: number, y: number, z: number, yaw: number, pitch: number, len: number, R: number, depth: number) => {
    const n = Math.max(6, Math.round(len / 0.32)), pts: number[][] = [], rad: number[] = [];
    for (let i = 0; i <= n; i++) {
      const f = i / n; pts.push([x, y, z]); rad.push(R * (1 - 0.62 * f) * (i === n ? 0.55 : 1));
      yaw += r.range(-0.17, 0.17); pitch += r.range(-0.12, 0.12) + (0.12 - pitch) * 0.03;
      const s = len / n; x += Math.cos(yaw) * Math.cos(pitch) * s; z += Math.sin(yaw) * Math.cos(pitch) * s; y += Math.sin(pitch) * s;
      if (depth < 2 && i > n * 0.22 && i < n * 0.85 && r.chance(depth ? 0.09 : 0.15))
        grow(x, y, z, yaw + (r.chance(0.5) ? 1 : -1) * r.range(0.45, 1), pitch + r.range(0.05, 0.7), len * r.range(0.28, 0.52), R * 0.55, depth + 1);
    }
    res.push({ pts, rad });
  };
  grow(-L / 2, 0, 0, 0, 0.1 + d.tilt, L, 0.3 + L * 0.016, 0);
  return res;
}

/** A dead crown: a leaning trunk with limbs spaced round it, each forking into twigs. */
function treePaths(d: Decor): { pts: number[][]; rad: number[] }[] {
  const r = new Rng(d.seed * 173 + 5), H = d.size, res: { pts: number[][]; rad: number[] }[] = [];
  const grow = (x: number, y: number, z: number, yaw: number, pitch: number, len: number, R: number, depth: number) => {
    const n = Math.max(5, Math.round(len / (depth ? 1.1 : 1.6))), pts: number[][] = [], rad: number[] = [], level = depth === 0 ? 1.35 : 0.22 + 0.1 * depth; let next = depth === 0 ? 0.27 : 0.22;
    for (let i = 0; i <= n; i++) {
      const f = i / n; pts.push([x, y, z]); rad.push(Math.max(0.13, R * (1 - 0.72 * f) * (i === n ? 0.6 : 1)) * (depth === 0 && i < 2 ? 1.5 - i * 0.3 : 1));
      yaw += r.range(-0.2, 0.2) * (depth ? 1 : 0.6); pitch += r.range(-0.17, 0.17) * (depth ? 1 : 0.5) + (level - pitch) * 0.09; const s = len / n; x += Math.cos(yaw) * Math.cos(pitch) * s; z += Math.sin(yaw) * Math.cos(pitch) * s; y += Math.sin(pitch) * s;
      if (depth < 3 && f > next && f < 0.93) { next = f + (depth ? r.range(0.15, 0.27) : r.range(0.055, 0.095)); const k = res.length + i; grow(x, y, z, depth ? yaw + (k % 2 ? 1 : -1) * r.range(0.45, 1) : d.seed + f * 21, depth ? pitch + r.range(-0.15, 0.55) : r.range(0.3, 0.75), len * (depth ? r.range(0.32, 0.58) : r.range(0.42, 0.62) * (1.25 - f * 0.6)), R * (1 - 0.72 * f) * 0.62, depth + 1); }
    }
    res.push({ pts, rad });
  };
  grow(0, -1.5, 0, d.seed, 1.25, H, 0.5 + H * 0.019, 0); return res;
}
/** Somewhere a bird can grip: a point on top of a twig, and the way the twig runs. */
export interface Perch { x: number; y: number; z: number; tx: number; tz: number; r: number; decor: number }
export function perchesOf(d: Decor): Perch[] {
  const out: Perch[] = [], c = Math.cos(d.rot), q = Math.sin(d.rot), put = (x: number, y: number, z: number, tx: number, tz: number, r: number) => out.push({ x: d.x + x * c + z * q, y: d.y + y, z: d.z - x * q + z * c, tx: tx * c + tz * q, tz: -tx * q + tz * c, r, decor: d.id });
  if (d.kind === 'tree' || d.kind === 'branch') for (const b of d.kind === 'tree' ? treePaths(d) : branchPaths(d)) { let run = 1.5; for (let i = 1; i < b.pts.length - 1; i++) { const a = b.pts[i - 1], p = b.pts[i], e = b.pts[i + 1], dx = e[0] - a[0], dy = e[1] - a[1], dz = e[2] - a[2], l = Math.hypot(dx, dy, dz) || 1, f = Math.hypot(dx, dz) || 1; run += l / 2; if (run < 3.2 || Math.abs(dy / l) > 0.62 || b.rad[i] > 1.3) continue; run = 0; put(p[0], p[1] + b.rad[i], p[2], dx / f, dz / f, b.rad[i]); } }
  if (d.kind === 'nestbox') { put(-1, d.size + 14.4, 0, 0, 1, 0.6); put(8.6, d.size + 1.2, 0, 0, 1, 0.35); }
  return out;
}
/** Where the nest lies inside a box, and which way it opens. */
export const boxFloor = (d: Decor) => ({ x: d.x - Math.cos(d.rot) * 0.8, y: d.y + d.size + 1.4, z: d.z + Math.sin(d.rot) * 0.8, hd: -d.rot });
function block(m: RawMesh, x: number, y: number, z: number, w: number, h: number, l: number, u = 0) {
  const X = [x - w / 2, x + w / 2], Y = [y - h / 2, y + h / 2], Z = [z - l / 2, z + l / 2], face = (a: number[][], along: number) => { const b = m.pos.length / 3; for (const p of a) { m.pos.push(...p); m.uv.push(u + (along === 0 ? p[2] : along === 1 ? p[0] : p[0] + p[1]) * 0.05, (along === 0 ? p[1] : along === 1 ? p[2] : p[0]) * 0.8); } m.idx.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  face([[X[1], Y[0], Z[1]], [X[1], Y[0], Z[0]], [X[1], Y[1], Z[0]], [X[1], Y[1], Z[1]]], 0); face([[X[0], Y[0], Z[0]], [X[0], Y[0], Z[1]], [X[0], Y[1], Z[1]], [X[0], Y[1], Z[0]]], 0);
  face([[X[0], Y[1], Z[1]], [X[1], Y[1], Z[1]], [X[1], Y[1], Z[0]], [X[0], Y[1], Z[0]]], 1); face([[X[0], Y[0], Z[0]], [X[1], Y[0], Z[0]], [X[1], Y[0], Z[1]], [X[0], Y[0], Z[1]]], 1);
  face([[X[0], Y[0], Z[1]], [X[1], Y[0], Z[1]], [X[1], Y[1], Z[1]], [X[0], Y[1], Z[1]]], 2); face([[X[1], Y[0], Z[0]], [X[0], Y[0], Z[0]], [X[0], Y[1], Z[0]], [X[1], Y[1], Z[0]]], 2);
}

export function decorMesh(d: Decor, lod = 1): RawMesh {
  const m: RawMesh = { pos: [], uv: [], idx: [] }, h = (i: number) => hash(d.seed, i), s = d.size;
  if (d.kind === 'rock') rockMesh(d.seed, s * (0.95 + h(1) * 0.35), s * (0.62 + h(2) * 0.3), s * (0.75 + h(3) * 0.3), Math.round(26 * lod), 9, 1, m);
  else if (d.kind === 'slate') rockMesh(d.seed, s * (1 + h(1) * 0.3), s * 0.17, s * (0.7 + h(3) * 0.25), Math.round(26 * lod), 7, 0.55, m, 0, s * 0.3, 0);
  else if (d.kind === 'pebbles') for (let i = 0; i < 6; i++) {
    const k = s * (0.32 + h(i * 5) * 0.5), a = i * 1.05 + h(i) * 0.8, q = i ? s * (0.75 + h(i + 9) * 0.9) : 0;
    rockMesh(d.seed + i, k * 1.15, k * 0.68, k * (0.8 + h(i + 20) * 0.3), Math.round(10 * lod), 3, 0.35, m, Math.cos(a) * q, k * 0.2, Math.sin(a) * q);
  }
  else if (d.kind === 'branch') branchPaths(d).forEach((b, i) => tube(b.pts, b.rad, Math.round((i ? 9 : 14) * Math.max(0.6, lod)), d.seed + i, m));
  else if (d.kind === 'tree') treePaths(d).forEach((b, i, all) => tube(b.pts, b.rad, Math.max(5, Math.round((i === all.length - 1 ? 18 : b.rad[0] > 0.6 ? 10 : 7) * Math.max(0.6, Math.min(1.3, lod)))), d.seed + i, m));
  else if (d.kind === 'nestbox') {
    tube([[0, -2, 0], [0.1, s * 0.3, 0.1], [-0.1, s * 0.7, 0], [0, s, 0]], [1.25, 1.15, 1.1, 1.1], 14, d.seed, m); const y = s; block(m, 0, y + 0.4, 0, 13.4, 0.8, 13, 0.1); block(m, -6.2, y + 7, 0, 0.9, 12.6, 13, 0.3);
    for (const q of [-1, 1]) block(m, 0, y + 7, q * 6.1, 13.4, 12.6, 0.8, 0.5 + q * 0.13); block(m, 6.2, y + 3, 0, 0.8, 4.6, 11.4, 0.7); block(m, 1, y + 13.8, 0, 17.5, 0.8, 15.4, 0.9); tube([[5.5, y + 1.2, 0], [9.6, y + 1.2, 0]], [0.36, 0.34], 9, d.seed + 3, m);
  }
  else if (d.kind === 'dish') {
    const N = Math.round(56 * Math.max(0.6, lod)), P = [[0.01, -0.3], [0.74, -0.3], [0.82, 0], [0.97, 0.36], [1, 0.42], [0.98, 0.46], [0.93, 0.44], [0.8, 0.12], [0.01, 0.1]];
    P.forEach(([r, y], i) => { for (let j = 0; j <= N; j++) { const a = (j / N) * 6.28318; m.pos.push(Math.cos(a) * r * s, y * s, Math.sin(a) * r * s); m.uv.push(j / N, i); } }); for (let i = 0; i < P.length - 1; i++) for (let j = 0; j < N; j++) { const a = i * (N + 1) + j, b = a + N + 1; m.idx.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  else { // bark: a curved, broken half pipe
    const nu = Math.round(34 * lod), nv = Math.round(22 * lod), R = s * 0.34, arcA = 2.35 + h(1) * 0.5, th = 0.26;
    for (let side = 0; side < 2; side++) for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      const v = j / nv, u0 = i / nu, wob = (q: number) => noise3(q * 3.1, side ? 1 : 1, d.seed * 0.7, d.seed) * 0.5 + noise3(q * 9, 4, 0, d.seed) * 0.25;
      const end = i === 0 || i === nu ? 1 : 0, x = (u0 - 0.5) * s * (1 + 0.16 * wob(v * 3) * Math.abs(u0 * 2 - 1));
      const a = (v - 0.5) * arcA * (1 + 0.14 * wob(u0 * 2 + 5)), e = Math.min(1, Math.min(v, 1 - v) * 14, (end ? 0 : 1) * 99);
      const bump = noise3(x * 0.9, a * 2.2, 1, d.seed + 2) * 0.16 + noise3(x * 2.4, a * 7, 2, d.seed + 3) * 0.07;
      const rr = R + bump * (side ? 0.35 : 1) + (side ? -th * 0.5 * e : th * 0.5 * e);
      m.pos.push(x, Math.cos(a) * rr - R * Math.cos(arcA / 2) - 0.12, Math.sin(a) * rr); m.uv.push(v * 1.4, x);
    }
    const row = nv + 1, off = (nu + 1) * row;
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const a = i * row + j; m.idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      const b = off + a; m.idx.push(b, b + 1, b + row, b + 1, b + row + 1, b + row);
    }
    for (let j = 0; j < nv; j++) { // close the broken ends
      let a = j, b = off + j; m.idx.push(a, a + 1, b, b, a + 1, b + 1); a = nu * row + j; b = off + a; m.idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    for (let i = 0; i < nu; i++) { let a = i * row, b = off + a; m.idx.push(a, b, a + row, b, b + row, a + row); a += nv; b += nv; m.idx.push(a, a + row, b, b, a + row, b + row); }
  }
  // world placement: tilt about local z, then yaw
  const tl = d.kind === 'branch' || BIRD_DECOR.includes(d.kind) ? 0 : d.tilt, ct = Math.cos(tl), st = Math.sin(tl), c = Math.cos(d.rot), q = Math.sin(d.rot);
  for (let i = 0; i < m.pos.length; i += 3) {
    const x = m.pos[i] * ct - m.pos[i + 1] * st, y = m.pos[i] * st + m.pos[i + 1] * ct, z = m.pos[i + 2];
    m.pos[i] = d.x + x * c + z * q; m.pos[i + 1] = d.y + y; m.pos[i + 2] = d.z - x * q + z * c;
  }
  return m;
}
