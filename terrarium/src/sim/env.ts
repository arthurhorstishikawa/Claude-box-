/**
 * The physical environment: heat, light, water, gases and soil chemistry.
 *
 * Units: carbon and nitrogen in mg, water in g (= cm³), time in terrarium days. O2 and CO2 are both
 * counted in mg of carbon, so breathing moves the same number from one to the other.
 * Everything that crosses the glass is booked in `out`, so the totals can be audited (see ledger()).
 */
import { ContainerDef, perimeter, radiusAt, volume, wallFrame, wallU } from './container';
import { Terrain } from './terrain';
import { clamp, fbm3, lerp, smooth } from './rng';

export const WU = 56, WV = 20;
/** Saturation vapour density, g/cm³. */
export const satVap = (T: number) => (216.7 * 6.112 * Math.exp((17.62 * T) / (243.12 + T)) / (273.15 + T)) * 1e-6;
export const Q10 = (T: number, q = 2) => Math.pow(q, (T - 20) / 10);
const O2_L = 102.9, CO2_L = 0.196; // mg C equivalent per litre of outside air
export const MIC_NC = 0.13;

export interface Settings { roomTemp: number; roomRH: number; light: number; dayLength: number; lid: number; /** the keeper brings seed and water every morning */ care?: boolean }
export interface Chem { c: number; n: number }

export class Env {
  A = 0.2;
  /** Water, cm depth per cell: standing, top centimetre, everything below. */
  surf: Float64Array; top: Float64Array; deep: Float64Array;
  /** Per cell, mg: litter-derived detritus, stable humus, microbes and fungi, mineral nitrogen, moss, fungal spores present. */
  detC: Float64Array; detN: Float64Array; humC: Float64Array; humN: Float64Array; mic: Float64Array; minN: Float64Array; moss: Float64Array;
  /** 0 = lush, 1 = brown and dry. */
  mossDry: Float32Array;
  /** Burrow channels left by worms: they speed drainage and decay. */
  aer: Float32Array;
  /** Leaf area index above each cell and the light that reaches the ground. */
  lai: Float32Array; light: Float32Array;
  /** Glass: condensed water g/cm² and algae mg C/cm². Column u goes round the wall, row v goes up. */
  wallW = new Float64Array(WU * WV); algae = new Float64Array(WU * WV);
  vap = 0; co2 = 0; o2 = 0; tAir = 21; tSoil = 21; tRoom = 21; sun = 1; clock = 0.35;
  set: Settings = { roomTemp: 21, roomRH: 0.5, light: 0.75, dayLength: 0.58, lid: 0 };
  /** Net amounts that have left through the lid or been removed by the player. */
  out = { c: 0, n: 0, w: 0, ox: 0 };
  litres = 1; airVol = 1; wallBase = 0; wallCellA = 1;
  /** Vapour deficit and leaf transpiration factor from the last step, used by plants. */
  leafFlux = 0; flow = { evap: 0, cond: 0, trans: 0, resp: 0, photo: 0, decay: 0 };

