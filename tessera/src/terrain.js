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
  const elev = new Float32Array(N), lvl = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const v = val[i] - thr; let e;
    if (v <= 0) e = -Math.min(5800, 40 + Math.pow(-v * 2.4, 1.15) * 5200);
    else {
      const interior = sstep(0, .5, v), mtn = belt[i] * Math.pow(Math.max(0, ridgeA[i]), 3.2) * sstep(.015, .30, v);
      e = 30 + 700 * interior + 4900 * mtn + 260 * det[i] * (.4 + interior);
      e = Math.max(20, e);
    }
    elev[i] = e; lvl[i] = levelOf(e);
  }
  const walls = []; const nb = mesh.nbr;
  for (let i = 0; i < N; i++) { const l = lvl[i]; if (l === 0) continue; for (let k = 0; k < 3; k++) if (lvl[nb[i*3+k]] < l) walls.push(i, k); }
  return { elev, lvl, walls: new Int32Array(walls) };
}
