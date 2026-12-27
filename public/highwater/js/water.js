// Flood hydraulics.
//
// A 2-D shallow-water solver on a staggered grid, using the local-inertia form of the
// momentum equation (Bates, Horritt & Fewtrell 2010; de Almeida et al. 2012). This is the
// scheme real flood-inundation models use. Depth lives in cells, discharge on the faces
// between them:
//
//   q' = [ θq + (1-θ)(qL+qR)/2 - g·hf·dt·∂η/∂x ] / [ 1 + g·dt·n²·|q| / hf^(7/3) ]
//   h' = h + dt·(Σ qin - Σ qout)
//
// Everything flows from the terrain: levees hold until they are overtopped and scoured,
// ditches carry water, forests slow it (Manning roughness n) and soak it up (soil store).
// Volume is conserved exactly; outgoing fluxes are limited so depth never goes negative.
import { clamp } from './util.js';

// h^(7/3) for the friction term, from two tables: a fine one for thin films, a coarse one for the rest.
const PT = Float64Array.from({ length: 5122 }, (_, k) => Math.pow(k / 256, 7 / 3)),
  THIN = Float64Array.from({ length: 1026 }, (_, k) => Math.pow(k / 16384, 7 / 3)),
  SETTLE = 4; // steps between one look at the silt and the next: mud sinks far more slowly than water moves
const pow73 = h => {
  if (h > 19) return h * h * Math.cbrt(h);
  if (h < 0.0625) {
    const u = h * 16384,
      k = u | 0;
    return THIN[k] + (THIN[k + 1] - THIN[k]) * (u - k);
  }
  const u = h * 256,
    k = u | 0;
  return PT[k] + (PT[k + 1] - PT[k]) * (u - k);
};

const G = 9.81,
  THETA = 0.86,
  EPS = 1e-3;

export class Water {
  /** @param n grid size  @param bed Float32Array of ground height, shared with the terrain */
  constructor(n, bed) {
    this.n = n;
    this.bed = bed;
    const m = n * n;
    this.h = new Float32Array(m); // water depth
    this.qx = new Float32Array(m); // discharge through the west face of each cell
    this.qz = new Float32Array(m); // discharge through the north face of each cell
    this.nx = new Float32Array(m);
    this.nz = new Float32Array(m);
    this.lim = new Float32Array(m);
    this.rough = new Float32Array(m).fill(0.06); // Manning n
    this.soil = new Float32Array(m).fill(0.35); // soil saturation 0..1
    this.cap = new Float32Array(m).fill(0.12); // soil storage, in depth of water
    this.sed = new Float32Array(m); // suspended silt, carried by the flow
    this.silt = new Float32Array(m); // silt left behind on the ground
    this.levee = new Float32Array(m); // height of built bank above natural ground
    this.leveeHp = new Float32Array(m); // 1 = sound, 0 = scoured away
    this.peak = new Float32Array(m); // deepest water seen since the last reset
    this.inCells = []; // where the river enters
    this.outs = null; // and where water leaves: the lowest square of each column
    this.shore = 0; // no tide comes in above this row
    this.shut = null; // 1 for land that is not the village's, where there is no water to work out
    this.inflow = 0; // river discharge at the upstream edge
    this.volIn = 0;
    this.volOut = 0;
    this.volSoil = 0;
    this.outSlope = 0.022;
    this.breaches = []; // cells whose levee failed since last read
    this.infiltrate = true;
    this.dtMax = 0.2;
    // wet span of each row, so dry land costs nothing
    this.lo = new Int16Array(n);
    this.hi = new Int16Array(n);
    this.lo2 = new Int16Array(n);
    this.hi2 = new Int16Array(n);
    this.touch();
  }

  /** Call after adding water from outside the solver. */
  touch() {
    this.lo.fill(0);
    this.hi.fill(this.n - 1);
    this.lo2.fill(0);
    this.hi2.fill(this.n - 1);
  }

