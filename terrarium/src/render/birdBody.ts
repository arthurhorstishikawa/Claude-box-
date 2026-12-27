/**
 * Birds. One body length runs from bill tip to tail tip along +x, up is +y, the right side is +z.
 * The body, neck and head are one feathered skin; wings and tail are separate feathers, each stored folded and spread.
 */
import * as THREE from 'three';
import { clamp, hash, lerp, smooth } from '../sim/rng';

export type BirdId = 'finch' | 'whiteeye' | 'quail';
/** What a vertex belongs to, and so how it moves. */
export const enum Part { Body, Wing, Tail, Leg, Head, Jaw, Straw }
export const enum Skin { Plume, Flight, Covert, Tail, Bill, Eye, Leg, Mouth, Straw, Ring }
type V3 = [number, number, number];
/** x, height, radius above, radius below, half width */
type Station = [number, number, number, number, number];
interface Plan { spine: Station[]; eye: { x: number; y: number; r: number }; bill: { path: V3[]; r: number[]; tall: number; jaw: number }; hip: V3; leg: { ankle: V3; foot: V3; toe: number; r: number }; wing: number; span: number; tail: { len: number; w: number; n: number; y: number }; neck: V3 }
export const PLAN: Record<BirdId, Plan> = {
  finch: {
    spine: [[-0.225, 0.0, 0.012, 0.016, 0.018], [-0.18, 0.0, 0.05, 0.055, 0.056], [-0.1, 0.0, 0.092, 0.108, 0.105], [0.0, 0.0, 0.118, 0.142, 0.138], [0.09, 0.008, 0.118, 0.145, 0.14], [0.165, 0.035, 0.108, 0.125, 0.118], [0.22, 0.073, 0.094, 0.1, 0.098], [0.272, 0.103, 0.09, 0.088, 0.092], [0.32, 0.11, 0.08, 0.074, 0.081], [0.36, 0.102, 0.058, 0.055, 0.058], [0.385, 0.094, 0.03, 0.03, 0.03]],
    eye: { x: 0.322, y: 0.128, r: 0.0185 }, bill: { path: [[0.354, 0.1, 0], [0.395, 0.099, 0], [0.432, 0.091, 0], [0.462, 0.078, 0]], r: [0.04, 0.033, 0.0195, 0.003], tall: 1.02, jaw: 0.62 }, hip: [-0.015, -0.07, 0.05], leg: { ankle: [-0.055, -0.185, 0.055], foot: [0.0, -0.285, 0.06], toe: 0.085, r: 0.0088 }, wing: 1, span: 1, tail: { len: 0.29, w: 0.028, n: 12, y: 0.004 }, neck: [0.165, 0.03, 0],
  },
  whiteeye: {
    spine: [[-0.215, 0.0, 0.012, 0.016, 0.018], [-0.17, 0.0, 0.045, 0.05, 0.052], [-0.09, 0.0, 0.085, 0.098, 0.096], [0.0, 0.0, 0.108, 0.126, 0.122], [0.08, 0.008, 0.106, 0.126, 0.121], [0.15, 0.035, 0.094, 0.104, 0.1], [0.205, 0.07, 0.08, 0.084, 0.083], [0.25, 0.096, 0.076, 0.074, 0.077], [0.295, 0.102, 0.068, 0.062, 0.067], [0.333, 0.096, 0.046, 0.042, 0.044], [0.358, 0.09, 0.022, 0.02, 0.02]],
    eye: { x: 0.298, y: 0.116, r: 0.0175 }, bill: { path: [[0.336, 0.092, 0], [0.372, 0.092, 0], [0.408, 0.088, 0], [0.44, 0.08, 0]], r: [0.019, 0.0125, 0.0078, 0.002], tall: 0.95, jaw: 0.6 }, hip: [-0.015, -0.06, 0.045], leg: { ankle: [-0.05, -0.17, 0.05], foot: [0.0, -0.272, 0.052], toe: 0.08, r: 0.0078 }, wing: 0.96, span: 1.02, tail: { len: 0.3, w: 0.024, n: 12, y: 0.004 }, neck: [0.15, 0.03, 0],
  },
  quail: {
    spine: [[-0.44, -0.045, 0.012, 0.014, 0.016], [-0.405, -0.035, 0.07, 0.066, 0.075], [-0.3, -0.012, 0.14, 0.146, 0.155], [-0.14, 0.005, 0.172, 0.182, 0.194], [0.0, 0.005, 0.18, 0.19, 0.2], [0.12, 0.02, 0.158, 0.172, 0.176], [0.2, 0.065, 0.118, 0.128, 0.124], [0.258, 0.125, 0.084, 0.09, 0.084], [0.31, 0.168, 0.07, 0.073, 0.07], [0.36, 0.176, 0.062, 0.062, 0.062], [0.4, 0.168, 0.043, 0.043, 0.043], [0.425, 0.16, 0.022, 0.022, 0.022]],
    eye: { x: 0.358, y: 0.19, r: 0.0165 }, bill: { path: [[0.402, 0.165, 0], [0.43, 0.166, 0], [0.455, 0.161, 0], [0.474, 0.15, 0]], r: [0.023, 0.018, 0.0115, 0.0025], tall: 1.05, jaw: 0.6 }, hip: [-0.04, -0.1, 0.075], leg: { ankle: [-0.07, -0.215, 0.075], foot: [0.0, -0.33, 0.08], toe: 0.1, r: 0.0098 }, wing: 1.22, span: 0.86, tail: { len: 0.1, w: 0.03, n: 8, y: -0.03 }, neck: [0.2, 0.05, 0],
  },
};
/** Height of the hip above the feet. */
export const hipHeight = (b: BirdId) => PLAN[b].hip[1] - PLAN[b].leg.foot[1];

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const cat = (a: number, b: number, c: number, d: number, f: number) => b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));

