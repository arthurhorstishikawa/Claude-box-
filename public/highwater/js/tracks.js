// Draws the railways and the telegraph: ballast, sleepers and rails that follow the ground, poles with their wire, and the
// trains that run on them, from the station out over the hills to the other town. The rules are in rails.js.
import { N } from './terrain.js';
import { off } from './plots.js';
import { SEA } from './globe.js';
import { SEATS } from './folk.js';
import { mesh } from './models.js';
import { siding } from './rails.js';
import { DAY } from './village.js';
import { clamp, hash2, lerp } from './util.js';
const THREE = window.THREE,
  PACE = 11,
  PUFFS = 26; // paces a train covers in a second, and puffs of smoke in the air at most

const engine = () =>
  mesh(
    [
      [-0.4, 0.3, -1.1, 0.8, 0.2, 2.3, '#2b3135'],
      [-0.34, 0.5, -0.1, 0.68, 0.62, 1.2, '#2f6b5e'],
      [-0.26, 1.08, -0.05, 0.52, 0.1, 1.1, '#3a8070'],
      [-0.44, 0.5, -1.1, 0.88, 1.0, 0.95, '#a34431'],
      [-0.36, 0.98, -0.18, 0.72, 0.34, 0.06, '#ffdf8f', { glow: 0.6 }],
      [-0.52, 1.5, -1.2, 1.04, 0.1, 1.15, '#262b2e'],
      [-0.12, 1.1, 0.7, 0.24, 0.55, 0.24, '#262b2e'],
      [-0.17, 1.6, 0.65, 0.34, 0.12, 0.34, '#3a4145'],
      [-0.1, 1.15, 0.25, 0.2, 0.22, 0.2, '#d9a441'],
      [-0.36, 0.52, 1.1, 0.72, 0.56, 0.06, '#22272a'],
      [-0.09, 0.95, 1.12, 0.18, 0.18, 0.1, '#ffe9a8', { glow: 1.4 }],
      [-0.42, 0.12, 1.12, 0.84, 0.14, 0.2, '#8a3527'],
      ...[-0.85, -0.2, 0.5].flatMap(z => [
        [-0.47, 0.06, z, 0.12, 0.42, 0.42, '#1d2123'],
        [0.35, 0.06, z, 0.12, 0.42, 0.42, '#1d2123'],
      ]),
      [-0.5, 0.24, -0.7, 0.05, 0.07, 1.5, '#c9ccc8'],
      [0.45, 0.24, -0.7, 0.05, 0.07, 1.5, '#c9ccc8'],
    ],
    4,
  );
const wagon = c =>
  mesh(
    [
      [-0.42, 0.3, -0.95, 0.84, 0.14, 1.9, '#2b3135'],
      [-0.44, 0.44, -0.95, 0.88, 0.5, 0.08, c],
      [-0.44, 0.44, 0.87, 0.88, 0.5, 0.08, c],
      [-0.46, 0.44, -0.95, 0.08, 0.5, 1.9, c],
      [0.38, 0.44, -0.95, 0.08, 0.5, 1.9, c],
      [-0.3, 0.6, -0.75, 0.6, 0.5, 0.6, '#cbb58a'],
      [-0.32, 0.6, -0.05, 0.62, 0.42, 0.75, '#a87d4f'],
      ...[-0.65, 0.3].flatMap(z => [
        [-0.45, 0.06, z, 0.1, 0.34, 0.34, '#1d2123'],
        [0.35, 0.06, z, 0.1, 0.34, 0.34, '#1d2123'],
      ]),
    ],
    6,
  );
