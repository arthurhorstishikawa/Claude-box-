/* ───────────── Seeded 3D simplex noise + planet terrain ───────────── */
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function makeNoise(seed) {
  const rng = mulberry32(seed), p = new Uint8Array(512), pm = new Uint8Array(512);
  const a = new Uint8Array(256); for (let i = 0; i < 256; i++) a[i] = i;
  for (let i = 255; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = a[i]; a[i] = a[j]; a[j] = t; }
  for (let i = 0; i < 512; i++) { p[i] = a[i & 255]; pm[i] = p[i] % 12; }
  const G = [[1,1,0],[-1,1,0],[1,-1,0],[-1,-1,0],[1,0,1],[-1,0,1],[1,0,-1],[-1,0,-1],[0,1,1],[0,-1,1],[0,1,-1],[0,-1,-1]];
  const F3 = 1/3, G3 = 1/6;
  function n3(x, y, z) {
    const s = (x+y+z)*F3, i = Math.floor(x+s), j = Math.floor(y+s), k = Math.floor(z+s), t = (i+j+k)*G3;
    const x0 = x-(i-t), y0 = y-(j-t), z0 = z-(k-t);
    let i1, j1, k1, i2, j2, k2;
    if (x0 >= y0) { if (y0 >= z0) { i1=1;j1=0;k1=0;i2=1;j2=1;k2=0; } else if (x0 >= z0) { i1=1;j1=0;k1=0;i2=1;j2=0;k2=1; } else { i1=0;j1=0;k1=1;i2=1;j2=0;k2=1; } }
    else { if (y0 < z0) { i1=0;j1=0;k1=1;i2=0;j2=1;k2=1; } else if (x0 < z0) { i1=0;j1=1;k1=0;i2=0;j2=1;k2=1; } else { i1=0;j1=1;k1=0;i2=1;j2=1;k2=0; } }
    const x1=x0-i1+G3, y1=y0-j1+G3, z1=z0-k1+G3, x2=x0-i2+2*G3, y2=y0-j2+2*G3, z2=z0-k2+2*G3, x3=x0-1+3*G3, y3=y0-1+3*G3, z3=z0-1+3*G3;
    const ii = i & 255, jj = j & 255, kk = k & 255;
    let r = 0, tt;
    tt = .6-x0*x0-y0*y0-z0*z0; if (tt > 0) { const g = G[pm[ii+p[jj+p[kk]]]]; tt *= tt; r += tt*tt*(g[0]*x0+g[1]*y0+g[2]*z0); }
    tt = .6-x1*x1-y1*y1-z1*z1; if (tt > 0) { const g = G[pm[ii+i1+p[jj+j1+p[kk+k1]]]]; tt *= tt; r += tt*tt*(g[0]*x1+g[1]*y1+g[2]*z1); }
    tt = .6-x2*x2-y2*y2-z2*z2; if (tt > 0) { const g = G[pm[ii+i2+p[jj+j2+p[kk+k2]]]]; tt *= tt; r += tt*tt*(g[0]*x2+g[1]*y2+g[2]*z2); }
    tt = .6-x3*x3-y3*y3-z3*z3; if (tt > 0) { const g = G[pm[ii+1+p[jj+1+p[kk+1]]]]; tt *= tt; r += tt*tt*(g[0]*x3+g[1]*y3+g[2]*z3); }
    return 32*r;
  }
  n3.fbm = (x, y, z, oct, lac, gain) => { let s = 0, a = 1, f = 1, nrm = 0; for (let o = 0; o < oct; o++) { s += a*n3(x*f, y*f, z*f); nrm += a; a *= gain; f *= lac; } return s/nrm; };
  return n3;
}
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x-a)/(b-a))); return t*t*(3-2*t); };

const STEP_M = 450;               // metres of terrain per voxel step
function levelOf(e) { return e <= 0 ? 0 : 1 + Math.floor(e / STEP_M); }

