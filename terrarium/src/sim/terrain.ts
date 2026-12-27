/** Ground shape: a coarse grid of layered materials, and a finer walkable surface that includes decor. */
import { ContainerDef, halfX, halfZ, radiusAt, wallDistance } from './container';
import { Decor, decorMesh } from './decor';
import { clamp, fbm3 } from './rng';

export const CELL = 0.45;
export const FINE = 3;

export class Terrain {
  /** Cell size, cm. */ s = CELL;
  nx: number; nz: number; n: number; ox: number; oz: number;
  /** Cells whose centre lies inside the glass. */
  cells: number[] = []; mask: Uint8Array;
  gravel: Float64Array; soil: Float64Array; sand: Float64Array;
  /** 1 where the ground is lined with clay and holds water. */
  clay: Float64Array;
  h: Float64Array;
  fx: number; fz: number;
  /** Fine grids: bare ground, top of decor, underside of decor (= ground where it rests on it), decor id. */
  gy: Float32Array; ty: Float32Array; by: Float32Array; owner: Int16Array;
  /** Share of each cell roofed by decor, 0..1. */
  cover: Float32Array;
  version = 0; decorVersion = 0;

  constructor(public c: ContainerDef) {
    this.s = CELL * (c.grain ?? 1); const X = halfX(c), Z = halfZ(c);
    this.nx = Math.ceil((2 * X) / this.s) + 2; this.nz = Math.ceil((2 * Z) / this.s) + 2; this.n = this.nx * this.nz;
    this.ox = -this.nx * this.s / 2; this.oz = -this.nz * this.s / 2;
    const F = () => new Float64Array(this.n);
    this.gravel = F(); this.soil = F(); this.sand = F(); this.clay = F(); this.h = F(); this.mask = new Uint8Array(this.n); this.cover = new Float32Array(this.n);
    this.fx = this.nx * FINE; this.fz = this.nz * FINE; const m = this.fx * this.fz;
    this.gy = new Float32Array(m); this.ty = new Float32Array(m); this.by = new Float32Array(m); this.owner = new Int16Array(m);
    for (let i = 0; i < this.n; i++) if (wallDistance(c, this.cx(i), this.cz(i), c.soil) > -this.s * 0.3) { this.mask[i] = 1; this.cells.push(i); }
  }
  cx(i: number) { return this.ox + ((i % this.nx) + 0.5) * this.s; }
  cz(i: number) { return this.oz + (Math.floor(i / this.nx) + 0.5) * this.s; }
  at(x: number, z: number) {
    const i = clamp(Math.floor((x - this.ox) / this.s), 0, this.nx - 1), j = clamp(Math.floor((z - this.oz) / this.s), 0, this.nz - 1);
    return j * this.nx + i;
  }
  /** Nearest valid cell. */
  cell(x: number, z: number) {
    let i = this.at(x, z); if (this.mask[i]) return i;
    for (let k = 1; k < 8 && !this.mask[i]; k++) i = this.at(x * (1 - k * 0.04), z * (1 - k * 0.04));
    return this.mask[i] ? i : this.cells[0];
  }