  constructor(public c: ContainerDef, public t: Terrain) {
    this.A = t.s * t.s; const F = () => new Float64Array(t.n), G = () => new Float32Array(t.n);
    this.surf = F(); this.top = F(); this.deep = F(); this.detC = F(); this.detN = F(); this.humC = F(); this.humN = F(); this.mic = F(); this.minN = F(); this.moss = F();
    this.tcap = F(); this.dcap = F(); this.mossDry = G(); this.aer = G(); this.lai = G(); this.light = G().fill(1);
    this.set.lid = c.lid === 'none' || c.lid === 'mesh' ? 1 : 0; if (c.birds) { this.set.care = true; this.set.roomRH = 0.62; }
    this.measure();
  }
  /** Recomputes the air space after the ground changes, keeping gas concentrations' totals. */
  measure() {
    let s = 0; for (const i of this.t.cells) s += this.t.h[i]; const mean = s / this.t.cells.length;
    this.airVol = Math.max(100, volume(this.c, mean)); this.litres = this.airVol / 1000; this.wallBase = mean;
    const a = (perimeter(this.c) / WU) * ((this.c.height - mean) / WV), k = this.wallCellA / a; this.wallCellA = a;
    for (let i = 0; i < WU * WV; i++) { this.wallW[i] *= k; this.algae[i] *= k; }
  }
  init(seed: number, wet: number, rich = 1) {
    const { t } = this;
    this.tAir = this.tSoil = this.tRoom = this.set.roomTemp;
    this.vap = this.airVol * satVap(this.tAir) * 0.8; this.co2 = CO2_L * this.litres * 2; this.o2 = O2_L * this.litres;
    for (const i of t.cells) {
      const v = 0.75 + 0.5 * (fbm3(t.cx(i) * 0.5, 0, t.cz(i) * 0.5, 3, seed + 77) + 0.5), org = clamp(t.soil[i] / 3, 0.05, 1.3) * this.A * rich * v;
      this.top[i] = this.topCap(i) * wet; this.deep[i] = this.deepCap(i) * wet * 0.9;
      this.detC[i] = org * 1.7; this.detN[i] = org * 1.7 / 22; this.humC[i] = org * 34; this.humN[i] = org * 34 / 15; this.mic[i] = org * 0.26; this.minN[i] = org * 0.16;
    }
  }
  topCap(i: number) { const t = this.t; return Math.min(1, t.h[i]) * lerp(0.42, 0.3, t.sand[i] > 0.4 ? 1 : t.sand[i] / 0.4); }
  deepCap(i: number) { return Math.max(0, this.t.h[i] - 1) * 0.38; }
  /** Relative wetness of the topsoil 0..1. */
  wet(i: number) { return clamp(this.top[i] / (this.topCap(i) + 1e-6)); }
  get rh() { return clamp(this.vap / this.airVol / satVap(this.tAir), 0, 1); }
  get o2pct() { return (this.o2 / this.litres / O2_L) * 20.9; }
  get co2ppm() { return (this.co2 / this.litres / CO2_L) * 400; }
  wallY(v: number) { return this.wallBase + ((v + 0.5) / WV) * (this.c.height - this.wallBase); }
  wallIndex(u: number, y: number) {
    const v = clamp(Math.floor(((y - this.wallBase) / (this.c.height - this.wallBase)) * WV), 0, WV - 1);
    return v * WU + (((Math.floor(u * WU) % WU) + WU) % WU);
  }

  /** Oxidises carbon that has just left some pool: O2 becomes CO2. */
  respire(c: number) { this.co2 += c; this.o2 -= c; this.flow.resp += c; }
  /** Takes up to `c` mg of CO2 for photosynthesis and returns what was fixed. */
  fix(c: number) { const g = Math.min(c, this.co2 * 0.5); this.co2 -= g; this.o2 += g; this.flow.photo += g; return g; }
  /** Relative photosynthesis at the present CO2. */
  co2Factor() { const p = this.co2ppm; return p / (p + 260); }
  o2Factor() { return smooth(0.5, 9, this.o2pct); }

  step(dt: number, leafG: number, wallHit: (u: number) => number) {
    this.clock += dt; const day = this.clock - Math.floor(this.clock), s = this.set;
    const half = s.dayLength / 2, d = Math.abs(day - 0.5);
    this.sun = smooth(half + 0.05, half - 0.09, d);
    // --- heat: the room breathes with the day, a closed vessel in light warms like a greenhouse
    this.tRoom = s.roomTemp + 1.9 * Math.sin((day - 0.36) * 6.283);
    const L = this.sun * s.light, closed = 1 - s.lid;
    this.tAir += (this.tRoom + L * (1.2 + 2.8 * closed) - this.tAir) * (1 - Math.exp(-dt * 26));
    this.tSoil += (this.tAir - 0.4 - this.tSoil) * (1 - Math.exp(-dt * 7));
    this.vapour(dt, leafG, L, wallHit);
    this.gases(dt);
    this.water(dt);
    this.soilLife(dt);
    this.mossAlgae(dt, L);
  }

  private mouth() { return this.c.shape === 'box' ? this.c.w * this.c.d : 3.14 * (this.c.id === 'cloche' ? this.c.profile[0][0] * 0.55 : radiusAt(this.c, this.c.height)) ** 2; }
  /** Air exchanged with the room, cm³ per day. */
  private vent() {
    if (this.c.lid === 'none' || this.c.lid === 'mesh') return this.mouth() * 11000;
    // corks and loose glass lids still breathe a little, which is what keeps a closed terrarium alive
    return this.airVol * { mesh: 1, cork: 0.3, glass: 0.55, dome: 0.45 }[this.c.lid] + this.set.lid ** 1.5 * this.mouth() * 5000;
  }

