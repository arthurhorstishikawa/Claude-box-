/** Plants. Every leaf is a real object with an age, area, damage and carbon cost; the renderer draws exactly these leaves. */
import { Env } from './env';
import { ContainerDef, confine } from './container';
import { Terrain } from './terrain';
import { Rng, clamp, hash, lerp, smooth } from './rng';

export type PlantId = 'fern' | 'fittonia' | 'oxalis' | 'grass' | 'peperomia' | 'creeper';
export interface PlantDef {
  id: PlantId; name: string; latin: string; blurb: string; form: 'rosette' | 'stem' | 'runner';
  leafLen: number; leafWid: number; /** area of a full leaf, cm² */ area: number;
  lma: number;      // mg C per cm² of leaf
  pmax: number;     // mg C per cm² per day in full light
  shade: number;    // half-saturation light: low = shade plant
  wet: [number, number, number, number]; // soil moisture: dead dry, fine from, fine to, drowned
  temp: [number, number, number, number];
  leafLife: number; maxLeaves: number; plastochron: number; // days between leaves at best
  nc: number;       // N : C in tissue
  crown: number;    // crown radius when grown
  taste: number;    // how much grazers like it
  spread: number;   // chance per day of offspring when mature
}
const D = (d: PlantDef) => d;
export const PLANTS: Record<PlantId, PlantDef> = {
  fern: D({ id: 'fern', name: 'Maidenhair spleenwort', latin: 'Asplenium trichomanes', blurb: 'A small fern for shade and constant damp', form: 'rosette', leafLen: 6.2, leafWid: 1.25, area: 3.4, lma: 2.1, pmax: 0.34, shade: 0.12, wet: [0.16, 0.38, 0.9, 1.01], temp: [3, 12, 26, 34], leafLife: 38, maxLeaves: 26, plastochron: 1.1, nc: 0.045, crown: 4.2, taste: 0.35, spread: 0.018 }),
  fittonia: D({ id: 'fittonia', name: 'Nerve plant', latin: 'Fittonia albivenis', blurb: 'White-veined leaves; collapses when thirsty', form: 'stem', leafLen: 2.5, leafWid: 1.7, area: 2.9, lma: 1.7, pmax: 0.36, shade: 0.14, wet: [0.24, 0.45, 0.92, 1.02], temp: [9, 17, 28, 35], leafLife: 30, maxLeaves: 34, plastochron: 0.8, nc: 0.05, crown: 3, taste: 0.8, spread: 0.02 }),
  oxalis: D({ id: 'oxalis', name: 'Wood sorrel', latin: 'Oxalis acetosella', blurb: 'Folds its leaves at night. Snails love it', form: 'rosette', leafLen: 3.4, leafWid: 1.5, area: 2.2, lma: 1.2, pmax: 0.4, shade: 0.13, wet: [0.2, 0.4, 0.88, 1], temp: [1, 10, 24, 32], leafLife: 17, maxLeaves: 26, plastochron: 0.5, nc: 0.06, crown: 2.6, taste: 1, spread: 0.055 }),
  grass: D({ id: 'grass', name: 'Dwarf sedge', latin: 'Carex digitata', blurb: 'Tough blades that need more light', form: 'rosette', leafLen: 8.4, leafWid: 0.28, area: 1.7, lma: 2.4, pmax: 0.52, shade: 0.34, wet: [0.1, 0.26, 0.9, 1.05], temp: [0, 10, 29, 38], leafLife: 28, maxLeaves: 60, plastochron: 0.35, nc: 0.035, crown: 3.6, taste: 0.25, spread: 0.04 }),
  peperomia: D({ id: 'peperomia', name: 'Peperomia', latin: 'Peperomia obtusifolia', blurb: 'Thick, glossy, stores water', form: 'stem', leafLen: 2.1, leafWid: 1.75, area: 2.8, lma: 3, pmax: 0.38, shade: 0.2, wet: [0.06, 0.2, 0.75, 0.96], temp: [9, 16, 30, 37], leafLife: 55, maxLeaves: 26, plastochron: 1.6, nc: 0.035, crown: 2.8, taste: 0.4, spread: 0.008 }),
  creeper: D({ id: 'creeper', name: "Baby's tears", latin: 'Soleirolia soleirolii', blurb: 'Creeps over damp soil and stone', form: 'runner', leafLen: 1.1, leafWid: 1.1, area: 0.62, lma: 1.1, pmax: 0.38, shade: 0.12, wet: [0.24, 0.44, 0.96, 1.05], temp: [2, 11, 25, 32], leafLife: 16, maxLeaves: 120, plastochron: 0.09, nc: 0.05, crown: 4.5, taste: 0.75, spread: 0.02 }),
};

