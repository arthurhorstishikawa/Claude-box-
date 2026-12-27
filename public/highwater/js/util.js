// Small shared helpers: seeded randomness, noise and maths.
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export class Rng {
  constructor(seed) {
    this.s = seed >>> 0 || 1;
  }
  next() {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) {
    return a + (b - a) * this.next();
  }
  int(a, b) {
    return Math.floor(this.range(a, b + 1));
  }
  pick(arr) {
    return arr[Math.floor(this.next() * arr.length)];
  }
  chance(p) {
    return this.next() < p;
  }
}

export function hash2(x, y, seed = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function noise2(x, y, seed = 0) {
  const xi = Math.floor(x),
    yi = Math.floor(y);
  let u = x - xi,
    v = y - yi;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  return lerp(
    lerp(hash2(xi, yi, seed), hash2(xi + 1, yi, seed), u),
    lerp(hash2(xi, yi + 1, seed), hash2(xi + 1, yi + 1, seed), u),
    v,
  );
}

export function fbm(x, y, seed = 0, oct = 4) {
  let a = 0.5,
    s = 0,
    n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * noise2(x, y, seed + i * 17);
    n += a;
    a *= 0.5;
    x *= 2.03;
    y *= 2.03;
  }
  return s / n;
}

/** Smooth 1-D noise in -1..1, used for gusts and slow drifts. */
export const wobble = (t, seed = 0) => noise2(t, 7.3, seed) * 2 - 1;

/** Run-length + base64 coding for byte grids, so saves stay small. */
export function packBytes(arr) {
  const out = [];
  for (let i = 0; i < arr.length;) {
    let n = 1;
    while (n < 255 && i + n < arr.length && arr[i + n] === arr[i]) n++;
    out.push(n, arr[i]);
    i += n;
  }
  let s = '';
  for (let i = 0; i < out.length; i++) s += String.fromCharCode(out[i]);
  return btoa(s);
}
export function unpackBytes(str, len) {
  const s = atob(str),
    arr = new Uint8Array(len);
  for (let i = 0, p = 0; i < s.length; i += 2) {
    const n = s.charCodeAt(i),
      v = s.charCodeAt(i + 1);
    for (let k = 0; k < n && p < len; k++) arr[p++] = v;
  }
  return arr;
}
