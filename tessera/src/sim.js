/* ───────────── Simulation orchestration ───────────── */
const RE_M = 6.371e6;
class Sim {
  constructor(gl, mesh, terr, opt) {
    this.gl = gl; this.mesh = mesh; this.terr = terr; this.opt = opt = Object.assign({ yearDays: 120, startPhase: 0.75, seed: 1 }, opt || {});
    const N = mesh.N;
    this.W = Math.max(256, pow2ceil(Math.ceil(Math.sqrt(N)))); this.H = Math.ceil(N / this.W);
    this.shift = Math.log2(this.W) | 0; this.mask = this.W - 1;
    this.WV = pow2ceil(Math.ceil(Math.sqrt(mesh.NV))); this.HV = Math.ceil(mesh.NV / this.WV);
    const dm = RE_M * Math.sqrt(16 * Math.PI / (Math.sqrt(3) * N)) / Math.sqrt(3);
    this.dm = dm; this.dt = Math.min(900, Math.max(60, 0.5 * dm / 65));
    this.par = { alphaX: 0.06, stab: 30, ks: 0.012, kv: 0.05, seaSST: 31, warm: 8, evap: 6.0e-8, conv: 1, tauR: 10, lat: 0.35, tauX: 8, tauXz: 1.0, oro: 1.0, oroT: 1.0, noise: 4, kd: 0.25, tauU: 1.5, fric: 2, fricU: 1 / 30, stKd: 18, stF0: 0.6, stTau: 12, stCT: 0.8, stTauT: 10, stCpl: 1, oGH: 400, oH: 400, oR: 1 / 8, oK: 0.04, oTau: 1, oHe: 25, oRe: 3e-5, upw: 0.06, aeDays: 40, iceB: 0.0018, iceL: 0.008, seaW: 0, seaMix: 30, gh0: 1.5, stormIn: (() => { const v = parseFloat(new URLSearchParams(location.search).get('storm')); return isFinite(v) ? Math.max(0, Math.min(2, v)) : 1; })(), iceEdge: 20 };
    this.cur = 0; this.ce = 0; this.steps = 0; this.simSec = 0; this.climAccum = 0;
    this._upload();
    this._programs();
    this.reset(opt.startPhase);
  }
  _upload() {
    const gl = this.gl, m = this.mesh, { W, H, WV, HV } = this, N = m.N;
    const pos = new Float32Array(W * H * 4), g0 = new Float32Array(W * H * 4), g1 = new Float32Array(W * H * 4), nbr = new Int32Array(W * H * 4), cv = new Int32Array(W * H * 4);
    for (let i = 0; i < N; i++) {
      pos[i*4] = m.pos[i*3]; pos[i*4+1] = m.pos[i*3+1]; pos[i*4+2] = m.pos[i*3+2]; pos[i*4+3] = this.terr.elev[i];
      g0[i*4] = m.g[i*6]; g0[i*4+1] = m.g[i*6+1]; g0[i*4+2] = m.g[i*6+2]; g0[i*4+3] = m.area[i];
      g1[i*4] = m.g[i*6+3]; g1[i*4+1] = m.g[i*6+4]; g1[i*4+2] = m.g[i*6+5];
      nbr[i*4] = m.nbr[i*3]; nbr[i*4+1] = m.nbr[i*3+1]; nbr[i*4+2] = m.nbr[i*3+2];
      cv[i*4] = m.tv[i*3]; cv[i*4+1] = m.tv[i*3+1]; cv[i*4+2] = m.tv[i*3+2];
    }
    const vp = new Float32Array(WV * HV * 4);
    for (let i = 0; i < m.NV; i++) { vp[i*4] = m.vp[i*3]; vp[i*4+1] = m.vp[i*3+1]; vp[i*4+2] = m.vp[i*3+2]; }
    this.tPos = mkTex(gl, W, H, 'f32', pos); this.tG0 = mkTex(gl, W, H, 'f32', g0); this.tG1 = mkTex(gl, W, H, 'f32', g1);
    this.tNbr = mkTex(gl, W, H, 'i32', nbr); this.tCV = mkTex(gl, W, H, 'i32', cv); this.tVP = mkTex(gl, WV, HV, 'f32', vp);
    const T = () => mkTex(gl, W, H, 'f32');
    this.A = [T(), T()]; this.B = [T(), T()]; this.C = [T(), T()]; this.S = [T(), T()]; this.E = [T(), T()]; this.V = [T(), T()];   // V: living biomes (trees, grass, unused, leaf-out)
    this.R = T(); this.RD = T(); this.D1 = T(); this.D2 = T(); this.D3 = T();
    this.O = [T(), T()]; this.fO = [mkFBO(gl, [this.O[0]]), mkFBO(gl, [this.O[1]])];
    this.Om = [T(), T()]; this.fOm = [mkFBO(gl, [this.Om[0]]), mkFBO(gl, [this.Om[1]])]; this.om = 0;
    this.tCiv = mkTex(gl, this.W, this.H, 'u8'); this.ghk = 0; this.tEn = mkTex(gl, this.W, this.H, 'f32'); this.enso = 0; this.tBase = mkTex(gl, this.W, this.H, 'f32');   // warming view: this place's normal temperature for the date (x) and whether it is known yet (y)   // El Niño pattern (x: SST push per unit of the index) and the index itself     // civilisation land use (rgb colour, a footprint) and CO2 greenhouse push [K]
    this.tPick = mkTex(gl, 8, 1, 'f32'); this.fPick = mkFBO(gl, [this.tPick]); this.pickBuf = new Float32Array(32);
    this.Ae = [T(), T()]; this.fAe = [mkFBO(gl, [this.Ae[0]]), mkFBO(gl, [this.Ae[1]])]; this.ae = 0; this.volc = null;   // volcanic aerosol optical depth   // smoothed current   // ocean: O[0] is current; O[1] is scratch
    this.fInit = mkFBO(gl, [this.A[0], this.B[0], this.C[0], this.S[0]]);
    this.fInitE = [mkFBO(gl, [this.E[0], this.V[0]]), mkFBO(gl, [this.E[1], this.V[1]])];
    this.fP1 = [mkFBO(gl, [this.A[1], this.S[1], this.R, this.RD]), mkFBO(gl, [this.A[0], this.S[0], this.R, this.RD])];
    this.fP2 = [mkFBO(gl, [this.B[1], this.C[1]]), mkFBO(gl, [this.B[0], this.C[0]])];
    this.fD3 = mkFBO(gl, [this.D3]); this.fD1 = mkFBO(gl, [this.D1]); this.fD2 = mkFBO(gl, [this.D2]);
    // reduction chain (global mean of ps)
    this.red = []; let w = W, h = H;
    while (w > 1 || h > 1) { const nw = Math.ceil(w / 16), nh = Math.ceil(h / 16); const t = mkTex(gl, nw, nh, 'f32'); this.red.push({ tex: t, fbo: mkFBO(gl, [t]), w: nw, h: nh, iw: w, ih: h }); w = nw; h = nh; }
    this.tMass = this.red[this.red.length - 1].tex;
    this.NB = 90; this.tZon = mkTex(gl, this.NB, 1, 'f32'); this.tZon2 = mkTex(gl, this.NB, 1, 'f32'); this.fZon = mkFBO(gl, [this.tZon, this.tZon2]);
    this.tSt = [mkTex(gl, 2, 2, 'f32'), mkTex(gl, 2, 2, 'f32')]; this.fSt = this.tSt.map(t => mkFBO(gl, [t])); this.cs = 0; this.kick = 0;
    this.zonOK = !!gl.getExtension('EXT_float_blend');
  }
  _programs() {
    const gl = this.gl, mk = (n, fs) => new Prog(gl, GLSL_FS_VERT, fs, n);
    this.pInit = mk('init', GLSL_INIT); this.pInitE = mk('initE', GLSL_INIT_E); this.pTh = mk('thermo', GLSL_THERMO);
    this.pMom = mk('mom', GLSL_MOM); this.pClim = mk('clim', GLSL_CLIM); this.pD0 = mk('diag0', GLSL_DIAG0); this.pD1 = mk('diag1', GLSL_DIAG1); this.pD2 = mk('diag2', GLSL_DIAG2); this.pR0 = mk('red0', GLSL_RED0); this.pR = mk('red', GLSL_RED);
    this.vao = gl.createVertexArray(); this.pZ = new Prog(gl, GLSL_ZVS, GLSL_ZFS, 'zon'); this.pSt = new Prog(gl, GLSL_FS_VERT, GLSL_STRAT, 'strat'); this.pOU = mk('ocnU', GLSL_OCN_U); this.pOH = mk('ocnH', GLSL_OCN_H); this.pOM = mk('ocnM', GLSL_OCN_M); this.pAe = mk('aero', GLSL_AERO); this.pPick = mk('pick', GLSL_PICK);
  }
  massFix() {
    const gl = this.gl, c = this.cur; let first = true;
    for (const r of this.red) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, r.fbo.f); gl.viewport(0, 0, r.w, r.h);
      gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
      if (first) { this.pR0.use().set(this.common()).set({ tA: this.A[c], tG0: this.tG0, tRD: this.RD, uBlock: 16, uInSize: [r.iw, r.ih] }); first = false; }
      else this.pR.use().set({ tIn: prev, uBlock: 16, uInSize: [r.iw, r.ih] });
      gl.bindVertexArray(this.vao); gl.drawArrays(gl.TRIANGLES, 0, 3); var prev = r.tex;
    }
  }
  zonal() {
    const gl = this.gl, c = this.cur;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fZon.f); gl.viewport(0, 0, this.NB, 1);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.disable(gl.DEPTH_TEST);
    this.pZ.use().set({ tA: this.A[c], tB: this.B[c], tC: this.C[c], tG0: this.tG0, tPos: this.tPos, uMask: this.mask, uShift: this.shift, uN: this.mesh.N, uNB: this.NB });
    gl.bindVertexArray(this.vao); gl.drawArrays(gl.POINTS, 0, this.mesh.N); gl.disable(gl.BLEND);
  }
  ocean(n, dt = this.dt, allM = false) {
    const P = this.par, u = { tPos: this.tPos, tG0: this.tG0, tG1: this.tG1, tNbr: this.tNbr, tB: this.B[n], uDt: dt, uGH: P.oGH, uHo: P.oH, uRo: P.oR / 86400, uKo: Math.min(0.3, P.oK * dt / 900), uTau: P.oTau };   // lateral friction per unit time, so longer ocean steps are not slicker
    this.pass(this.pOU, this.fO[1], Object.assign({ tO: this.O[0] }, u));
    this.pass(this.pOH, this.fO[0], Object.assign({ tO: this.O[1] }, u));
    if (!allM && this.steps % 2) return;   // the 8-day running mean and up/downwelling only need every other step
    const md = allM ? dt : 2 * dt;
    const m = 1 - this.om; this.pass(this.pOM, this.fOm[m], { tO: this.O[0], tOm: this.Om[this.om], tPos: this.tPos, tG0: this.tG0, tG1: this.tG1, tNbr: this.tNbr, tS: this.S[n], tA: this.A[n], tB: this.B[n], uTau: P.oTau, uHe: P.oHe, uRe: P.oRe, uA: md / (8 * 86400) }); this.om = m;
  }
  // Ocean-only spin-up under the current winds: gyres take ~2 months to form from rest, so at boot we run just the
  // (cheap) ocean passes, 15-min steps (30-min steps overshoot ~7x). Returns iterations done.
  spinOcean(iters) { for (let i = 0; i < iters; i++) this.ocean(this.cur, 900, true); return iters; }
  // a big eruption: ~2 days of injection at the vent, enough sulfate for a global-mean optical depth of ~0.3 once it has spread
  erupt(p, rate = 10) { this.volc = [p[0], p[1], p[2], rate, this.simSec + 2 * 86400]; this.aeLive = this.simSec + (2 + 10 * this.par.aeDays) * 86400; }
  setBase(data) { const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, this.tBase); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.W, this.H, gl.RGBA, gl.FLOAT, data); }
  setEnso(data) { const b = this.enBuf || (this.enBuf = new Float32Array(this.W * this.H * 4)); for (let i = 0; i < b.length; i += 4) b[i] = data[i]; this.upEn(); }
  setDome(h, cx, cy, cz, r) { const b = this.enBuf || (this.enBuf = new Float32Array(this.W * this.H * 4)), P = this.mesh.pos;   // h: 0 north, 1 south; r: radius [rad]
    for (let i = 0; i < this.mesh.N; i++) { const z = P[i*3+2]; if ((z >= 0) !== (h === 0)) continue; const d = Math.acos(Math.max(-1, Math.min(1, P[i*3]*cx + P[i*3+1]*cy + z*cz))); b[i*4+3] = r > 0 ? Math.exp(-(d / r) * (d / r)) : 0; } this.upEn(); }
  upEn() { const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, this.tEn); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.W, this.H, gl.RGBA, gl.FLOAT, this.enBuf); }
  // the slowly drifting random heating patches change only every 2.5 days: work them out here once, not on the GPU every step
  noiseFields() {
    const k = Math.floor(this.days / 2.5); if (k === this.nzK) return; this.nzK = k;
    const b = this.enBuf || (this.enBuf = new Float32Array(this.W * this.H * 4)), P = this.mesh.pos, fr = x => x - Math.floor(x);
    const h13 = (x, y, z) => { x = fr(x * 0.1031); y = fr(y * 0.1031); z = fr(z * 0.1031); const d = x * (z + 31.32) + y * (y + 31.32) + z * (x + 31.32); x += d; y += d; z += d; return fr((x + y) * z); };
    const vn = (x, y, z) => { const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z); let fx = x - ix, fy = y - iy, fz = z - iz; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
      const L = (a, c, t) => a + (c - a) * t;
      return L(L(L(h13(ix, iy, iz), h13(ix + 1, iy, iz), fx), L(h13(ix, iy + 1, iz), h13(ix + 1, iy + 1, iz), fx), fy), L(L(h13(ix, iy, iz + 1), h13(ix + 1, iy, iz + 1), fx), L(h13(ix, iy + 1, iz + 1), h13(ix + 1, iy + 1, iz + 1), fx), fy), fz); };
    for (let i = 0; i < this.mesh.N; i++) { const x = P[i*3] * 4.2, y = P[i*3+1] * 4.2, z = P[i*3+2] * 4.2; b[i*4+1] = vn(x, y, z + k * 17.3); b[i*4+2] = vn(x, y, z + (k + 1) * 17.3); }
    this.upEn();
  }
  setCiv(data) { const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, this.tCiv); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.W, this.H, gl.RGBA, gl.UNSIGNED_BYTE, data); }
  // save / resume: the full prognostic state as plain arrays
  snapshot() {
    const c = this.cur, rd = t => this.readTex(t);
    return { tex: { A: rd(this.A[c]), B: rd(this.B[c]), C: rd(this.C[c]), S: rd(this.S[c]), E: rd(this.E[this.ce]), V: rd(this.V[this.ce]), O: rd(this.O[0]), Om: rd(this.Om[this.om]), Ae: rd(this.Ae[this.ae]), St: this.readSmall(this.tSt[this.cs], 2, 2) },
      sc: { days: this.days, steps: this.steps, simSec: this.simSec, climAccum: this.climAccum, volc: this.volc, aeLive: this.aeLive, stT: this.stT, startPhase: this.opt.startPhase, yearDays: this.opt.yearDays, W: this.W, H: this.H } };
  }
  readSmall(tex, w, h) { const gl = this.gl, f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); const o = new Float32Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, o); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f); return o; }
  restore(snap) {
    const gl = this.gl, { tex, sc } = snap; if (sc.W !== this.W || sc.H !== this.H) throw new Error('save is from a different grid');
    const up = (t, d, w = this.W, h = this.H) => { gl.bindTexture(gl.TEXTURE_2D, t); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.FLOAT, d); };
    this.cur = 0; this.ce = 0; this.om = 0; this.ae = 0; this.cs = 0;
    if (!tex.V) this.pass(this.pInitE, this.fInitE[0], { tPos: this.tPos, tS: this.S[0] });   // older save: biomes start from the climate
    else up(this.V[0], tex.V);
    up(this.A[0], tex.A); up(this.B[0], tex.B); up(this.C[0], tex.C); up(this.S[0], tex.S); up(this.E[0], tex.E); up(this.O[0], tex.O); up(this.Om[0], tex.Om); up(this.Ae[0], tex.Ae); up(this.tSt[0], tex.St, 2, 2);
    Object.assign(this, { steps: sc.steps, simSec: sc.simSec, climAccum: sc.climAccum, volc: sc.volc, aeLive: sc.aeLive, stT: sc.stT });
    this.opt.startPhase = sc.startPhase; this.opt.yearDays = sc.yearDays; this.diag();
  }
  get Aer() { return this.Ae[this.ae]; }
  get Ocur() { return this.Om[this.om]; }
  strat() {
    const gl = this.gl, P = this.par, n = 1 - this.cs, dt = this.simSec - (this.stT || 0); this.stT = this.simSec;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fSt[n].f); gl.viewport(0, 0, 2, 2); gl.disable(gl.BLEND);
    this.pSt.use().set({ tZon: this.tZon, tZon2: this.tZon2, tSt: this.tSt[this.cs], uNB: this.NB, uDt: Math.max(dt, 0), uSD: this.decl()[0], uKick: this.kick, uDay: this.days, uRamp: Math.min(1, Math.max(0, (this.days - 30) / 20)),
      uSP: [P.stKd, P.stF0, P.stTau, P.stCT], uSP2: [P.stTauT, 0, 0, 0] });
    gl.bindVertexArray(this.vao); gl.drawArrays(gl.TRIANGLES, 0, 3); this.cs = n; this.kick = 0;
  }
  initStrat() {
    const gl = this.gl, wn = -this.decl()[0] / 0.3978, d = new Float32Array([18 + 42 * wn, 0, 3, 30, 18 - 42 * wn, 0, 3, 30, 3, 0.25, 0, 21, 3, 0.25, 0, 21]);
    for (const t of this.tSt) { gl.bindTexture(gl.TEXTURE_2D, t); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 2, 2, gl.RGBA, gl.FLOAT, d); }
    this.stT = this.simSec;
  }
  // [N, S] stratospheric vortex state: {u: vortex wind m/s, warm: polar warming K, flux: wave flux, u3: 55–70° jet-level wind}
  readStrat() {
    const gl = this.gl, f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tSt[this.cs], 0);
    const o = new Float32Array(16); gl.readPixels(0, 0, 2, 2, gl.RGBA, gl.FLOAT, o);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f);
    return [0, 1].map(h => ({ u: o[h * 4], warm: o[h * 4 + 1], flux: o[h * 4 + 2], u3: o[h * 4 + 3], clim: o[8 + h * 4], winter: (h ? 1 : -1) * this.decl()[0] / 0.3978 }));
  }
  dispose() { for (const k in this) if (this[k] instanceof Prog) this.gl.deleteProgram(this[k].p); }
  common() { return { uMask: this.mask, uShift: this.shift, uN: this.mesh.N }; }
  pass(prog, fbo, uni) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.f); gl.viewport(0, 0, this.W, this.H);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    prog.use().set(this.common()).set(uni);
    gl.bindVertexArray(this.vao); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  decl() { const ph = (this.simSec / 86400 / this.opt.yearDays + this.opt.startPhase) * 2 * Math.PI; const d = 23.44 * Math.PI / 180 * Math.sin(ph); return [Math.sin(d), Math.cos(d), d]; }
  get days() { return this.simSec / 86400; }
  reset(startPhase) {
    if (startPhase !== undefined) this.opt.startPhase = startPhase;
    this.simSec = 0; this.steps = 0; this.cur = 0; this.ce = 0; this.climAccum = 0; this.bioAcc = 0;
    const rng = mulberry32(this.opt.seed * 977 + 5), waves = [];
    for (let i = 0; i < 8; i++) {
      let x = rng() * 2 - 1, y = rng() * 2 - 1, z = rng() * 2 - 1; const l = Math.hypot(x, y, z) || 1, k = 6 + rng() * 7;
      waves.push(x / l * k, y / l * k, z / l * k, rng() * 6.283);
    }
    const [sD, cD] = this.decl();
    this.pass(this.pInit, this.fInit, { tPos: this.tPos, uSD: sD, uCD: cD, uWaves: new Float32Array(waves) });
    this.pass(this.pInitE, this.fInitE[0], { tPos: this.tPos, tS: this.S[0] });
    this.aeLive = 0; this.volc = null;
    for (const f of this.fO.concat(this.fOm, this.fAe)) { this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, f.f); this.gl.clearColor(0, 0, 0, 0); this.gl.clear(this.gl.COLOR_BUFFER_BIT); }
    this.initStrat();
    this.diag();
  }
  step() {
    const [sD, cD] = this.decl(), P = this.par, c = this.cur, n = 1 - c;
    if (this.steps % 4 === 0 || this.steps === 1) { this.massFix(); if (this.zonOK && (this.steps % 16 === 0 || this.steps === 1)) { this.zonal(); this.strat(); } }   // zonal means feed slow (days) relaxations: every 4 h is plenty
    if (P.noise > 0) this.noiseFields();
    if (this.volc && this.simSec > this.volc[4]) this.volc = null;
    // the aerosol pass only runs while a veil can exist (≈10 settling times after the last eruption)
    if (this.aeLive && !this.volc && this.simSec > this.aeLive) { this.aeLive = 0; for (const f of this.fAe) { this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, f.f); this.gl.clearColor(0, 0, 0, 0); this.gl.clear(this.gl.COLOR_BUFFER_BIT); } }
    if (this.aeLive) { const v = this.volc, m = 1 - this.ae;     // volcanic veil (P.aeDays e-folding: a third of this 120-day year ≈ Pinatubo's ~1 yr)
      this.pass(this.pAe, this.fAe[m], { tAe: this.Ae[this.ae], tPos: this.tPos, tC: this.C[c], tG0: this.tG0, tG1: this.tG1, tNbr: this.tNbr, uDt: this.dt, uDecay: 1 / (P.aeDays * 86400), uVolc: v ? [v[0], v[1], v[2], v[3] * this.dt / 3600] : [0, 0, 1, 0] }); this.ae = m; }
    this.pass(this.pTh, this.fP1[c], { tAe: this.Ae[this.ae], tPos: this.tPos, tG0: this.tG0, tG1: this.tG1, tNbr: this.tNbr, tA: this.A[c], tB: this.B[c], tC: this.C[c], tS: this.S[c], tE: this.E[this.ce], tMass: this.tMass, tO: this.Om[this.om], uUpw: P.upw, uGHK: this.ghk + P.gh0, tEn: this.tEn, uEnso: this.enso, uDome: this.domeAmp || [0, 0], uIceF: Math.min(3, Math.max(1, Math.sqrt(365 / this.opt.yearDays))), uIceB: P.iceB, uIceL: P.iceL, uSeaW: P.seaW, uSeaMix: 1 / (P.seaMix * 86400), uIceEdge: 1 / (P.iceEdge * 86400), uStormIn: P.stormIn, tZon: this.tZon, tSt: this.tSt[this.cs], uCpl: this.zonOK ? P.stCpl : 0, uPoke: this.pk ? this.pk.slice(0, 4) : [0, 0, 1, 0], uPA: this.pk ? this.pk.slice(4, 8) : [0, 0, 0, 0], uNB: this.NB, uXz: this.zonOK ? 1 / (P.tauXz * 86400) : 0, uMfix: (this.steps % 4 === 0) ? 1 : 0, uEfix: this.steps > 0 ? 1 : 0, uTauR: P.tauR, uLat: P.lat, uXr: 1/(P.tauX*86400),
      uDt: this.dt, uSD: sD, uCD: cD, uOroT: P.oroT, uDay: this.days, uNoise: P.noise, uAlphaX: P.alphaX, uStab: P.stab, uKS: P.ks, uSeaSST: P.seaSST, uWarm: P.warm, uEvap: P.evap, uConv: P.conv });
    this.pass(this.pMom, this.fP2[c], { tPos: this.tPos, tG0: this.tG0, tG1: this.tG1, tNbr: this.tNbr, tA: this.A[n], tB: this.B[c], tC: this.C[c], tRD: this.RD, tZon: this.tZon, tSt: this.tSt[this.cs], uCpl: this.zonOK ? P.stCpl : 0, uNB: this.NB, uSD: sD, uUz: this.zonOK ? 1 / (P.tauU * 86400) : 0,
      uDt: this.dt, uKD: P.kd, uKV: P.kv, uOro: P.oro, uFric: P.fric, uFricU: P.fricU });
    this.ocean(n);
    this.pk = null; this.cur = n; this.steps++; this.simSec += this.dt; this.climAccum += this.dt;
    if (this.climAccum >= this.dt * 8) this.climate();
  }
  climate() {
    const ce = this.ce, ne = 1 - ce, c = this.cur;
    const tau = Math.max(this.opt.yearDays * 1.5, 180) * 86400;      // climate memory: biomes see years, not seasons
    this.bioAcc = (this.bioAcc || 0) + this.climAccum;
    const bio = this.bioAcc >= this.opt.yearDays / 12 * 86400, dtB = this.bioAcc; if (bio) { this.bioAcc = 0; this.bioN = (this.bioN || 0) + 1; }
    this.pass(this.pClim, this.fInitE[ne], { tPos: this.tPos, tA: this.A[c], tS: this.S[c], tR: this.R, tE: this.E[ce], tCiv: this.tCiv, tV: this.V[ce], tNbr: this.tNbr, uBio: bio ? 1 : 0, uDtB: dtB, uDtc: this.climAccum, uTau: tau, uTauV: 15 * 86400 });
    this.ce = ne; this.climAccum = 0;
  }
  diag() {
    const c = this.cur;
    this.pass(this.pD0, this.fD3, { tNbr: this.tNbr, tA: this.A[c] });
    this.pass(this.pD1, this.fD1, { tPos: this.tPos, tG0: this.tG0, tG1: this.tG1, tNbr: this.tNbr, tA: this.A[c], tB: this.B[c], tC: this.C[c], tTh: this.D3 });
    this.pass(this.pD2, this.fD2, { tPos: this.tPos, tG0: this.tG0, tG1: this.tG1, tNbr: this.tNbr, tA: this.A[c], tB: this.B[c], tD: this.D1, tTh: this.D3 });
  }
  // read a full RGBA32F texture back (testing / probing)
  readTex(tex) {
    const gl = this.gl, f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const out = new Float32Array(this.W * this.H * 4); gl.readPixels(0, 0, this.W, this.H, gl.RGBA, gl.FLOAT, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f); return out;
  }
  // every field of one cell in a single GPU→CPU readback (each readback stalls the GPU, so batch them)
  cellSnap(i) {
    const gl = this.gl, c = this.cur, t = [this.A[c], this.B[c], this.C[c], this.S[c], this.R, this.E[this.ce], this.Ocur, this.Aer];
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fPick.f); gl.viewport(0, 0, 8, 1); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    this.pPick.use().set({ t0: t[0], t1: t[1], t2: t[2], t3: t[3], t4: t[4], t5: t[5], t6: t[6], t7: t[7], uCell: [i & this.mask, i >> this.shift] });
    gl.bindVertexArray(this.vao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    const b = this.pickBuf; gl.readPixels(0, 0, 8, 1, gl.RGBA, gl.FLOAT, b); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const g = k => b.slice(k * 4, k * 4 + 4);
    return { A: g(0), B: g(1), C: g(2), S: g(3), R: g(4), E: g(5), O: g(6), Ae: g(7) };
  }
  readCell(tex, i) {
    const gl = this.gl, f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const out = new Float32Array(4); gl.readPixels(i & this.mask, i >> this.shift, 1, 1, gl.RGBA, gl.FLOAT, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f); return out;
  }
}
