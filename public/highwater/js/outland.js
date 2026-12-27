// The rest of the world, drawn around whatever valley is being played: ground in coarser blocks the farther off it is,
// rivers running on to the sea, other settlements where they really stand, and cloud over every land nobody has seen.
import { CORE, KIND, N, level, sizeOf } from './terrain.js';
import { LAND, SEA, WILDS } from './globe.js';
import { SEATS, walks } from './folk.js';
import { PLOT } from './plots.js';
import { Crowds } from './crowds.js';
import { beast, building, forest, landmark, leafTone, mesh, things } from './models.js';
import { clamp, fbm, hash2, lerp, smooth, noise2 } from './util.js';
const THREE = window.THREE,
  W = 64,
  FAR = 300;
const BIG = new Set(['giant', 'acacia', 'rock', 'mound', 'shard']);
export const TALL = new Set(['giant', 'acacia', 'palm', 'cactus']); // these stand only out in the country

/** Many models as one, so that a whole village on the horizon is a single draw. */
function join(list) {
  let nv = 0,
    ni = 0;
  for (const [g] of list) {
    nv += g.attributes.position.count;
    ni += g.index.count;
  }
  const out = new THREE.BufferGeometry(),
    ix = new Uint32Array(ni);
  const P = new Float32Array(nv * 3),
    Q = new Float32Array(nv * 3),
    C = new Float32Array(nv * 3),
    G = new Float32Array(nv);
  let v = 0,
    i = 0;
  for (const [g, x, y, z, turn] of list) {
    const S = Math.round(Math.sin((turn * Math.PI) / 2)),
      K = Math.round(Math.cos((turn * Math.PI) / 2)),
      p = g.attributes.position.array,
      q = g.attributes.normal.array,
      n = g.attributes.position.count;
    for (let k = 0; k < n; k++) {
      const a = p[k * 3],
        b = p[k * 3 + 2],
        c = q[k * 3],
        d = q[k * 3 + 2];
      P.set([x + a * K + b * S, y + p[k * 3 + 1], z - a * S + b * K], (v + k) * 3);
      Q.set([c * K + d * S, q[k * 3 + 1], d * K - c * S], (v + k) * 3);
    }
    C.set(g.attributes.color.array, v * 3);
    G.set(g.attributes.glow.array, v);
    const s = g.index.array;
    for (let k = 0; k < s.length; k++) ix[i + k] = s[k] + v;
    v += n;
    i += s.length;
    g.dispose();
  }
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(Q, 3));
  out.setAttribute('color', new THREE.BufferAttribute(C, 3));
  out.setAttribute('glow', new THREE.BufferAttribute(G, 1));
  out.setIndex(new THREE.BufferAttribute(ix, 1));
  return out;
}

import { BOXES, LONG, height } from './reaches.js';
const REACH = 16,
  HALF = 5.4,
  COLS = 13,
  SPREAD = 44; // squares of the valley's edge carried on each side of the river, and half the river's width further off

/** How far in from the corner of the map the first valley lies. */
const PAD = () => (N - CORE) / 2;

export class Outland {
  constructor(world, realm) {
    this.w = world;
    this.realm = realm;
    this.globe = realm.globe;
    this.root = new THREE.Group();
    world.root.add(this.root);
    this.parts = new Map();
    this.towns = new Map();
    this.job = null;
    this.stage = this.knowing = 0;
    this.off = realm.home.cell.map(c => c * LAND - PAD());
    this.full = forest();
    this.low = forest(true);
    this.autumn = world.U.uAutumn.value;
    this.smoke = new THREE.MeshLambertMaterial({ color: '#cfd3d6', transparent: true, opacity: 0.3, depthWrite: false });
    this.crowds = new Crowds(this);
    this.props = things();
    this.herds = new Map();
    this.sights = new Map();
    this.plan();
    let t = performance.now();
    while (this.todo.length && this.todo[0].d < 230 && performance.now() - t < 1500) {
      const q = this.todo.shift();
      q.s = Math.max(q.s, 4);
      this.finish(q, this.run(this.make(q.x, q.z, q.s)));
    }
    this.settle();
    this.plan();
  }
  run(g) {
    let r;
    while (!(r = g.next()).done);
    return r.value;
  }

  // ---------------------------------------------------------------- what is known, and where the eye may go
  knows(cx, cz) {
    return this.realm.knows(cx, cz);
  }
  /** The top of the cloud bank over an unknown land; it thins out toward ground that is known. */
  cloud(o, X0, Z0) {
    const X = Math.floor(X0 / 4) * 4 + 2,
      Z = Math.floor(Z0 / 4) * 4 + 2; // in big soft blocks
    let e = 200;
    for (const [a, b, v] of [
      [1, 0, 160 - o.a],
      [-1, 0, 160 + o.a],
      [0, 1, 160 - o.b],
      [0, -1, 160 + o.b],
    ])
      if (v < e && this.knows(o.cx + a, o.cz + b)) e = v;
    for (const a of [-1, 1])
      for (const b of [-1, 1]) {
        const v = Math.hypot(160 - a * o.a, 160 - b * o.b);
        if (v < e && this.knows(o.cx + a, o.cz + b)) e = v;
      }
    const n = fbm(X * 0.024, Z * 0.024, 8, 4),
      f = e + (noise2(X * 0.09, Z * 0.09, 5) - 0.5) * 9;
    return Math.max(lerp(SEA - 2, 14 + n * 34, smooth(-4, 34, f)), o.h + lerp(-1, 3 + n * 5, smooth(-5, 7, f))); // it hangs over the ground, and swallows it a few steps in
  }
  /** What the eye meets here: ground, sea, or cloud. Coordinates are those of the valley being played. */
  top(x, z) {
    const X = x + this.off[0],
      Z = z + this.off[1],
      o = this.globe.at(X, Z),
      h = Math.max(SEA, o.h);
    return this.knows(o.cx, o.cz) ? h : Math.max(h, this.cloud(o, X, Z));
  }
  /** Keep the view over known lands. Returns true if it was held back. */
  hold(r) {
    const [ox, oz] = this.off,
      X = r.tx + ox,
      Z = r.tz + oz,
      B = 122;
    let [cx, cz] = this.globe.cell(X, Z),
      hit = false;
    if (!this.knows(cx, cz)) {
      hit = true;
      [cx, cz] = this.last || this.realm.home.cell;
    }
    this.last = [cx, cz];
    let a = X - 64 - cx * LAND,
      b = Z - 64 - cz * LAND;
    const K = (i, j) => this.knows(cx + i, cz + j),
      lim = (v, open0, open1) => {
        const n = clamp(v, open0 ? -160 : -B, open1 ? 159.9 : B);
        if (n !== v) hit = true;
        return n;
      };
    a = lim(a, K(-1, 0), K(1, 0));
    b = lim(b, K(0, -1), K(0, 1));
    if (Math.abs(a) > B && Math.abs(b) > B && !K(Math.sign(a), Math.sign(b))) {
      hit = true;
      if (Math.abs(a) < Math.abs(b)) a = Math.sign(a) * B;
      else b = Math.sign(b) * B;
    }
    r.tx = a + 64 + cx * LAND - ox;
    r.tz = b + 64 + cz * LAND - oz;
    return hit;
  }