export function birdGeometry(id: BirdId, k: number): THREE.BufferGeometry {
  const P = PLAN[id], S = P.spine, pos: number[] = [], alt: number[] = [], fe: number[] = [], rig: number[] = [], idx: number[] = [], fur: { i: number; n: V3 }[] = [];
  const vert = (p: V3, a: V3, f: [number, number, number, number], part: Part, side: number, w: number, aux: number) => { pos.push(...p); alt.push(...a); fe.push(...f); rig.push(part, side, w, aux); return pos.length / 3 - 1; };
  const at = (t: number): Station => { const u = clamp(t) * (S.length - 1), i = Math.min(S.length - 2, Math.floor(u)), f = u - i, a = S[Math.max(0, i - 1)], b = S[i], c = S[i + 1], d = S[Math.min(S.length - 1, i + 2)]; return [0, 1, 2, 3, 4].map((j) => cat(a[j], b[j], c[j], d[j], f)) as Station; };
  const headW = (x: number) => smooth(P.neck[0] - 0.02, P.neck[0] + 0.075, x);
  /** Skin at a station and an angle round it: 0 is the right side, a quarter turn is the back. */
  const skin = (t: number, a: number): { p: V3; n: V3 } => { const s = at(t), e = 0.004, s0 = at(t - e), s1 = at(t + e), d = unit([s1[0] - s0[0], s1[1] - s0[1], 0]), u: V3 = [-d[1], d[0], 0], c = Math.cos(a), q = Math.sin(a), h = q > 0 ? s[2] : s[3], z = Math.sign(c) * Math.pow(Math.abs(c), 0.94) * s[4], p: V3 = [s[0] + u[0] * q * h, s[1] + u[1] * q * h, z], slope = (s1[4] - s0[4]) / (Math.hypot(s1[0] - s0[0], s1[1] - s0[1]) || 1); return { p, n: unit([u[0] * q - d[0] * slope, u[1] * q - d[1] * slope, c]) }; };
  /** Half width of the body at a side view position, for laying wings and eyelids against it. */
  const GT = 90, GA = 36, table = Array.from({ length: (GT + 1) * (GA + 1) }, (_, q) => skin(Math.floor(q / (GA + 1)) / GT, ((q % (GA + 1)) / GA - 0.5) * 3.10).p);
  const sideZ = (x: number, y: number) => { let bt = 0, ba = 0, bd = 1e9; for (let i = 0; i <= GT; i += 3) for (let j = 0; j <= GA; j += 3) { const p = table[i * (GA + 1) + j], d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < bd) { bd = d; bt = i; ba = j; } } let T0 = bt / GT, A0 = (ba / GA - 0.5) * 3.1, ht = 1.5 / GT, ha = 0.13; for (let q = 0; q < 14; q++) { let mt = T0, ma = A0; for (const [dt, da] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const t = clamp(T0 + dt * ht), a = clamp(A0 + da * ha, -1.56, 1.56), p = skin(t, a).p, d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < bd) { bd = d; mt = t; ma = a; } } if (mt === T0 && ma === A0) { ht *= 0.5; ha *= 0.5; } T0 = mt; A0 = ma; } return skin(T0, A0).p[2] * smooth(0.06, 0.0, Math.sqrt(bd)); };

  // ---- skin
  const n = Math.round(70 * Math.sqrt(k)), m = Math.max(10, Math.round(44 * Math.sqrt(k))), b0 = pos.length / 3; let run = 0, px = 0, py = 0;
  for (let i = 0; i <= n; i++) { const t = i / n, s = at(t); if (i) run += Math.hypot(s[0] - px, s[1] - py); px = s[0]; py = s[1]; for (let j = 0; j <= m; j++) { const a = (j / m) * 6.28318, q = skin(t, a); vert(q.p, q.p, [run, (a / 6.28318) * 0.8, 0, Skin.Plume], Part.Body, 0, headW(s[0]), 0); fur.push({ i: pos.length / 3 - 1, n: q.n }); } }
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = b0 + i * (m + 1) + j, d = a + 1, e = a + m + 1, f = e + 1; idx.push(a, d, e, e, d, f); }
  // a soft outline: the loose tips of the small feathers
  if (k > 0.8) for (let i = 0; i < 2600; i++) { const t = 0.04 + 0.86 * Math.sqrt(hash(i, 1)), a = hash(i, 2) * 6.28318, q = skin(t, a), s = at(t), d = unit([at(t + 0.01)[0] - s[0], at(t + 0.01)[1] - s[1], 0]), l = (0.012 + 0.016 * hash(i, 3)) * (1 - 0.55 * headW(s[0])), o: V3 = unit([-d[0] + q.n[0] * 0.34, -d[1] + q.n[1] * 0.34 - 0.12, q.n[2] * 0.34]), w = cross(o, q.n), g = 0.0016, W = headW(s[0]); const tip: V3 = [q.p[0] + o[0] * l, q.p[1] + o[1] * l, q.p[2] + o[2] * l]; const f: [number, number, number, number] = [t * 0.75, a / 7.85, 1, Skin.Plume]; const v = vert([q.p[0] + w[0] * g, q.p[1] + w[1] * g, q.p[2] + w[2] * g], q.p, f, Part.Body, 0, W, 0); vert([q.p[0] - w[0] * g, q.p[1] - w[1] * g, q.p[2] - w[2] * g], q.p, f, Part.Body, 0, W, 0); vert(tip, tip, f, Part.Body, 0, W, 0); idx.push(v, v + 1, v + 2); for (let z = 0; z < 3; z++) fur.push({ i: v + z, n: q.n }); }

  // ---- feathers
  const nu = k > 0.8 ? 7 : k > 0.3 ? 4 : 2;
  const vane = (u: number) => Math.pow(Math.min(1, u * 7 + 0.15), 0.6) * Math.sqrt(Math.max(0, 1 - Math.pow(u, 7))) * (0.82 + 0.18 * Math.sin(u * 2.4));
  const feather = (fold: (u: number, v: number) => V3, open: (u: number, v: number) => V3, num: number, kind: Skin, part: Part, side: number, w: (u: number) => number) => { const b = pos.length / 3; for (let i = 0; i <= nu; i++) for (let j = 0; j < 3; j++) { const u = i / nu, v = (j - 1) * vane(u); vert(fold(u, v), open(u, v), [u, j - 1, num, kind], part, side, w(u), 0); } for (let i = 0; i < nu; i++) for (let j = 0; j < 2; j++) { const a = b + i * 3 + j; if (side >= 0) idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); else idx.push(a, a + 1, a + 3, a + 1, a + 4, a + 3); } };
  const W = P.wing, wx = id === 'quail' ? -0.02 : 0, wy = id === 'quail' ? 0.01 : 0;
  for (const z of [1, -1]) {
    /** A feather of the closed wing, drawn from the side and pressed against the body. */
    const closed = (x0: number, y0: number, x1: number, y1: number, w: number, lay: number) => (u: number, v: number): V3 => { const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy), x = (lerp(x0, x1, u) - (dy / l) * v * w) * W + wx, y = (lerp(y0, y1, u) + 0.012 * Math.sin(u * 3.1) + (dx / l) * -v * w) * W + wy, back = smooth(-0.12, -0.3, x / W); return [x, y, z * (Math.max(sideZ(Math.max(x, S[1][0]), y), 0.02) * lerp(1, 0.6, back) + 0.003 + lay * (id === 'quail' ? 0.0015 : 0.0026) - (id === 'quail' ? 0.045 : 0.03) * smooth(0.02, -0.04, y / W) * smooth(-0.14, 0.02, x / W) - 0.034 * smooth(0.055, 0.14, x / W) * W + 0.004 * (1 - v * v) * (1 - u * 0.5))]; };
    const open = (r: V3, a: number, len: number, w: number, lift: number) => (u: number, v: number): V3 => { const d: V3 = [-Math.cos(a), 0, Math.sin(a)], q: V3 = [-d[2], 0, d[0]]; const sp = P.span; return [r[0] + (d[0] * len * u + q[0] * v * w) * sp, r[1] + lift + 0.012 * (1 - v * v) - 0.035 * u * u * len * 4 * 0.4, z * (r[2] + (d[2] * len * u - Math.abs(q[2]) * v * w * -1) * sp)]; };
    const arm = (f: number): V3 => { const q = f < 0.42 ? f / 0.42 : (f - 0.42) / 0.58, A: V3[] = [[0.08, 0.055, 0.09], [0.075, 0.062, 0.25], [0.13, 0.066, 0.4], [0.075, 0.06, 0.54]], a = f < 0.42 ? (q < 0.5 ? 0 : 1) : 2, u = a === 2 ? q : (q * 2) % 1.0001; return [lerp(A[a][0], A[a + 1][0], u), lerp(A[a][1], A[a + 1][1], u), lerp(A[a][2], A[a + 1][2], u) * P.span]; };
    const reach = (r: V3, a: number, len: number) => (u: number) => clamp((r[2] + Math.sin(a) * len * u) / 0.82);
    for (let i = 0; i < 9; i++) { const f = i / 8, r = arm(0.45 + 0.55 * f), a = lerp(0.2, 1.32, f ** 1.15), len = 0.225 + 0.065 * Math.sin(0.5 + f * 2.2); feather(closed(0.0, 0.004 - f * 0.012, -0.2 - 0.125 * f, 0.03 - f * 0.016, 0.0165, 0.5 + f * 1.2), open(r, a, len, 0.026, -0.001 * i), i, Skin.Flight, Part.Wing, z, reach(r, a, len)); }
    for (let i = 0; i < 8; i++) { const f = i / 7, r = arm(0.12 + 0.32 * f), a = lerp(-0.02, 0.17, f), len = 0.215 - 0.02 * f; feather(closed(0.04, 0.078 - f * 0.066, -0.2 + 0.03 * f, 0.062 - f * 0.034, 0.019, 3.4 - f * 1.6), open(r, a, len, 0.03, 0.002), 10 + i, Skin.Flight, Part.Wing, z, reach(r, a, len)); }
    const rows: [number, number, number, number, number, number, number][] = [[10, 0.07, -0.055, 0.1, 0.0165, 4, 0.005], [10, 0.095, 0.005, 0.065, 0.0165, 5, 0.009], [10, 0.118, 0.048, 0.05, 0.0165, 5.8, 0.012], [9, 0.136, 0.082, 0.04, 0.0165, 6.4, 0.014]];
    rows.forEach(([c, x0, x1, len, w, lay, lift], q) => { if (k < 0.3 && q % 2) return; for (let i = 0; i < c; i++) { const f = i / (c - 1), r = arm(0.05 + 0.93 * f), a = lerp(-0.05, 1.0, f ** 1.7), y = lerp(0.094 - q * 0.003, -0.034 + q * 0.002, f), bow = 0.02 * Math.sin(f * 3.14), R: V3 = [r[0] + 0.012 + q * 0.006, r[1], r[2]]; feather(closed(x0 + bow, y, x1 + bow - 0.01 * (1 - f), y * 0.86 + 0.004, w, lay - f * 0.6), open(R, a, len, 0.031, lift), 20 + q * 12 + i, Skin.Covert, Part.Wing, z, reach(R, a, len)); } });
  }
  const T = P.tail; for (let i = 0; i < T.n; i++) { const s = (i - (T.n - 1) / 2) / ((T.n - 1) / 2), top = 1 - Math.abs(s), root: V3 = [S[1][0] + 0.015, T.y + 0.004 + top * 0.007, s * 0.014]; const fan = (a: number, d: number) => (u: number, v: number): V3 => { const g = s * a, l = T.len * (1 - 0.05 * Math.abs(s)) * u; return [root[0] - Math.cos(g) * l - Math.sin(g) * v * T.w * 0.4, root[1] + (d ? 0.004 * (1 - v * v) : 0) - 0.012 * Math.abs(s) * u - u * 0.012, root[2] + Math.sin(g) * l + v * T.w * (0.55 + 0.25 * d)]; }; feather(fan(0.07, 0), fan(0.52, 1), i, Skin.Tail, Part.Tail, 1, (u) => u); }

  // ---- bill, eyes, legs
  const tube = (path: V3[], r: number[], sides: number, sub1: number, kind: Skin, part: Part, side: number, w: (t: number) => number, aux: (t: number) => number, tall = 1, half = 0) => {
    const c: V3[] = [], rr: number[] = [], N = (path.length - 1) * sub1; for (let i = 0; i <= N; i++) { const u = i / sub1, a = Math.min(path.length - 2, Math.floor(u)), f = u - a, g = (j: number, e: 0 | 1 | 2) => path[clamp(j, 0, path.length - 1)][e], q = (j: number) => r[clamp(j, 0, r.length - 1)]; c.push([0, 1, 2].map((e) => cat(g(a - 1, e as 0), g(a, e as 0), g(a + 1, e as 0), g(a + 2, e as 0), f)) as V3); rr.push(Math.max(0.001, cat(q(a - 1), q(a), q(a + 1), q(a + 2), f))); }
    const b = pos.length / 3; for (let i = 0; i <= N; i++) { const d = unit(sub(c[Math.min(N, i + 1)], c[Math.max(0, i - 1)])), ref: V3 = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], s = unit(cross(d, ref)), u = cross(s, d); for (let j = 0; j <= sides; j++) { let A = (j / sides) * 6.28318, y = Math.sin(A), x = Math.cos(A); if (half) { A = (j / sides) * 3.14159 * 1.0; y = Math.sin(A) * half; x = Math.cos(A); } const p = [0, 1, 2].map((e) => c[i][e] + s[e] * x * rr[i] + u[e] * y * rr[i] * tall) as V3; vert(p, p, [i / N, j / sides, 0, kind], part, side, w(i / N), aux(i / N)); } }
    for (let i = 0; i < N; i++) for (let j = 0; j < sides; j++) { const a = b + i * (sides + 1) + j, e = a + sides + 1; idx.push(a, e, a + 1, a + 1, e, e + 1); } return b;
  };
  const one = () => 1, nil = () => 0, bs = k > 0.8 ? 14 : 7, B = P.bill;
  tube(B.path, B.r, bs, k > 0.8 ? 5 : 2, Skin.Bill, Part.Head, 0, one, nil, B.tall, 1); const low = B.path.slice(0, -1).map((p, i) => [p[0], p[1] - 0.002, 0] as V3).concat([[B.path[3][0] - 0.013, B.path[3][1] - 0.002, 0]]); tube(low, B.r.map((q) => q * 0.86), bs, k > 0.8 ? 5 : 2, Skin.Bill, Part.Jaw, 0, one, one, B.jaw * 1.1, -1);
  { const b = pos.length / 3; for (const [i, p] of low.entries()) for (const z of [1, -1]) vert([p[0] - 0.004, p[1] + 0.0015, z * B.r[i] * 0.72], p, [i / 3, 0, 0, Skin.Mouth], Part.Jaw, 0, 1, 1); for (let i = 0; i < 3; i++) idx.push(b + i * 2, b + i * 2 + 2, b + i * 2 + 1, b + i * 2 + 1, b + i * 2 + 2, b + i * 2 + 3); }
  const E = P.eye, es = k > 0.8 ? 14 : 6; for (const z of [1, -1]) { const ez = sideZ(E.x, E.y) - E.r * 0.42, b = pos.length / 3; for (let i = 0; i <= es; i++) for (let j = 0; j <= es; j++) { const a = (i / es) * 3.14159, c = (j / es) * 6.28318, p: V3 = [E.x + Math.sin(a) * Math.cos(c) * E.r, E.y + Math.sin(a) * Math.sin(c) * E.r, z * (ez + Math.cos(a) * E.r)]; vert(p, p, [i / es, j / es, 0, Skin.Eye], Part.Head, z, 1, 0); } for (let i = 0; i < es; i++) for (let j = 0; j < es; j++) { const a = b + i * (es + 1) + j, e = a + es + 1; idx.push(a, e, a + 1, a + 1, e, e + 1); }
    // the bare or feathered rim of the eyelid
    const rb = pos.length / 3, rn = k > 0.8 ? 26 : 10; for (let i = 0; i <= rn; i++) for (let j = 0; j < 4; j++) { const a = (i / rn) * 6.28318, ro = E.r * [0.86, 1.02, id === 'whiteeye' ? 1.5 : 1.22, id === 'whiteeye' ? 1.72 : 1.34][j], x = E.x + Math.cos(a) * ro, y = E.y + Math.sin(a) * ro, zz = sideZ(x, y) + [0.0075, 0.0055, 0.0035, -0.004][j]; const p: V3 = [x, y, z * zz]; vert(p, p, [i / rn, j / 3, 0, Skin.Ring], Part.Head, z, 1, 0); } for (let i = 0; i < rn; i++) for (let j = 0; j < 3; j++) { const a = rb + i * 4 + j; idx.push(a, a + 1, a + 4, a + 4, a + 1, a + 5); } }
  const G = P.leg; for (const z of [1, -1]) {
    const f = (p: V3): V3 => [p[0], p[1], p[2] * z], hip = f(P.hip), an = f(G.ankle), ft = f(G.foot), knee: V3 = [hip[0] + 0.035, hip[1] - 0.045, hip[2] * 1.05], H = hip[1] - ft[1]; const wy1 = (y: number) => (hip[1] - y) / H;
    tube([hip, knee, [lerp(knee[0], an[0], 0.6), lerp(knee[1], an[1], 0.6), an[2]], [an[0], an[1] - 0.004, an[2]]], [0.045, 0.044, 0.024, G.r * 1.25], k > 0.8 ? 12 : 6, k > 0.8 ? 4 : 1, Skin.Plume, Part.Leg, z, (t) => lerp(0, wy1(an[1]), t), nil);
    tube([an, [lerp(an[0], ft[0], 0.5) - 0.002, (an[1] + ft[1]) / 2, ft[2]], ft], [G.r * 1.25, G.r * 0.9, G.r * 1.15], k > 0.8 ? 8 : 4, k > 0.8 ? 4 : 1, Skin.Leg, Part.Leg, z, (t) => lerp(wy1(an[1]), 1, t), nil);
    for (const [a, l] of [[-0.42, 0.88], [0, 1], [0.42, 0.88], [3.14, 0.72]]) { const c = Math.cos(a), s = Math.sin(a) * z, L = G.toe * l, q = (u: number, y: number): V3 => [ft[0] + c * L * u, ft[1] + y, ft[2] + s * L * u]; tube([ft, q(0.28, 0.006), q(0.55, 0.003), q(0.8, 0.004), q(0.93, 0.004), q(1.12, -0.004)], [G.r, G.r * 0.92, G.r * 0.85, G.r * 0.72, G.r * 0.5, 0.0012], k > 0.8 ? 7 : 3, k > 0.8 ? 2 : 1, Skin.Leg, Part.Leg, z, one, (t) => t * L * 1.1 * (Math.abs(a) > 2 ? -1 : 1)); }
  }
  // a wisp of nest material, shown only when the bill holds one
  if (k > 0.3) for (let i = 0; i < 4; i++) { const p = B.path[3], y = p[1] - 0.004 * i, s = i % 2 ? 1 : -1; tube([[p[0] - 0.035, y, -s * (0.16 + 0.05 * i)], [p[0] - 0.02, y - 0.004, 0], [p[0] - 0.05, y - 0.03 * i * 0.6, s * (0.2 - 0.03 * i)]], [0.002, 0.0034, 0.0012], 4, 3, Skin.Straw, Part.Straw, 0, one, nil); }

  // ---- normals for both poses
  const make = (p: number[]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(idx); g.computeVertexNormals(); return g.getAttribute('normal') as THREE.BufferAttribute; }; const N0 = make(pos), N1 = make(alt); for (const f of fur) { N0.setXYZ(f.i, ...f.n); N1.setXYZ(f.i, ...f.n); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', N0); g.setAttribute('aAlt', new THREE.Float32BufferAttribute(alt, 3)); g.setAttribute('aAltN', N1); g.setAttribute('aFe', new THREE.Float32BufferAttribute(fe, 4)); g.setAttribute('aRig', new THREE.Float32BufferAttribute(rig, 4)); g.setIndex(idx); return g;
}