  /** Rows to visit: wet cells now or last step in this row or its neighbours, plus one either side. */
  spans() {
    const { n, lo, hi, lo2, hi2 } = this,
      a = this.a || (this.a = new Int16Array(n)),
      b = this.b || (this.b = new Int16Array(n));
    for (let z = 0; z < n; z++) {
      let l = n,
        r = -1;
      for (let k = z ? z - 1 : 0, e = z < n - 1 ? z + 1 : z; k <= e; k++) {
        if (lo[k] < l) l = lo[k];
        if (lo2[k] < l) l = lo2[k];
        if (hi[k] > r) r = hi[k];
        if (hi2[k] > r) r = hi2[k];
      }
      a[z] = l > 0 ? l - 1 : 0;
      b[z] = r < 0 ? -1 : Math.min(n - 1, r + 1);
    }
    lo2.set(lo);
    hi2.set(hi);
  }

  speed(i) {
    const h = this.h[i];
    if (h < 0.02) return 0;
    const n = this.n;
    const u = (this.qx[i] + ((i + 1) % n ? this.qx[i + 1] : 0)) * 0.5;
    const v = (this.qz[i] + (i + n < n * n ? this.qz[i + n] : 0)) * 0.5;
    return Math.min(4, Math.sqrt(u * u + v * v) / h);
  }
  velocity(i, out) {
    const h = Math.max(this.h[i], 0.04),
      n = this.n;
    out.x = clamp(((this.qx[i] + ((i + 1) % n ? this.qx[i + 1] : 0)) * 0.5) / h, -4, 4);
    out.z = clamp(((this.qz[i] + (i + n < n * n ? this.qz[i + n] : 0)) * 0.5) / h, -4, 4);
    return out;
  }

  volume() {
    let s = 0;
    for (let i = 0; i < this.h.length; i++) s += this.h[i];
    return s;
  }

  /** Advance by `time` sim-seconds in as many CFL-stable steps as needed. */
  advance(time, maxSteps = 40) {
    // Steps are all one size, and what is left over waits for the next call. A big step followed by a small
    // one, over and over, shakes the surface into a sawtooth however short both are.
    this.owed = (this.owed || 0) + time;
    let steps = 0;
    for (let dt = this.stableDt(); this.owed >= dt - 1e-6; dt = this.stableDt()) {
      if (steps >= maxSteps) {
        this.owed = 0;
        break;
      } // too far behind: let it go rather than stall
      this.step(dt);
      this.owed -= dt;
      steps++;
    }
    return steps;
  }

  /** The longest safe step, from a short ladder so that it rarely changes, and slow to climb back up. */
  stableDt() {
    const most = Math.min(this.dtMax, 0.56 / Math.sqrt(G * Math.max(0.25, this.hmax || 1)));
    if (!(this.pace <= most) || this.pace < most * 0.72) {
      let p = this.dtMax;
      while (p > most) p *= 0.85;
      this.pace = p;
    }
    return this.pace;
  }

