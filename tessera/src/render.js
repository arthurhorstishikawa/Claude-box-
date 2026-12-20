/* ───────────── Renderer ───────────── */
const M4 = {
  persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2), o = new Float32Array(16); o[0] = t / asp; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f); return o; },
  look(e, c, u) {
    let zx = e[0]-c[0], zy = e[1]-c[1], zz = e[2]-c[2]; let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
    let xx = u[1]*zz - u[2]*zy, xy = u[2]*zx - u[0]*zz, xz = u[0]*zy - u[1]*zx; l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
    const yx = zy*xz - zz*xy, yy = zz*xx - zx*xz, yz = zx*xy - zy*xx;
    const o = new Float32Array(16);
    o[0]=xx; o[1]=yx; o[2]=zx; o[4]=xy; o[5]=yy; o[6]=zy; o[8]=xz; o[9]=yz; o[10]=zz;
    o[12]=-(xx*e[0]+xy*e[1]+xz*e[2]); o[13]=-(yx*e[0]+yy*e[1]+yz*e[2]); o[14]=-(zx*e[0]+zy*e[1]+zz*e[2]); o[15]=1;
    return { m: o, right: [xx, xy, xz], up: [yx, yy, yz], back: [zx, zy, zz] };
  },
  mul(a, b) { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k*4+j] * b[i*4+k]; o[i*4+j] = s; } return o; },
  inv(m) {
    const a = m, o = new Float32Array(16);
    const b00=a[0]*a[5]-a[1]*a[4], b01=a[0]*a[6]-a[2]*a[4], b02=a[0]*a[7]-a[3]*a[4], b03=a[1]*a[6]-a[2]*a[5], b04=a[1]*a[7]-a[3]*a[5], b05=a[2]*a[7]-a[3]*a[6];
    const b06=a[8]*a[13]-a[9]*a[12], b07=a[8]*a[14]-a[10]*a[12], b08=a[8]*a[15]-a[11]*a[12], b09=a[9]*a[14]-a[10]*a[13], b10=a[9]*a[15]-a[11]*a[13], b11=a[10]*a[15]-a[11]*a[14];
    let d = b00*b11 - b01*b10 + b02*b09 + b03*b08 - b04*b07 + b05*b06; d = 1 / d;
    o[0]=(a[5]*b11-a[6]*b10+a[7]*b09)*d; o[1]=(a[2]*b10-a[1]*b11-a[3]*b09)*d; o[2]=(a[13]*b05-a[14]*b04+a[15]*b03)*d; o[3]=(a[10]*b04-a[9]*b05-a[11]*b03)*d;
    o[4]=(a[6]*b08-a[4]*b11-a[7]*b07)*d; o[5]=(a[0]*b11-a[2]*b08+a[3]*b07)*d; o[6]=(a[14]*b02-a[12]*b05-a[15]*b01)*d; o[7]=(a[8]*b05-a[10]*b02+a[11]*b01)*d;
    o[8]=(a[4]*b10-a[5]*b08+a[7]*b06)*d; o[9]=(a[1]*b08-a[0]*b10-a[3]*b06)*d; o[10]=(a[12]*b04-a[13]*b02+a[15]*b00)*d; o[11]=(a[9]*b02-a[8]*b04-a[11]*b00)*d;
    o[12]=(a[5]*b07-a[4]*b09-a[6]*b06)*d; o[13]=(a[0]*b09-a[1]*b07+a[2]*b06)*d; o[14]=(a[13]*b01-a[12]*b03-a[14]*b00)*d; o[15]=(a[8]*b03-a[9]*b01+a[10]*b00)*d;
    return o;
  }
};