export interface Leaf { i: number; born: number; /** 0..1 unfurled */ g: number; /** 0..1 withered */ sen: number; /** 0..1 grazed away */ eat: number }
export interface Plant {
  id: number; sp: PlantId; x: number; z: number; seed: number; age: number; size: number; // size: vigour the plant was built for
  leaves: Leaf[]; made: number; /** mg C */ stem: number; root: number; res: number; /** spare N */ rn: number;
  health: number; /** 1 = firm, 0 = wilted */ turgor: number; dead: boolean; why: string;
}
export const leafArea = (d: PlantDef, p: Plant, l: Leaf) => d.area * p.size * p.size * l.g * l.g;
export const leafC = (d: PlantDef, p: Plant, l: Leaf) => leafArea(d, p, l) * d.lma * (1 - l.eat);

export function newPlant(id: number, sp: PlantId, x: number, z: number, r: Rng, grown = 0.5, big = 1): Plant {
  const d = PLANTS[sp], size = r.range(0.82, 1.12) * big;
  const p: Plant = { id, sp, x, z, seed: r.int(1e9), age: grown * 20, size, leaves: [], made: 0, stem: 0, root: 0, res: 0, rn: 0, health: 1, turgor: 1, dead: false, why: '' };
  const n = Math.max(2, Math.round(d.maxLeaves * grown * r.range(0.5, 0.72)));
  for (let i = 0; i < n; i++) p.leaves.push({ i: p.made++, born: p.age - (n - i) * d.plastochron * 0.9, g: clamp((n - i) / 4 + 0.25, 0, 1), sen: 0, eat: 0 });
  let c = 0; for (const l of p.leaves) c += leafC(d, p, l);
  p.stem = c * 0.25; p.root = c * 0.4; p.res = c * 0.25; p.rn = c * 0.004; return p;
}

/** Pose of one leaf in world space: the petiole runs a -> m -> b, and the blade starts at b along `d` with upper side `n`. */
export interface LeafPose { ax: number; ay: number; az: number; mx: number; my: number; mz: number; bx: number; by: number; bz: number; dx: number; dy: number; dz: number; nx: number; ny: number; nz: number; len: number; wid: number; curl: number }
const POSE: LeafPose = { ax: 0, ay: 0, az: 0, mx: 0, my: 0, mz: 0, bx: 0, by: 0, bz: 0, dx: 0, dy: 0, dz: 0, nx: 0, ny: 0, nz: 0, len: 0, wid: 0, curl: 0 };