  private vapour(dt: number, leafG: number, L: number, wallHit: (u: number) => number) {
    // Vapour settles within minutes, so it is solved implicitly: every surface pulls the air toward its own saturation.
    const { t, A } = this, ks = 7000, kw = 2400, sSoil = satVap(this.tSoil), sLeaf = satVap(this.tAir + 0.8 * L), g = this.vent();
    const sRoom = satVap(this.tRoom) * this.set.roomRH;
    let G = g + leafG, S = g * sRoom + leafG * sLeaf;
    for (const i of t.cells) { const k = A * (this.surf[i] > 0.01 ? ks * 1.2 : ks * smooth(0.08, 0.62, this.wet(i)) * (1 - 0.6 * t.cover[i])); G += k; S += k * sSoil; }
    const tg = (v: number) => lerp(this.tRoom, this.tAir, 0.22 + 0.36 * (v / WV)) - 0.3;
    const rho0 = this.vap / this.airVol, satG: number[] = [], wa = this.wallCellA * kw;
    for (let v = 0; v < WV; v++) { satG.push(satVap(tg(v))); }
    for (let v = 0; v < WV; v++) for (let u = 0; u < WU; u++) if (this.wallW[v * WU + u] > 0 || rho0 > satG[v]) { G += wa; S += wa * satG[v]; }
    const rho = (this.vap + dt * S) / (this.airVol + dt * G); let gain = 0;
    for (const i of t.cells) {
      const ponded = this.surf[i] > 0.01, k = A * (ponded ? ks * 1.2 : ks * smooth(0.08, 0.62, this.wet(i)) * (1 - 0.6 * t.cover[i]));
      let e = dt * k * (sSoil - rho); // g; negative = dew
      const store = ponded ? this.surf : this.top; e = Math.min(e, store[i] * A * 0.5); store[i] -= e / A; gain += e; this.flow.evap += Math.max(0, e);
    }
    for (let v = 0; v < WV; v++) for (let u = 0; u < WU; u++) {
      const k = v * WU + u; if (!(this.wallW[k] > 0 || rho0 > satG[v])) continue;
      let c = dt * wa * (rho - satG[v]); c = Math.max(c, -this.wallW[k] * this.wallCellA); this.wallW[k] = Math.max(0, this.wallW[k] + c / this.wallCellA); gain -= c; if (c > 0) this.flow.cond += c;
      // heavy drops run down the glass and back into the soil
      const over = this.wallW[k] - (0.011 + 0.006 * Math.sin(u * 12.9 + v * 4.1));
      if (over > 0) {
        const run = over * Math.min(1, dt * 40); this.wallW[k] -= run;
        if (v > 0) this.wallW[k - WU] += run; else { const i = wallHit((u + 0.5) / WU); this.top[i] += (run * this.wallCellA) / A; }
      }
    }
    const lost = dt * g * (rho - sRoom); this.out.w += lost;
    this.leafFlux = dt * (sLeaf - rho); this.vap += gain - lost; // plants add their own share when they drink
    if (this.vap < 0) { this.out.w += this.vap; this.vap = 0; }
  }

  private gases(dt: number) {
    const f = 1 - Math.exp(-dt * this.vent() / this.airVol);
    const a = (CO2_L * this.litres - this.co2) * f, b = (O2_L * this.litres - this.o2) * f;
    this.co2 += a; this.out.c -= a; this.o2 += b; this.out.ox -= b; if (this.o2 < 0) { this.out.ox += this.o2; this.o2 = 0; }
  }

  private water(dt: number) {
    const { t, surf, top, deep, clay, tcap, dcap } = this, { nx, mask, cells } = t; let open = 0;
    for (const i of cells) {
      const tc = (tcap[i] = this.topCap(i)), dc = (dcap[i] = this.deepCap(i));
      if (clay[i]) { if (top[i] > tc) { surf[i] += top[i] - tc; top[i] = tc; } else if (surf[i] > 0) { const q = Math.min(surf[i], tc - top[i]); surf[i] -= q; top[i] += q; } open += surf[i]; continue; }
      const por = (1 + this.aer[i] * 1.5) * (t.sand[i] > 0.3 ? 2.5 : 1);
      let q = Math.min(surf[i], Math.max(0, tc - top[i]), 60 * por * dt); surf[i] -= q; top[i] += q;
      if (top[i] > tc) { surf[i] += top[i] - tc; top[i] = tc; }
      q = clamp((top[i] - tc * 0.62) * Math.min(0.5, 14 * por * dt), 0, Math.max(0, dc - deep[i])); top[i] -= q; deep[i] += q;
      if (dc > 0.01) { const wT = top[i] / tc, wD = deep[i] / dc; if (wD > wT) { q = Math.max(0, Math.min((wD - wT) * tc * Math.min(0.4, 2.2 * dt), deep[i], tc - top[i])); deep[i] -= q; top[i] += q; } }
      if (deep[i] > dc) { top[i] += deep[i] - dc; deep[i] = dc; }
      open += surf[i];
    }
    // sideways: soil moisture creeps, the water table levels out, open water runs downhill
    const kT = Math.min(0.2, 1.4 * dt) * 0.4, kD = Math.min(0.2, 9 * dt);
    for (const i of cells) for (let e = 0; e < 2; e++) {
      const j = e ? i + nx : i + 1; if (!mask[j] || clay[i] !== clay[j]) continue;
      let q = (top[i] / tcap[i] - top[j] / tcap[j]) * kT; q = clamp(q, -top[j] * 0.25, top[i] * 0.25); top[i] -= q; top[j] += q;
      if (!clay[i]) { q = clamp((deep[i] - deep[j]) * kD, -deep[j] * 0.25, deep[i] * 0.25); deep[i] -= q; deep[j] += q; }
    }
    if (open > 1e-6) this.level(6);
  }
  /** Open water runs downhill. */
  level(n: number) {
    const { surf } = this, { nx, mask, h: H, cells } = this.t;
    for (let it = 0; it < n; it++) for (const i of cells) for (let e = 0; e < 2; e++) {
      const j = e ? i + nx : i + 1; if (!mask[j] || (surf[i] <= 0 && surf[j] <= 0)) continue;
      const q = clamp((H[i] + surf[i] - H[j] - surf[j]) * 0.22, -surf[j] * 0.25, surf[i] * 0.25); surf[i] -= q; surf[j] += q;
    }
  }
  private tcap: Float64Array; private dcap: Float64Array;
  get clay() { return this.t.clay; }

