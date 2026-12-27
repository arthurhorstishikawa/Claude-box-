/** Glass containers. Lengths are centimetres; y = 0 is the inside of the floor. */
import { clamp } from './rng';

export type ContainerId = 'jar' | 'globe' | 'tank' | 'cloche' | 'demijohn' | 'aviary';
export type LidKind = 'cork' | 'glass' | 'none' | 'dome' | 'mesh';

export interface ContainerDef {
  id: ContainerId; name: string; blurb: string;
  shape: 'round' | 'box';
  height: number;
  /** Inner profile from floor to mouth, [radius, y], for round containers. */
  profile: [number, number][];
  /** Interior width and depth, for boxes. */
  w: number; d: number;
  lid: LidKind;
  glass: number; // wall thickness
  soil: number;  // default ground depth
  /** How much coarser the ground grid is, how much bigger its plants grow, and how many more animals it holds. */
  grain?: number; flora?: number; room?: number; birds?: boolean;
}

const arc = (cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n: number): [number, number][] =>
  Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
const P = Math.PI;

export const CONTAINERS: Record<ContainerId, ContainerDef> = {
  jar: {
    id: 'jar', name: 'Corked jar', blurb: 'A tall storage jar. Sealed, it runs its own water cycle.', shape: 'round', height: 20.5, w: 0, d: 0, lid: 'cork', glass: 0.32, soil: 4.4,
    profile: [...arc(6.6, 1, 1, 1, -P / 2, 0, 6), [7.72, 4], [7.75, 9], [7.7, 13], ...arc(5.2, 13.6, 2.46, 3.2, 0.06, P / 2 - 0.25, 10), [5.2, 17.4], [5.05, 18.2], [5.08, 20.5]],
  },
  globe: {
    id: 'globe', name: 'Open globe', blurb: 'A round bowl, open to the room. It dries out and needs watering.', shape: 'round', height: 16.4, w: 0, d: 0, lid: 'none', glass: 0.3, soil: 4.8,
    profile: [[4.6, 0], ...arc(0, 8.2, 9.4, 8.4, -1.02, 1.02, 26), [4.95, 15.9], [5.15, 16.4]],
  },
  tank: {
    id: 'tank', name: 'Glass tank', blurb: 'A wide tank with a lid. The most room for several species.', shape: 'box', height: 17, w: 27, d: 16, lid: 'glass', glass: 0.4, soil: 4.2,
    profile: [],
  },
  cloche: {
    id: 'cloche', name: 'Bell cloche', blurb: 'A glass bell on a turned wooden base. Warm and humid.', shape: 'round', height: 21, w: 0, d: 0, lid: 'dome', glass: 0.26, soil: 3.6,
    profile: [[8.6, 0], [8.6, 5], [8.55, 10], ...arc(0, 12, 8.5, 9, 0.02, P / 2, 20)],
  },
  demijohn: {
    id: 'demijohn', name: 'Demijohn', blurb: 'A big narrow-necked bottle. Planted once, then left alone.', shape: 'round', height: 27, w: 0, d: 0, lid: 'cork', glass: 0.36, soil: 5.2,
    profile: [...arc(8.6, 1.6, 1.6, 1.6, -P / 2, 0, 7), [10.4, 6], [10.4, 11], ...arc(2.6, 12, 7.8, 9.6, 0.03, P / 2 - 0.16, 18), [2.35, 23], [2.3, 27]],
  },
  aviary: {
    id: 'aviary', name: 'Planted aviary', blurb: 'A metre of glass and oak with a mesh roof, big enough for birds.', shape: 'box', height: 78, w: 108, d: 60, lid: 'mesh', glass: 0.8, soil: 6,
    profile: [], grain: 3.6, flora: 3, room: 1.8, birds: true,
  },
};

/** Inner radius of a round container at height y. */
export function radiusAt(c: ContainerDef, y: number): number {
  const p = c.profile;
  if (y <= p[0][1]) return p[0][0];
  for (let i = 1; i < p.length; i++) if (y <= p[i][1]) {
    const a = p[i - 1], b = p[i], t = (y - a[1]) / Math.max(1e-6, b[1] - a[1]);
    return a[0] + (b[0] - a[0]) * t;
  }
  return p[p.length - 1][0];
}
export const halfX = (c: ContainerDef) => (c.shape === 'box' ? c.w / 2 : Math.max(...c.profile.map((q) => q[0])));
export const halfZ = (c: ContainerDef) => (c.shape === 'box' ? c.d / 2 : halfX(c));