function genTerrain(mesh, seed, landFrac) {
  const { N, pos } = mesh, nz = makeNoise(seed), nz2 = makeNoise(seed * 7 + 13);
  const val = new Float32Array(N), ridgeA = new Float32Array(N), belt = new Float32Array(N), det = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const x = pos[i*3], y = pos[i*3+1], z = pos[i*3+2];
    const wx = nz(x*1.3+11, y*1.3, z*1.3) * .34, wy = nz(x*1.3, y*1.3+5, z*1.3) * .34, wz = nz(x*1.3, y*1.3, z*1.3+9) * .34;
    const qx = x+wx, qy = y+wy, qz = z+wz;
    let c = nz.fbm(qx*1.25, qy*1.25, qz*1.25, 6, 2.07, .52);
    c += .45 * nz.fbm(qx*.62+3, qy*.62, qz*.62, 2, 2, .5);
    c += .6 * sstep(.62, .93, -z);          // southern polar continent
    c -= .35 * sstep(.86, 1.0, z);          // mostly open Arctic ocean
    val[i] = c;
    ridgeA[i] = 1 - Math.abs(nz2.fbm(qx*2.4, qy*2.4, qz*2.4, 4, 2.1, .5));
    belt[i] = sstep(-.12, .38, nz2.fbm(qx*.95+4, qy*.95, qz*.95, 3, 2, .5));
    det[i] = nz2.fbm(x*9, y*9, z*9, 3, 2.2, .5);
  }
  const samp = new Float32Array(40000), r = mulberry32(seed ^ 0x9e3779b9);
  for (let i = 0; i < samp.length; i++) samp[i] = val[(r() * N) | 0];
  samp.sort(); const thr = samp[Math.floor((1 - landFrac) * samp.length)];
  let vmax = -9; for (let i = 0; i < N; i += 7) vmax = Math.max(vmax, val[i]);
  const elev = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const v = val[i] - thr; let e;
    if (v <= 0) e = -Math.min(5800, 40 + Math.pow(-v * 2.4, 1.15) * 5200);
    else {
      const interior = sstep(0, .5, v), mtn = belt[i] * Math.pow(Math.max(0, ridgeA[i]), 3.2) * sstep(.015, .30, v);
      e = 30 + 700 * interior + 4900 * mtn + 260 * det[i] * (.4 + interior);
      e = Math.max(20, e);
    }
    elev[i] = e;
  }
  return finishTerrain(mesh, elev, seed, 'classic');
}

/* ───────────── Rivers, erosion and lakes (shared by every generator) ─────────────
   1. Priority flood from the sea inland: every land cell gets a downstream neighbour, so all rain finds the sea.
   2. Deep closed basins (that would have to fill hundreds of metres before spilling) become lakes.
   3. Stream-power erosion: the more land drains through a cell, the harder its river cuts toward the next cell
      downstream — big rivers carve valleys through ranges and plateaus while the peaks between them survive. */
function finishTerrain(mesh, elev0, seed, kind, opt = {}) {
  const { N, nbr } = mesh, elev = Float32Array.from(elev0);
  const key = new Float32Array(N), hp = new Int32Array(N + 1); let hn = 0;   // binary min-heap of cells keyed by filled height
  const push = i => { let c = hn++; hp[c] = i; while (c > 0) { const pa = (c - 1) >> 1; if (key[hp[pa]] <= key[i]) break; hp[c] = hp[pa]; c = pa; } hp[c] = i; };
  const pop = () => { const top = hp[0], last = hp[--hn]; let c = 0; for (;;) { let l = 2 * c + 1; if (l >= hn) break; if (l + 1 < hn && key[hp[l + 1]] < key[hp[l]]) l++; if (key[hp[l]] >= key[last]) break; hp[c] = hp[l]; c = l; } hp[c] = last; return top; };
  const filled = Float32Array.from(elev), down = new Int32Array(N).fill(-1), done = new Uint8Array(N), order = []; let low = -1;
  for (let i = 0; i < N; i++) {
    if (elev[i] > 0) { if (low < 0 || elev[i] < elev[low]) low = i; continue; }
    done[i] = 1; let coast = false; for (let k = 0; k < 3; k++) if (elev[nbr[i*3+k]] > 0) coast = true;
    if (coast) { key[i] = 0; push(i); }
  }
  if (!hn && low >= 0) { done[low] = 1; key[low] = elev[low]; push(low); order.push(low); }   // no sea at all: drain to the lowest point
  while (hn) {
    const i = pop();
    for (let k = 0; k < 3; k++) { const j = nbr[i*3+k]; if (done[j]) continue; done[j] = 1; filled[j] = Math.max(elev[j], filled[i] + 1); down[j] = i; key[j] = filled[j]; push(j); order.push(j); }
  }
  // flow accumulation in cells (upstream first = reverse flood order)
  const A = new Float32Array(N); for (const i of order) A[i] = 1;
  for (let q = order.length - 1; q >= 0; q--) { const i = order[q], j = down[i]; if (j >= 0) A[j] += A[i]; }
  // lakes: deep, low closed basins (capped so a world never floods)
  let land = 0; for (let i = 0; i < N; i++) if (elev[i] > 0) land++;
  const cand = []; for (const i of order) { const d = filled[i] - elev[i]; if (d > (opt.lakeD || 320) && elev[i] < 1600) cand.push(i); }
  cand.sort((a, b) => (filled[b] - elev[b]) - (filled[a] - elev[a]));
  const lake = new Uint8Array(N), maxLake = Math.round(land * (opt.lakes || 0.012));
  for (let q = 0; q < cand.length && q < maxLake; q++) lake[cand[q]] = 1;
  // stream-power erosion on the filled surface (downstream cells first, so each cut sees its outlet's new height)
  const h = filled, Ke = (opt.erode || 0.014) * Math.pow(N / 20480, -0.25);
  for (let pass = 0; pass < 3; pass++) for (const i of order) {
    const j = down[i]; const hj = j >= 0 && elev[j] > 0 ? h[j] : 0, F = Ke * Math.sqrt(A[i]);
    h[i] = Math.max(hj + 1, (h[i] + F * hj) / (1 + F));
  }
  for (const i of order) elev[i] = lake[i] ? -20 - Math.min(380, filled[i] - elev0[i]) * 0.3 : Math.min(8800, Math.max(15, h[i]));
  const lvl = new Uint8Array(N); for (let i = 0; i < N; i++) lvl[i] = levelOf(elev[i]);
  const walls = []; for (let i = 0; i < N; i++) { const l = lvl[i]; if (l === 0) continue; for (let k = 0; k < 3; k++) if (lvl[nbr[i*3+k]] < l) walls.push(i, k); }
  return { elev, lvl, walls: new Int32Array(walls), down, order: Int32Array.from(order), acc: A, kind };
}

