/** Rocks, branches and bark. The simulation and the renderer share these exact meshes. */
import { Rng, clamp, fbm3, hash, noise3 } from './rng';

export type DecorKind = 'rock' | 'slate' | 'pebbles' | 'branch' | 'bark';
export interface Decor { id: number; kind: DecorKind; x: number; y: number; z: number; rot: number; tilt: number; size: number; seed: number }
export interface RawMesh { pos: number[]; uv: number[]; idx: number[] }

export const DECOR: Record<DecorKind, { name: string; blurb: string; size: number }> = {
  rock: { name: 'Fieldstone', blurb: 'Weathered stone with lichen', size: 2.3 },
  slate: { name: 'Flat slate', blurb: 'A slab with a hollow beneath', size: 2.6 },
  pebbles: { name: 'Pebbles', blurb: 'A few river pebbles', size: 0.8 },
  branch: { name: 'Branch', blurb: 'A forked twig to climb', size: 8 },
  bark: { name: 'Bark arch', blurb: 'Shelter for anything that hates light', size: 5 },
};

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

export function decorMesh(d: Decor, lod = 1): RawMesh {
  const m: RawMesh = { pos: [], uv: [], idx: [] }, h = (i: number) => hash(d.seed, i), s = d.size;
  if (d.kind === 'rock') rockMesh(d.seed, s * (0.95 + h(1) * 0.35), s * (0.62 + h(2) * 0.3), s * (0.75 + h(3) * 0.3), Math.round(26 * lod), 9, 1, m);
  else if (d.kind === 'slate') rockMesh(d.seed, s * (1 + h(1) * 0.3), s * 0.17, s * (0.7 + h(3) * 0.25), Math.round(26 * lod), 7, 0.55, m, 0, s * 0.3, 0);
  else if (d.kind === 'pebbles') for (let i = 0; i < 6; i++) {
    const k = s * (0.32 + h(i * 5) * 0.5), a = i * 1.05 + h(i) * 0.8, q = i ? s * (0.75 + h(i + 9) * 0.9) : 0;
    rockMesh(d.seed + i, k * 1.15, k * 0.68, k * (0.8 + h(i + 20) * 0.3), Math.round(10 * lod), 3, 0.35, m, Math.cos(a) * q, k * 0.2, Math.sin(a) * q);
  }
  else if (d.kind === 'branch') branchPaths(d).forEach((b, i) => tube(b.pts, b.rad, Math.round((i ? 9 : 14) * Math.max(0.6, lod)), d.seed + i, m));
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
  const tl = d.kind === 'branch' ? 0 : d.tilt, ct = Math.cos(tl), st = Math.sin(tl), c = Math.cos(d.rot), q = Math.sin(d.rot);
  for (let i = 0; i < m.pos.length; i += 3) {
    const x = m.pos[i] * ct - m.pos[i + 1] * st, y = m.pos[i] * st + m.pos[i + 1] * ct, z = m.pos[i + 2];
    m.pos[i] = d.x + x * c + z * q; m.pos[i + 1] = d.y + y; m.pos[i + 2] = d.z - x * q + z * c;
  }
  return m;
}
