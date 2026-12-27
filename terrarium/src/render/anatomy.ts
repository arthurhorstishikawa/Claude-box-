/**
 * Bodies, built from measurements. Everything is in body lengths: +x forward (tail at -0.5, head at 0.5), +y up, feet at y = 0.
 * Each vertex also says which point of the spine it hangs from and how it moves (leg, antenna, spring, tentacle…).
 */
import * as THREE from 'three';
import { AnimalId } from '../sim/species';
import { clamp, hash, lerp, noise3, smooth } from '../sim/rng';

export type Small = Exclude<AnimalId, 'finch' | 'whiteeye' | 'quail'>;
export const enum Rig { Body, Leg, Antenna, Spring, Tentacle, Shell, Foot, Fixed }
type V3 = [number, number, number]; type Col = [number, number, number];
interface Mat { rough: number; sss: number; id: number }
interface Hang { type: Rig; x: number; y: number; z: number; phase?: number }
const c3 = (h: number): Col => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const mixc = (a: Col, b: Col, t: number): Col => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a: V3) => Math.hypot(...a), unit = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

class Builder {
  p: number[] = []; col: number[] = []; mat: number[] = []; rig: number[] = []; hip: number[] = []; loc: number[] = []; idx: number[] = []; hairs: number[] = [];
  vert(p: V3, c: Col, m: Mat, h: Hang | null, w: number, loc: V3 = p) { this.p.push(...p); this.col.push(...c); this.mat.push(m.rough, m.sss, m.id); this.rig.push(h ? h.x : clamp(p[0], -0.5, 0.5), h ? h.type : Rig.Body, h?.phase ?? 0, w); this.hip.push(h?.y ?? 0, h?.z ?? 0); this.loc.push(...loc); return this.p.length / 3 - 1; }
  /** A grid of rings (each closed) with outward faces. */
  loft(n: number, m: number, at: (i: number, j: number) => V3, col: (i: number, j: number, p: V3) => Col, mat: Mat | ((i: number, j: number) => Mat), hang: Hang | null = null, w: (i: number) => number = () => 0, loc?: (i: number, j: number) => V3, caps = true) {
    const b = this.p.length / 3, s0 = this.idx.length; for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const p = at(i, j); this.vert(p, col(i, j, p), typeof mat === 'function' ? mat(i, j) : mat, hang, w(i), loc?.(i, j)); }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < m; j++) { const k = (j + 1) % m, a = b + i * m + j, d = b + i * m + k, e = a + m, f = d + m; this.idx.push(a, d, e, e, d, f); }
    if (caps) for (const i of [0, n - 1]) { const q: V3 = [0, 0, 0]; for (let j = 0; j < m; j++) { const p = at(i, j); q[0] += p[0] / m; q[1] += p[1] / m; q[2] += p[2] / m; } const c = this.vert(q, col(i, 0, q), typeof mat === 'function' ? mat(i, 0) : mat, hang, w(i), loc?.(i, 0)); for (let j = 0; j < m; j++) { const a = b + i * m + j, d = b + i * m + (j + 1) % m; if (i) this.idx.push(a, d, c); else this.idx.push(d, a, c); } }
    // face outward: test the sign of the enclosed volume
    let v = 0; const P = this.p, o = [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]]; for (let k = s0; k < this.idx.length; k += 3) { const [x, y, z] = [this.idx[k] * 3, this.idx[k + 1] * 3, this.idx[k + 2] * 3], A: V3 = [P[x] - o[0], P[x + 1] - o[1], P[x + 2] - o[2]], B: V3 = [P[y] - o[0], P[y + 1] - o[1], P[y + 2] - o[2]], C: V3 = [P[z] - o[0], P[z + 1] - o[1], P[z + 2] - o[2]], q = cross(B, C); v += A[0] * q[0] + A[1] * q[1] + A[2] * q[2]; }
    if (v < 0) for (let k = s0; k < this.idx.length; k += 3) { const t = this.idx[k + 1]; this.idx[k + 1] = this.idx[k + 2]; this.idx[k + 2] = t; } return b;
  }
  /** A limb along a jointed path. */
  limb(path: V3[], r: number[], col: (t: number) => Col, mat: Mat, hang: Hang | null, sides: number, sub1 = 2, flat = 1) {
    const L = [0]; for (let i = 1; i < path.length; i++) L.push(L[i - 1] + len(sub(path[i], path[i - 1]))); const pts: V3[] = [], rr: number[] = [], tt: number[] = [];
    for (let i = 0; i < path.length - 1; i++) for (let k = 0; k < sub1; k++) { const f = k / sub1; pts.push(add(path[i], sub(path[i + 1], path[i]), f)); rr.push(lerp(r[i], r[i + 1], f)); tt.push(lerp(L[i], L[i + 1], f) / L[L.length - 1]); } pts.push(path[path.length - 1]); rr.push(r[r.length - 1]); tt.push(1);
    let up: V3 = Math.abs(unit(sub(path[1], path[0]))[1]) > 0.85 ? [1, 0, 0] : [0, 1, 0]; const fr = pts.map((_, i) => { const d = unit(sub(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(0, i - 1)])), s = unit(cross(d, up)); up = unit(cross(s, d)); return { s, u: up }; });
    return this.loft(pts.length, sides, (i, j) => { const a = (j / sides) * 6.28318, f = fr[i]; return add(add(pts[i], f.s, Math.cos(a) * rr[i]), f.u, Math.sin(a) * rr[i] * flat); }, (i) => col(tt[i]), mat, hang, (i) => tt[i]);
  }
  ball(c: V3, r: V3, col: Col | ((p: V3) => Col), mat: Mat, hang: Hang | null = null, w = 0, n = 8, tilt = 0) { const ct = Math.cos(tilt), st = Math.sin(tilt); return this.loft(n + 1, n + 4, (i, j) => { const a = (i / n) * 3.14159 * 0.98 + 0.03, b = (j / (n + 4)) * 6.28318, x = Math.cos(a) * r[0], y = Math.sin(a) * Math.cos(b) * r[1]; return [c[0] + x * ct - y * st, c[1] + x * st + y * ct, c[2] + Math.sin(a) * Math.sin(b) * r[2]]; }, (_i, _j, p) => (typeof col === 'function' ? col(p) : col), mat, hang, () => w); }
  /** One bristle: a sliver standing off the surface. */
  hair(p: V3, d: V3, l: number, w: number, c: Col, hang: Hang | null = null, wt = 0, id = 9) { const s = unit(cross(d, [0.3, 0.2, 0.9])), m: Mat = { rough: 0.45, sss: 0.4, id }, b = this.vert(add(p, s, w), c, m, hang, wt); this.vert(add(p, s, -w), c, m, hang, wt); this.vert(add(p, d, l), mixc(c, [1, 1, 1], 0.1), m, hang, wt); this.hairs.push(b, d[0], d[1], d[2]); this.idx.push(b, b + 1, b + 2); }
  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setIndex(this.idx); g.computeVertexNormals(); const N = g.getAttribute('normal'); for (let i = 0; i < this.hairs.length; i += 4) for (let k = 0; k < 3; k++) N.setXYZ(this.hairs[i] + k, this.hairs[i + 1], this.hairs[i + 2], this.hairs[i + 3]);
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.col, 3)); g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.mat, 3)); g.setAttribute('aRig', new THREE.Float32BufferAttribute(this.rig, 4)); g.setAttribute('aHip', new THREE.Float32BufferAttribute(this.hip, 2)); g.setAttribute('aLoc', new THREE.Float32BufferAttribute(this.loc, 3)); return g;
  }
}
const R = (x: number) => Math.max(6, Math.round(x)), pw = (x: number, e: number) => Math.sign(x) * Math.pow(Math.abs(x), e);