  step(dt) {
    const { n, bed, h, qx, qz, nx, nz, rough, lim, sed } = this;

    // --- river enters
    if (this.inflow > 0 && this.inCells.length) {
      // Split the discharge by conveyance so deep channel cells take most of it.
      let w = 0;
      for (const i of this.inCells) w += 0.15 + h[i];
      for (const i of this.inCells) {
        const add = (this.inflow * dt * (0.15 + h[i])) / w;
        h[i] += add;
        sed[i] += add * this.inSilt();
        const z = (i / n) | 0,
          x = i % n;
        if (x < this.lo[z]) this.lo[z] = x;
        if (x > this.hi[z]) this.hi[z] = x;
      }
      this.volIn += this.inflow * dt;
    }

    // --- and the sea, when the tide stands higher at the mouth than the river does
    const outs = (this.outs ||= Array.from({ length: n }, (_, x) => (n - 1) * n + x));
    if (this.sea)
      for (const i of outs) {
        const x = i % n,
          z = (i / n) | 0;
        if (z < this.shore) continue;
        const up = this.sea - bed[i] - h[i];
        if (up > 0) {
          h[i] += up;
          this.volIn += up;
          if (x < this.lo[z]) this.lo[z] = x;
          if (x > this.hi[z]) this.hi[z] = x;
        }
      }

    this.spans();
    const A = this.a,
      B = this.b;

    // --- momentum on faces
    for (let z = 0; z < n; z++) {
      for (let x = A[z], e = B[z]; x <= e; x++) {
        const i = z * n + x;
        const hi = h[i],
          ei = bed[i] + hi;
        // west face
        if (x > 0) {
          const j = i - 1,
            hj = h[j];
          let q = 0;
          if (hi > EPS || hj > EPS) {
            const ej = bed[j] + hj;
            const hf = Math.max(ei, ej) - Math.max(bed[i], bed[j]);
            if (hf > EPS) {
              const q0 = THETA * qx[i] + (1 - THETA) * 0.5 * (qx[j] + (x < n - 1 ? qx[i + 1] : 0));
              const nn = (rough[i] + rough[j]) * 0.5;
              q = (q0 - G * hf * dt * (ei - ej)) / (1 + (G * dt * nn * nn * Math.abs(qx[i])) / pow73(hf));
              if (q * q > 1.96 * G * hf * hf * hf) {
                const c = 1.4 * hf * Math.sqrt(G * hf);
                q = q > c ? c : -c;
              }
            }
          }
          nx[i] = q;
        } else nx[i] = 0;
        // north face
        if (z > 0) {
          const j = i - n,
            hj = h[j];
          let q = 0;
          if (hi > EPS || hj > EPS) {
            const ej = bed[j] + hj;
            const hf = Math.max(ei, ej) - Math.max(bed[i], bed[j]);
            if (hf > EPS) {
              const q0 = THETA * qz[i] + (1 - THETA) * 0.5 * (qz[j] + (z < n - 1 ? qz[i + n] : 0));
              const nn = (rough[i] + rough[j]) * 0.5;
              q = (q0 - G * hf * dt * (ei - ej)) / (1 + (G * dt * nn * nn * Math.abs(qz[i])) / pow73(hf));
              if (q * q > 1.96 * G * hf * hf * hf) {
                const c = 1.4 * hf * Math.sqrt(G * hf);
                q = q > c ? c : -c;
              }
            }
          }
          nz[i] = q;
        } else nz[i] = 0;
      }
    }

    // --- never let a cell give away more water than it holds
    for (let z = 0; z < n; z++) {
      for (let x = A[z], e = B[z]; x <= e; x++) {
        const i = z * n + x;
        if (h[i] <= 0) {
          lim[i] = 0;
          continue;
        }
        let out = 0;
        if (nx[i] < 0) out -= nx[i];
        if (nz[i] < 0) out -= nz[i];
        if (x < n - 1 && nx[i + 1] > 0) out += nx[i + 1];
        if (z < n - 1 && nz[i + n] > 0) out += nz[i + n];
        out *= dt;
        lim[i] = out > h[i] ? h[i] / out : 1;
      }
    }
    for (let z = 0; z < n; z++)
      for (let i = z * n + A[z], e = z * n + B[z]; i <= e; i++) {
        const a = nx[i],
          b = nz[i];
        if (a) {
          const d = a > 0 ? i - 1 : i;
          nx[i] = a * lim[d];
        }
        if (b) {
          const d = b > 0 ? i - n : i;
          nz[i] = b * lim[d];
        }
      }

    // --- continuity, and silt carried with the water (upwind)
    // Silt fluxes use concentrations from before the update; lim is reused to hold them.
    for (let z = 0; z < n; z++)
      for (let i = z * n + A[z], e = z * n + B[z]; i <= e; i++) lim[i] = h[i] > 0.004 ? sed[i] / h[i] : 0;
    for (let z = 0; z < n; z++)
      for (let i = z * n + A[z], e = z * n + B[z]; i <= e; i++) {
        const a = nx[i],
          b = nz[i];
        if (a) {
          const f = a * dt,
            j = i - 1;
          h[i] += f;
          h[j] -= f;
          const s = f * lim[f > 0 ? j : i];
          sed[i] += s;
          sed[j] -= s;
        }
        if (b) {
          const f = b * dt,
            j = i - n;
          h[i] += f;
          h[j] -= f;
          const s = f * lim[f > 0 ? j : i];
          sed[i] += s;
          sed[j] -= s;
        }
        qx[i] = a;
        qz[i] = b;
      }

    // --- river leaves at normal depth
    const sea = this.sea || 0; // by the coast it leaves no lower than the tide stands
    for (const i of outs) {
      const d = h[i];
      if (d > EPS) {
        const v = Math.min((Math.cbrt(d * d) * Math.sqrt(this.outSlope)) / rough[i], Math.sqrt(G * d));
        const out = Math.min(d, d * v * dt, sea ? Math.max(0, bed[i] + d - sea) : d);
        h[i] -= out;
        sed[i] *= 1 - out / d;
        this.volOut += out;
      }
    }

    // --- tidy, soak in, settle silt
    let hmax = 0;
    const { soil, cap, silt, peak, shut } = this;
    const soak = this.infiltrate ? 0.0009 * dt : 0;
    this.mud = (this.mud || 0) + dt;
    this.turn = ((this.turn || 0) + 1) % SETTLE;
    const long = this.turn ? 0 : this.mud; // time since the silt was last looked at
    if (long) this.mud = 0;
    for (let z = 0; z < n; z++) {
      let l = n,
        r = -1;
      for (let x = A[z], e = B[z]; x <= e; x++) {
        const i = z * n + x;
        let d = h[i];
        if (d < 0 || (shut && shut[i])) d = 0;
        if (d > 0) {
          if (x < l) l = x;
          r = x;
          if (soak && soil[i] < 1) {
            const take = Math.min(d, soak * (1.15 - soil[i]) * (cap[i] * 8));
            d -= take;
            soil[i] = Math.min(1, soil[i] + take / cap[i]);
            this.volSoil += take;
          }
          if (d > hmax) hmax = d;
          if (d > peak[i]) peak[i] = d;
          if (!long) {
            // the silt waits its turn
          } else if (d > 0.03) {
            const fx = qx[i],
              fz = qz[i],
              v2 = (fx * fx + fz * fz) / (d * d);
            let s = sed[i];
            if (v2 > 0.9) s += Math.min(0.02, (v2 - 0.9) * 0.0016) * long * d; // scour picks silt up
            const drop = s * Math.min(1, (long * 0.012) / (0.3 + d) / (1 + v2 * 3)); // calm water lets it fall
            s -= drop;
            silt[i] = Math.min(1, silt[i] + drop * 5);
            sed[i] = Math.min(s, d * 1.2);
          } else {
            silt[i] = Math.min(1, silt[i] + sed[i] * 2);
            sed[i] = 0;
          }
        }
        h[i] = d;
      }
      this.lo[z] = l;
      this.hi[z] = r;
    }
    this.hmax = hmax;
    this.scourLevees(dt);
  }