const coach = () =>
  mesh(
    [
      [-0.42, 0.3, -0.98, 0.84, 0.14, 1.96, '#2b3135'],
      [-0.45, 0.44, -0.96, 0.9, 0.36, 1.92, '#7c2f28'],
      [-0.45, 0.8, -0.96, 0.9, 0.42, 1.92, '#ead9b0'],
      ...[-0.8, -0.3, 0.2, 0.62].flatMap(z => [
        [-0.47, 0.86, z, 0.04, 0.28, 0.3, '#ffdf9a', { glow: 0.9 }],
        [0.43, 0.86, z, 0.04, 0.28, 0.3, '#ffdf9a', { glow: 0.9 }],
      ]),
      [-0.5, 1.22, -1.02, 1.0, 0.09, 2.04, '#3b4448'],
      [-0.3, 1.31, -0.95, 0.6, 0.09, 1.9, '#4a5458'],
      ...[-0.68, 0.32].flatMap(z => [
        [-0.45, 0.06, z, 0.1, 0.34, 0.34, '#1d2123'],
        [0.35, 0.06, z, 0.1, 0.34, 0.34, '#1d2123'],
      ]),
    ],
    7,
  );
const pole = () =>
  mesh(
    [
      [-0.06, -0.5, -0.06, 0.12, 3.1, 0.12, '#6b4a33'],
      [-0.42, 2.3, -0.05, 0.84, 0.08, 0.1, '#7a5638'],
      [-0.38, 2.38, -0.03, 0.07, 0.12, 0.07, '#cfe6e2'],
      [0.31, 2.38, -0.03, 0.07, 0.12, 0.07, '#cfe6e2'],
    ],
    8,
  );

