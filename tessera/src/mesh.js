/* ───────────── Icosahedral geodesic mesh: every triangle is a cell ───────────── */
function buildMesh(L) {
  const n = 1 << L;
  const t = (1 + Math.sqrt(5)) / 2;
  let bv = [[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],[t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]];
  const nrm = v => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0]/l, v[1]/l, v[2]/l]; };
  bv = bv.map(nrm);
  // rotate so that vertex 0 sits exactly on the north pole (5 triangles meet there)
  {
    const z = bv[0];
    let x = bv[5]; const d = x[0]*z[0] + x[1]*z[1] + x[2]*z[2];
    x = nrm([x[0]-d*z[0], x[1]-d*z[1], x[2]-d*z[2]]);
    const y = [z[1]*x[2]-z[2]*x[1], z[2]*x[0]-z[0]*x[2], z[0]*x[1]-z[1]*x[0]];
    bv = bv.map(v => [v[0]*x[0]+v[1]*x[1]+v[2]*x[2], v[0]*y[0]+v[1]*y[1]+v[2]*y[2], v[0]*z[0]+v[1]*z[1]+v[2]*z[2]]);
  }
  const faces = [[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],
                 [3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]];
  // make sure every face is counter-clockwise seen from outside
  for (const f of faces) {
    const a = bv[f[0]], b = bv[f[1]], c = bv[f[2]];
    const ux=b[0]-a[0], uy=b[1]-a[1], uz=b[2]-a[2], vx=c[0]-a[0], vy=c[1]-a[1], vz=c[2]-a[2];
    const cx=uy*vz-uz*vy, cy=uz*vx-ux*vz, cz=ux*vy-uy*vx;
    if (cx*a[0]+cy*a[1]+cz*a[2] < 0) { const tmp = f[1]; f[1] = f[2]; f[2] = tmp; }
  }
  const eid = new Int32Array(144).fill(-1); let ne = 0;
  for (const f of faces) for (let k = 0; k < 3; k++) {
    const p = Math.min(f[k], f[(k+1)%3]), q = Math.max(f[k], f[(k+1)%3]);
    if (eid[p*12+q] < 0) eid[p*12+q] = ne++;
  }
  const M = (n-1)*(n-2)/2;
  const off = new Int32Array(n+2);
  for (let j = 1; j <= n; j++) off[j+1] = off[j] + Math.max(0, n-1-j);
  const edgeVert = (p, q, k) => p < q ? 12 + eid[p*12+q]*(n-1) + (k-1) : 12 + eid[q*12+p]*(n-1) + (n-k-1);
  const vid = (f, i, j) => {
    const F = faces[f], A = F[0], B = F[1], C = F[2];
    if (i + j === 0) return A; if (i === n) return B; if (j === n) return C;
    if (j === 0) return edgeVert(A, B, i);
    if (i === 0) return edgeVert(A, C, j);
    if (i + j === n) return edgeVert(B, C, j);
    return 12 + 30*(n-1) + f*M + off[j] + (i-1);
  };
  const NV = 10*n*n + 2, N = 20*n*n;
  const vp = new Float32Array(NV*3);
  for (let f = 0; f < 20; f++) {
    const F = faces[f], A = bv[F[0]], B = bv[F[1]], C = bv[F[2]];
    for (let j = 0; j <= n; j++) for (let i = 0; i + j <= n; i++) {
      const id = vid(f, i, j), a = n-i-j;
      let x = A[0]*a + B[0]*i + C[0]*j, y = A[1]*a + B[1]*i + C[1]*j, z = A[2]*a + B[2]*i + C[2]*j;
      const l = Math.hypot(x, y, z);
      vp[id*3] = x/l; vp[id*3+1] = y/l; vp[id*3+2] = z/l;
    }
  }
  const tv = new Int32Array(N*3);
  let c = 0;
  for (let f = 0; f < 20; f++) for (let j = 0; j < n; j++) for (let i = 0; i < n - j; i++) {
    tv[c++] = vid(f, i, j); tv[c++] = vid(f, i+1, j); tv[c++] = vid(f, i, j+1);
    if (i + j <= n - 2) { tv[c++] = vid(f, i+1, j); tv[c++] = vid(f, i+1, j+1); tv[c++] = vid(f, i, j+1); }
  }
  // neighbours: edge k is opposite vertex k. CSR matching, O(E)
  const cnt = new Int32Array(NV + 1);
  for (let ti = 0; ti < N; ti++) for (let k = 0; k < 3; k++) {
    const a = tv[ti*3+(k+1)%3], b = tv[ti*3+(k+2)%3]; cnt[Math.min(a, b) + 1]++;
  }
  for (let v = 0; v < NV; v++) cnt[v+1] += cnt[v];
  const fill = cnt.slice(0, NV), oth = new Int32Array(N*3), slot = new Int32Array(N*3);
  for (let ti = 0; ti < N; ti++) for (let k = 0; k < 3; k++) {
    const a = tv[ti*3+(k+1)%3], b = tv[ti*3+(k+2)%3], mn = Math.min(a, b), mx = Math.max(a, b);
    const p = fill[mn]++; oth[p] = mx; slot[p] = ti*3 + k;
  }
  const nbr = new Int32Array(N*3).fill(-1);
  for (let v = 0; v < NV; v++) {
    const s = cnt[v], e = cnt[v+1];
    for (let a = s; a < e; a++) {
      if (nbr[slot[a]] >= 0) continue;
      for (let b = a + 1; b < e; b++) if (oth[b] === oth[a] && nbr[slot[b]] < 0) {
        nbr[slot[a]] = (slot[b]/3)|0; nbr[slot[b]] = (slot[a]/3)|0; break;
      }
    }
  }
  // geometry: centroid, Green-Gauss weights g_k = L_k n_k / (2A)  (grad phi = sum phi_k g_k, div V = sum V_k.g_k)
  const pos = new Float32Array(N*3), g = new Float32Array(N*6), area = new Float32Array(N);
  for (let ti = 0; ti < N; ti++) {
    const i0 = tv[ti*3]*3, i1 = tv[ti*3+1]*3, i2 = tv[ti*3+2]*3;
    const V = [[vp[i0],vp[i0+1],vp[i0+2]],[vp[i1],vp[i1+1],vp[i1+2]],[vp[i2],vp[i2+1],vp[i2+2]]];
    const cx = V[0][0]+V[1][0]+V[2][0], cy = V[0][1]+V[1][1]+V[2][1], cz = V[0][2]+V[1][2]+V[2][2], cl = Math.hypot(cx, cy, cz);
    pos[ti*3] = cx/cl; pos[ti*3+1] = cy/cl; pos[ti*3+2] = cz/cl;
    const ux=V[1][0]-V[0][0], uy=V[1][1]-V[0][1], uz=V[1][2]-V[0][2], wx=V[2][0]-V[0][0], wy=V[2][1]-V[0][1], wz=V[2][2]-V[0][2];
    let Nx=uy*wz-uz*wy, Ny=uz*wx-ux*wz, Nz=ux*wy-uy*wx; const Nl = Math.hypot(Nx, Ny, Nz);
    const A = 0.5*Nl; area[ti] = A; Nx/=Nl; Ny/=Nl; Nz/=Nl;
    for (let k = 0; k < 2; k++) {
      const a = V[(k+1)%3], b = V[(k+2)%3];
      const ex=b[0]-a[0], ey=b[1]-a[1], ez=b[2]-a[2], Le = Math.hypot(ex, ey, ez);
      let nx=ey*Nz-ez*Ny, ny=ez*Nx-ex*Nz, nz=ex*Ny-ey*Nx; const nl = Math.hypot(nx, ny, nz);
      const s = Le/(2*A)/nl;
      g[ti*6+k*3] = nx*s; g[ti*6+k*3+1] = ny*s; g[ti*6+k*3+2] = nz*s;
    }
  }
  // vertex ids of cells are also kept as tv; neighbours share edges so positions are consistent
  return { L, n, N, NV, tv, vp, nbr, pos, g, area };
}