function woodlouse(k: number) {
  const b = new Builder(), slate = c3(0x4d5055), dark = c3(0x25282c), pale = c3(0x85796a), edge = c3(0x8a7f6c), shell: Mat = { rough: 0.36, sss: 0.03, id: 1 }, soft: Mat = { rough: 0.5, sss: 0.4, id: 2 };
  const segs: [number, number][] = [[0.43, 0.345], [0.345, 0.245], [0.245, 0.145], [0.145, 0.045], [0.045, -0.055], [-0.055, -0.15], [-0.15, -0.235], [-0.235, -0.275], [-0.275, -0.315], [-0.315, -0.355], [-0.355, -0.395], [-0.395, -0.43]];
  const W = (x: number) => 0.235 * Math.pow(clamp(1 - Math.pow(Math.abs(x - 0.02) / 0.525, 3.2)), 0.5) * (x > 0.25 ? 1 - (x - 0.25) * 0.5 : 1), H = (x: number) => 0.205 * Math.pow(clamp(1 - Math.pow(Math.abs(x + 0.0) / 0.56, 2.8)), 0.55);
  const rings: { x: number; g: number; s: number }[] = []; segs.forEach(([a, z], s) => { for (const g of s < 7 ? (k > 0.8 ? [0, 0.12, 0.4, 0.72, 0.93, 1] : [0, 0.4, 0.93, 1]) : (k > 0.8 ? [0, 0.3, 0.9, 1] : [0, 0.9])) rings.push({ x: lerp(a, z, g * 0.995), g, s }); }); for (const x of [-0.436, -0.46, -0.482, -0.494]) rings.push({ x, g: 0.5, s: 12 });
  const m = R(34 * k) & ~1;
  b.loft(rings.length, m, (i, j) => {
    const q = rings[i], a = (j / m) * 6.28318, c = Math.cos(a), s = Math.sin(a), lip = q.g > 0.99 ? -0.02 : 0, sc = 1 + 0.055 * (q.g - 0.5) + lip, w = W(q.x) * sc, h = H(q.x) * sc, side = Math.pow(Math.abs(c), 5), notch = q.s < 12 ? Math.pow(Math.abs(q.g - 0.5) * 2, 3) * 0.034 * side : 0;
    const back = q.s < 7 ? side * 0.018 : side * 0.03; const y = s >= 0 ? 0.052 + h * Math.pow(s, 0.86) + notch : 0.052 + h * 0.42 * Math.pow(-s, 0.7) + notch; return [q.x - back * (q.g > 0.5 ? 1 : 0.6), y, w * pw(c, 0.82)];
  }, (i, j, p) => { const a = (j / m) * 6.28318, s = Math.sin(a); if (s < -0.12) return pale; const q = rings[i], e = Math.pow(clamp(1 - s), 4); return mixc(mixc(slate, dark, 0.35 * noise3(p[0] * 9, p[1] * 9, p[2] * 9, 4) + 0.3), edge, clamp(e * 0.55 + (q.g > 0.9 && q.s < 12 ? 0.35 : 0))); }, (_, j) => (Math.sin((j / m) * 6.28318) < -0.12 ? soft : shell));
  // head, sunk into the first segment
  b.ball([0.435, 0.118, 0], [0.062, 0.075, 0.118], (p) => mixc(slate, dark, 0.4 + 0.3 * noise3(p[0] * 14, p[1] * 14, p[2] * 14, 6)), shell, { type: Rig.Fixed, x: 0.42, y: 0.1, z: 0 }, 0, k > 0.8 ? 12 : 7);
  for (const z of [1, -1]) {
    for (let e = 0; e < (k > 0.8 ? 14 : 1); e++) { const u = (e % 5) * 0.0105 - 0.02, v = Math.floor(e / 5) * 0.011; b.ball([0.45 - Math.abs(u) * 0.3 - v * 0.5 + u * 0.4, 0.142 + v * 0.8, z * (0.098 + v * 0.1 - Math.max(0, u) * 0.4)], [0.0075, 0.0075, 0.0075], [0.004, 0.004, 0.005], { rough: 0.08, sss: 0, id: 7 }, { type: Rig.Fixed, x: 0.42, y: 0.1, z: 0 }, 0, 4); }
    const A: Hang = { type: Rig.Antenna, x: 0.455, y: 0.1, z: z * 0.055, phase: z }; b.limb([[0.455, 0.1, z * 0.055], [0.49, 0.108, z * 0.085], [0.52, 0.125, z * 0.115], [0.585, 0.15, z * 0.155], [0.655, 0.085, z * 0.19], [0.715, 0.035, z * 0.2]], [0.011, 0.0115, 0.0105, 0.0095, 0.007, 0.002], (t) => mixc(c3(0x3a3633), pale, t * 0.55), { rough: 0.4, sss: 0.15, id: 3 }, A, k > 0.8 ? 7 : k > 0.4 ? 4 : 3);
    for (let i = 0; i < 7; i++) { const x = lerp(0.36, -0.19, i / 6), f = (i - 2.6) * 0.03, w = W(x), hg: Hang = { type: Rig.Leg, x, y: 0.09, z: z * 0.09, phase: i * 0.21 + (z > 0 ? 0 : 0.5) }; b.limb([[x, 0.09, z * 0.09], [x - f * 0.4, 0.075, z * w * 0.72], [x - f * 0.9, 0.098, z * w * 0.98], [x - f * 1.5, 0.05, z * (w + 0.028)], [x - f * 1.9, 0.0, z * (w + 0.045)]], [0.0125, 0.0105, 0.009, 0.006, 0.002], (t) => mixc(pale, c3(0x4d443a), smooth(0.3, 1, t) * 0.7), soft, hg, k > 0.8 ? 6 : k > 0.4 ? 4 : 3, k > 0.8 ? 2 : 1); }
    b.limb([[-0.45, 0.065, z * 0.06], [-0.485, 0.055, z * 0.085], [-0.5, 0.05, z * 0.088]], [0.02, 0.017, 0.006], () => slate, shell, { type: Rig.Fixed, x: -0.45, y: 0.06, z: 0 }, 6, 1, 0.5);
  } return b.done();
}

