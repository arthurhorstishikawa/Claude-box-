// Draws what belongs to the sea and to feast days: sails going out past the river mouth, the turning beam of a lighthouse,
// and lanterns by the doors, about the fire and drifting down the river. The rules are in coast.js and tales.js.
import { N } from './terrain.js';
import { SEA } from './globe.js';
import { BUILD } from './defs.js';
import { fest } from './tales.js';
import { mesh } from './models.js';
import { clamp, hash2, lerp } from './util.js';
const THREE = window.THREE,
  MOST = 110,
  DRIFT = 34;

const sail = c =>
  mesh(
    [
      [-0.45, -0.1, -1.1, 0.9, 0.2, 2.1, '#6b4a33'],
      [-0.54, 0.05, -1.1, 0.12, 0.3, 2.1, c],
      [0.42, 0.05, -1.1, 0.12, 0.3, 2.1, c],
      [-0.42, 0.05, -1.2, 0.84, 0.32, 0.12, c],
      [-0.32, 0.05, 0.95, 0.64, 0.36, 0.24, c],
      [-0.16, 0.1, 1.17, 0.32, 0.34, 0.2, c],
      [-0.05, 0.1, 0.1, 0.1, 2.5, 0.1, '#7a5638'],
      [-0.03, 0.75, -1.05, 0.06, 1.0, 1.1, '#efe6cf'],
      [-0.03, 1.72, -0.65, 0.06, 0.6, 0.72, '#efe6cf'],
      [-0.03, 0.6, 0.22, 0.06, 1.0, 0.5, '#e4d8bb'],
      [-0.16, 0.2, -0.85, 0.32, 0.42, 0.24, '#2f7f7c'],
      [-0.12, 0.62, -0.84, 0.24, 0.24, 0.22, '#c78f63'],
    ],
    5,
  );