/** Signed distance to the wall at height y (positive inside). */
export function wallDistance(c: ContainerDef, x: number, z: number, y: number): number {
  if (c.shape === 'box') return Math.min(c.w / 2 - Math.abs(x), c.d / 2 - Math.abs(z));
  return radiusAt(c, y) - Math.hypot(x, z);
}
/** Pushes a point inside by at least `m`. */
export function confine(c: ContainerDef, p: { x: number; z: number }, y: number, m: number): boolean {
  if (c.shape === 'box') {
    const ax = c.w / 2 - m, az = c.d / 2 - m, ox = p.x, oz = p.z;
    p.x = clamp(p.x, -ax, ax); p.z = clamp(p.z, -az, az);
    return ox !== p.x || oz !== p.z;
  }
  const r = Math.hypot(p.x, p.z), R = Math.max(0.1, radiusAt(c, y) - m);
  if (r <= R) return false;
  p.x *= R / r; p.z *= R / r; return true;
}
export function volume(c: ContainerDef, from = 0): number {
  if (c.shape === 'box') return c.w * c.d * (c.height - from);
  let v = 0; const n = 60, dy = (c.height - from) / n;
  for (let i = 0; i < n; i++) { const r = radiusAt(c, from + (i + 0.5) * dy); v += P * r * r * dy; }
  return v;
}
/** Length of the wall's perimeter at ground level; walls are addressed by u in [0,1) around it. */
export const perimeter = (c: ContainerDef) => (c.shape === 'box' ? 2 * (c.w + c.d) : 2 * P * halfX(c));

export interface WallFrame { x: number; y: number; z: number; nx: number; ny: number; nz: number; tx: number; tz: number }
/** Point on the inner wall, its inward normal n, and the horizontal tangent t (direction of +u). */
export function wallFrame(c: ContainerDef, u: number, y: number, o: WallFrame): WallFrame {
  u -= Math.floor(u); o.y = y;
  if (c.shape === 'box') {
    const s = u * 2 * (c.w + c.d), X = c.w / 2, Z = c.d / 2;
    o.ny = 0;
    if (s < c.w) { o.x = X - s; o.z = Z; o.nx = 0; o.nz = -1; o.tx = -1; o.tz = 0; }
    else if (s < c.w + c.d) { o.x = -X; o.z = Z - (s - c.w); o.nx = 1; o.nz = 0; o.tx = 0; o.tz = -1; }
    else if (s < 2 * c.w + c.d) { o.x = -X + (s - c.w - c.d); o.z = -Z; o.nx = 0; o.nz = 1; o.tx = 1; o.tz = 0; }
    else { o.x = X; o.z = -Z + (s - 2 * c.w - c.d); o.nx = -1; o.nz = 0; o.tx = 0; o.tz = 1; }
    return o;
  }
  const a = u * 2 * P, r = radiusAt(c, y), dr = (radiusAt(c, y + 0.15) - radiusAt(c, y - 0.15)) / 0.3;
  const ca = Math.cos(a), sa = Math.sin(a), l = 1 / Math.hypot(1, dr);
  o.x = ca * r; o.z = sa * r; o.nx = -ca * l; o.nz = -sa * l; o.ny = dr * l; o.tx = -sa; o.tz = ca;
  return o;
}
/** u of the wall point nearest to (x, z). */
export function wallU(c: ContainerDef, x: number, z: number): number {
  if (c.shape === 'round') { const a = Math.atan2(z, x) / (2 * P); return a < 0 ? a + 1 : a; }
  const X = c.w / 2, Z = c.d / 2, dx = X - Math.abs(x), dz = Z - Math.abs(z), t = 2 * (c.w + c.d);
  if (dz < dx) return (z > 0 ? X - x : c.w + c.d + (x + X)) / t;
  return ((x < 0 ? c.w + (Z - z) : 2 * c.w + c.d + (z + Z)) / t) % 1;
}

/** Overall size compared with the tank, for anything that has to grow with the container. */
export const scaleOfCon = (c: ContainerDef) => Math.max(1, halfX(c) / 13.5);