function springtail(k: number) {
  const b = new Builder(), grey = c3(0x66676a), lead = c3(0x303238), pale = c3(0x978c7a), skin: Mat = { rough: 0.38, sss: 0.22, id: 1 }, limb: Mat = { rough: 0.5, sss: 0.5, id: 2 };
  const cut = [0.27, 0.2, 0.1, 0.01, -0.07, -0.16, -0.3, -0.42, -0.46, -0.5], rings: { x: number; g: number }[] = []; for (let s = 0; s < cut.length - 1; s++) for (const g of k > 0.8 ? [0, 0.15, 0.5, 0.85, 0.98] : [0, 0.5, 0.97]) rings.push({ x: lerp(cut[s], cut[s + 1], g), g });
  const rad = (x: number) => 0.108 * Math.pow(clamp(1 - Math.pow(Math.abs(x + 0.13) / 0.415, 2.6)), 0.5) + 0.012, m = R(18 * k) & ~1;
  b.loft(rings.length, m, (i, j) => { const q = rings[i], a = (j / m) * 6.28318, r = rad(q.x) * (0.975 + 0.05 * q.g - (q.g > 0.96 ? 0.03 : 0)); return [q.x, 0.165 + 0.01 * Math.sin(q.x * 6) + Math.sin(a) * r * 1.02 + r * 0.1, Math.cos(a) * r * 0.94]; }, (i, j, p) => { const s = Math.sin((j / m) * 6.28318), q = rings[i]; return mixc(mixc(grey, lead, clamp(0.35 + 0.5 * noise3(p[0] * 12, p[1] * 12, p[2] * 12, 3) + (q.g < 0.1 || q.g > 0.9 ? 0.4 : 0))), pale, clamp(-s * 0.8)); }, skin);
  b.ball([0.345, 0.155, 0], [0.088, 0.078, 0.076], (p) => mixc(grey, pale, clamp(0.5 - p[1] * 2 + (p[0] - 0.3) * 1.5)), skin, { type: Rig.Fixed, x: 0.27, y: 0.16, z: 0 }, 0, k > 0.8 ? 12 : 7, -0.5);
  for (const z of [1, -1]) {
    b.ball([0.36, 0.2, z * 0.052], [0.022, 0.016, 0.012], [0.006, 0.005, 0.01], { rough: 0.15, sss: 0, id: 7 }, { type: Rig.Fixed, x: 0.27, y: 0.16, z: 0 }, 0, 5);
    b.limb([[0.395, 0.195, z * 0.035], [0.44, 0.225, z * 0.06], [0.53, 0.262, z * 0.1], [0.68, 0.27, z * 0.17], [0.86, 0.2, z * 0.26], [0.95, 0.15, z * 0.3]], [0.014, 0.0145, 0.0135, 0.0125, 0.007, 0.0025], (t) => mixc(lead, pale, 0.35 + 0.4 * Math.sin(t * 20) ** 2 * t), limb, { type: Rig.Antenna, x: 0.395, y: 0.195, z: z * 0.035, phase: z }, k > 0.8 ? 6 : k > 0.4 ? 4 : 3, 2);
    [0.17, 0.08, -0.01].forEach((x, i) => { const f = [0.1, 0.0, -0.13][i], L: Hang = { type: Rig.Leg, x, y: 0.1, z: z * 0.05, phase: i * 0.5 + (z > 0 ? 0 : 0.5) }; b.limb([[x, 0.11, z * 0.05], [x + f * 0.25, 0.085, z * 0.09], [x + f * 0.55, 0.115, z * 0.14], [x + f * 0.9, 0.045, z * 0.19], [x + f * 1.05, 0, z * 0.2]], [0.017, 0.016, 0.0125, 0.009, 0.0035], (t) => mixc(lead, pale, 0.4 + t * 0.4), limb, L, k > 0.8 ? 6 : k > 0.4 ? 4 : 3, k > 0.8 ? 2 : 1); });
    b.limb([[-0.36, 0.085, z * 0.015], [-0.25, 0.05, z * 0.025], [-0.1, 0.045, z * 0.04], [0.02, 0.055, z * 0.03]], [0.02, 0.014, 0.009, 0.003], () => pale, limb, { type: Rig.Spring, x: -0.36, y: 0.085, z: 0 }, 5, 2);
  }
  if (k > 0.8) for (let i = 0; i < 150; i++) { const x = lerp(0.24, -0.49, hash(i, 1)), a = hash(i, 2) * 3.4 - 0.13, r = rad(x), p: V3 = [x, 0.165 + 0.01 * Math.sin(x * 6) + Math.sin(a) * r * 1.02 + r * 0.1, Math.cos(a) * r * 0.94]; b.hair(p, unit([-0.7, Math.sin(a), Math.cos(a)]), 0.018 + 0.05 * hash(i, 3) ** 3, 0.0016, pale); } return b.done();
}