/** Position along stem k of a stemmed plant at node j. */
export function stemNode(p: Plant, k: number, j: number, o: { x: number; y: number; z: number }, y0: number, t: Terrain) {
  const d = PLANTS[p.sp], az = hash(p.seed, k) * 6.283 + k * 2.4, lean = (k === 0 ? 0.12 : 0.55 + hash(p.seed, k + 40) * 0.35), step = d.leafLen * 0.34 * p.size;
  const s = (j + 0.6) * step, bend = lean * (1 - Math.exp(-s * 0.35)) + (1 - p.turgor) * 0.55, h = Math.sin(bend) * s, w = 0.18 * Math.sin(j * 1.7 + k);
  o.x = p.x + Math.cos(az + w * 0.4) * h + (k ? Math.cos(az) * 0.25 : 0); o.z = p.z + Math.sin(az + w * 0.4) * h + (k ? Math.sin(az) * 0.25 : 0);
  o.y = Math.max(y0 + Math.cos(bend) * s, t.top(o.x, o.z) + 0.15); return o;
}
export const stemsOf = (p: Plant) => 2 + Math.floor(hash(p.seed, 99) * 2) + (p.made > 16 ? 1 : 0) + (p.made > 30 ? 1 : 0);
const nd = { x: 0, y: 0, z: 0 };