export class Tracks {
  constructor(root, mat) {
    this.root = root;
    this.mat = mat;
    this.key = '';
    this.ways = new Map();
    this.cars = [];
    this.puffs = [];
    this.M = new THREE.Matrix4();
    this.Q = new THREE.Quaternion();
    this.E = new THREE.Euler(0, 0, 0, 'YXZ');
    this.P = new THREE.Vector3();
    this.S = new THREE.Vector3();
    this.c = new THREE.Color();
  }
  /** The line on the ground, every pace of it: [x, y, z, ground, seen]. */
  course(g, out, l) {
    const T = g.terrain,
      L = l.cells.map(i => {
        const b = g.occ[i] && g.bmap?.get(g.occ[i]),
          deck = b && (b.kind === 'bridge' || b.kind === 'dam') ? b.y + 0.05 : -99,
          y = Math.max(T.bed[i], deck);
        return [(i % N) + 0.5, y, ((i / N) | 0) + 0.5, y, true];
      }),
      cell = typeof l.to === 'number' ? out.realm.town(l.to)?.cell : SEATS[l.to];
    if (l.prog >= 1 && cell) for (const p of out.way(cell, l.side)) L.push([p[0], Math.max(p[1], SEA + 0.9), p[2], p[1], p[3]]);
    if (L.length < 3) return [];
    const R = [];
    for (let k = 0; k < L.length; k++) {
      let x = 0,
        z = 0,
        y = -99,
        n = 0;
      for (let j = -2; j <= 2; j++) {
        const q = L[clamp(k + j, 0, L.length - 1)];
        x += q[0];
        z += q[2];
        n++;
        y = Math.max(y, q[1]);
      }
      R.push([x / n, y, z / n, L[k][3], L[k][4]]);
    }
    const S = R.map((q, k) => {
        let y = 0;
        for (let j = -3; j <= 3; j++) y += R[clamp(k + j, 0, R.length - 1)][1];
        return [q[0], Math.max(y / 7, q[3] + 0.02), q[2], q[3], q[4]];
      }),
      P = [S[0]];
    let left = 1; // evenly spaced
    for (let k = 1; k < S.length; k++) {
      const a = S[k - 1],
        b = S[k],
        d = Math.hypot(b[0] - a[0], b[2] - a[2]);
      let at = left;
      for (; at <= d; at += 1) {
        const u = at / d;
        P.push([lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u), lerp(a[3], b[3], u), b[4]]);
      }
      left = at - d;
    }
    return P;
  }
  build(g, out) {
    for (const m of this.all || []) {
      this.root.remove(m);
      if (m.isInstancedMesh) m.dispose();
      else m.geometry.dispose();
    }
    this.all = [];
    this.ways.clear();
    const B = [],
      poles = [],
      W = [],
      box = (x, y, z, a, tilt, w, h, d, c) => B.push([x, y, z, a, tilt, w, h, d, c]);
    for (const l of g.lines || []) {
      let P = this.course(g, out, l);
      if (P.length < 3) continue;
      if (l.prog < 1) P = P.slice(0, Math.max(3, Math.ceil(P.length * l.prog)));
      this.ways.set(l.kind + l.to, P);
      if (l.kind === 'rail')
        for (let k = 0, step = 1; k < P.length - 1; k += step) {
          const p = P[k],
            far = Math.hypot(p[0] - N / 2, p[2] - N / 2);
          step = far > 105 ? 3 : 1;
          const q = P[Math.min(P.length - 1, k + step)];
          if (!p[4] || !q[4]) continue;
          const dx = q[0] - p[0],
            dz = q[2] - p[2],
            len = Math.hypot(dx, dz) || 1,
            a = Math.atan2(dx, dz),
            t = -Math.atan2(q[1] - p[1], len),
            x = (p[0] + q[0]) / 2,
            y = (p[1] + q[1]) / 2,
            z = (p[2] + q[2]) / 2,
            low = Math.min(p[3], q[3]),
            gone = l.cut > 0 && Math.abs(k - l.cells.length / 2) < 5 * l.cut + 1,
            L = len + 0.04;
          if (y - low > 0.45) {
            box(x, (y + low) / 2 - 0.1, z, a, 0, 1.0, y - low + 0.1, y - low > 1.2 && k % 4 ? 0.0 : 0.3, '#7a5638');
            box(x, y - 0.02, z, a, t, 1.3, 0.12, L, '#8d6240');
          } else box(x, y + 0.02 - (y - low + 0.2) / 2, z, a, t, 1.5, y - low + 0.24, L, k % 2 ? '#8b8780' : '#949089'); // a bank of gravel, or a trestle where it would be too high
          if (gone) {
            if (hash2(k, 5) < 0.6)
              box(x + hash2(k, 6) - 0.5, low + 0.12, z, a + hash2(k, 7) * 2, 0.2, 1.1, 0.08, 0.18, '#5d4029');
            continue;
          }
          box(x, y + 0.09, z, a, t, 1.16, 0.08, step > 1 ? 0.3 : 0.24, k % 3 ? '#6b4a33' : '#5d4029');
          const sx = Math.cos(a) * 0.33,
            sz = -Math.sin(a) * 0.33;
          for (const s of [-1, 1]) box(x + sx * s, y + 0.17, z + sz * s, a, t, 0.07, 0.09, L, '#a9aeb0');
        }
      else {
        let was = null;
        const mid = Math.floor(l.cells.length / 2);
        for (let k = 2; k < P.length; k += 8) {
          const p = P[k],
            q = P[Math.min(P.length - 1, k + 1)];
          if (!p[4]) {
            was = null;
            continue;
          }
          const a = Math.atan2(q[0] - p[0], q[2] - p[2]),
            sx = Math.cos(a),
            sz = -Math.sin(a),
            o = 1.15,
            x = p[0] + sx * o,
            z = p[2] + sz * o,
            down = l.cut > 0 && Math.abs(k - mid) < 9,
            inn = !off(g.terrain, x, z),
            y = inn ? g.terrain.bed[(z | 0) * N + (x | 0)] : p[3],
            top = [-1, 1].map(s => [x + sx * 0.35 * s, y + (down ? 0.3 : 2.5), z + sz * 0.35 * s]);
          poles.push([x, y, z, a, down ? 1.35 : 0]);
          if (was)
            for (let s = 0; s < 2; s++) {
              let u0 = was[s];
              for (let n = 1; n <= 4; n++) {
                const u = n / 4,
                  c = [
                    lerp(was[s][0], top[s][0], u),
                    lerp(was[s][1], top[s][1], u) - Math.sin(u * Math.PI) * 0.35,
                    lerp(was[s][2], top[s][2], u),
                  ];
                W.push(...u0, ...c);
                u0 = c;
              }
            }
          was = top;
        }
      }
    }
    // every station has its own piece of track at the platform, with a buffer at each end
    const laid = [];
    for (const l of g.lines || []) if (l.kind === 'rail') laid.push(...(this.ways.get('rail' + l.to) || []).slice(0, 40));
    const taken = q => laid.some(p => Math.hypot(p[0] - q[0], p[2] - q[2]) < 0.5);
    for (const b of g.buildings) {
      if (b.kind !== 'station' || b.prog < 1) continue;
      const R = siding(g, b),
        a = Math.PI / 2 + (b.rot * Math.PI) / 2;
      R.forEach((q, k) => {
        if (!q || taken(q)) return; // a line runs through here already
        const [x, y, z] = q,
          px = Math.sin(a),
          pz = Math.cos(a),
          sx = Math.cos(a) * 0.33,
          sz = -Math.sin(a) * 0.33;
        box(x, y + 0.02, z, a, 0, 1.5, 0.12, 1.02, k % 2 ? '#8b8780' : '#949089');
        for (const e of [-0.25, 0.25])
          box(x + px * e, y + 0.11, z + pz * e, a, 0, 1.16, 0.08, 0.24, k % 3 ? '#6b4a33' : '#5d4029');
        for (const s of [-1, 1]) box(x + sx * s, y + 0.19, z + sz * s, a, 0, 0.07, 0.09, 1.02, '#a9aeb0');
        if ((k === 0 || !R[k - 1] || k === R.length - 1 || !R[k + 1]) && !(k % 10 && R[k - 1] && R[k + 1])) {
          const e = k === 0 || !R[k - 1] ? -0.35 : 0.35;
          for (const s of [-1, 1]) box(x + px * e + sx * s, y + 0.36, z + pz * e + sz * s, a, 0, 0.12, 0.5, 0.14, '#5d4029');
          box(x + px * e, y + 0.56, z + pz * e, a, 0, 1.0, 0.16, 0.16, '#b8432f');
        }
      });
    }
    const put = (geo, L, f) => {
      if (!L.length) return;
      const m = new THREE.InstancedMesh(geo, this.mat, L.length);
      L.forEach((q, k) => f(m, q, k));
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      this.root.add(m);
      this.all.push(m);
    };
    put((this.gBox ||= mesh([[-0.5, -0.5, -0.5, 1, 1, 1, '#ffffff', { bottom: 1 }]], 1)), B, (m, q, k) => {
      this.E.set(q[4], q[3], 0);
      m.setMatrixAt(k, this.M.compose(this.P.set(q[0], q[1], q[2]), this.Q.setFromEuler(this.E), this.S.set(q[5], q[6], q[7])));
      m.setColorAt(k, this.c.set(q[8]));
    });
    put((this.gPole ||= pole()), poles, (m, q, k) => {
      this.E.set(0, q[3], q[4]);
      m.setMatrixAt(k, this.M.compose(this.P.set(q[0], q[1], q[2]), this.Q.setFromEuler(this.E), this.S.set(1, 1, 1)));
    });
    if (W.length) {
      const h = new THREE.BufferGeometry();
      h.setAttribute('position', new THREE.Float32BufferAttribute(W, 3));
      const m = new THREE.LineSegments(h, (this.mWire ||= new THREE.LineBasicMaterial({ color: '#20262a' })));
      m.frustumCulled = false;
      this.root.add(m);
      this.all.push(m);
    }
  }
  /** `dt` is game seconds. True when something that throws a shadow has changed. */
  update(g, out, dt) {
    if (!out) return false;
    const key =
      (g.lines || []).map(l => `${l.kind}${l.to}:${Math.floor(l.prog * 10)}:${Math.ceil(l.cut * 4)}`).join() +
      (g.lines?.length ? out.knowing : '') +
      g.buildings
        .map(b =>
          b.kind === 'station' && b.prog >= 1
            ? `s${b.id}.${b.x}.${b.z}.${b.rot}${siding(g, b)
                .map(q => (q ? 1 : 0))
                .join('')}`
            : '',
        )
        .join('');
    let fresh = false;
    if (key !== this.key || this.seen !== g) {
      this.key = key;
      this.seen = g;
      this.build(g, out);
      fresh = true;
    }
    const L = g.trains || [];
    if (!L.length && !this.live) return fresh;
    let n = 0;
    for (const t of [...L]) {
      const P = this.ways.get('rail' + t.to);
      if (!P) {
        L.splice(L.indexOf(t), 1);
        continue;
      }
      const long = P.length - 1;
      if (t.due) {
        // it pulls in just when it is due, waits a little, and backs out the way it came
        const s = (g.t - t.due) * DAY;
        t.at = long - 0.6 - (s < 0 ? -s : Math.max(0, s - 4)) * PACE;
      } else t.at = (t.at || 0) + dt * PACE;
      if (t.at > long + 6 || (t.due && t.at < 0 && g.t > t.due)) {
        L.splice(L.indexOf(t), 1);
        continue;
      }
      for (let k = 0; k <= t.n; k++) {
        const d = t.at - k * 2.25;
        if (d < 0.5 || d >= long) continue;
        const e = t.back ? long - d : d,
          i = Math.min(long - 1, e | 0),
          u = e - i,
          a = P[i],
          b = P[i + 1];
        if (!a[4]) continue;
        const m = (this.cars[n] ||= this.car());
        n++;
        m.geometry = k
          ? t.who
            ? (this.gCoach ||= coach())
            : k % 2
              ? (this.gOne ||= wagon('#4f6f86'))
              : (this.gTwo ||= wagon('#8a5a36'))
          : (this.gLoco ||= engine());
        m.visible = true;
        m.position.set(lerp(a[0], b[0], u), lerp(a[1], b[1], u) + 0.2, lerp(a[2], b[2], u));
        m.rotation.set(
          (t.back ? 1 : -1) * Math.atan2(b[1] - a[1], 1),
          Math.atan2(b[0] - a[0], b[2] - a[2]) + (t.back ? Math.PI : 0),
          0,
          'YXZ',
        );
        if (
          !k &&
          dt > 0 &&
          this.puffs.length < PUFFS &&
          !(t.due && Math.abs(g.t - t.due - 0.02) * DAY < 2.5) &&
          (t.puff = (t.puff || 0) - dt) <= 0
        ) {
          t.puff = 0.13;
          this.puffs.push({
            x: m.position.x + Math.sin(m.rotation.y) * 0.8,
            y: m.position.y + 1.8,
            z: m.position.z + Math.cos(m.rotation.y) * 0.8,
            t: 0,
          });
        }
      }
    }
    for (let k = n; k < this.cars.length; k++) this.cars[k].visible = false;
    const w = g.weather.now,
      v = w.wind * 0.05;
    if (!this.smoke) {
      this.smoke = new THREE.InstancedMesh(
        new THREE.BoxGeometry(0.4, 0.4, 0.4),
        new THREE.MeshLambertMaterial({ color: '#d5d8d9', transparent: true, opacity: 0.55, depthWrite: false }),
        PUFFS,
      );
      this.smoke.frustumCulled = false;
      this.root.add(this.smoke);
    }
    for (const p of this.puffs) {
      p.t += dt;
      p.x += Math.cos(w.dir) * v * dt;
      p.z += Math.sin(w.dir) * v * dt;
      p.y += dt * 1.1;
    }
    this.puffs = this.puffs.filter(p => p.t < 2.4);
    this.puffs.forEach((p, k) =>
      this.smoke.setMatrixAt(
        k,
        this.M.compose(this.P.set(p.x, p.y, p.z), this.Q.identity(), this.S.setScalar(Math.min(1, p.t * 3 + 0.4) + p.t * 0.7)),
      ),
    );
    this.smoke.count = this.puffs.length;
    this.smoke.instanceMatrix.needsUpdate = true;
    this.live = n > 0 || this.puffs.length > 0;
    return fresh || n > 0;
  }
  car() {
    const m = new THREE.Mesh((this.gLoco ||= engine()), this.mat);
    m.castShadow = true;
    this.root.add(m);
    return m;
  }
}