function worm(k: number) {
  const b = new Builder(), n = R(110 * k) + 8, m = R(14 * k) + 2, back = c3(0x5e332f), belly = c3(0x9a7468), sad = c3(0x9c6650), M: Mat = { rough: 0.24, sss: 0.3, id: 1 };
  const r = (x: number) => 0.0315 * Math.pow(clamp((0.5 - x) / 0.09), 0.5) * lerp(0.72, 1, smooth(0.5, 0.3, x)) * Math.pow(clamp((x + 0.5) / 0.06), 0.42) * (1 + 0.24 * smooth(0.165, 0.185, x) * smooth(0.275, 0.255, x)) + 0.0006;
  b.loft(n, m, (i, j) => { const x = 0.5 - i / (n - 1), a = (j / m) * 6.28318, R1 = r(x), flat = x < -0.25 ? 0.8 : 0.93; return [x, 0.031 + Math.sin(a) * R1 * flat, Math.cos(a) * R1]; }, (i, j) => { const x = 0.5 - i / (n - 1), s = Math.sin((j / m) * 6.28318), cl = smooth(0.16, 0.185, x) * smooth(0.28, 0.255, x); return mixc(mixc(belly, back, smooth(-0.35, 0.6, s) * (0.55 + 0.45 * smooth(-0.4, 0.4, x))), sad, cl * 0.75); }, M, null, () => 0); return b.done();
}