  // ---------------------------------------------------------------- choosing what to build next
  plan() {
    const r = this.w.rig,
      X = r.x + this.off[0],
      Z = r.z + this.off[1],
      keep = new Set(),
      todo = [];
    this.px = r.x;
    this.pz = r.z;
    for (let j = Math.floor((Z - FAR) / W); j <= Math.floor((Z + FAR) / W); j++)
      for (let i = Math.floor((X - FAR) / W); i <= Math.floor((X + FAR) / W); i++) {
        const d = Math.hypot((i + 0.5) * W - X, (j + 0.5) * W - Z);
        if (d > FAR) continue;
        if (this.ours(i, j)) continue; // the valley itself is drawn in full elsewhere
        const k = i + ',' + j,
          s = d < 62 ? 1 : d < 128 ? 2 : 4,
          was = this.parts.get(k);
        keep.add(k);
        if (!was || was.stale || was.s > s || (was.s < s && d > (s === 2 ? 76 : 150)))
          todo.push({ x: i, z: j, s, d: d - (was ? 0 : 150), k });
      }
    for (const [k, p] of this.parts)
      if (!keep.has(k)) {
        this.drop(p);
        this.parts.delete(k);
      }
    if (this.job && !keep.has(this.job.q.k)) this.job = null;
    todo.sort((a, b) => a.d - b.d);
    this.todo = todo;
  }
  /** Is all of a square of ground the village's own land? */
  ours(i, j) {
    const x = i * W - this.off[0],
      z = j * W - this.off[1];
    for (const a of [1, W - 1]) for (const b of [1, W - 1]) if (!this.w.within(x + a, z + b)) return false;
    return true;
  }
  /** Lands have been charted, or settled: whatever stands near them has to be looked at again. */
  refresh() {
    this.knowing = (this.knowing || 0) + 1;
    this.reach = null;
    this.ways = null;
    for (const p of this.parts.values()) p.stale = true;
    this.settle();
    this.plan();
  }
  drop(p) {
    for (const m of p.all) {
      this.root.remove(m);
      if (m.isInstancedMesh) m.dispose();
      else m.geometry.dispose();
    }
  }
  update(dt = 0.016) {
    const r = this.w.rig;
    if (Math.hypot(r.x - this.px, r.z - this.pz) > 14) {
      this.plan();
      this.due = 1;
    }
    if (this.due === 2) this.life();
    else if (this.due && !this.job) this.settle();
    if (!this.job && this.todo.length) {
      const q = this.todo.shift();
      this.job = { q, g: this.make(q.x, q.z, q.s) };
    }
    if (this.job) {
      const t = performance.now(),
        J = this.job;
      let x;
      do x = J.g.next();
      while (!x.done && performance.now() - t < 3);
      if (x.done) {
        this.job = null;
        this.finish(J.q, x.value);
        if (J.q.s < 4) this.w.shadowDirty = true;
      }
    }
    const fall = this.w.U.uAutumn.value;
    if (Math.abs(fall - this.autumn) > 0.05) {
      this.autumn = fall;
      const c = new THREE.Color();
      for (const p of this.parts.values())
        for (const [m, k, L] of p.woods) {
          L.forEach((s, i) => m.setColorAt(i, leafTone(c, k, s[6], s[7], fall)));
          m.instanceColor.needsUpdate = true;
        }
    } // the woods outside turn with those inside
    this.graze();
    this.crowds.update(this.w.g.real, dt);
    if (this.w.frame % 45 === 0 && !this.job) this.settle();
    if (this.w.frame % 90 === 0) {
      const n = this.w.g.folk.filter(f => f.met).length;
      if (this.met !== undefined && n !== this.met) this.refresh();
      this.met = n;
    }
    const st = clamp((this.w.g.weather.discharge - 5) / 75),
      y = -1.15 + 1.5 * Math.pow(st, 0.55),
      silt = this.w.g.water.inSilt(),
      dull = Math.abs(silt - this.stage) > 0.02;
    if (dull) this.stage = silt;
    for (const p of this.parts.values())
      if (p.river) {
        p.river.position.y = y;
        if (dull || p.river.userData.new) {
          p.river.userData.new = false;
          const a = p.river.geometry.attributes.aW;
          for (let i = 0; i < a.count; i++) a.array[i * 4 + 1] = silt;
          a.needsUpdate = true;
        }
      }
    if (this.w.frame % 2 === 0) this.flow(y, silt);
  }

