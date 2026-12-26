// The people of other villages, seen from outside: going about between their houses by day, and on the roads with their packs.
import { LAND } from './globe.js';
import { idx, inside } from './terrain.js';
import { SEATS } from './folk.js';
import { mesh } from './models.js';
import { clamp, hash2 } from './util.js';
const THREE = window.THREE,
  MOST = 34,
  ROAD = 40,
  TUNIC = ['#b8432f', '#2f7f7c', '#c9a455', '#6b7f3a', '#8a5a8c', '#d8c4a0', '#3f6a94', '#b5703a'];
const cloth = () =>
  mesh(
    [
      [-0.17, 0.36, -0.11, 0.34, 0.42, 0.22, '#ffffff'],
      [-0.27, 0.4, -0.07, 0.1, 0.34, 0.14, '#e8e8e8'],
      [0.17, 0.4, -0.07, 0.1, 0.34, 0.14, '#e8e8e8'],
    ],
    3,
    0.03,
  );
const flesh = () =>
  mesh(
    [
      [-0.13, 0.78, -0.12, 0.26, 0.25, 0.25, '#b07a52'],
      [-0.15, 0.95, -0.15, 0.3, 0.14, 0.28, '#4a3324'],
      [-0.14, 0, -0.08, 0.12, 0.36, 0.15, '#5a4a3c'],
      [0.02, 0, -0.08, 0.12, 0.36, 0.15, '#5a4a3c'],
      [-0.26, 0.32, -0.06, 0.08, 0.09, 0.12, '#b07a52'],
      [0.18, 0.32, -0.06, 0.08, 0.09, 0.12, '#b07a52'],
    ],
    4,
  );
const pack = () =>
  mesh(
    [
      [-0.2, 0.42, -0.62, 0.4, 0.36, 1.1, '#8a7a66'],
      [-0.15, 0.62, 0.42, 0.3, 0.28, 0.42, '#8a7a66'],
      [-0.11, 0.84, 0.44, 0.07, 0.17, 0.08, '#6e604e'],
      [0.05, 0.84, 0.44, 0.07, 0.17, 0.08, '#6e604e'],
      [-0.19, 0, -0.58, 0.12, 0.44, 0.12, '#6e604e'],
      [0.07, 0, -0.58, 0.12, 0.44, 0.12, '#6e604e'],
      [-0.19, 0, 0.3, 0.12, 0.44, 0.12, '#6e604e'],
      [0.07, 0, 0.3, 0.12, 0.44, 0.12, '#6e604e'],
      [-0.44, 0.46, -0.44, 0.26, 0.36, 0.66, '#cdb489'],
      [0.18, 0.46, -0.44, 0.26, 0.36, 0.66, '#c2a77b'],
      [-0.26, 0.78, -0.38, 0.52, 0.16, 0.54, '#b8432f'],
    ],
    5,
  );

/** A point some way along a road, and which way it leads there. */
export function along(P, u) {
  const f = clamp(u, 0, 0.9999) * (P.length - 1),
    i = f | 0,
    k = f - i,
    a = P[i],
    b = P[i + 1];
  return {
    x: a[0] + (b[0] - a[0]) * k,
    y: a[1] + (b[1] - a[1]) * k,
    z: a[2] + (b[2] - a[2]) * k,
    dir: Math.atan2(b[0] - a[0], b[2] - a[2]),
    seen: a[3] && !a[4],
  };
}