export function leafPose(p: Plant, l: Leaf, t: Terrain, c: ContainerDef, clock: number, o = POSE): LeafPose {
  const d = PLANTS[p.sp], y0 = t.ground(p.x, p.z), h = (q: number) => hash(p.seed + l.i * 31, q), g = l.g, sen = l.sen, wilt = 1 - p.turgor;
  const age = clamp((p.age - l.born) / d.leafLife);
  if (d.form === 'rosette') {
    const az = l.i * 2.39996 + h(1) * 0.7, L = d.leafLen * p.size * (0.72 + 0.4 * h(2)) * (0.3 + 0.7 * clamp(p.made / 9));
    const inc = p.sp === 'grass' ? 0.12 + 0.42 * h(3) + age * 0.35 : p.sp === 'oxalis' ? 0.2 + 0.55 * h(3) : lerp(0.28, 1.0, clamp(age * 1.6)) * (0.8 + 0.4 * h(3));
    const droop = inc + wilt * 0.9 + sen * 0.75, ca = Math.cos(az), sa = Math.sin(az), r0 = 0.1 + 0.18 * h(4);
    o.ax = p.x + ca * r0; o.az = p.z + sa * r0; o.ay = y0 - 0.12;
    const pet = p.sp === 'oxalis' ? L * (0.35 + 0.65 * g) : p.sp === 'fern' ? 0.5 * p.size : 0.05;
    o.bx = o.ax + Math.sin(droop) * ca * pet; o.bz = o.az + Math.sin(droop) * sa * pet; o.by = o.ay + Math.cos(droop) * pet;
    o.mx = lerp(o.ax, o.bx, 0.35); o.mz = lerp(o.az, o.bz, 0.35); o.my = lerp(o.ay, o.by, 0.62);
    if (p.sp === 'oxalis') {
      const tip = 1.15 + 0.4 * (h(5) - 0.5), night = clamp(clock); // blades lie flat by day, fold down at night
      o.dx = Math.sin(tip) * ca; o.dz = Math.sin(tip) * sa; o.dy = Math.cos(tip); o.nx = -Math.cos(tip) * ca; o.nz = -Math.cos(tip) * sa; o.ny = Math.sin(tip);
      o.len = o.wid = d.leafWid * p.size * (0.8 + 0.3 * h(6)) * g; o.curl = Math.max(night * 0.9, wilt, sen);
    } else {
      o.dx = Math.sin(droop) * ca; o.dz = Math.sin(droop) * sa; o.dy = Math.cos(droop); o.nx = -Math.cos(droop) * ca; o.nz = -Math.cos(droop) * sa; o.ny = Math.sin(droop);
      o.len = L * (0.12 + 0.88 * g); o.wid = d.leafWid * p.size * (0.35 + 0.65 * g) * (0.85 + 0.3 * h(6)); o.curl = p.sp === 'fern' ? (1 - g) * 1.4 + sen * 0.7 : 0.55 + 0.5 * h(7) + wilt * 0.5 + sen * 0.7;
    }
  } else if (d.form === 'stem') {
    const S = stemsOf(p), k = Math.floor(l.i / 2) % S, j = Math.floor(l.i / (2 * S)), side = l.i % 2;
    stemNode(p, k, j, nd, y0, t);
    const az = j * 1.5708 + side * 3.14159 + hash(p.seed, k + 7) * 6.283 + (h(1) - 0.5) * 0.5, young = 1 - smooth(0, 0.9, g), e = lerp(1.32, 0.45, young) + (h(2) - 0.5) * 0.35 + wilt * 1.1 + sen * 0.7;
    const ca = Math.cos(az), sa = Math.sin(az), pet = (0.25 + 0.5 * h(3)) * d.leafLen * 0.42 * p.size * g;
    o.ax = nd.x; o.ay = nd.y; o.az = nd.z; o.bx = nd.x + ca * pet * Math.sin(e * 0.8); o.by = nd.y + pet * Math.cos(e * 0.8); o.bz = nd.z + sa * pet * Math.sin(e * 0.8);
    o.mx = (o.ax + o.bx) / 2; o.my = (o.ay + o.by) / 2 + pet * 0.08; o.mz = (o.az + o.bz) / 2;
    o.dx = Math.sin(e) * ca; o.dz = Math.sin(e) * sa; o.dy = Math.cos(e); o.nx = -Math.cos(e) * ca; o.nz = -Math.cos(e) * sa; o.ny = Math.sin(e);
    const s = p.size * (0.78 + 0.4 * h(4)) * (0.15 + 0.85 * g); o.len = d.leafLen * s; o.wid = d.leafWid * s; o.curl = 0.25 + wilt * 0.9 + sen * 1.1 + young * 0.5;
  } else { // runners wander over the surface and drape over whatever they meet
    const run = l.i % 7, j = Math.floor(l.i / 7), a0 = hash(p.seed, run) * 6.283 + run * 0.9, q = (0.3 + j * 0.26) * p.size;
    const a = a0 + 0.55 * Math.sin(j * 0.45 + run * 2) , x = p.x + Math.cos(a) * q + (h(1) - 0.5) * 0.7, z = p.z + Math.sin(a) * q + (h(2) - 0.5) * 0.7, w = { x, z };
    const yy = t.top(x, z); confine(c, w, yy, 0.35); const y = t.top(w.x, w.z), az = a + (h(3) - 0.5) * 2.4, e = 0.9 + 0.5 * (h(4) - 0.5) + wilt * 0.5 + sen * 0.5;
    o.ax = w.x; o.ay = y - 0.05; o.az = w.z; const up = (0.18 + 0.42 * h(5)) * g; o.bx = w.x; o.by = y + up; o.bz = w.z; o.mx = w.x + 0.05; o.my = y + up * 0.5; o.mz = w.z;
    const ca = Math.cos(az), sa = Math.sin(az); o.dx = Math.sin(e) * ca; o.dz = Math.sin(e) * sa; o.dy = Math.cos(e); o.nx = -Math.cos(e) * ca; o.nz = -Math.cos(e) * sa; o.ny = Math.sin(e);
    o.len = d.leafLen * p.size * (0.7 + 0.5 * h(6)) * (0.25 + 0.75 * g); o.wid = o.len; o.curl = wilt + sen;
  }
  // never through the glass: pull the blade back and turn it upward
  const m = 0.2 + o.wid * 0.3, q = { x: o.bx, z: o.bz }; if (confine(c, q, clamp(o.by, 0, c.height), m)) { o.bx = q.x; o.bz = q.z; o.mx = (o.ax + o.bx) / 2; o.mz = (o.az + o.bz) / 2; }
  for (let it = 0, bent = false; it < 6; it++) {
    const tx = o.bx + o.dx * o.len, tz = o.bz + o.dz * o.len, ty = clamp(o.by + o.dy * o.len, 0, c.height - 0.5); q.x = tx; q.z = tz; if (!confine(c, q, ty, m)) break;
    if (!bent) { bent = true; o.curl *= 0.5; }
    let vx = q.x - o.bx, vy = ty - o.by, vz = q.z - o.bz; vy += Math.hypot(tx - q.x, tz - q.z) * 0.8; const u = 1 / (Math.hypot(vx, vy, vz) || 1); vx *= u; vy *= u; vz *= u;
    const k = o.nx * vx + o.ny * vy + o.nz * vz; o.nx -= k * vx; o.ny -= k * vy; o.nz -= k * vz; const w = 1 / (Math.hypot(o.nx, o.ny, o.nz) || 1); o.nx *= w; o.ny *= w; o.nz *= w; o.dx = vx; o.dy = vy; o.dz = vz;
  }
  if (o.by + o.len * Math.max(0, o.dy) > c.height - 0.6) { const k = clamp((c.height - 0.6 - o.by) / (o.len + 1e-6), 0.2, 1); o.len *= k; }
  return o;
}