function snail(k: number) {
  const b = new Builder(), flesh = c3(0x6a645c), dark = c3(0x2c2a2c), sole = c3(0xa39a86), skin: Mat = { rough: 0.2, sss: 0.45, id: 1 }, n = R(42 * k) + 4, m = R(20 * k) & ~1;
  const w = (x: number) => 0.088 * Math.pow(clamp((x + 0.5) / 0.55), 0.62) * Math.pow(clamp((0.5 - x) / 0.13), 0.5) + 0.0015, h = (x: number) => 0.03 + 0.085 * smooth(-0.42, 0.12, x) * (1 - 0.32 * smooth(0.22, 0.5, x));
  b.loft(n, m, (i, j) => { const x = 0.5 - i / (n - 1), a = (j / m) * 6.28318, s = Math.sin(a), c = Math.cos(a), skirt = s < 0.25 ? 1.12 : 1; return [x, Math.max(0, s < 0 ? 0.014 * (1 + s) : 0.014 + h(x) * Math.pow(s, 0.9) * Math.pow(clamp((0.5 - x) / 0.16), 0.55)), w(x) * pw(c, 0.7) * skirt * (0.72 + 0.28 * (1 - Math.max(0, s)))]; },
    (_i, j, p) => { const s = Math.sin((j / m) * 6.28318); return s < -0.1 ? sole : mixc(flesh, dark, clamp(0.25 + s * 0.45 + 0.35 * noise3(p[0] * 22, p[1] * 22, p[2] * 22, 8))); }, skin, { type: Rig.Foot, x: 99, y: 0, z: 0 });
  for (const z of [1, -1]) for (const up of [1, 0]) { // eyes sit on the long upper pair
    const p0: V3 = up ? [0.405, 0.088, z * 0.034] : [0.475, 0.035, z * 0.03], d: V3 = up ? [0.13, 0.16, z * 0.085] : [0.06, -0.008, z * 0.03], T: Hang = { type: Rig.Tentacle, x: p0[0], y: p0[1], z: p0[2], phase: z * (up ? 1 : 2) };
    b.limb([p0, add(p0, d, 0.3), add(p0, d, 0.65), add(p0, d, 0.93), add(p0, d, 1)], up ? [0.02, 0.014, 0.0105, 0.0105, 0.004] : [0.012, 0.009, 0.008, 0.008, 0.003], (t) => mixc(flesh, dark, 0.35 + t * 0.4), skin, T, k > 0.8 ? 9 : 5, 2); if (up) b.ball(add(p0, d, 1), [0.013, 0.014, 0.013], [0.01, 0.009, 0.01], { rough: 0.1, sss: 0, id: 7 }, T, 1, k > 0.8 ? 7 : k > 0.4 ? 4 : 3);
  }
  // shell: a tube of growing bore wound about a leaning axis, ribbed and flecked like Discus rotundatus
  const turns = 5.1, g = 1.52, Rm = 0.195, N = R(170 * k) + 20, Mm = R(16 * k) + 4, ax = unit([-0.3, 0.86, 0.36]), e1 = unit(cross(ax, [0, 0, 1])), e2 = cross(ax, e1), C: V3 = [-0.1, 0.155, -0.012], end = 0.55;
  b.loft(N, Mm, (i, j) => { const f = i / (N - 1), t = turns * (1 - Math.pow(1 - f, 1.25)) , r = Rm * Math.pow(g, t - turns), a = end + (t - turns) * 6.28318, q = (j / Mm) * 6.28318, bore = r * 0.355, mouth = smooth(0.985, 1, f) * 0.06, dr = Math.cos(q) * bore * (1 + mouth), dh = Math.sin(q) * bore * 0.94 * (1 + mouth), R1 = r + dr, y = (Rm - r) * 0.42 + dh; return add(add(add(C, e1, Math.cos(a) * R1), e2, -Math.sin(a) * R1), ax, y); }, () => c3(0xa8865a), { rough: 0.34, sss: 0.12, id: 5 }, { type: Rig.Shell, x: -0.08, y: 0.08, z: 0 }, () => 0, (i, j) => { const f = i / (N - 1); return [turns * (1 - Math.pow(1 - f, 1.25)) * 6.28318, (j / Mm) * 6.28318, f]; });
  return b.done();
}