export class Crowds {
  constructor(out) {
    this.o = out;
    this.of = new Map();
    const mat = out.w.matModel,
      make = (g, n) => {
        const m = new THREE.InstancedMesh(g, mat, n);
        m.castShadow = true;
        m.frustumCulled = false;
        m.count = 0;
        out.root.add(m);
        return m;
      };
    this.body = make(cloth(), MOST + ROAD);
    this.skin = make(flesh(), MOST + ROAD);
    this.mule = make(pack(), 16);
    this.O = new THREE.Object3D();
    this.c = new THREE.Color();
    for (let k = 0; k < MOST + ROAD; k++) this.body.setColorAt(k, this.c); // there from the first frame, or the card never looks for it
  }
  put(n, x, y, z, a, k, step) {
    const O = this.O;
    O.position.set(x, y + Math.abs(Math.sin(step)) * 0.06, z);
    O.rotation.set(0, a, Math.sin(step) * 0.05);
    O.scale.setScalar(k);
    O.updateMatrix();
    this.body.setMatrixAt(n, O.matrix);
    this.skin.setMatrixAt(n, O.matrix);
  }
  update(time, dt) {
    const o = this.o,
      r = o.w.rig,
      g = o.w.g;
    let n = 0,
      m = 0,
      near = null,
      nd = 150;
    for (const [k, t] of o.towns) {
      const h = t.T.home,
        d = Math.hypot(t.x + h.x - r.x, t.z + h.z - r.z);
      if (d < nd) {
        nd = d;
        near = [k, t];
      }
    }
    if (near) {
      // the village closest to the eye has its people about
      const [k, t] = near;
      let W = this.of.get(k);
      if (!W || W.t !== t) {
        this.of.clear();
        this.of.set(k, (W = { t, L: [] }));
      }
      const S = t.spots,
        now = t.W?.now,
        foul = !now || now.rain > 0.45 || now.snow > 0.5 || now.hail > 0.3 || t.W.gust > 55 || now.dust > 0.4,
        late = o.w.night > 0.75,
        want = !S.length ? 0 : Math.min(MOST, Math.round(t.pop() * (foul ? 0.06 : late ? 0.04 : 0.62)));
      while (W.L.length < want) {
        const i = W.L.length,
          a = Math.floor(hash2(i, 3, 9) * S.length);
        W.L.push({
          a,
          b: a,
          u: 1,
          wait: hash2(i, 5) * 5,
          v: 0.8 + hash2(i, 7) * 0.5,
          k: 0.86 + hash2(i, 11) * 0.36,
          hue: Math.floor(hash2(i, 13) * TUNIC.length),
          face: hash2(i, 17) * 6,
        });
      }
      if (W.L.length > want) W.L.length = want;
      W.L.forEach((p, i) => {
        if (p.u >= 1) {
          p.wait -= dt;
          if (p.wait <= 0) {
            const to = S[p.b].to;
            p.a = p.b;
            if (to.length) {
              p.b = to[Math.floor(Math.random() * to.length)];
              p.u = 0;
            }
            p.wait = 1.5 + Math.random() * 7;
          }
        }
        const A = S[p.a],
          B = S[p.b],
          l = Math.max(0.1, Math.hypot(B.x - A.x, B.z - A.z)),
          go = p.u < 1;
        if (go) {
          p.u = Math.min(1, p.u + (p.v * dt) / l);
          p.face = Math.atan2(B.x - A.x, B.z - A.z);
        }
        const e = p.u * (l > 1 ? 1 : 1),
          side = (hash2(i, 19) - 0.5) * 0.9,
          x = A.x + (B.x - A.x) * e + side,
          z = A.z + (B.z - A.z) * e + side * 0.6,
          y = inside(x | 0, z | 0) ? t.T.base[idx(x | 0, z | 0)] : 6;
        p.y = p.y === undefined ? y : p.y + (y - p.y) * 0.25;
        this.put(n, t.x + x, p.y, t.z + z, p.face, p.k, go ? time * 9 + i : 0);
        this.body.setColorAt(n++, this.c.set(TUNIC[p.hue]));
      });
    }
    // your own people on the road, where they really are on it
    const R = o.realm,
      trip = (P, u, back, folk, beast, id) => {
        if (!P?.length) return;
        for (let k = 0; k < folk + beast && n < MOST + ROAD; k++) {
          const s = clamp(u - (k * 1.1) / (P.length * 1.5)),
            q = along(P, back ? 1 - s : s);
          if (!q.seen || Math.hypot(q.x - r.x, q.z - r.z) > 190) continue;
          const a = q.dir + (back ? Math.PI : 0);
          if (k < folk) {
            this.put(n, q.x, q.y, q.z, a, 1.12, time * 10 + k * 2);
            this.body.setColorAt(n++, this.c.set(TUNIC[(id + k) % 8]));
          } else if (m < 16) {
            const O = this.O;
            O.position.set(q.x, q.y + Math.abs(Math.sin(time * 6 + k)) * 0.04, q.z);
            O.rotation.set(0, a, 0);
            O.scale.setScalar(1.15);
            O.updateMatrix();
            this.mule.setMatrixAt(m++, O.matrix);
          }
        }
      };
    const far = (from, to, now) => clamp((now - from) / Math.max(0.01, to - from));
    for (const c of g.caravans)
      if (c.phase === 'away' && c.gone !== undefined && !c.war && SEATS[c.to]) {
        const f = g.folk.find(q => q.id === c.to),
          D = f.days || 1,
          left = c.back - g.t,
          u = far(0, D, D - left);
        if (u < 0.46) trip(o.way(SEATS[c.to], f.side), u / 0.46, false, 2, c.load || c.gift ? 1 : 0, c.id);
        else if (u > 0.54) trip(o.way(SEATS[c.to], f.side), (u - 0.54) / 0.46, true, 2, c.load ? 1 : 0, c.id);
      }
    const H = R.home;
    if (H)
      for (const l of R.loads)
        if (!l.rail) {
          const away = l.from === R.here,
            T = R.town(away ? l.to : l.from);
          if (!T || (l.from !== R.here && l.to !== R.here)) continue;
          const D = R.gap(H, T),
            x = T.cell[0] - H.cell[0],
            z = T.cell[1] - H.cell[1],
            side = Math.abs(x) >= Math.abs(z) || z < 0 ? (x < 0 ? 'west' : 'east') : 'south';
          trip(o.way(T.cell, side), clamp(1 - (l.at - g.t) / D), !away, l.people ? Math.min(6, l.people.length) : 2, 1, l.id);
        }
    this.body.count = this.skin.count = n;
    this.mule.count = m;
    for (const q of [this.body, this.skin, this.mule]) if (q.count) q.instanceMatrix.needsUpdate = true;
    if (n) this.body.instanceColor.needsUpdate = true;
  }
}
void LAND;