export interface PlantHost {
  env: Env; ter: Terrain; con: ContainerDef; rng: Rng; plants: Plant[];
  dropLeaf(p: Plant, l: Leaf, c: number, n: number): void; toSoil(x: number, z: number, c: number, n: number): void;
  addSeedling(sp: PlantId, x: number, z: number, c: number, n: number): void; log(kind: string, text: string): void;
}
const height = (p: Plant) => { const d = PLANTS[p.sp]; return d.form === 'rosette' ? d.leafLen * p.size * 0.7 * clamp(p.made / 9, 0.3, 1) : d.form === 'stem' ? (p.made / (2 * stemsOf(p))) * d.leafLen * 0.34 * p.size + 0.5 : 0.4; };
export const plantHeight = height;
export const crownOf = (p: Plant) => { const d = PLANTS[p.sp]; return Math.max(0.5, d.crown * p.size * clamp(Math.sqrt(p.leaves.length / d.maxLeaves) * 1.15, 0.25, 1)); };

/** Canopy conductance and shading, computed before the air is solved. */
export function prepare(w: PlantHost): number {
  const { env, ter } = w; env.lai.fill(0); let G = 0;
  for (const p of w.plants) {
    const d = PLANTS[p.sp]; let a = 0; for (const l of p.leaves) a += leafArea(d, p, l) * (1 - l.eat) * (1 - l.sen);
    const x = p as Plant & { _a: number; _r: number; _g: number; _cells: number[] }; x._a = a; x._r = crownOf(p); x._cells = [];
    const R = Math.max(x._r, 0.7), k = Math.ceil(R / ter.s), c0 = ter.at(p.x, p.z);
    for (let j = -k; j <= k; j++) for (let i = -k; i <= k; i++) { const c = c0 + j * ter.nx + i; if (c >= 0 && c < ter.n && ter.mask[c] && i * i + j * j <= k * k) x._cells.push(c); }
    if (!x._cells.length) x._cells.push(ter.cell(p.x, p.z));
    for (const c of x._cells) env.lai[c] += a / (x._cells.length * env.A);
    x._g = a * 260 * (0.12 + 0.88 * env.sun * env.set.light) * p.turgor; G += x._g;
  }
  return G;
}