/* ───────────── Plate-tectonic terrain ─────────────
   The sphere is broken into drifting plates (noise-warped Voronoi cells). Each plate is continental or oceanic
   and spins about its own Euler pole. Where plates meet, their relative motion builds the landforms:
     continent ↔ continent, closing  → great fold mountains (Himalaya-style)
     ocean → under continent         → coastal ranges plus a deep trench offshore (Andes-style)
     ocean ↔ ocean, closing          → volcanic island arcs and trenches (Japan / Aleutians)
     pulling apart                   → mid-ocean ridges at sea, rift valleys on land
   Uplift spreads inland from each boundary and fades with distance; hotspots add volcanic island chains. */
const WORLD_TYPES = {
  earth:     { name: 'Earthlike',       plates: 22, cont: 0.29, land: 0.30, hot: 5,  noise: 0.34 },
  pangaea:   { name: 'Supercontinent',  plates: 16, cont: 0.31, land: 0.32, hot: 3,  noise: 0.30, grow: 1 },
  twins:     { name: 'Twin continents', plates: 20, cont: 0.30, land: 0.31, hot: 4,  noise: 0.32, grow: 2 },
  shattered: { name: 'Many continents', plates: 38, cont: 0.30, land: 0.30, hot: 6,  noise: 0.40, mtnK: 0.85 },
  islands:   { name: 'Archipelago',     plates: 24, cont: 0.07, land: 0.13, hot: 14, noise: 0.42, arcs: 1.8 },
  ocean:     { name: 'Water world',     plates: 18, cont: 0.0,  land: 0.05, hot: 16, noise: 0.36, arcs: 1.5 },
  volcanic:  { name: 'Volcanic',        plates: 30, cont: 0.12, land: 0.20, hot: 30, noise: 0.36, arcs: 1.9, spdK: 1.3 },
  alpine:    { name: 'Mountain world',  plates: 26, cont: 0.44, land: 0.40, hot: 4,  noise: 0.30, mtnK: 1.7, spdK: 1.5 },
  polar:     { name: 'Polar lands',     plates: 22, cont: 0.30, land: 0.30, hot: 4,  noise: 0.34, lat: a => 3 * sstep(0.42, 0.75, a) * (1 - 0.7 * sstep(0.9, 1, a)) },
  belt:      { name: 'Tropical belt',   plates: 22, cont: 0.30, land: 0.30, hot: 4,  noise: 0.34, lat: a => 3 * (1 - sstep(0.18, 0.45, a)) },
  dry:       { name: 'Dry world',       plates: 14, cont: 0.60, land: 0.62, hot: 2,  noise: 0.30 },
};
const RANDOM_POOL = ['earth', 'earth', 'pangaea', 'twins', 'shattered', 'islands', 'ocean', 'volcanic', 'alpine', 'polar', 'belt', 'dry', 'classic'];
function resolveWorldType(type, seed) { return type === 'random' ? RANDOM_POOL[Math.floor(mulberry32(seed * 3 + 1)() * RANDOM_POOL.length)] : type; }
function genTerrainPlates(mesh, seed, type) {
  // every world of a type differs a little: plate count, land share, hotspots and roughness are jittered by the seed
  const B = WORLD_TYPES[type] || WORLD_TYPES.earth, J = mulberry32(seed * 13 + 5), jit = (v, r) => v * (1 + r * (2 * J() - 1));
  const T = Object.assign({}, B, { plates: Math.max(8, Math.round(jit(B.plates, 0.2))), cont: jit(B.cont, 0.15), land: Math.min(0.7, jit(B.land, 0.15)), hot: Math.round(jit(B.hot, 0.4)), noise: jit(B.noise, 0.15) });
  const { N, pos, nbr } = mesh, rnd = mulberry32(seed * 31 + 7), nz = makeNoise(seed + 101), nz2 = makeNoise(seed * 5 + 3);
  const cellAng = Math.sqrt(4 * Math.PI / N);                       // typical cell spacing in radians
  const unitRnd = () => { let x, y, z, l; do { x = rnd() * 2 - 1; y = rnd() * 2 - 1; z = rnd() * 2 - 1; l = x * x + y * y + z * z; } while (l > 1 || l < 0.01); l = Math.sqrt(l); return [x / l, y / l, z / l]; };
  // 1. plates: warped nearest-centre partition (uneven sizes from random weights)
  const P = T.plates, C = [], wgt = [];
  for (let k = 0; k < P; k++) { C.push(unitRnd()); wgt.push(0.12 * rnd()); }
  const plate = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const x = pos[i*3], y = pos[i*3+1], z = pos[i*3+2];
    const qx = x + .22 * nz.fbm(x * 1.7 + 4, y * 1.7, z * 1.7, 3, 2, .5), qy = y + .22 * nz.fbm(x * 1.7, y * 1.7 + 8, z * 1.7, 3, 2, .5), qz = z + .22 * nz.fbm(x * 1.7, y * 1.7, z * 1.7 + 2, 3, 2, .5);
    let best = -9, bk = 0;
    for (let k = 0; k < P; k++) { const d = qx * C[k][0] + qy * C[k][1] + qz * C[k][2] + wgt[k]; if (d > best) { best = d; bk = k; } }
    plate[i] = bk;
  }
  const area = new Float64Array(P); for (let i = 0; i < N; i++) area[plate[i]] += mesh.area[i];
  const tot = area.reduce((a, b) => a + b, 0);
  // plate neighbours
  const adj = [...Array(P)].map(() => new Set());
  for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) { const j = nbr[i*3+k]; if (plate[j] !== plate[i]) adj[plate[i]].add(plate[j]); }
  // 2. which plates carry continents
  const cont = new Uint8Array(P); let ca = 0;
  const pz = new Float64Array(P); for (let i = 0; i < N; i++) pz[plate[i]] += pos[i*3+2] * mesh.area[i]; for (let k = 0; k < P; k++) pz[k] /= area[k] || 1;   // plate centre latitude (sine)
  if (T.grow) {                                     // one (or two) contiguous landmasses grown across plate borders
    const own = new Int8Array(P).fill(-1), seeds = [(rnd() * P) | 0];
    if (T.grow > 1) { let far = 0, fd = 9; for (let k = 0; k < P; k++) { const d = C[k][0] * C[seeds[0]][0] + C[k][1] * C[seeds[0]][1] + C[k][2] * C[seeds[0]][2]; if (d < fd) { fd = d; far = k; } } seeds.push(far); }
    const cA = seeds.map((k, g) => { own[k] = g; cont[k] = 1; ca += area[k]; return area[k]; });
    for (let guard = 0; ca / tot < T.cont && guard < 400; guard++) {
      const g = cA.indexOf(Math.min(...cA)), front = [];
      for (let a = 0; a < P; a++) if (own[a] === g) for (const b of adj[a]) if (own[b] < 0 && ![...adj[b]].some(x => own[x] >= 0 && own[x] !== g)) front.push(b);   // never touch the other landmass
      if (!front.length) { cA[g] = 9; if (cA.every(v => v === 9)) break; continue; }
      const b = front[(rnd() * front.length) | 0]; own[b] = g; cont[b] = 1; ca += area[b]; cA[g] += area[b];
    }
  } else {
    const sc = [...Array(P).keys()].map(k => [k, rnd() + (T.lat ? T.lat(Math.abs(pz[k])) : 0)]).sort((a, b) => b[1] - a[1]);
    for (const [k] of sc) { if (ca / tot >= T.cont) break; if (ca / tot + area[k] / tot > T.cont * 1.6 && ca > 0) continue; cont[k] = 1; ca += area[k]; }
  }
  // 3. plate motion: rotation about a random Euler pole
  const pole = [], spd = []; for (let k = 0; k < P; k++) { pole.push(unitRnd()); spd.push((0.4 + rnd()) * (T.spdK || 1)); }
  const vel = (k, x, y, z) => { const a = pole[k], s = spd[k]; return [(a[1] * z - a[2] * y) * s, (a[2] * x - a[0] * z) * s, (a[0] * y - a[1] * x) * s]; };
  // 4. boundary forcing per cell: mountains (+), trenches (−), arcs, ridges, rifts
  const upl = new Float32Array(N), sea = new Float32Array(N), src = [];
  for (let i = 0; i < N; i++) {
    const pi = plate[i], x = pos[i*3], y = pos[i*3+1], z = pos[i*3+2]; let bu = 0, bs = 0, edge = false;
    for (let k = 0; k < 3; k++) {
      const j = nbr[i*3+k], pj = plate[j]; if (pj === pi) continue; edge = true;
      let nx = pos[j*3] - x, ny = pos[j*3+1] - y, nzv = pos[j*3+2] - z; const nl = Math.hypot(nx, ny, nzv) || 1; nx /= nl; ny /= nl; nzv /= nl;
      const vi = vel(pi, x, y, z), vj = vel(pj, x, y, z), conv = (vi[0] - vj[0]) * nx + (vi[1] - vj[1]) * ny + (vi[2] - vj[2]) * nzv;   // >0: closing
      const ci = cont[pi], cj = cont[pj];
      if (conv > 0) {
        if (ci && cj) bu = Math.max(bu, 1.15 * conv);                                // collision belt
        else if (ci && !cj) bu = Math.max(bu, 0.75 * conv);                          // the continent rides over: coastal range
        else if (!ci && cj) bs = Math.min(bs, -1.0 * conv);                           // the ocean dives: trench
        else { bu = Math.max(bu, 0.45 * conv * (T.arcs || 1)); bs = Math.min(bs, -0.6 * conv); }   // island arc + trench
      } else {
        if (ci) bu = Math.min(bu, 0.25 * conv);                                      // rift valley
        else bs = Math.max(bs, -0.55 * conv);                                         // mid-ocean ridge
      }
    }
    if (edge) { upl[i] = bu * (bu > 0 ? (T.mtnK || 1) : 1); sea[i] = bs; src.push(i); }
  }
  // spread boundary effects inland (breadth-first, fading with distance)
  const dist = new Float32Array(N).fill(1e9), from = new Int32Array(N).fill(-1);
  let q = src.slice(); for (const i of q) { dist[i] = 0; from[i] = i; }
  for (let h = 0; q.length && h < 40; h++) {
    const nq = [];
    for (const i of q) for (let k = 0; k < 3; k++) { const j = nbr[i*3+k]; if (dist[j] > dist[i] + 1 && plate[j] === plate[i]) { dist[j] = dist[i] + 1; from[j] = from[i]; nq.push(j); } }
    q = nq;
  }
  const wM = 0.055 / cellAng, wS = 0.035 / cellAng;                             // mountain belts ~350 km, trenches/ridges narrower
  const mtn = new Float32Array(N), deep = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const f = from[i]; if (f < 0) continue; const d = dist[i];
    const u = upl[f]; mtn[i] = u > 0 ? u * Math.exp(-d / wM) * (0.55 + 0.45 * sstep(-0.3, 0.6, nz2.fbm(pos[i*3] * 3, pos[i*3+1] * 3, pos[i*3+2] * 3, 3, 2, .5))) : u * Math.exp(-d / (wM * 0.6));
    deep[i] = sea[f] * Math.exp(-d / wS);
  }
  // hotspots: volcanic island chains trailing behind each plume
  const hot = []; for (let h = 0; h < T.hot; h++) hot.push({ c: unitRnd(), r: 0.025 + 0.03 * rnd() });
  // 5. a continuous "how continental" field, blended at plate edges into shelves
  let cf = new Float32Array(N); for (let i = 0; i < N; i++) cf[i] = cont[plate[i]];
  for (let it = 0; it < Math.round(0.05 / cellAng) + 2; it++) { const nf = new Float32Array(N); for (let i = 0; i < N; i++) nf[i] = 0.4 * cf[i] + 0.2 * (cf[nbr[i*3]] + cf[nbr[i*3+1]] + cf[nbr[i*3+2]]); cf = nf; }
  const val = new Float32Array(N), ridge = new Float32Array(N), det = new Float32Array(N), isl = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const x = pos[i*3], y = pos[i*3+1], z = pos[i*3+2];
    let hs = 0; for (const hp of hot) { const d = Math.acos(Math.min(1, x * hp.c[0] + y * hp.c[1] + z * hp.c[2])); hs = Math.max(hs, Math.exp(-(d * d) / (hp.r * hp.r))); }
    isl[i] = hs;
    const n1 = nz.fbm(x * 1.6 + 7, y * 1.6, z * 1.6, 6, 2.05, .52);
    const edge = 4 * cf[i] * (1 - cf[i]);           // ragged coasts where plates blend, calmer interiors (fewer stray lakes)
    val[i] = (T.lat ? 0.12 * T.lat(Math.abs(z)) : 0) + 0.95 * cf[i] + T.noise * n1 * (0.55 + 0.9 * edge) + 0.55 * Math.max(mtn[i], 0) + 0.25 * Math.min(mtn[i], 0) + 0.6 * hs + 0.25 * Math.max(0, mtn[i]) * (1 - cf[i]);
    ridge[i] = 1 - Math.abs(nz2.fbm(x * 2.6, y * 2.6, z * 2.6, 4, 2.1, .5));
    det[i] = nz2.fbm(x * 9, y * 9, z * 9, 3, 2.2, .5);
  }
  // 6. sea level from the target land fraction, then heights in metres
  const samp = new Float32Array(Math.min(40000, N * 2)), r = mulberry32(seed ^ 0x51ab);
  for (let i = 0; i < samp.length; i++) samp[i] = val[(r() * N) | 0];
  samp.sort(); const thr = samp[Math.floor((1 - T.land) * samp.length)];
  const elev = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const v = val[i] - thr; let e;
    if (v <= 0) {
      e = -Math.min(5600, 60 + Math.pow(-v * 2.2, 1.1) * 4800);
      e += 2200 * Math.max(deep[i], 0);                 // mid-ocean ridges stand up from the abyss
      e += 3800 * Math.min(deep[i], 0);                 // trenches plunge
      const shelf = sstep(0.5, 0.85, cf[i]) * (1 - sstep(0.0, 0.25, -v));   // drowned continental crust: shallow shelves fringe the continents
      e = e + (Math.max(e, -70 - 160 * sstep(0.0, 0.25, -v)) - e) * shelf;
      e = Math.max(-9000, Math.min(-25, e));
    } else {
      const interior = sstep(0, .45, v), m = Math.max(mtn[i], 0) * (0.6 + 0.6 * Math.pow(ridge[i], 2));
      const old = interior * Math.pow(ridge[i], 4) * sstep(-0.2, 0.5, det[i] + 0.3);          // old, worn-down ranges far from any active boundary
      const plat = interior * sstep(0.15, 0.55, nz.fbm(pos[i*3] * 2.2 + 9, pos[i*3+1] * 2.2, pos[i*3+2] * 2.2, 3, 2, .5));   // high plateaus
      e = 30 + 650 * interior + 6200 * Math.min(1.2, m) + 1700 * old + 900 * plat + 1500 * isl[i] * sstep(0, .2, v) + 240 * det[i] * (.4 + interior) + 400 * Math.min(mtn[i], 0);
      e = Math.min(8800, Math.max(15, e));
    }
    elev[i] = e;
  }
  return finishTerrain(mesh, elev, seed, type, { lakes: T.cont > 0.4 ? 0.02 : 0.012 });
}