  /**
   * The river just outside the valley starts as a copy of the valley's own edge: each square of water there is
   * carried on outwards with the very height, depth, mud and speed it is drawn with, so the two always meet.
   * Over one chunk it turns into the plain ribbon that runs on through the land.
   */
  flow(y, silt) {
    const G = this.globe,
      [ox, oz] = this.off,
      home = this.realm.home.cell[0],
      w = this.w,
      T = w.g.terrain,
      C = w.wcor;
    if (!C) return;
    this.reach ||= [-1, 1].map(side => {
      const rows = [],
        o = {};
      for (let d = 0; d < BOXES * LONG; d += LONG) {
        const z = side < 0 ? (T.top || 0) - d : (T.foot ?? N - 1) + 1 + d,
          x = G.riverX(home, z + oz);
        G.at(x, z + oz + side * 0.01, o);
        if (!this.knows(o.cx, o.cz) || o.flow <= 0.42 || o.plain <= SEA + 0.6) break;
        rows.push([x - ox, o.plain, z, 1 - smooth(0, W * 0.8, d)]);
      }
      return { side, rows, y: new Float32Array(rows.length) };
    });
    {
      let left = 5;
      const o = {};
      for (const { side, rows, y: Y } of this.reach)
        rows.forEach((r, j) => {
          Y[j] = height(w.g, side, j);
          if (!r[4] && left-- > 0)
            r[4] = [-1, 1].map(s => {
              const L = [];
              for (let q = HALF; q <= SPREAD; q += 2) {
                G.at(r[0] + ox + s * q, r[2] + oz, o);
                L.push(o.h - r[1]);
              }
              return L;
            });
        });
    } // the lie of the land beside each box, a few at a time
    if (!this.sheet) {
      const cap = 2 * REACH * 2 * 2 * (W / 4 + 1) + 2 * COLS * BOXES,
        g = new THREE.BufferGeometry();
      for (const [k, n] of [
        ['position', 3],
        ['normal', 3],
        ['aW', 4],
        ['aFoam', 1],
      ])
        g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(cap * n), n).setUsage(THREE.DynamicDrawUsage));
      for (let i = 0; i < cap; i++) g.attributes.normal.array[i * 3 + 1] = 1;
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(cap * 3), 1));
      this.sheet = new THREE.Mesh(g, w.matWater);
      this.sheet.frustumCulled = false;
      this.sheet.renderOrder = 1;
      this.root.add(this.sheet);
    }
    const g = this.sheet.geometry,
      P = g.attributes.position.array,
      A = g.attributes.aW.array,
      F = g.attributes.aFoam.array,
      I = g.index.array;
    let n = 0,
      q = 0;
    for (const { side, rows } of this.reach) {
      const Y = this.reach[side < 0 ? 0 : 1].y;
      if (rows.length < 2) continue;
      const row = side < 0 ? T.top || 0 : (T.foot ?? N - 1),
        mid = rows[0][0],
        F0 = rows[0][1],
        wet = x => x >= 0 && x < N && w.surf[row * N + x] > -50,
        c = Math.floor(mid);
      let a = c,
        b = c;
      if (!wet(c)) continue;
      while (a > c - REACH + 1 && wet(a - 1)) a--;
      while (b < c + REACH - 1 && wet(b + 1)) b++;
      const own = [Math.max(0.5, mid - a), Math.max(0.5, b + 1 - mid)],
        near = Math.min(rows.length, W / LONG + 1);
      for (let x = a; x <= b; x++)
        for (let j = 0; j < near; j++) {
          const [rx, Fj, z, k] = rows[j],
            y = Y[j],
            wide = [this.span(rows[j], 0, y) / own[0], this.span(rows[j], 1, y) / own[1]];
          for (let e = 0; e < 2; e++) {
            const o = ((row * N + x) * 4 + (side < 0 ? (e ? 2 : 3) : e)) * 6,
              off = x + e - mid,
              far = off * lerp(wide[off < 0 ? 0 : 1], 1, k),
              out = Math.abs(far),
              p = n + e;
            P[p * 3] = rx + far;
            P[p * 3 + 1] = lerp(Fj + y, C[o] + Fj - F0, k);
            P[p * 3 + 2] = z;
            A[p * 4] = lerp(lerp(Math.max(0.5, y + 1.7), 0.3, Math.min(1, out / HALF)), C[o + 1], k);
            A[p * 4 + 1] = lerp(silt, C[o + 2], k);
            A[p * 4 + 2] = C[o + 3] * k;
            A[p * 4 + 3] = lerp(1.7, C[o + 4], k);
            F[p] = C[o + 5] * k;
          }
          if (j) {
            const u = n - 2;
            if (side < 0) {
              I[q++] = u;
              I[q++] = u + 1;
              I[q++] = n + 1;
              I[q++] = u;
              I[q++] = n + 1;
              I[q++] = n;
            } else {
              I[q++] = n;
              I[q++] = n + 1;
              I[q++] = u + 1;
              I[q++] = n;
              I[q++] = u + 1;
              I[q++] = u;
            }
          }
          n += 2;
        }
    }
    // further off, a plain sheet across the river, as wide as the water has spread
    for (const { side, rows, y: Y } of this.reach)
      for (let j = W / LONG; j < rows.length; j++) {
        const r = rows[j],
          l = this.span(r, 0, Y[j]),
          e = this.span(r, 1, Y[j]);
        for (let c = 0; c < COLS; c++, n++) {
          const x = c < COLS >> 1 ? -l * (1 - c / (COLS >> 1)) : e * (c / (COLS >> 1) - 1),
            out = Math.abs(x),
            S = r[4]?.[x < 0 ? 0 : 1],
            deep = Y[j] + 1.7;
          P[n * 3] = r[0] + x;
          P[n * 3 + 1] = r[1] + Y[j];
          P[n * 3 + 2] = r[2];
          A[n * 4] =
            out < HALF
              ? lerp(Math.max(0.5, deep), 0.3, out / HALF)
              : clamp(Y[j] - (S ? S[Math.min(S.length - 1, Math.round((out - HALF) / 2))] : 0), 0.08, 2);
          A[n * 4 + 1] = silt;
          A[n * 4 + 2] = 0;
          A[n * 4 + 3] = out < HALF ? 1.7 : 0.4;
          F[n] = 0;
          if (c && j > W / LONG) {
            const p = n - COLS;
            if (side > 0) {
              I[q++] = p - 1;
              I[q++] = n - 1;
              I[q++] = n;
              I[q++] = p - 1;
              I[q++] = n;
              I[q++] = p;
            } else {
              I[q++] = n - 1;
              I[q++] = p - 1;
              I[q++] = p;
              I[q++] = n - 1;
              I[q++] = p;
              I[q++] = n;
            }
          }
        }
      }
    for (const [a, m] of [
      [g.attributes.position, n],
      [g.attributes.aW, n],
      [g.attributes.aFoam, n],
      [g.index, q],
    ]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, m * a.itemSize);
      a.needsUpdate = true;
    }
    g.setDrawRange(0, q);
  }

  /** How far to one side water at this height reaches before the land stops it. */
  span(r, s, y) {
    const L = r[4]?.[s];
    if (!L || y < -0.25) return HALF;
    let k = 0;
    while (k < L.length - 1 && L[k] < y) k++;
    return HALF + (k ? k * 2 + 0.6 : 0);
  }

  // ---------------------------------------------------------------- one square of ground
  *make(ci, cj, S) {
    const G = this.globe,
      n = W / S,
      m = n + 2,
      H = new Float32Array(m * m),
      C = new Float32Array(m * m * 4),
      X0 = ci * W,
      Z0 = cj * W,
      spots = [],
      sea = new Float32Array(17 * 17),
      o = {};
    const lx = Math.floor((X0 + 96) / LAND),
      lz = Math.floor((Z0 + 96) / LAND),
      ax = X0 - lx * LAND,
      az = Z0 - lz * LAND,
      L = G.land(lx, lz),
      town =
        ax >= 0 &&
        ax < CORE &&
        az >= 0 &&
        az < CORE &&
        L.kind === 'valley' &&
        (this.realm.at(lx, lz) || L.folk) &&
        this.knows(lx, lz)
          ? G.terrain(L)
          : null; // a settled valley shows its real ground
    let wet = false,
      pond = false,
      lake = 0;
    const K = new Float32Array(m * m),
      own = X0 - this.off[0] < N && X0 + W > this.off[0] && Z0 - this.off[1] < N && Z0 + W > this.off[1],
      mine = new Uint8Array(m * m); // squares the village has unlocked, which are drawn in full elsewhere
    for (let j = 0; j < m; j++) {
      for (let i = 0; i < m; i++) {
        const X = X0 + (i - 0.5) * S,
          Z = Z0 + (j - 0.5) * S,
          k = j * m + i,
          u = Math.floor(X - lx * LAND),
          v = Math.floor(Z - lz * LAND);
        G.at(X, Z, o);
        let h = o.h,
          c,
          kind = -1;
        const known = this.knows(o.cx, o.cz),
          top = known ? -99 : this.cloud(o, X, Z);
        if (top > h) {
          h = Math.max(h + 0.5, Math.round(top / 3) * 3);
          const q = 1.18 + hash2(X >> 2, Z >> 2, 3) * 0.1;
          c = [q * 0.93, q * 0.98, q * 1.03, 0];
        } else if (town && u >= 0 && v >= 0 && u < CORE && v < CORE) {
          const w = v * CORE + u;
          kind = town.kind[w];
          h = o.h = town.base[w];
          c = G.paint(o, X, Z, kind);
        } else {
          kind = G.sort(o, X, Z);
          if (kind !== KIND.BED && h > SEA && h - o.plain < 20 && this.track(X, Z)) kind = KIND.DIRT;
          c = G.paint(o, X, Z, kind);
          h = level(h, o.d);
        }
        H[k] = h;
        C.set(c, k * 4);
        if (h < SEA) wet = true;
        if (top <= o.h && o.lake > -50) {
          lake = o.lake;
          K[k] = h < lake ? lake : 0;
          if (h < lake) pond = true;
        }
        if (own && this.w.within(X - this.off[0], Z - this.off[1])) mine[k] = 1;
        else if (top <= h + 0.3 && known && i && j && i <= n && j <= n)
          if (kind >= 0) {
            if (kind === KIND.GRASS || kind === KIND.SAND) this.plant(spots, o, X, Z, h, c, S, kind, town);
          } else if ((X0 + (i - 0.5) * S) % 4 < S && (Z0 + (j - 0.5) * S) % 4 < S) this.sow(spots, o, X, Z, h, c);
      }
      yield;
    }
    const pos = [],
      nor = [],
      col = [],
      mask = [],
      ind = [],
      quad = (p, nn, a, b, mm) => {
        const q = pos.length / 3;
        for (let k = 0; k < 4; k++) {
          pos.push(p[k * 3], p[k * 3 + 1], p[k * 3 + 2]);
          nor.push(nn[0], nn[1], nn[2]);
          const c = k < 2 ? a : b;
          col.push(c[0], c[1], c[2]);
          mask.push(mm);
        }
        ind.push(q, q + 1, q + 2, q, q + 2, q + 3);
      };
    for (let j = 1; j <= n; j++) {
      for (let i = 1; i <= n; i++) {
        const k = j * m + i;
        if (mine[k]) continue;
        const h = H[k],
          x = (i - 1) * S,
          z = (j - 1) * S,
          c = [C[k * 4], C[k * 4 + 1], C[k * 4 + 2]],
          g = C[k * 4 + 3],
          d = g ? [0.35, 0.255, 0.168] : [c[0] * 0.84, c[1] * 0.84, c[2] * 0.84],
          e = [d[0] * 0.8, d[1] * 0.8, d[2] * 0.8];
        quad([x, h, z + S, x + S, h, z + S, x + S, h, z, x, h, z], [0, 1, 0], c, c, g);
        const side = (q, edge) => {
          const l = H[q] - (edge ? 1.5 : 0);
          return l < h - 0.01 ? l : null;
        };
        let l; // the rim hangs a little lower, to close the join with a coarser neighbour
        if ((l = side(k + 1, i === n)) !== null)
          quad([x + S, l, z + S, x + S, l, z, x + S, h, z, x + S, h, z + S], [1, 0, 0], e, d, 0);
        if ((l = side(k - 1, i === 1)) !== null) quad([x, l, z, x, l, z + S, x, h, z + S, x, h, z], [-1, 0, 0], e, d, 0);
        if ((l = side(k + m, j === n)) !== null)
          quad([x, l, z + S, x + S, l, z + S, x + S, h, z + S, x, h, z + S], [0, 0, 1], e, d, 0);
        if ((l = side(k - m, j === 1)) !== null) quad([x + S, l, z, x, l, z, x, h, z, x + S, h, z], [0, 0, -1], e, d, 0);
      }
      if (S < 4) yield;
    }
    const out = { pos, nor, col, mask, ind, spots, sea: null, river: null, lake: null };
    if (pond) {
      // lakes stand at a level of their own
      const P = [],
        A = [],
        I = [],
        q = Math.max(S, 2),
        f = q / S;
      for (let j = 0; j < W / q; j++)
        for (let i = 0; i < W / q; i++) {
          let l = 0,
            lo = 99;
          for (let b = 0; b < f; b++)
            for (let a = 0; a < f; a++) {
              const k = (j * f + b + 1) * m + i * f + a + 1;
              if (K[k]) {
                l = K[k];
                lo = Math.min(lo, H[k]);
              }
            }
          if (!l) continue;
          const b = P.length / 3,
            e = clamp(l - lo, 0.2, 3);
          P.push(i * q, l, j * q + q, i * q + q, l, j * q + q, i * q + q, l, j * q, i * q, l, j * q);
          for (let v = 0; v < 4; v++) A.push(e, 0, 0.12, 0.08);
          I.push(b, b + 1, b + 2, b, b + 2, b + 3);
        }
      if (I.length) out.lake = [P, A, I];
    }
    if (wet) {
      // open water, with its depth at every corner
      const at = (x, z) => H[clamp(Math.floor(z / S), 0, n + 1) * m + clamp(Math.floor(x / S), 0, n + 1)];
      for (let j = 0; j <= 16; j++)
        for (let i = 0; i <= 16; i++)
          sea[j * 17 + i] = SEA - (at(i * 4 + S * 0.5, j * 4 + S * 0.5) + at(i * 4 + S * 1.5, j * 4 + S * 1.5)) / 2;
      const P = [],
        A = [],
        I = [],
        cold = G.at(X0 + 32, Z0 + 32, o).lat;
      const ice = Math.abs(cold) > 66;
      for (let j = 0; j < 16; j++)
        for (let i = 0; i < 16; i++) {
          const q = [sea[(j + 1) * 17 + i], sea[(j + 1) * 17 + i + 1], sea[j * 17 + i + 1], sea[j * 17 + i]];
          if (Math.max(...q) <= 0) continue;
          const b = P.length / 3;
          P.push(i * 4, SEA, j * 4 + 4, i * 4 + 4, SEA, j * 4 + 4, i * 4 + 4, SEA, j * 4, i * 4, SEA, j * 4);
          for (const v of q) A.push(Math.max(0, v), ice ? 0 : 0.01, 0.34, 0.22);
          I.push(b, b + 1, b + 2, b, b + 2, b + 3);
        }
      if (I.length) out.sea = [P, A, I];
    }
    if (L.kind !== 'ice' && !(lx === this.realm.home.cell[0] && Z0 - this.off[1] >= -5 * W && Z0 - this.off[1] < N + 5 * W)) {
      // the river (next to the valley, flow() draws it), as a ribbon down the middle of its bed
      const P = [],
        A = [],
        I = [];
      let last = false;
      for (let z = 0; z <= W; z += 4) {
        const x = G.riverX(lx, Z0 + z);
        G.at(x, Z0 + z, o);
        const F = o.plain,
          ok = x >= X0 - 6 && x < X0 + W + 6 && o.flow > 0.42 && this.knows(o.cx, o.cz) && F > SEA + 0.6;
        if (ok) {
          const b = P.length / 3,
            w = 5.4;
          for (const s of [-1, 0, 1]) {
            P.push(x - X0 + s * w, F, z);
            A.push(s ? 0.3 : 0.9, 0, 0, 1.7);
          }
          if (last) I.push(b - 3, b, b - 2, b - 2, b, b + 1, b - 2, b + 1, b - 1, b - 1, b + 1, b + 2);
        }
        last = ok && x < X0 + W && x >= X0;
      }
      if (I.length) out.river = [P, A, I];
    }
    return out;
  }
  /** Is there a trodden road here, leading to the neighbours? */
  track(X, Z) {
    this.roads ||= this.globe.roads();
    for (const [a, b, bend] of this.roads) {
      const dx = b[0] - a[0],
        dz = b[1] - a[1],
        l2 = dx * dx + dz * dz,
        u = ((X - a[0]) * dx + (Z - a[1]) * dz) / l2;
      if (u < -0.02 || u > 1.02) continue;
      const l = Math.sqrt(l2),
        off =
          ((X - a[0]) * -dz + (Z - a[1]) * dx) / l -
          Math.sin(u * Math.PI) * bend -
          Math.sin(u * 14) * 2.2 * Math.sin(u * Math.PI);
      if (Math.abs(off) < 1.5) return true;
    }
    return false;
  }
  /** What grows on a square of a valley's country: the very rule the valley itself is planted by, step for step. */
  plant(spots, o, X, Z, h, c, S, kind, town) {
    const L = o.look.land,
      T = this.globe.shape(L),
      ox = L.cx * LAND,
      oz = L.cz * LAND,
      f = o.look.free,
      far = o.look.far,
      id = T.seed & 1023,
      wood = town && (town.wood ||= new Set(town.trees.map(t => t.z * CORE + t.x)));
    if (h < SEA + 0.7 || h < o.lake + 0.3 || o.d < 7.5) return;
    if (town && Math.hypot(X - ox - town.home.x, Z - oz - town.home.z) < 15) return;
    const near = S === 1 && kind === KIND.GRASS && c[3] ? 0.32 * smooth(150, 80, far) : 0;
    for (let b = 0; b < S; b++)
      for (let a = 0; a < S; a++) {
        const x = Math.floor(X - S / 2 + 0.01) + a - ox,
          z = Math.floor(Z - S / 2 + 0.01) + b - oz,
          k = kind !== KIND.GRASS ? 0 : T.tree(x, z, h, o.d, o.plain, f, far),
          r = hash2(x, z, 3);
        if (k && (!wood || x < 0 || z < 0 || x >= CORE || z >= CORE || wood.has(z * CORE + x))) {
          const s = sizeOf(x, z, id) * 1.18;
          spots.push([x + ox + 0.5, h, z + oz + 0.5, s, T.woods[k - 1], Math.floor(r * 4), x, z, 0.95 + r * 0.25]);
          continue;
        }
        const q = T.thing(x, z, f);
        if (q && (far > 100 || !TALL.has(q))) {
          const r = hash2(x, z, 41),
            s = 0.95 + r * 0.5;
          spots.push([
            x + ox + 0.5,
            h,
            z + oz + 0.5,
            s,
            q === 'palm' ? 4 : q === 'cactus' ? 5 : q,
            Math.floor(r * 97),
            x,
            z,
            1.05,
          ]);
        } else if (near && hash2(x, z, 45) < near && noise2(x * 0.16, z * 0.16, 8) >= 0.38) {
          const v = 0.85 + hash2(x, z, 46) * 0.35;
          spots.push([
            x + ox + hash2(x, z, 47),
            h,
            z + oz + hash2(x, z, 48),
            0.8 + hash2(x, z, 49) * 0.9,
            'tuft',
            x * 7 + z,
            c[0] * v,
            c[1] * v,
            c[2] * v,
          ]);
        }
      }
  }
  /** The same for seas, ice and mountains, more thinly. Warmth decides which trees could stand it. */
  sow(spots, o, X, Z, h, c) {
    const A = o.look.land,
      W = WILDS[A.wild],
      T = 25.58 - 0.0072 * o.lat * o.lat - Math.max(0, h - 10) * 0.3,
      r = hash2(X | 0, Z | 0, 9),
      up = h - o.plain,
      v = hash2(X | 0, Z | 0, 41),
      put = k =>
        spots.push([
          X + hash2(X | 0, Z | 0, 1) * 2 - 1,
          h,
          Z + hash2(X | 0, Z | 0, 2) * 2 - 1,
          0.95 + v * 0.5,
          k,
          Math.floor(v * 97),
          X | 0,
          Z | 0,
          1.05,
        ]);
    if (h < SEA + 0.7 || o.d < 9 || (h < o.lake + 0.3 && r > 0.3)) return;
    let q = r;
    for (const [k, p] of W.props) {
      if (q < p) {
        if (h < o.lake && k !== 'reed') return;
        put(k === 'palm' ? 4 : k === 'cactus' ? 5 : k);
        return;
      }
      q -= p;
    }
    if (h < o.lake || up < 0.5 || T < -5) return;
    const [thin, ...kinds] = W.tree;
    if (fbm(X * 0.03, Z * 0.03, 21, 3) < thin || hash2(X | 0, Z | 0, 19) > 0.6 || (!c[3] && A.wild !== 'alps')) return;
    let k = kinds[Math.floor(hash2(X | 0, Z | 0, 23) * kinds.length)];
    if (k < 4) {
      if (T > 20) k = k ? 4 : 0;
      else if (T < 5) k = k === 2 ? 2 : 3;
      else if (up > 22 && k === 0) k = 1;
    }
    put(k);
  }
  finish(q, d) {
    const old = this.parts.get(q.k);
    if (old) this.drop(old);
    const P = { s: q.s, all: [], river: null },
      put = m => {
        m.position.set(q.x * W - this.off[0], m.position.y, q.z * W - this.off[1]);
        this.root.add(m);
        P.all.push(m);
        return m;
      },
      near = q.s < 4;
    const g = put(new THREE.Mesh(this.w.geo(d.pos, d.nor, d.col, d.mask, d.ind), this.w.matGround));
    g.receiveShadow = near;
    g.renderOrder = 3;
    g.castShadow = near;
    const pool = ([p, a, i]) => {
      const b = new THREE.BufferGeometry(),
        c = p.length / 3,
        nn = new Float32Array(c * 3);
      for (let k = 0; k < c; k++) nn[k * 3 + 1] = 1;
      b.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      b.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
      b.setAttribute('aW', new THREE.Float32BufferAttribute(a, 4));
      b.setAttribute('aFoam', new THREE.Float32BufferAttribute(new Float32Array(c), 1));
      b.setIndex(i);
      const m = put(new THREE.Mesh(b, this.w.matWater));
      m.renderOrder = 1;
      return m;
    };
    if (d.sea) pool(d.sea);
    if (d.lake) pool(d.lake);
    if (d.river) {
      P.river = pool(d.river);
      P.river.userData.new = true;
      P.river.frustumCulled = true;
    }
    const by = {};
    for (const s of d.spots) if (q.s < 4 || hash2(s[0] | 0, s[2] | 0, 8) < 0.62) (by[s[4]] ||= []).push(s);
    const M = new THREE.Matrix4(),
      c = new THREE.Color(),
      S = new THREE.Vector3(),
      big = q.s < 4 ? 1 : 1.25;
    P.woods = [];
    for (const k in by) {
      const L = by[k],
        tuft = k === 'tuft',
        prop = this.props[k];
      if (prop && q.s > 2 && !BIG.has(k)) continue;
      const m = new THREE.InstancedMesh(
        tuft ? this.w.tufts.geometry : prop || (q.s < 2 ? this.full : this.low)[k],
        tuft ? this.w.matGrass : prop ? this.w.matModel : this.w.matTree,
        L.length,
      );
      let lo = 1e9,
        hi = -1e9;
      L.forEach((s, i) => {
        const z = big * s[3];
        if (tuft) {
          M.makeRotationY(s[5]);
          M.scale(S.setScalar(z));
          c.setRGB(s[6], s[7], s[8]);
        } else {
          M.makeRotationY(s[5] * 1.5708);
          M.scale(S.set(z, z * s[8], z));
          if (prop) c.setScalar(0.88 + hash2(s[6], s[7], 41) * 0.24);
          else leafTone(c, +k, s[6], s[7], this.autumn);
        }
        M.setPosition(s[0] - q.x * W, s[1], s[2] - q.z * W);
        m.setMatrixAt(i, M);
        m.setColorAt(i, c);
        lo = Math.min(lo, s[1]);
        hi = Math.max(hi, s[1]);
      });
      m.boundingSphere = new THREE.Sphere(new THREE.Vector3(W / 2, (lo + hi) / 2 + 2, W / 2), 48 + (hi - lo) / 2);
      m.receiveShadow = near;
      m.castShadow = near && !tuft;
      put(m);
      if (!prop && !tuft && +k < 6) P.woods.push([m, +k, L]);
    }
    this.parts.set(q.k, P);
  }

  // ---------------------------------------------------------------- other people's roofs
  settle() {
    if (this.due) this.due = 2;
    const [ox, oz] = this.off,
      r = this.w.rig,
      R = this.realm,
      want = new Map(),
      state = (b, hp) => (hp < 0.05 ? 'x' : hp < 0.5 ? 'h' : hp < 0.85 ? 'd' : '');
    for (const T of R.towns)
      if (T.id !== R.here && T.snap)
        want.set('t' + T.id, {
          cell: T.cell,
          key: T.snap.buildings.map(b => (b.prog >= 1 ? b.id + state(b, b.hp) : '')).join(),
          pop: () => T.snap.people.length,
          W: T.W,
          list: () =>
            T.snap.buildings
              .filter(b => b.prog >= 1 && b.kind !== 'dam')
              .map(b => (T.snap.land ? { ...b, x: b.x - PLOT, z: b.z - PLOT } : b)),
        });
    for (const id in SEATS)
      if (this.knows(...SEATS[id]) && !R.at(...SEATS[id])) {
        const V = R.village(id);
        if (V)
          want.set('f' + id, {
            cell: SEATS[id],
            key: (V.hp || []).map(v => state(null, v)).join(),
            pop: () => V.pop,
            W: V.W,
            list: () =>
              R.homestead(id).map((b, k) => {
                const hp = V.hp?.[k] ?? 1;
                return {
                  ...b,
                  prog: 1,
                  hp,
                  roof: hp > 0.7 ? hp : hp * 0.6,
                  wall: Math.min(1, hp + 0.2),
                  base: 1,
                  health: 1,
                  grow: b.kind === 'field' ? (this.w.g.season === 3 ? 0 : 0.55) : undefined,
                  sails: true,
                  herd: 0,
                  gone: hp < 0.05,
                };
              }),
          });
      }
    for (const [k, m] of this.towns) if (!want.has(k)) this.forget(k, m);
    let one = false;
    for (const [k, w] of want) {
      const x = w.cell[0] * LAND - ox,
        z = w.cell[1] * LAND - oz,
        d = Math.hypot(x + 64 - r.x, z + 64 - r.z),
        m = this.towns.get(k);
      if (d > FAR + 40) {
        if (m) this.forget(k, m);
        continue;
      }
      if (m?.key === w.key) continue;
      if (one) {
        this.due ||= 1;
        continue;
      }
      one = true; // one a frame: a whole village takes a moment to put together
      const L = w.list().filter(b => !b.gone),
        G = [];
      for (const b of L) {
        G.push([building({ ...b, water: 0 }), b.x + b.w / 2, b.y ?? 6, b.z + b.d / 2, b.rot || 0]);
        if (b.lo < b.y - 0.05 && b.kind !== 'bridge' && b.kind !== 'link')
          G.push([
            mesh([[-b.w / 2, b.lo - b.y - 0.2, -b.d / 2, b.w, b.y - b.lo + 0.2, b.d, '#8b8577']], 3),
            b.x + b.w / 2,
            b.y,
            b.z + b.d / 2,
            0,
          ]);
      }
      if (m) this.forget(k, m);
      if (!G.length) continue;
      const q = new THREE.Mesh(join(G), this.w.matModel);
      q.position.set(x, 0, z);
      q.castShadow = q.receiveShadow = true;
      this.root.add(q);
      const T = this.globe.terrain(this.globe.land(...w.cell));
      this.towns.set(k, { m: q, key: w.key, x, z, T, list: L, W: w.W, pop: w.pop, spots: walks(T, L) });
    }
  }
  forget(k, t) {
    this.root.remove(t.m);
    t.m.geometry.dispose();
    this.towns.delete(k);
  }
  /** The heart of whatever village stands in a land, in the coordinates of the valley being played, or null. */
  heart(cx, cz) {
    const R = this.realm,
      T = R.at(cx, cz),
      id = Object.keys(SEATS).find(k => SEATS[k][0] === cx && SEATS[k][1] === cz);
    if (!T && !(id && R.village(id))) return null;
    const h = this.globe.terrain(this.globe.land(cx, cz)).home;
    return { x: h.x + cx * LAND - this.off[0], z: h.z + cz * LAND - this.off[1] };
  }
  /** The road from this valley's edge to the fire of another place, every pace and a half: [x, y, z] here, water crossed at bank height. */
  way(cell, side) {
    this.ways ||= new Map();
    const key = cell + side;
    let P = this.ways.get(key);
    if (P) return P;
    P = [];
    const G = this.globe,
      H = this.realm.home.cell,
      T = G.terrain(G.land(...H)),
      e = T.exits[side],
      end = this.heart(...cell),
      ox = this.off[0],
      oz = this.off[1];
    if (!end) return P;
    const go = [[e[0] + PAD(), e[1] + PAD()]];
    if (!H[0] && !H[1]) {
      this.track(0, 0);
      const k = cell[0] < 0 ? 0 : cell[0] > 0 ? 1 : 2,
        R = Math.abs(cell[0]) + Math.abs(cell[1]) === 1 && cell[1] >= 0 ? this.roads[k] : null;
      if (R) {
        for (let n = 1; n <= 60; n++) {
          const [x, z] = G.along(R, n / 60);
          go.push([x - ox, z - oz]);
        }
      }
    }
    const id = Object.keys(SEATS).find(k => SEATS[k][0] === cell[0] && SEATS[k][1] === cell[1]),
      B = id && this.realm.homestead(id).find(b => b.kind === 'bridge'),
      cx = cell[0] * LAND - ox,
      cz = cell[1] * LAND - oz;
    if (B) {
      const near = e[0] < 64 ? B.x + B.w : B.x,
        far = e[0] < 64 ? B.x : B.x + B.w;
      go.push([near + cx, B.z + 1 + cz], [far + cx, B.z + 1 + cz]);
    }
    go.push([end.x + (e[0] < 64 ? 3.5 : -2.5), end.z + 3.5]);
    for (let n = 1; n < go.length; n++) {
      const [a, b] = [go[n - 1], go[n]],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]),
        m = Math.max(1, Math.round(l / 1.5));
      for (let k = n > 1 ? 1 : 0; k <= m; k++) {
        const x = a[0] + ((b[0] - a[0]) * k) / m,
          z = a[1] + ((b[1] - a[1]) * k) / m,
          o = G.at(x + ox, z + oz);
        if (n < 62 && this.w.within(x, z)) continue; // over the village's own land the road is really there
        P.push([
          x,
          B && Math.abs(z - cz - B.z - 1) < 1.4 && x - cx > B.x && x - cx < B.x + B.w
            ? B.y + 0.1
            : Math.max(o.h, SEA - 0.1, o.d < 8 && o.flow > 0.5 ? o.plain - 0.5 : -9),
          z,
          this.knows(o.cx, o.cz),
          o.h < SEA,
        ]);
      }
    }
    this.ways.set(key, P);
    return P;
  }
  /** Landmarks and grazing herds of the known lands round about. */
  life() {
    const r = this.w.rig,
      [ox, oz] = this.off,
      [cx, cz] = this.globe.cell(r.x + ox, r.z + oz),
      keep = new Set();
    let one = false;
    this.due = 0;
    for (const [i, j] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ]) {
      // nearest first, and one a frame
      const L = this.globe.land(cx + i, cz + j),
        k = L.cx + ',' + L.cz;
      if (!this.knows(L.cx, L.cz)) continue;
      const W = WILDS[L.wild];
      keep.add(k);
      if (this.sights.has(k) && (!W.herd || this.herds.has(k))) continue;
      if (one) {
        this.due = 2;
        continue;
      }
      one = true;
      if (!this.sights.has(k)) {
        const y = (x, z) => Math.max(this.globe.at(L.mx + x, L.mz + z).h, L.kind === 'sea' ? SEA - 1.2 : -9),
          fume = L.mark === 'smoke',
          m = fume
            ? new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.smoke, 34)
            : L.mark
              ? new THREE.Mesh(
                  landmark(L.mark, y, L.kind === 'ice' || L.wild === 'bergs' ? 2 : L.kind === 'sea' ? 1 : 0),
                  this.w.matModel,
                )
              : null;
        if (fume) {
          m.frustumCulled = false;
          m.base = y(0, 0);
          m.tall = 0.4;
        }
        if (m) {
          m.position.set(L.mx - ox, 0, L.mz - oz);
          m.castShadow = m.receiveShadow = !fume;
          this.root.add(m);
        }
        this.sights.set(k, m);
      }
      if (W.herd && !this.herds.has(k)) {
        const n = W.herd === 'whale' ? 3 : W.herd === 'elephant' ? 6 : W.herd === 'penguin' || W.herd === 'geese' ? 18 : 11,
          m = new THREE.InstancedMesh(beast(W.herd), this.w.matModel, n);
        m.castShadow = true;
        m.frustumCulled = false;
        this.root.add(m);
        const a = hash2(L.cx, L.cz, 7) * 6.283,
          R = L.kind === 'valley' ? 106 : 70;
        this.herds.set(k, {
          m,
          n,
          kind: W.herd,
          L,
          x: L.cx * LAND + 64 + Math.cos(a) * R,
          z: L.cz * LAND + 64 + Math.sin(a) * R,
          y: new Float32Array(n),
          at: 0,
        });
      }
    }
    for (const [k, m] of this.sights)
      if (!keep.has(k)) {
        if (m) {
          this.root.remove(m);
          m.geometry.dispose();
        }
        this.sights.delete(k);
      }
    for (const [k, h] of this.herds)
      if (!keep.has(k)) {
        this.root.remove(h.m);
        h.m.geometry.dispose();
        h.m.dispose();
        this.herds.delete(k);
      }
  }
  /** Herds drift, stop to graze, and drift on. Whales come up to breathe. */
  graze() {
    const t = this.w.g.real,
      [ox, oz] = this.off,
      r = this.w.rig,
      O = (this.obj ||= new THREE.Object3D());
    for (const m of this.sights.values())
      if (m?.tall) {
        const v = m.tall;
        for (let k = 0; k < 34; k++) {
          const u = (t * 0.018 + k / 34) % 1,
            s = (2.4 + u * 13) * v * Math.min(1, u * 9) * Math.min(1, (1 - u) * 3);
          O.position.set(
            (u * u * 34 + Math.sin(k * 2.3) * (1 + u * 5)) * v,
            m.base + 1 + u * 62 * v,
            (Math.cos(k * 3.1) * (1 + u * 5) + u * u * 12) * v,
          );
          O.rotation.set(k, t * 0.05 + k, 0);
          O.scale.set(s, s * 0.8, s);
          O.updateMatrix();
          m.setMatrixAt(k, O.matrix);
        }
        m.instanceMatrix.needsUpdate = true;
      }
    for (const h of this.herds.values()) {
      const X = h.x + Math.cos(t * 0.011) * 22,
        Z = h.z + Math.sin(t * 0.013) * 22,
        far = Math.hypot(X - ox - r.x, Z - oz - r.z);
      h.m.visible = far < 190;
      if (!h.m.visible) continue;
      const sea = h.kind === 'whale',
        q = sea ? 26 : 9;
      for (let k = 0; k < h.n; k++) {
        const a = hash2(k, 1, 3) * 6.283,
          d = Math.sqrt(hash2(k, 2, 3)) * q,
          p = t * (sea ? 0.03 : 0.05) + k * 1.7,
          x = X + Math.cos(a) * d + Math.sin(p) * 3,
          z = Z + Math.sin(a) * d + Math.cos(p * 0.8) * 3;
        if ((this.w.frame + k) % 12 === 0 || !h.at) {
          const o = this.globe.at(x, z);
          h.y[k] =
            o.h < Math.max(SEA, o.lake) || (o.d < 6 && o.flow > 0.5)
              ? h.kind === 'geese'
                ? Math.max(SEA, o.lake, o.plain - 1) - 0.25
                : -50
              : Math.round(o.h * 2) / 2;
          if (sea) h.y[k] = o.h < -1 ? SEA : -50;
        }
        const vx = -Math.sin(t * 0.011) * 0.24 + Math.cos(p) * 0.15,
          vz = Math.cos(t * 0.013) * 0.29 - Math.sin(p * 0.8) * 0.12;
        O.position.set(
          x - ox,
          h.y[k] + (sea ? -1.1 + Math.sin(t * 0.35 + k * 2) * 1.1 : Math.abs(Math.sin(t * 3 + k)) * 0.03),
          z - oz,
        );
        O.rotation.set(sea ? Math.cos(t * 0.35 + k * 2) * 0.12 : 0, Math.atan2(vx, vz) + Math.sin(k) * 0.5, 0);
        O.scale.setScalar(0.85 + hash2(k, 5) * 0.35);
        O.updateMatrix();
        h.m.setMatrixAt(k, O.matrix);
      }
      h.at = 1;
      h.m.instanceMatrix.needsUpdate = true;
    }
  }
}