const MODES = [
  { id: 0, name: 'Biomes',      fld: 2, ci: 4,   unit: '' },
  { id: 1, name: 'Temperature', fld: 1, ci: 5,   unit: '°C', lo: -40, hi: 40, stops: ['#2b1b8f', '#2f7bd6', '#35c9a3', '#c8e043', '#f2a22d', '#c8301d'] },
  { id: 2, name: 'Pressure',    fld: 2, ci: 4,   unit: 'hPa', lo: 982, hi: 1038, stops: ['#2947cc', '#73b3eb', '#ede9e3', '#f29e4d', '#c72429'] },
  { id: 3, name: 'Humidity',    fld: 3, ci: 0.1, unit: 'RH', lo: 0, hi: 1, stops: ['#805c33', '#ccb880', '#c7e6e0', '#3394cc', '#0f238c'] },
  { id: 4, name: 'Wind',        fld: 4, ci: 4,   unit: 'm/s', lo: 0, hi: 15, stops: ['#0d1438', '#1a59b3', '#26bfa6', '#f2e04d', '#ff8cb3'] },
  { id: 5, name: 'Rain',        fld: 5, ci: 2,   unit: 'mm/d', lo: 0, hi: 16, stops: ['#12171f', '#194d94', '#1ab8d1', '#edf261', '#ff59d9'] },
  { id: 6, name: 'Jet stream',   fld: 6, ci: 10,  unit: 'm/s', lo: 0, hi: 75, stops: ['#0a0f33', '#264dbf', '#33ccd1', '#ffe659', '#ff59a6'] },
  { id: 7, name: 'Polar vortex',   fld: 7, ci: 1.5, unit: '10⁻⁵ s⁻¹', lo: -4.5, hi: 4.5, stops: ['#1a4dd9', '#73b8f2', '#1f1f29', '#fAa640', '#f23340'] },
  { id: 8, name: 'Ocean',       fld: 8, ci: 2,   unit: '°C', lo: -2, hi: 30, stops: ['#30123b', '#4686fb', '#1be5b5', '#a4fc3c', '#fbb938', '#e4460a'] },
  { id: 9, name: 'Carbon',      fld: 2, ci: 4,   unit: '' },
  { id: 10, name: 'Warming',    fld: 2, ci: 4,   unit: '°C vs normal', lo: -5, hi: 5, stops: ['#1d3fa8', '#5d9be0', '#eeeeee', '#f08a4b', '#b31b1b'] },
];