  /** Moisture response of soil microbes: too dry or waterlogged both slow them. */
  moistResp(i: number) { const w = this.wet(i); return smooth(0.06, 0.5, w) * (1 - 0.55 * smooth(0.88, 1, w)); }

  private soilLife(dt: number) {
    const fT = Q10(this.tSoil, 2.2), fO = this.o2Factor();
    for (const i of this.t.cells) {
      const act = fT * fO * this.moistResp(i) * (1 + 0.5 * this.aer[i]), m = this.mic[i];
      const rot = act * m * dt;
      // labile detritus first, humus slowly
      const dD = Math.min(this.detC[i] * 0.4, (rot * 1.15 * this.detC[i]) / (this.detC[i] + 0.9 * this.A)), dH = Math.min(this.humC[i] * 0.1, (rot * 0.06 * this.humC[i]) / (this.humC[i] + 14 * this.A));
      const nD = this.detC[i] > 0 ? this.detN[i] * dD / this.detC[i] : 0, nH = this.humC[i] > 0 ? this.humN[i] * dH / this.humC[i] : 0;
      this.detC[i] -= dD; this.detN[i] -= nD; this.humC[i] -= dH; this.humN[i] -= nH;
      let grow = (dD + dH) * 0.36, nAvail = nD + nH + this.minN[i] * 0.3;
      if (grow * MIC_NC > nAvail) grow = nAvail / MIC_NC;
      this.minN[i] += nD + nH - grow * MIC_NC; this.mic[i] += grow; this.respire(dD + dH - grow); this.flow.decay += dD + dH;
      // turnover: dead cells return to detritus and humus, maintenance is breathed out
      const die = Math.min(this.mic[i] * 0.3, this.mic[i] * dt * (0.075 * fT + 0.05 * this.mic[i] / this.A + 0.12 * (1 - smooth(0.02, 0.15, this.wet(i))))), mr = Math.min(this.mic[i] * 0.1, this.mic[i] * dt * 0.05 * act);
      this.mic[i] -= die + mr; this.detC[i] += die * 0.6; this.detN[i] += die * 0.6 * MIC_NC; this.humC[i] += die * 0.4; this.humN[i] += die * 0.4 * MIC_NC; this.respire(mr); this.minN[i] += mr * MIC_NC;
      this.aer[i] *= 1 - 0.03 * dt;
    }
    const { nx, mask, cells } = this.t, k = Math.min(0.1, 0.35 * dt);
    for (const i of cells) for (let e = 0; e < 2; e++) { const j = e ? i + nx : i + 1; if (!mask[j]) continue;
      let q = (this.minN[i] - this.minN[j]) * k; this.minN[i] -= q; this.minN[j] += q; q = (this.mic[i] - this.mic[j]) * k * 0.3; this.mic[i] -= q; this.mic[j] += q;
    }
  }