function spider(k: number) {
  const b = new Builder(), black = c3(0x17130f), brown = c3(0x3a2a1c), white = c3(0xd9d2c2), tan = c3(0x7a5c3c), M: Mat = { rough: 0.62, sss: 0.02, id: 1 }, legM: Mat = { rough: 0.55, sss: 0.08, id: 3 }, n = R(22 * k) + 4, m = R(26 * k) & ~1;
  const head = (i: number, j: number): V3 => { const f = i / (n - 1), x = lerp(0.5, 0.02, f), a = (j / m) * 6.28318, s = Math.sin(a), c = Math.cos(a), w = 0.168 * Math.pow(clamp(1 - Math.pow(Math.abs(f - 0.42) / 0.6, 4)), 0.42), up = 0.15 * Math.pow(clamp(1 - Math.pow(Math.max(0, f - 0.3) / 0.72, 2.2)), 0.6) * (f < 0.06 ? 0.72 + f * 4.6 : 1), dn = 0.085 * Math.pow(clamp(1 - Math.pow(Math.abs(f - 0.45) / 0.58, 3)), 0.5); return [x, 0.185 + (s > 0 ? up * Math.pow(s, 0.72) : dn * s), w * pw(c, 0.72) * (f < 0.1 ? 0.9 + f : 1)]; };
  const zebra = (p: V3): Col => { const band = Math.sin(p[0] * 27 + Math.abs(p[2]) * 7.5 + 0.6); return mixc(black, white, smooth(0.42, 0.72, band) * smooth(0.12, 0.2, p[1])); };
  const headCol = (p: V3): Col => { const v = smooth(0.29, 0.31, p[0]) * smooth(0.335, 0.315, p[0]) * smooth(0.03, 0.09, Math.abs(p[2])), rim = smooth(0.17, 0.14, p[1]) * smooth(0.1, 0.13, p[1]); return mixc(mixc(black, brown, 0.3 + 0.4 * noise3(p[0] * 20, p[1] * 20, p[2] * 20, 2)), white, clamp(v + rim * 0.7)); };
  b.loft(n, m, head, (_i, _j, p) => headCol(p), M, { type: Rig.Fixed, x: 0.2, y: 0.18, z: 0 });
  const abd = (i: number, j: number): V3 => { const f = i / (n - 1), x = lerp(0.035, -0.5, f), a = (j / m) * 6.28318, r = Math.pow(clamp(1 - Math.pow(Math.abs(f - 0.45) / 0.555, 2.5)), 0.52), s = Math.sin(a); return [x, 0.185 + 0.02 * Math.sin(f * 3) + s * r * (s > 0 ? 0.148 : 0.105), Math.cos(a) * r * 0.162]; };
  b.loft(n, m, abd, (_i, _j, p) => zebra(p), M, { type: Rig.Fixed, x: -0.1, y: 0.18, z: 0 }); b.limb([[0.06, 0.16, 0], [0.0, 0.165, 0]], [0.035, 0.035], () => brown, M, null, 6); for (const z of [1, -1]) b.limb([[-0.48, 0.15, z * 0.018], [-0.535, 0.142, z * 0.022]], [0.016, 0.008], () => tan, legM, { type: Rig.Fixed, x: -0.1, y: 0, z: 0 }, 6);
  const F: Hang = { type: Rig.Fixed, x: 0.2, y: 0.18, z: 0 }, eye: Mat = { rough: 0.04, sss: 0, id: 7 }, E = k > 0.8 ? 12 : 6;
  for (const z of [1, -1]) { // four pairs of eyes; the great front pair gives the face its stare
    b.ball([0.492, 0.232, z * 0.045], [0.028, 0.042, 0.042], [0.006, 0.006, 0.008], eye, F, 0, E); b.ball([0.47, 0.25, z * 0.115], [0.022, 0.025, 0.025], [0.006, 0.006, 0.008], eye, F, 0, E - 3); b.ball([0.375, 0.302, z * 0.128], [0.009, 0.009, 0.009], [0.006, 0.006, 0.008], eye, F, 0, 5); b.ball([0.265, 0.3, z * 0.135], [0.021, 0.021, 0.019], [0.006, 0.006, 0.008], eye, F, 0, E - 3);
    b.limb([[0.475, 0.165, z * 0.04], [0.505, 0.125, z * 0.045], [0.5, 0.07, z * 0.03]], [0.036, 0.034, 0.012], () => brown, { rough: 0.3, sss: 0, id: 2 }, F, 8);
    b.limb([[0.43, 0.13, z * 0.09], [0.5, 0.15, z * 0.12], [0.555, 0.13, z * 0.105], [0.57, 0.065, z * 0.07]], [0.016, 0.02, 0.022, 0.014], (t) => mixc(tan, white, smooth(0.3, 0.8, t)), legM, { type: Rig.Antenna, x: 0.43, y: 0.13, z: z * 0.09, phase: z * 3 }, 7);
    ([[0.34, 62, 0.44, 0.034, 0], [0.26, 84, 0.4, 0.027, 0.5], [0.18, 112, 0.42, 0.026, 0.05], [0.11, 140, 0.52, 0.027, 0.55]] as const).forEach(([x, az, L, r, ph]) => {
      const a = (az * 3.14159) / 180, d: V3 = [Math.cos(a), 0, Math.sin(a) * z], o: V3 = [x, 0.145, z * 0.085], q = (f: number, y: number): V3 => [o[0] + d[0] * L * f, y, o[2] + d[2] * L * f], hg: Hang = { type: Rig.Leg, x: 0.2, y: o[1], z: o[2], phase: ph + (z > 0 ? 0 : 0.5) }, path = [o, q(0.12, 0.13), q(0.42, 0.235), q(0.58, 0.225), q(0.84, 0.09), q(0.97, 0.02), q(1.04, 0.0)], rr = [r * 0.8, r * 0.95, r * 1.05, r * 0.9, r * 0.62, r * 0.36, r * 0.2];
      const ring = (t: number) => mixc(mixc(brown, black, 0.3), white, 0.75 * smooth(0.5, 0.9, Math.sin(t * 25 + 0.5))); b.limb(path, rr, ring, legM, hg, k > 0.8 ? 8 : k > 0.4 ? 5 : 3, k > 0.8 ? 3 : 1);
      if (k > 0.8) for (let i = 0; i < 46; i++) { const f = hash(i, x * 100) * 5.6, j = Math.floor(f), u = f - j, p = add(path[j], sub(path[j + 1], path[j]), u), t = f / 6, g = hash(i, 7) * 6.28, dd = unit([Math.cos(g) * -d[2] * z + d[0] * 0.5, Math.sin(g), Math.cos(g) * d[0] + d[2] * 0.5]), rad = lerp(rr[j], rr[j + 1], u); b.hair(add(p, dd, rad * 0.8), dd, 0.025 + 0.03 * hash(i, 8), 0.0018, ring(t), hg, t); }
    });
  }
  if (k > 0.8) for (let i = 0; i < 2600; i++) { const H = i % 5 < 2, fi = hash(i, 11) * (n - 1.01), fj = hash(i, 12) * 0.58 * m - 0.04 * m, I = Math.floor(fi), J = Math.floor(fj), fn = H ? head : abd, p = add(add(fn(I, (J + m) % m), sub(fn(I + 1, (J + m) % m), fn(I, (J + m) % m)), fi - I), sub(fn(I, (J + 1 + m) % m), fn(I, (J + m) % m)), fj - J), o: V3 = [H ? 0.24 : -0.22, 0.16, 0], d = unit(sub(p, o)); if (H && p[0] > 0.485) continue; b.hair(p, unit([d[0] * 0.5 - 0.75, d[1] + 0.15, d[2]]), 0.024 + 0.028 * hash(i, 13), 0.0021, H ? headCol(p) : zebra(p), { type: Rig.Fixed, x: H ? 0.2 : -0.1, y: 0, z: 0 }); } return b.done();
}