class Renderer {
  constructor(gl, canvas) {
    this.gl = gl; this.canvas = canvas;
    this.progs = {};
    const mk = (n, vs, fs) => (this.progs[n] = new Prog(gl, vs, fs, n));
    mk('color', GLSL_FS_VERT, GLSL_COLOR); mk('planet', GLSL_PLANET_VS, GLSL_PLANET_FS); mk('wall', GLSL_WALL_VS, GLSL_WALL_FS);
    mk('shell', GLSL_SHELL_VS, GLSL_SHELL_FS); mk('pupd', GLSL_FS_VERT, GLSL_PART_UPD); mk('pdraw', GLSL_PART_VS, GLSL_PART_FS); mk('sky', GLSL_SKY_VS, GLSL_SKY_FS); mk('samp', GLSL_FS_VERT, GLSL_SAMPLE); mk('river', GLSL_RIVER_VS, GLSL_RIVER_FS); mk('stn', GLSL_FS_VERT, GLSL_STATION);
    this.vao = gl.createVertexArray(); this.wallVao = gl.createVertexArray(); this.rivVao = gl.createVertexArray();
    this.opt = { mode: 0, clouds: true, fronts: false, jet: false, winds: true, lines: false, hl: false, storms: true, exag: 22, edges: true, rivers: true, civs: true };
    this.frame = 0;
  }
  attach(sim, idxMap, IW, IH, walls) {
    const gl = this.gl; this.sim = sim; this.IW = IW; this.IH = IH;
    const { W, H } = sim;
    this.tCol = mkTex(gl, W, H, 'u8'); this.tOv = mkTex(gl, W, H, 'u8'); this.fCol = mkFBO(gl, [this.tCol, this.tOv]);
    this.tIdx = mkTex(gl, IW, IH, 'f32', idxMap);
    this.tStA = mkTex(gl, 16, 1, 'f32'); this.tStB = mkTex(gl, 16, 1, 'f32'); this.fStn = mkFBO(gl, [this.tStA, this.tStB]);
    this.GW = 120; this.GH = 60; this.tSa = mkTex(gl, this.GW, this.GH, 'f32'); this.tSb = mkTex(gl, this.GW, this.GH, 'f32'); this.fSamp = mkFBO(gl, [this.tSa, this.tSb]);
    // walls
    this.nWalls = walls.length >> 1;
    gl.bindVertexArray(this.wallVao);
    this.wallBuf = gl.createBuffer(); GLRES.push({ b: this.wallBuf }); gl.bindBuffer(gl.ARRAY_BUFFER, this.wallBuf); gl.bufferData(gl.ARRAY_BUFFER, walls, gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.progs.wall.p, 'aW'); gl.enableVertexAttribArray(loc); gl.vertexAttribIPointer(loc, 2, gl.INT, 0, 0); gl.vertexAttribDivisor(loc, 1);
    gl.bindVertexArray(null);
    this.vmask = sim.WV - 1; this.vshift = Math.log2(sim.WV) | 0;
    this.attachRivers(sim.mesh, sim.terr);
    this.initParticles(this.partCount || 256 * 192);
  }
  initParticles(n) {
    const gl = this.gl; this.partCount = n; const PW = 256, PH = Math.ceil(n / PW); this.PW = PW; this.PH = PH; this.nPart = PW * PH;
    const mkSet = () => {
      const d = new Float32Array(PW * PH * 4); for (let i = 0; i < PW * PH; i++) { d[i*4+3] = Math.random() * 0.98; const z = Math.random()*2-1, a = Math.random()*6.2832, r = Math.sqrt(1-z*z); d[i*4] = r*Math.cos(a); d[i*4+1] = r*Math.sin(a); d[i*4+2] = z; }
      const P = [mkTex(gl, PW, PH, 'f32', d), mkTex(gl, PW, PH, 'f32', d)], V = [mkTex(gl, PW, PH, 'f32'), mkTex(gl, PW, PH, 'f32')];
      return { P, V, f: [mkFBO(gl, [P[0], V[0]]), mkFBO(gl, [P[1], V[1]])], c: 0 };
    };
    if (this.parts) for (const s of this.parts) { s.P.forEach(t => gl.deleteTexture(t)); s.V.forEach(t => gl.deleteTexture(t)); }
    this.parts = [mkSet(), mkSet()];     // 0: lower layer winds, 1: jet level
  }
  colorPass() {
    const gl = this.gl, s = this.sim, c = s.cur, o = this.opt, m = MODES[o.mode];
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fCol.f); gl.viewport(0, 0, s.W, s.H); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    this.progs.color.use().set(s.common()).set({ tPos: s.tPos, tA: s.A[c], tB: s.B[c], tC: s.C[c], tS: s.S[c], tE: s.E[s.ce], tR: s.R, tD1: s.D1, tD2: s.D2, tNbr: s.tNbr,
      tOm: s.Ocur, tAe: s.Aer, tCiv: s.tCiv, tBase: s.tBase, tV: s.V[s.ce], uOV: o.ocnV ? 1 : 0, uCivs: o.civs ? 1 : 0, uSeas: (() => { const ph = (s.simSec / 86400 / s.opt.yearDays + s.opt.startPhase) * 2 * Math.PI; return [Math.sin(ph), Math.cos(ph)]; })(), uMode: o.mode, uFld: m.fld, uCInt: o.lines ? m.ci : 0 });
    gl.bindVertexArray(this.vao); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  sample() {
    const gl = this.gl, s = this.sim, c = s.cur, n = this.GW * this.GH;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fSamp.f); gl.viewport(0, 0, this.GW, this.GH); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    this.progs.samp.use().set(s.common()).set({ tIdx: this.tIdx, tA: s.A[c], tB: s.B[c], tC: s.C[c], tS: s.S[c], tR: s.R, tPos: s.tPos, uIdxSize: [this.IW, this.IH], uGrid: [this.GW, this.GH] });
    gl.bindVertexArray(this.vao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    const a = new Float32Array(n * 4), b = new Float32Array(n * 4);
    gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.readPixels(0, 0, this.GW, this.GH, gl.RGBA, gl.FLOAT, a);
    gl.readBuffer(gl.COLOR_ATTACHMENT1); gl.readPixels(0, 0, this.GW, this.GH, gl.RGBA, gl.FLOAT, b);
    gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { a, b, GW: this.GW, GH: this.GH };
  }
  // read every station in one go: returns [{T, P, W, R, H, G, C, I}] in the order of cells
  stations(cells) {
    const gl = this.gl, s = this.sim, c = s.cur, n = Math.min(16, cells.length); if (!n) return [];
    const u = new Float32Array(16); for (let i = 0; i < n; i++) u[i] = cells[i];
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fStn.f); gl.viewport(0, 0, 16, 1); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    this.progs.stn.use().set(s.common()).set({ tA: s.A[c], tB: s.B[c], tS: s.S[c], tR: s.R, tO: s.Ocur, tE: s.E[s.ce], tPos: s.tPos, uC: u });
    gl.bindVertexArray(this.vao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    const a = new Float32Array(64), b = new Float32Array(64);
    gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.readPixels(0, 0, 16, 1, gl.RGBA, gl.FLOAT, a);
    gl.readBuffer(gl.COLOR_ATTACHMENT1); gl.readPixels(0, 0, 16, 1, gl.RGBA, gl.FLOAT, b);
    gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const out = []; for (let i = 0; i < n; i++) out.push({ T: a[i*4], P: a[i*4+1], W: a[i*4+2], R: a[i*4+3], H: b[i*4], G: b[i*4+1], C: b[i*4+2], I: b[i*4+3] });
    return out;
  }
  // screen rectangle (pixels) around a sphere of radius R at the origin, or null when it fills the view anyway
  limbBox(R) {
    const e = this.eye, d = Math.hypot(...e); if (d < R * 1.15) return null;
    const n = e.map(x => x / d), a = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    let u = [n[1]*a[2] - n[2]*a[1], n[2]*a[0] - n[0]*a[2], n[0]*a[1] - n[1]*a[0]]; const ul = Math.hypot(...u); u = u.map(x => x / ul);
    const v = [n[1]*u[2] - n[2]*u[1], n[2]*u[0] - n[0]*u[2], n[0]*u[1] - n[1]*u[0]], cz = R * R / d, rl = R * Math.sqrt(1 - (R * R) / (d * d)), V = this.VP;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let k = 0; k < 24; k++) {
      const t = k / 24 * 6.2832, cs = Math.cos(t) * rl, sn = Math.sin(t) * rl, p = [0, 1, 2].map(j => n[j] * cz + u[j] * cs + v[j] * sn);
      const w = V[3]*p[0] + V[7]*p[1] + V[11]*p[2] + V[15]; if (w <= 0) return null;
      const x = (V[0]*p[0] + V[4]*p[1] + V[8]*p[2] + V[12]) / w, y = (V[1]*p[0] + V[5]*p[1] + V[9]*p[2] + V[13]) / w;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    const W = this.vw, H = this.vh, px = v => Math.round((v * 0.5 + 0.5) * W), py = v => Math.round((v * 0.5 + 0.5) * H);
    const X0 = Math.max(0, px(x0) - 6), Y0 = Math.max(0, py(y0) - 6), X1 = Math.min(W, px(x1) + 6), Y1 = Math.min(H, py(y1) + 6);
    return X1 > X0 && Y1 > Y0 ? [X0, Y0, X1 - X0, Y1 - Y0] : [0, 0, 0, 0];
  }
  updateParticles(dtVis) {
    const gl = this.gl, s = this.sim, c = s.cur; this.frame++;
    const run = (set, tex, minSp, jet, life, vs) => {
      const n = 1 - set.c;
      gl.bindFramebuffer(gl.FRAMEBUFFER, set.f[n].f); gl.viewport(0, 0, this.PW, Math.min(this.PH, Math.ceil(this.PH * (this.pFrac || 1)) + 1));   // only the streaks being drawn gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
      this.progs.pupd.use().set(s.common()).set({ tP: set.P[set.c], tIdx: this.tIdx, tPos: s.tPos, tW: tex, uIdxSize: [this.IW, this.IH], uVis: dtVis, uFrame: this.frame % 997, uMinSp: minSp, uLife: life, uJet: jet, uVScale: vs || 1 });
      gl.bindVertexArray(this.vao); gl.drawArrays(gl.TRIANGLES, 0, 3); set.c = n;
    };
    if (this.opt.mode === 8) run(this.parts[0], s.Ocur, 0.5, 2, 260, 40);     // ocean view: streaks follow the currents (sped up ×30)
    else run(this.parts[0], s.B[c], 0.0, 0, 200);
    if (this.opt.jet) run(this.parts[1], s.C[c], 26.0, 1, 170);
  }
  setCamera(cam, w, h) {
    this.cam = cam; this.vw = w; this.vh = h;
    const d = cam.dist, ce = Math.cos(cam.lat), eye = [d*ce*Math.cos(cam.lon), d*ce*Math.sin(cam.lon), d*Math.sin(cam.lat)];
    const v = M4.look(eye, cam.tgt || [0, 0, 0], cam.up || [0, 0, 1]); const asp = w / h;   // cinematic shots aim off-centre (cam.tgt/up)
    this.fov = asp < 1 ? 2 * Math.atan(Math.tan(0.35) / Math.max(asp, 0.45)) : 0.7;
    const P = M4.persp(this.fov, w / h, cam.tgt ? 0.01 : Math.max(0.01, d - 1.14), d + 1.4);
    this.VP = M4.mul(P, v.m); this.invVP = M4.inv(this.VP); this.eye = eye;
    const L = [eye[0]/d*0.55 - v.right[0]*0.62 + v.up[0]*0.55, eye[1]/d*0.55 - v.right[1]*0.62 + v.up[1]*0.55, eye[2]/d*0.55 - v.right[2]*0.62 + v.up[2]*0.55];
    const ll = Math.hypot(...L); this.L = L.map(x => x / ll);
  }
  // river ribbons: built once per world; only the flow per vertex changes (as the climate moves the rain around)
  attachRivers(m, tr) {
    const gl = this.gl; this.nRiv = 0; if (!tr.down) return;
    const { pos } = m, lvl = tr.lvl, cells = [], vb = [];
    const unit = (x, y, z) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
    const piece = (A, B, L, cell) => {
      const M = unit(A[0] + B[0], A[1] + B[1], A[2] + B[2]), d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
      const n = unit(d[1] * M[2] - d[2] * M[1], d[2] * M[0] - d[0] * M[2], d[0] * M[1] - d[1] * M[0]);
      for (const [P, s, e] of [[A, -1, -1], [A, 1, -1], [B, 1, 1], [A, -1, -1], [B, 1, 1], [B, -1, 1]]) { vb.push(P[0], P[1], P[2], n[0], n[1], n[2], s, e, L); cells.push(cell); }
    };
    // each cell draws its own stretch, edge to edge: in from its biggest tributary, out toward the next cell down
    // (smoother than centre-to-centre); smaller tributaries join halfway along it
    const C = i => [pos[i*3], pos[i*3+1], pos[i*3+2]], mid = (i, j) => unit(pos[i*3] + pos[j*3], pos[i*3+1] + pos[j*3+1], pos[i*3+2] + pos[j*3+2]);
    const ups = new Map(); for (const i of tr.order) { const j = tr.down[i]; if (j >= 0 && tr.acc[i] >= 2 && tr.elev[i] > 0) { if (!ups.has(j)) ups.set(j, []); ups.get(j).push(i); } }
    for (const i of tr.order) {
      const j = tr.down[i]; if (j < 0 || tr.elev[i] <= 0 || tr.acc[i] < 2) continue;
      const out = mid(i, j), U = (ups.get(i) || []).sort((a, b) => tr.acc[b] - tr.acc[a]);
      const inn = U.length ? mid(U[0], i) : C(i); piece(inn, out, lvl[i], i);
      const half = unit(inn[0] + out[0], inn[1] + out[1], inn[2] + out[2]);
      for (let k = 1; k < U.length; k++) piece(mid(U[k], i), half, lvl[i], U[k]);
    }
    this.nRiv = cells.length; if (!this.nRiv) return;
    this.rivCell = Int32Array.from(cells); this.rivQ = new Float32Array(this.nRiv); this.rivDown = tr.down; this.rivOrder = tr.order; this.rivLand = tr.elev;
    this.rivCellAng = Math.sqrt(4 * Math.PI / m.N);
    gl.bindVertexArray(this.rivVao);
    const b = gl.createBuffer(); GLRES.push({ b }); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vb), gl.STATIC_DRAW);
    const p = this.progs.river.p, at = (nm, n, off) => { const l = gl.getAttribLocation(p, nm); if (l < 0) return; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 36, off); };
    at('aC', 3, 0); at('aN', 3, 12); at('aSE', 2, 24); at('aL', 1, 32);
    this.rivQBuf = gl.createBuffer(); GLRES.push({ b: this.rivQBuf }); gl.bindBuffer(gl.ARRAY_BUFFER, this.rivQBuf); gl.bufferData(gl.ARRAY_BUFFER, this.rivQ, gl.DYNAMIC_DRAW);
    const lq = gl.getAttribLocation(p, 'aQ'); if (lq >= 0) { gl.enableVertexAttribArray(lq); gl.vertexAttribPointer(lq, 1, gl.FLOAT, false, 0, 0); }
    gl.bindVertexArray(null);
    const ro = new Float32Array(m.N).fill(0.45); this.riverRunoff(ro);       // until the climate is known: even rain everywhere
  }
  // runoff per cell (in units of 1000 mm/yr over one cell) → water carried downstream → ribbon widths
  riverRunoff(ro, frozen) {
    if (!this.nRiv) return; const gl = this.gl, Q = Float32Array.from(ro), down = this.rivDown, ord = this.rivOrder;
    for (let q = ord.length - 1; q >= 0; q--) { const i = ord[q], j = down[i]; if (j >= 0) Q[j] += Q[i]; }
    for (let v = 0; v < this.nRiv; v++) { const c = this.rivCell[v]; this.rivQ[v] = frozen && frozen[c] ? 0 : Q[c]; }   // frozen over: hidden under snow and ice
    gl.bindBuffer(gl.ARRAY_BUFFER, this.rivQBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.rivQ);
  }
  draw() {
    const gl = this.gl, s = this.sim, c = s.cur, o = this.opt, P = this.progs, stepR = o.exag * 450 / 6.371e6;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.vw, this.vh);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const sky = { uInvVP: this.invVP, uCam: this.eye, uL: this.L };
    gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    const geo = { uVP: this.VP, uMask: s.mask, uShift: s.shift, uVMask: this.vmask, uVShift: this.vshift, uStepR: stepR, uL: this.L, uCam: this.eye };
    P.planet.use().set(geo).set({ tPos: s.tPos, tVP: s.tVP, tCV: s.tCV, tCol: this.tCol, tOv: this.tOv, uEdge: o.edges ? 1 : 0, uLines: o.lines ? 1 : 0, uShadow: o.clouds ? 1 : 0 });
    gl.bindVertexArray(this.vao); gl.drawArrays(gl.TRIANGLES, 0, 3 * s.mesh.N);
    if (this.nWalls) {
      P.wall.use().set(geo).set({ tPos: s.tPos, tVP: s.tVP, tCV: s.tCV, tNbr: s.tNbr, tCol: this.tCol });
      gl.bindVertexArray(this.wallVao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.nWalls);
    }
    if (o.rivers && this.nRiv && !this.lite) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      P.river.use().set({ uVP: this.VP, uCam: this.eye, uStepR: stepR, uCell: this.rivCellAng, uPxScale: 2 * Math.tan(this.fov / 2) / this.vh, uPx: 1.1 * (this.dpr || 1), uThr: 1.6 });
      gl.bindVertexArray(this.rivVao); gl.drawArrays(gl.TRIANGLES, 0, this.nRiv);
      gl.disable(gl.BLEND); gl.depthMask(true);
    }
    // starfield after the planet, at the far plane: the depth test skips every pixel the globe already covers
    gl.depthMask(false); P.sky.use().set(sky).set({ uPass: 0 }); gl.bindVertexArray(this.vao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    // translucent layers
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    const shell = (kind, alpha) => {
      P.shell.use().set(geo).set({ tPos: s.tPos, tVP: s.tVP, tCV: s.tCV, tCol: this.tCol, tOv: this.tOv, tC: s.C[c], tR: s.R, tAe: s.Aer, uKind: kind, uAlpha: alpha });
      gl.bindVertexArray(this.vao); gl.drawArrays(gl.TRIANGLES, 0, 3 * s.mesh.N);
    };
    if (o.clouds) shell(0, 1);
    if (o.fronts) shell(2, 1);
    if (o.jet) shell(1, 1);
    // particles (additive)
    if (o.winds) {
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      const pxScale = 2 * Math.tan(this.fov / 2) / this.vh;
      const drawSet = (set, R, trail, px, jet) => {
        P.pdraw.use().set({ uVP: this.VP, uCam: this.eye, tP: set.P[set.c], tV: set.V[set.c], uR: R, uTrail: trail, uPx: px, uPxScale: pxScale, uJet: jet });
        gl.bindVertexArray(this.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.floor((jet === 1 ? this.nPart / 5 : this.nPart) * (this.pFrac || 1)));
      };
      if (o.mode === 8) drawSet(this.parts[0], 1.012, 3200, 1.2 * (this.dpr || 1), 2);
      else drawSet(this.parts[0], 1.0185, 16000, 1.15 * (this.dpr || 1), 0);
      if (o.jet) drawSet(this.parts[1], 1.0445, 9000, 1.1 * (this.dpr || 1), 1);
    }
    // atmosphere rim
    gl.blendFunc(gl.ONE, gl.ONE); gl.disable(gl.DEPTH_TEST);
    const sc = this.limbBox(1.08); if (sc) { gl.enable(gl.SCISSOR_TEST); gl.scissor(sc[0], sc[1], sc[2], sc[3]); }   // only shade pixels near the planet
    P.sky.use().set(sky).set({ uPass: 1 }); gl.bindVertexArray(this.vao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND); gl.depthMask(true);
  }
}