  private mossAlgae(dt: number, L: number) {
    const { t, A } = this, fT = Q10(this.tAir, 1.8) * smooth(36, 28, this.tAir), fC = this.co2Factor(), rh = this.rh, NC = 0.04;
    const { nx, mask } = t;
    for (const i of t.cells) {
      this.light[i] = Math.exp(-0.62 * this.lai[i]) * (1 - 0.85 * t.cover[i]);
      let m = this.moss[i]; if (m <= 0) continue;
      const wet = clamp(smooth(0.3, 0.62, this.wet(i)) + smooth(0.8, 0.97, rh) * 0.7); // moss drinks from the air as well
      this.mossDry[i] += ((wet > 0.5 ? 0 : 1) - this.mossDry[i]) * Math.min(1, dt * (wet > 0.5 ? 2.5 : 0.6) * (0.4 + Math.abs(wet - 0.5) * 2));
      const l = L * this.light[i], max = 4.5 * A, stand = this.surf[i] > 0.4 ? 0 : 1;
      let g = 0.34 * m * dt * (l / (l + 0.16)) * wet * fT * fC * Math.max(0, 1 - m / max) * stand; g = Math.min(g, (this.minN[i] * 0.5) / NC); g = this.fix(g); this.minN[i] -= g * NC; m += g;
      const r = m * dt * 0.022 * fT * (0.3 + wet), d = Math.max(0, m * dt * (0.012 + 0.10 * smooth(0.7, 1, this.mossDry[i]) + (stand ? 0 : 0.4) + (l < 0.02 && this.sun > 0.5 ? 0.12 : 0)));
      m -= r + d; this.respire(r); this.minN[i] += r * NC; this.detC[i] += d; this.detN[i] += d * NC;
      // creep into neighbouring cells
      if (m > 0.8 * A) for (const j of [i + 1, i - 1, i + nx, i - nx]) if (mask[j] && this.moss[j] < m * 0.6 && t.sand[j] < 0.5 && t.cover[j] < 0.6) { const q = m * 0.02 * dt * wet; m -= q; this.moss[j] += q; }
      if (m < 1e-5) { this.detC[i] += Math.max(0, m); this.detN[i] += Math.max(0, m) * NC; m = 0; }
      this.moss[i] = m;
    }
    // green film on the glass: wants light and wet glass, spreads from where it already is
    for (let v = 0; v < WV; v++) for (let u = 0; u < WU; u++) {
      const k = v * WU + u; let a = this.algae[k]; if (a <= 0) continue;
      const damp = clamp(this.wallW[k] * 160 + smooth(0.85, 1, rh) * 0.5) * (1 - 0.7 * v / WV);
      let g = 0.62 * a * dt * (L / (L + 0.3)) * damp * fT * fC * Math.max(0, 1 - a / 0.42); g = this.fix(g * this.wallCellA) / this.wallCellA;
      // its nitrogen is drawn from the soil at the foot of the glass
      const foot = this.foot(u), need = g * this.wallCellA * NC, have = Math.min(need, this.minN[foot] * 0.5); if (have < need && need > 0) { const back = g * (1 - have / need); g -= back; this.co2 += back * this.wallCellA; this.o2 -= back * this.wallCellA; }
      this.minN[foot] -= have; a += g;
      const d = a * dt * (0.02 + 0.05 * (1 - damp)); a -= d; this.detC[foot] += d * this.wallCellA; this.detN[foot] += d * this.wallCellA * NC;
      const s = a * 0.05 * dt * damp; for (const j of [v * WU + ((u + 1) % WU), v * WU + ((u + WU - 1) % WU), k + WU]) if (j < WU * WV && this.algae[j] < a * 0.5) { a -= s; this.algae[j] += s; }
      this.algae[k] = a;
    }
  }
  private feet: number[] = []; private wf = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, tx: 0, tz: 0 };
  /** Soil cell at the foot of wall column u. */
  foot(u: number) {
    if (!this.feet.length) for (let k = 0; k < WU; k++) { const f = wallFrame(this.c, (k + 0.5) / WU, this.c.soil, this.wf); this.feet.push(this.t.cell(f.x * 0.95, f.z * 0.95)); }
    return this.feet[((u % WU) + WU) % WU];
  }
  wallCol(x: number, z: number) { return Math.floor(wallU(this.c, x, z) * WU) % WU; }
  totals() {
    let c = this.co2, n = 0, w = this.vap;
    for (const i of this.t.cells) {
      c += this.detC[i] + this.humC[i] + this.mic[i] + this.moss[i]; n += this.detN[i] + this.humN[i] + this.mic[i] * MIC_NC + this.minN[i] + this.moss[i] * 0.04;
      w += (this.surf[i] + this.top[i] + this.deep[i]) * this.A;
    }
    for (let k = 0; k < WU * WV; k++) { c += this.algae[k] * this.wallCellA; n += this.algae[k] * this.wallCellA * 0.04; w += this.wallW[k] * this.wallCellA; }
    return { c, n, w };
  }
}