export function stepPlants(w: PlantHost, dt: number) {
  const { env, ter, rng } = w, L0 = env.sun * env.set.light, fC = env.co2Factor(), dead: Plant[] = [];
  const list = w.plants as (Plant & { _a: number; _r: number; _g: number; _cells: number[] })[];
  for (const p of list) {
    if (!p._cells) continue;
    const d = PLANTS[p.sp]; p.age += dt;
    // light left after taller neighbours
    let over = 0; const hp = height(p);
    for (const q of list) if (q !== p && q._cells && height(q) > hp) { const r = Math.hypot(q.x - p.x, q.z - p.z), o = clamp((q._r + p._r * 0.4 - r) / (p._r * 0.8 + 0.3)); if (o > 0) over += (o * q._a) / (3.14 * q._r * q._r); }
    const own = p._a / (3.14 * p._r * p._r), cover = ter.cover[ter.cell(p.x, p.z)] * (hp < 2 ? 0.5 : 0.1);
    const L = L0 * Math.exp(-0.62 * over) * (1 - cover), eff = own > 0.05 ? (1 - Math.exp(-0.62 * own)) / (0.62 * own) : 1;
    // water: roots reach the topsoil and, once grown, the wetter ground below
    let wet = 0, N = 0; const deep = clamp(p.root / 40, 0, 0.6);
    for (const c of p._cells) { const dc = env.deepCap(c); wet += lerp(env.wet(c), dc > 0.05 ? env.deep[c] / dc : env.wet(c), deep) + (env.surf[c] > 0.3 ? 0.3 : 0); N += env.minN[c]; }
    wet /= p._cells.length;
    const want = p._g * env.leafFlux; let drunk = 0; // g of water
    if (want > 0) for (const c of p._cells) { const q = Math.min((want / p._cells.length) / env.A, env.top[c] * 0.2); const qd = Math.min(q * deep, env.deep[c] * 0.2), qt = q - qd; env.top[c] -= qt; env.deep[c] -= qd; drunk += q * env.A; }
    env.vap += drunk; env.flow.trans += drunk;
    const fW = smooth(d.wet[0], d.wet[1], wet) * smooth(d.wet[3], d.wet[2], wet), T = env.tAir, fT = smooth(d.temp[0], d.temp[1], T) * smooth(d.temp[3], d.temp[2], T);
    p.turgor += ((wet < d.wet[1] ? smooth(d.wet[0] * 0.7, d.wet[1] * 0.85, wet) : 1) - p.turgor) * Math.min(1, dt * 6);
    // carbon
    let live = p.stem * 0.35 + p.root * 0.7; for (const l of p.leaves) live += leafC(d, p, l) * (1 - l.sen);
    const gross = env.fix(d.pmax * p._a * eff * (L / (L + d.shade)) * fT * fW * fC * dt * 2.1);
    let R = 0.013 * live * Math.pow(2, (T - 20) / 10) * dt; p.res += gross; R = Math.min(R, p.res + p.stem * 0.02); p.res -= R; env.respire(R);
    if (p.res < 0) { p.stem += p.res; p.rn -= p.res * d.nc; p.res = 0; }
    // nitrogen
    const nWant = Math.max(0, live * 0.012 - p.rn); if (nWant > 0 && N > 0) { const f = Math.min(0.5, (nWant * dt * 3) / N) * fW; for (const c of p._cells) { const q = env.minN[c] * f; env.minN[c] -= q; p.rn += q; } }
    // growth of leaves, stem and roots together, limited by whichever of C and N runs short
    const buffer = live * 0.04, budget = Math.min(Math.max(0, p.res - buffer) * Math.min(1, dt * 1.6), (p.rn / d.nc) * Math.min(1, dt * 4)); let spend = budget;
    for (const l of p.leaves) if (l.g < 1 && l.sen === 0 && spend > 0) {
      const rate = dt / (d.plastochron * 3.2) * (0.3 + 0.7 * fT), g1 = Math.min(1, l.g + rate), full = d.area * p.size * p.size * d.lma * (1 - l.eat);
      let c = (g1 * g1 - l.g * l.g) * full * 1.45; if (c > spend) { c = spend; } const g2 = Math.min(1, Math.sqrt(l.g * l.g + c / 1.45 / (full + 1e-9)));
      const used = (g2 * g2 - l.g * l.g) * full; l.g = g2; spend -= c; p.res -= c; const ex = c - used; p.stem += ex * 0.4; p.root += ex * 0.6; p.rn -= c * d.nc;
    }
    const last = p.leaves[p.leaves.length - 1];
    if (p.leaves.length < d.maxLeaves && spend > budget * 0.25 && p.res > buffer && (!last || p.age - last.born > d.plastochron / (0.4 + 0.6 * fT))) p.leaves.push({ i: p.made++, born: p.age, g: 0, sen: 0, eat: 0 });
    // health and ageing
    const hungry = p.res <= 1e-6 && live > 0.1;
    const stress = (1 - smooth(d.wet[0], (d.wet[0] + d.wet[1]) / 2, wet)) * 0.42 + (1 - smooth(d.wet[3], d.wet[2] + 0.04, wet)) * 0.16 + (1 - fT) ** 3 * 0.6 + (hungry ? 0.16 : 0) + (1 - env.o2Factor()) * 0.2;
    p.health = clamp(p.health + dt * (0.1 * (1 - smooth(0, 0.12, stress)) - stress));
    if (stress > 0.08) p.why = hungry ? (L < d.shade * 0.6 ? 'too little light' : 'starved of carbon') : wet < d.wet[1] ? 'drought' : wet > d.wet[2] ? 'waterlogged roots' : fT < 0.5 ? (T < d.temp[1] ? 'cold' : 'heat') : 'stale air';
    const shed = p.health < 0.25 ? 2 : 0;
    for (let k = p.leaves.length - 1; k >= 0; k--) {
      const l = p.leaves[k], old = (p.age - l.born) / (d.leafLife * (0.75 + 0.5 * hash(p.seed, l.i + 500)));
      if (l.sen > 0 || old > 1 || l.eat > 0.88 || (p.health < 0.3 && rng.chance(dt * shed)) || (hungry && l.g >= 1 && rng.chance(dt * 0.25))) l.sen = Math.min(1, l.sen + dt * 0.55 + 1e-4);
      if (l.sen >= 1 || l.eat > 0.96) {
        const c = leafC(d, p, l), save = c * 0.12; let n = c * d.nc; const keep = n * 0.45; n -= keep; p.rn += keep; p.res += save; w.dropLeaf(p, l, c - save, n); p.leaves.splice(k, 1); // half the nitrogen is withdrawn first
      }
    }
    // roots and stems turn over
    const tr = p.root * 0.03 * dt, ts = p.stem * 0.012 * dt; p.root -= tr; p.stem -= ts; w.toSoil(p.x, p.z, tr + ts, (tr + ts) * d.nc);
    // offspring
    if (p.health > 0.7 && p.leaves.length > d.maxLeaves * 0.45 && p.res > live * 0.1 && w.plants.length < 60 && rng.chance(d.spread * dt * fW)) {
      const a = rng.range(0, 6.283), r = p._r * rng.range(0.8, 1.6), q = { x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r }; const y = ter.ground(q.x, q.z); confine(w.con, q, y, 0.8);
      const c = Math.min(p.res * 0.5, 6 + live * 0.03), n = Math.min(p.rn * 0.5, c * d.nc * 1.5), cell = ter.cell(q.x, q.z);
      if (ter.cover[cell] < 0.3 && env.surf[cell] < 0.05 && !w.plants.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < 0.9 * p.size)) { p.res -= c; p.rn -= n; w.addSeedling(p.sp, q.x, q.z, c, n); }
    }
    if (p.health <= 0 || (p.leaves.length === 0 && p.res < 0.05)) { p.dead = true; dead.push(p); }
  }
  for (const p of dead) {
    const d = PLANTS[p.sp]; for (const l of p.leaves) { const c = leafC(d, p, l); w.dropLeaf(p, l, c, c * d.nc); }
    w.toSoil(p.x, p.z, p.stem + p.root + p.res, (p.stem + p.root) * d.nc + p.rn);
    w.plants.splice(w.plants.indexOf(p), 1); w.log('death', `${d.name} died: ${p.why || 'old age'}`);
  }
}
export function plantTotals(plants: Plant[]) {
  let c = 0, n = 0; for (const p of plants) { const d = PLANTS[p.sp]; let l = 0; for (const f of p.leaves) l += leafC(d, p, f); c += l + p.stem + p.root + p.res; n += (l + p.stem + p.root) * d.nc + p.rn; } return { c, n };
}