export class Shore {
  constructor(root, mat) {
    this.root = root;
    this.mat = mat;
    this.boats = [];
    this.beams = [];
    this.M = new THREE.Matrix4();
    this.lamps = 0;
  }
  /** Where a boat is, some paces down the river from its quay: over the real water, then down the river beyond, then out at sea. */
  spot(g, out, z0, s, o) {
    const T = g.terrain,
      z = z0 + s;
    const foot = T.foot ?? N - 1;
    if (z < foot) {
      const x = T.riverX(z),
        i = (z | 0) * N + clamp(x | 0, 0, N - 1);
      o.x = x;
      o.z = z;
      o.y = T.bed[i] + g.water.h[i];
      return o;
    }
    const R = out?.reach?.[1],
      j = (z - foot - 1) / 4;
    if (R && j < R.rows.length - 1.01) {
      const k = Math.max(0, j) | 0,
        u = Math.max(0, j) - k,
        a = R.rows[k],
        b = R.rows[k + 1];
      o.x = lerp(a[0], b[0], u);
      o.z = z;
      o.y = lerp(a[1] + R.y[k], b[1] + R.y[k + 1], u);
      return o;
    }
    const e = R?.rows[R.rows.length - 1],
      off = z - (e ? e[2] : foot);
    o.x = (e ? e[0] : T.riverX(foot)) + Math.sin(off * 0.02) * off * 0.3;
    o.z = z;
    o.y = SEA + 0.05;
    return o;
  }
  sails(g, out) {
    const F = g.fleet || [];
    let n = 0;
    const a = {},
      b = {};
    for (const f of F) {
      const h = g.byId(f.b);
      if (!h) continue;
      const full = 420,
        gone = g.t - f.out,
        left = f.back - g.t,
        s = full * Math.min(1, gone / 0.17, Math.max(0, left / 0.17)),
        home = left < 0.17;
      for (let k = 0; k < Math.min(2, f.who.length); k++) {
        const m = (this.boats[n] ||= this.boat(n)),
          d = Math.max(0.5, s - k * 5 - (home ? 0 : 0));
        n++;
        const z0 = h.z + h.d / 2;
        this.spot(g, out, z0, d, a);
        this.spot(g, out, z0, d + 2, b);
        m.visible = true;
        const t = g.real * 1.7 + k * 2,
          chop = 0.04 + Math.min(0.2, g.weather.gust * 0.002);
        m.position.set(a.x + (k ? 1.1 : -0.7), a.y + Math.sin(t) * chop, a.z);
        m.rotation.set(
          Math.sin(t * 1.2) * chop,
          Math.atan2(b.x - a.x, b.z - a.z) + (home ? Math.PI : 0),
          Math.sin(t * 0.8) * chop * 1.4,
        );
      }
    }
    for (let k = n; k < this.boats.length; k++) this.boats[k].visible = false;
    return n > 0;
  }
  boat(n) {
    const m = new THREE.Mesh(sail(n % 2 ? '#2f7f7c' : '#b8432f'), this.mat);
    m.castShadow = true;
    this.root.add(m);
    return m;
  }
  beam(g, night) {
    const L = g.buildings.filter(b => b.kind === 'lighthouse' && b.lit);
    L.forEach((b, k) => {
      let m = this.beams[k];
      if (!m) {
        const c = new THREE.CylinderGeometry(2.3, 0.2, 34, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, 17),
          col = new Float32Array(c.attributes.position.count * 3);
        for (let i = 0; i < c.attributes.position.count; i++)
          col.fill(1 - clamp(c.attributes.position.getZ(i) / 34), i * 3, i * 3 + 3);
        c.setAttribute('color', new THREE.BufferAttribute(col, 3));
        m = this.beams[k] = new THREE.Mesh(
          c,
          (this.mBeam ||= new THREE.MeshBasicMaterial({
            color: '#ffe2a0',
            vertexColors: true,
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          })),
        );
        m.renderOrder = 5;
        this.root.add(m);
      }
      m.position.set(b.x + b.w / 2, b.y + 5.15, b.z + b.d / 2);
      m.rotation.set(0.05, g.real * 0.9, 0, 'YXZ');
      m.visible = night > 0.1 || g.weather.now.fog > 0.25;
    });
    for (let k = L.length; k < this.beams.length; k++) this.beams[k].visible = false;
    if (this.mBeam) this.mBeam.opacity = 0.03 + 0.08 * Math.max(night, g.weather.now.fog * 0.6);
  }
  lanterns(g, night) {
    const F = fest(g),
      on = F && F.lights ? clamp((night - 0.15) * 3) : 0;
    if (!on) {
      if (this.lamp) this.lamp.visible = false;
      this.lampFor = null;
      return;
    }
    if (!this.lamp) {
      this.lamp = new THREE.InstancedMesh(
        new THREE.BoxGeometry(0.22, 0.28, 0.22),
        new THREE.MeshBasicMaterial({ color: '#fff' }),
        MOST,
      );
      this.lamp.frustumCulled = false;
      this.root.add(this.lamp);
    }
    const m = this.lamp,
      h = g.center(g.hearth),
      T = g.terrain,
      W = g.water;
    m.visible = true;
    m.material.color.setRGB(1.1 * on, (F.sad ? 0.85 : 0.52) * on, (F.sad ? 0.55 : 0.12) * on);
    if (this.lampFor !== F) {
      this.lampFor = F;
      let n = DRIFT;
      const put = (x, y, z) => {
        if (n < MOST) m.setMatrixAt(n++, this.M.makeTranslation(x, y, z));
      };
      for (let k = 0; k < 20; k++) {
        const a = (k / 20) * 6.283,
          x = h.x + Math.cos(a) * 6.5,
          z = h.z + Math.sin(a) * 6.5,
          i = (z | 0) * N + (x | 0);
        if (!g.occ[i]) put(x, T.bed[i] + 0.16, z);
      }
      for (const b of g.buildings)
        if (BUILD[b.kind].house && b.prog >= 1) {
          const x = b.x + b.w / 2 + 0.8,
            z = b.z + b.d + 0.2,
            i = (z | 0) * N + (x | 0);
          if (!g.occ[i]) put(x, T.bed[i] + 0.16, z);
        }
      this.lamps = n;
    }
    for (let k = 0; k < DRIFT; k++) {
      const z = (T.top || 0) + ((hash2(k, 3) * N + g.real * (1.1 + hash2(k, 4) * 0.5)) % ((T.foot ?? N - 1) - (T.top || 0))),
        x = T.riverX(z) + (hash2(k, 5) - 0.5) * 4,
        i = (z | 0) * N + clamp(x | 0, 0, N - 1),
        wet = W.h[i] > 0.15 && g.weather.now.temp > -7;
      m.setMatrixAt(k, this.M.makeTranslation(x, wet ? T.bed[i] + W.h[i] + 0.12 + Math.sin(g.real * 2 + k) * 0.03 : -50, z));
    }
    m.count = this.lamps;
    m.instanceMatrix.needsUpdate = true;
  }
  update(g, out, night) {
    const s = g.fleet?.length || this.boats.some(m => m.visible) ? this.sails(g, out) : false;
    if (this.beams.length || g.buildings.some(b => b.kind === 'lighthouse')) this.beam(g, night);
    this.lanterns(g, night);
    return s;
  }
}