  /** Lays down the initial ground with gentle relief. */
  fill(seed: number, depth = this.c.soil, relief = 1, sandy = 0) {
    for (const i of this.cells) {
      const x = this.cx(i), z = this.cz(i), k = Math.max(halfX(this.c), halfZ(this.c));
      const big = Math.min(2.2, k / 13.5), hill = big * (fbm3(x / k * 1.4, 3, z / k * 1.4, 3, seed) * 2.1 - z / k * 0.75) * relief;
      this.gravel[i] = 1 + 0.25 * fbm3(x * 0.4, 1, z * 0.4, 2, seed + 4);
      const total = clamp(depth + hill, 2, this.c.height * 0.5) - this.gravel[i];
      this.sand[i] = total * sandy * clamp(0.5 + fbm3(x * 0.25, 9, z * 0.25, 3, seed + 9) * 2); this.soil[i] = total - this.sand[i];
    }
    this.refresh();
  }
  refresh() { for (const i of this.cells) this.h[i] = this.gravel[i] + this.soil[i] + this.sand[i]; this.spill(); this.version++; }
  /** Copies edge heights outward so interpolation at the glass is well behaved. */
  private spill() {
    const { nx, nz, h, mask } = this, seen = Uint8Array.from(mask);
    for (let pass = 0; pass < 5; pass++) {
      const add: number[] = [];
      for (let i = 0; i < this.n; i++) if (!seen[i]) {
        let s = 0, k = 0; const x = i % nx, z = (i / nx) | 0;
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Z = z + dz; if (X < 0 || Z < 0 || X >= nx || Z >= nz) continue;
          const j = Z * nx + X; if (seen[j]) { s += h[j]; k++; }
        }
        if (k) { h[i] = s / k; add.push(i); }
      }
      add.forEach((i) => (seen[i] = 1));
    }
  }
  /** Quadratic B-spline interpolation of a coarse field: smooth, no cell facets. */
  sample(f: ArrayLike<number>, x: number, z: number): number {
    const u = (x - this.ox) / this.s, v = (z - this.oz) / this.s, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
    const wx = [0.5 * (1 - a) ** 2, 0.5 + a * (1 - a), 0.5 * a * a], wz = [0.5 * (1 - b) ** 2, 0.5 + b * (1 - b), 0.5 * b * b];
    let s = 0;
    for (let q = 0; q < 3; q++) for (let p = 0; p < 3; p++)
      s += wx[p] * wz[q] * f[clamp(j + q - 1, 0, this.nz - 1) * this.nx + clamp(i + p - 1, 0, this.nx - 1)];
    return s;
  }
  /** Rebuilds the fine surface: the ground everywhere, then decor meshes rasterised over it. */
  rasterise(decor: Decor[]) {
    const { fx, fz } = this, s = this.s / FINE;
    for (let j = 0; j < fz; j++) for (let i = 0; i < fx; i++) {
      const g = this.sample(this.h, this.ox + (i + 0.5) * s, this.oz + (j + 0.5) * s), k = j * fx + i;
      this.gy[k] = this.ty[k] = g; this.by[k] = 1e3; this.owner[k] = -1;
    }
    for (const d of decor) {
      const m = decorMesh(d, 0.6), P = m.pos, lid = d.kind === 'tree' || d.kind === 'nestbox' ? d.y + 3 : 1e9; // tall things only stand on the ground; what is overhead is for birds
      for (let t = 0; t < m.idx.length; t += 3) {
        const a = m.idx[t] * 3, b = m.idx[t + 1] * 3, c = m.idx[t + 2] * 3;
        const ax = (P[a] - this.ox) / s - 0.5, az = (P[a + 2] - this.oz) / s - 0.5, bx = (P[b] - this.ox) / s - 0.5, bz = (P[b + 2] - this.oz) / s - 0.5, cx = (P[c] - this.ox) / s - 0.5, cz = (P[c + 2] - this.oz) / s - 0.5;
        if (P[a + 1] > lid || P[b + 1] > lid || P[c + 1] > lid) continue; const D = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(D) < 1e-9) continue;
        const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.3)), x1 = Math.min(fx - 1, Math.floor(Math.max(ax, bx, cx) + 0.3)), z0 = Math.max(0, Math.ceil(Math.min(az, bz, cz) - 0.3)), z1 = Math.min(fz - 1, Math.floor(Math.max(az, bz, cz) + 0.3));
        for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
          const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / D, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / D, w = 1 - u - v;
          if (u < -0.15 || v < -0.15 || w < -0.15) continue;
          const y = u * P[a + 1] + v * P[b + 1] + w * P[c + 1], k = z * fx + x;
          if (y > this.ty[k]) { this.ty[k] = y; this.owner[k] = d.id; }
          if (y < this.by[k]) this.by[k] = y;
        }
      }
    }
    this.cover.fill(0);
    for (let j = 0; j < fz; j++) for (let i = 0; i < fx; i++) {
      const k = j * fx + i;
      if (this.owner[k] < 0) this.by[k] = this.gy[k];
      else { if (this.by[k] < this.gy[k] + 0.12) this.by[k] = this.gy[k]; this.cover[Math.floor(j / FINE) * this.nx + Math.floor(i / FINE)] += 1 / (FINE * FINE); }
    }
    this.decorVersion++;
  }
  private bil(f: Float32Array, x: number, z: number) {
    const s = this.s / FINE, u = clamp((x - this.ox) / s - 0.5, 0, this.fx - 1.001), v = clamp((z - this.oz) / s - 0.5, 0, this.fz - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * this.fx + i;
    return (f[k] * (1 - a) + f[k + 1] * a) * (1 - b) + (f[k + this.fx] * (1 - a) + f[k + this.fx + 1] * a) * b;
  }
  ground(x: number, z: number) { return this.bil(this.gy, x, z); }
  top(x: number, z: number) { return this.bil(this.ty, x, z); }
  /** Clear height beneath decor at a point: 0 where nothing overhangs. */
  gap(x: number, z: number) {
    const s = this.s / FINE, k = clamp(Math.floor((z - this.oz) / s), 0, this.fz - 1) * this.fx + clamp(Math.floor((x - this.ox) / s), 0, this.fx - 1);
    return this.owner[k] < 0 ? 0 : this.by[k] - this.gy[k];
  }
  ownerAt(x: number, z: number) {
    const s = this.s / FINE; return this.owner[clamp(Math.floor((z - this.oz) / s), 0, this.fz - 1) * this.fx + clamp(Math.floor((x - this.ox) / s), 0, this.fx - 1)];
  }

  /** Adds (or, if negative, digs) material in a soft round brush. */
  brush(kind: 'soil' | 'sand' | 'gravel' | 'dig' | 'pond', x: number, z: number, r: number, amount: number) {
    const maxH = this.c.shape === 'round' && this.c.id !== 'cloche' ? this.c.height * 0.5 : this.c.height * 0.6;
    for (const i of this.cells) {
      const d = Math.hypot(this.cx(i) - x, this.cz(i) - z) / r; if (d >= 1) continue;
      const a = amount * (1 - d * d) ** 2;
      if (kind === 'dig' || kind === 'pond') {
        let left = Math.min(a, this.h[i] - 1.1 - (kind === 'pond' ? 0.4 : 0));
        for (const layer of [this.sand, this.soil]) { const t = Math.min(layer[i], Math.max(0, left)); layer[i] -= t; left -= t; }
        if (kind === 'pond' && d < 0.86) this.clay[i] = 1;
      } else {
        const t = Math.min(a, Math.max(0, maxH - this.h[i]));
        if (kind === 'soil') { this.soil[i] += t + Math.min(this.sand[i], t); this.sand[i] = Math.max(0, this.sand[i] - t); if (a > 0.25) this.clay[i] = 0; }
        else if (kind === 'sand') this.sand[i] += t; else { this.gravel[i] += t; }
      }
    }
    this.refresh();
  }
  groundRadius() { return this.c.shape === 'round' ? radiusAt(this.c, this.c.soil) : Math.min(this.c.w, this.c.d) / 2; }
}