function centipede(k: number) {
  const b = new Builder(), chest = c3(0x4a2814), deep = c3(0x1f0f08), amber = c3(0x7d4f28), M: Mat = { rough: 0.22, sss: 0.12, id: 1 }, L: Mat = { rough: 0.34, sss: 0.22, id: 2 }, len1 = [1, 0.5, 1, 0.5, 1, 0.5, 1.05, 1.05, 0.5, 1.05, 0.5, 1, 0.5, 0.95, 0.75], tot = len1.reduce((a, q) => a + q, 0), segs: [number, number][] = []; let x0 = 0.375; for (const l of len1) { const x1 = x0 - (l / tot) * 0.815; segs.push([x0, x1]); x0 = x1; } segs.push([x0, -0.485]);
  const rings: { x: number; g: number }[] = []; for (const [a, z] of segs) for (const g of k > 0.8 ? [0, 0.12, 0.5, 0.88, 0.99] : [0, 0.5, 0.97]) rings.push({ x: lerp(a, z, g), g }); const W = (x: number) => 0.056 * (1 - 0.32 * smooth(0.12, 0.375, x) - 0.38 * smooth(-0.22, -0.485, x)), m = R(16 * k) & ~1;
  b.loft(rings.length, m, (i, j) => { const q = rings[i], a = (j / m) * 6.28318, w = W(q.x) * (0.9 + 0.12 * Math.sin(Math.min(1, q.g * 1.05) * 2.6)) * (q.g > 0.98 ? 0.9 : 1), s = Math.sin(a); return [q.x, 0.047 + w * 0.42 * pw(s, 0.8) * (0.96 + 0.08 * q.g), w * pw(Math.cos(a), 0.75)]; }, (i, j) => { const s = Math.sin((j / m) * 6.28318), q = rings[i]; return s < -0.2 ? amber : mixc(chest, deep, clamp(0.25 + (q.g > 0.85 || q.g < 0.06 ? 0.55 : 0) + 0.3 * noise3(q.x * 20, j, 0, 2))); }, M);
  b.ball([0.425, 0.05, 0], [0.056, 0.022, 0.05], chest, M, { type: Rig.Fixed, x: 0.375, y: 0.05, z: 0 }, 0, k > 0.8 ? 12 : 7);
  for (const z of [1, -1]) {
    const H: Hang = { type: Rig.Fixed, x: 0.375, y: 0.05, z: 0 }; b.limb([[0.39, 0.032, z * 0.04], [0.43, 0.026, z * 0.056], [0.475, 0.026, z * 0.036], [0.492, 0.027, z * 0.01]], [0.017, 0.015, 0.008, 0.0015], (t) => mixc(chest, deep, t), M, H, 7); b.ball([0.448, 0.056, z * 0.037], [0.007, 0.0055, 0.006], [0.004, 0.003, 0.003], { rough: 0.06, sss: 0, id: 7 }, H, 0, 5);
    const ant: V3[] = [], ar: number[] = []; for (let i = 0; i <= 12; i++) { const t = i / 12; ant.push([0.465 + 0.34 * t, 0.055 + 0.045 * Math.sin(t * 3) - 0.03 * t, z * (0.025 + 0.13 * t ** 0.8)]); ar.push(0.0088 * (1 - 0.72 * t)); } b.limb(ant, ar, (t) => mixc(chest, amber, 0.3 + 0.7 * t), L, { type: Rig.Antenna, x: 0.465, y: 0.055, z: z * 0.025, phase: z }, k > 0.8 ? 6 : k > 0.4 ? 4 : 3, k > 0.8 ? 2 : 1);
    for (let i = 0; i < 15; i++) { const [a, c] = segs[i], x = (a + c) / 2, last = i > 12, l = i === 14 ? 0.27 : i === 13 ? 0.2 : 0.098 + 0.0045 * i, bk = i === 14 ? 1.45 : i === 13 ? 1.05 : lerp(-0.35, 0.62, i / 12), d: V3 = [-Math.sin(bk), 0, Math.cos(bk) * z], w = W(x) * 0.8, o: V3 = [x, 0.04, z * w], q = (f: number, y: number): V3 => [o[0] + d[0] * l * f, y, o[2] + d[2] * l * f]; b.limb([o, q(0.2, 0.045), q(0.45, last ? 0.062 : 0.07), q(0.75, 0.032), q(1, 0.0)], [0.009, 0.0085, 0.0075, 0.005, 0.0012], (t) => mixc(chest, amber, 0.35 + 0.65 * t), L, { type: Rig.Leg, x, y: 0.04, z: z * w, phase: i * 0.13 + (z > 0 ? 0 : 0.5) }, k > 0.8 ? 6 : k > 0.4 ? 4 : 3, k > 0.8 ? 2 : 1); }
  } return b.done();
}

export const BODY: Record<Small, (k: number) => THREE.BufferGeometry> = { woodlouse, springtail, worm, snail, spider, centipede };
/** How each species walks: leg swing (radians), lift, and step cycles for each body length travelled. */
export const GAIT: Record<Small, { swing: number; lift: number; cycles: number }> = {
  woodlouse: { swing: 0.42, lift: 0.028, cycles: 3.1 }, springtail: { swing: 0.5, lift: 0.045, cycles: 2.6 }, worm: { swing: 0, lift: 0, cycles: 2.2 }, snail: { swing: 0, lift: 0, cycles: 5 }, spider: { swing: 0.4, lift: 0.075, cycles: 1.45 }, centipede: { swing: 0.5, lift: 0.022, cycles: 4.6 },
};
