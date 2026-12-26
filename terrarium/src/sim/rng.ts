/** Small, serialisable random generator (sfc32-style) and seeded noise. No dependencies. */
export class Rng {
  constructor(public s = 1) { this.s = s >>> 0 || 1; }
  /** Uniform 0..1 */
  f(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number) { return a + (b - a) * this.f(); }
  int(n: number) { return Math.floor(this.f() * n); }
  chance(p: number) { return this.f() < p; }
  gauss() { return Math.sqrt(-2 * Math.log(1 - this.f() * 0.999999)) * Math.cos(6.283185 * this.f()); }
  pick<T>(a: readonly T[]): T { return a[this.int(a.length)]; }
}

/** Stateless hash 0..1 for (seed, i). */
export function hash(seed: number, i = 0): number {
  let h = Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((i | 0) + 0x7f4a7c15, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

const sm = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
export function noise3(x: number, y: number, z: number, seed = 0): number {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  const u = sm(x - X), v = sm(y - Y), w = sm(z - Z);
  const h = (i: number, j: number, k: number) => hash(seed + Math.imul(X + i, 73856093), Math.imul(Y + j, 19349663) ^ Math.imul(Z + k, 83492791));
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(l(l(h(0, 0, 0), h(1, 0, 0), u), l(h(0, 1, 0), h(1, 1, 0), u), v),
    l(l(h(0, 0, 1), h(1, 0, 1), u), l(h(0, 1, 1), h(1, 1, 1), u), v), w) * 2 - 1;
}
export function fbm3(x: number, y: number, z: number, oct: number, seed = 0): number {
  let a = 0.5, s = 0;
  for (let i = 0; i < oct; i++) { s += a * noise3(x, y, z, seed + i * 17); x *= 2.03; y *= 2.03; z *= 2.03; a *= 0.5; }
  return s;
}
export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const wrapAngle = (a: number) => { a = (a + Math.PI) % (2 * Math.PI); return a < 0 ? a + Math.PI : a - Math.PI; };