  /** Muddy when the river is high, clear at base flow. */
  inSilt() {
    return clamp((this.inflow - 7) / 45, 0.02, 0.8);
  }

  /** Water running over the crest of an earth bank eats it; once cut down it breaches. */
  scourLevees(dt) {
    const { n, levee, leveeHp, h, bed } = this;
    if (!this.leveeCells || !this.leveeCells.length) return;
    for (const i of this.leveeCells) {
      if (levee[i] <= 0) continue;
      const d = h[i];
      let wear = 0;
      if (d > 0.03) {
        const v = this.speed(i);
        wear = Math.max(0, v - 0.5) * 0.011 + d * 0.004;
      } else {
        // Deep water leaning on a dry bank slowly soaks and weakens it.
        const top = bed[i] - 0.25,
          x = i % n;
        let lean = 0;
        const press = j => {
          if (h[j] > 0.05) lean = Math.max(lean, bed[j] + h[j] - top);
        };
        if (x > 0) press(i - 1);
        if (x < n - 1) press(i + 1);
        if (i >= n) press(i - n);
        if (i < n * n - n) press(i + n);
        if (lean > 0) wear = lean * 0.0009;
      }
      if (wear > 0) {
        leveeHp[i] -= wear * dt;
        if (leveeHp[i] <= 0) {
          leveeHp[i] = 0;
          // Collapse: the earth slumps into the current rather than vanishing at once.
          const cut = Math.min(levee[i], 0.5);
          levee[i] -= cut;
          bed[i] -= cut;
          this.sed[i] += cut * 0.3;
          this.breaches.push(i);
          if (levee[i] > 0.01) leveeHp[i] = 0.35;
          else levee[i] = 0;
        }
      }
    }
  }

  /** Rain field callback gives depth per sim-second at a cell. */
  rain(rate, dt) {
    const { n, h } = this;
    this.lo.fill(0);
    this.hi.fill(n - 1);
    const cells = 8,
      inv = n / cells;
    for (let cz = 0; cz < inv; cz++)
      for (let cx = 0; cx < inv; cx++) {
        const r = rate((cx + 0.5) * cells, (cz + 0.5) * cells) * dt;
        if (r <= 0) continue;
        this.volIn += r * cells * cells;
        for (let z = cz * cells; z < (cz + 1) * cells; z++) {
          const k = z * n;
          for (let x = cx * cells; x < (cx + 1) * cells; x++) h[k + x] += r;
        }
      }
  }

  /** Sun and wind dry the soil and whatever stands on it. */
  evaporate(amount) {
    const { h, soil, cap } = this;
    for (let i = 0; i < h.length; i++) {
      if (h[i] > 0) h[i] = Math.max(0, h[i] - amount * 1.5);
      if (h[i] < 0.02) soil[i] = Math.max(0.02, soil[i] - (amount * (0.35 + soil[i])) / (cap[i] + 0.05));
    }
  }

  /** What the soil holds beyond its natural share seeps on down, and any pool above follows it. `days` have passed; `leak` says how
   *  freely each cell drains (nothing under the river, little on low ground beside it); `ease` is less when the river runs high or the ground is frozen. */
  drain(days, leak, ease = 1) {
    const { soil } = this,
      k = Math.min(0.5, days * 1.0 * ease);
    for (let i = 0; i < soil.length; i++) if (soil[i] > 0.55) soil[i] -= (soil[i] - 0.55) * k * leak[i];
  }

  /** Snow melts slowly into the soil. What the soil cannot hold reaches the river underground, and never stands on the land. */
  sink(depth) {
    const { soil, cap } = this;
    for (let i = 0; i < soil.length; i++) if (soil[i] < 1) soil[i] = Math.min(1, soil[i] + depth / cap[i]);
  }

  /** Hard cold: rainwater standing on the land turns to ice and is gone from the flow. The river and running floods stay open. */
  freeze(amount, open) {
    const { h, qx, qz } = this;
    for (let i = 0; i < h.length; i++)
      if (h[i] > 0 && (h[i] < 0.4 || (h[i] < 1 && Math.abs(qx[i]) + Math.abs(qz[i]) < 0.03)) && !open(i)) {
        const f = Math.min(h[i], amount);
        h[i] -= f;
        this.volOut += f;
        if (h[i] <= 0) {
          h[i] = 0;
          qx[i] = qz[i] = 0;
        }
      }
  }
}
