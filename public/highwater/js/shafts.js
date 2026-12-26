// Draws the power shafts: posts standing still, and beams and cogs that turn as fast as the mill behind them.
import { N } from './terrain.js';
import { mesh } from './models.js';
import { DRAW, GIVES } from './power.js';
const THREE = window.THREE;
const X = new THREE.Vector3(1, 0, 0),
  D4 = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

export class Shafts {
  constructor(root, mat) {
    this.root = root;
    this.mat = mat;
    this.ends = { ...DRAW, ...GIVES };
    this.links = [];
    this.cogs = [];
    this.key = '';
    this.angle = [];
    this.room(64);
  }
  room(n) {
    for (const k of ['beam', 'cog'])
      if (this[k]) {
        this.root.remove(this[k]);
        this[k].dispose();
      }
    this.cap = n;
    this.gBeam ||= mesh(
      [
        [0, -0.07, -0.07, 1, 0.14, 0.14, '#8d6240', { bottom: 1 }],
        [0.44, -0.1, -0.1, 0.12, 0.2, 0.2, '#4a5056', { bottom: 1 }],
      ],
      3,
    );
    this.gCog ||= mesh(
      [...Array(8)].flatMap((_, k) => {
        const a = (k / 8) * 6.283,
          y = Math.cos(a),
          z = Math.sin(a);
        return [
          [-0.05, y * 0.13 - 0.07, z * 0.13 - 0.07, 0.1, 0.14, 0.14, '#7a5233', { bottom: 1 }],
          [-0.06, y * 0.27 - 0.045, z * 0.27 - 0.045, 0.12, 0.09, 0.09, '#b98c5b', { bottom: 1 }],
        ];
      }),
      5,
    );
    const mk = g => {
      const m = new THREE.InstancedMesh(g, this.mat, n);
      m.castShadow = true;
      m.frustumCulled = false;
      m.count = 0;
      this.root.add(m);
      return m;
    };
    this.beam = mk(this.gBeam);
    this.cog = mk(this.gCog);
  }
  build(g) {
    const S = g.shaft,
      y = new Map(),
      P = [],
      C = { a: '#7a5233', b: '#8d6240', s: '#75787a' };
    this.links = [];
    this.cogs = [];
    const net = new Map();
    (g.nets || []).forEach((n, k) => n.cells.forEach(i => net.set(i, k)));
    for (const i of S) {
      let top = -99;
      for (const [dx, dz] of [[0, 0], ...D4]) {
        const j = i + dx + dz * N;
        if ((!dx && !dz) || S.has(j)) top = Math.max(top, g.terrain.bed[j]);
      }
      y.set(i, top + 1.75);
    }
    const link = (a, b, k) => {
        const d = new THREE.Vector3().subVectors(b, a),
          L = d.length();
        this.links.push({ p: a, q: new THREE.Quaternion().setFromUnitVectors(X, d.normalize()), L, k });
      },
      cog = (p, dx, dz, k) =>
        this.cogs.push({ p, q: new THREE.Quaternion().setFromUnitVectors(X, new THREE.Vector3(dx, 0, dz)), k });
    // each building takes one branch from the line, as near its middle as may be
    const into = new Map();
    for (const i of S)
      for (const [dx, dz] of D4) {
        const j = i + dx + dz * N,
          b = !S.has(j) && g.occ[j] && g.bmap?.get(g.occ[j]);
        if (!b || b.prog < 1 || !this.ends[b.kind]) continue;
        const d =
            Math.hypot((j % N) + 0.5 - b.x - b.w / 2, ((j / N) | 0) + 0.5 - b.z - b.d / 2) - (S.has(i - dx - dz * N) ? 1 : 0),
          w = into.get(b.id + ':' + net.get(i));
        if (!w || d < w[0]) into.set(b.id + ':' + net.get(i), [d, i, j]);
      }
    // a waterwheel turns whatever stands against it by a stub of shaft straight through the wall
    for (const b of g.buildings) {
      if (b.kind !== 'wheel' || b.prog < 1) continue;
      const k = (g.nets || []).findIndex(n => n.src.includes(b.id)),
        met = new Set(),
        at = new THREE.Vector3(b.x + 0.5, b.y + 1.75, b.z + 0.5);
      for (const [dx, dz] of D4) {
        const o = g.occ[(b.z + dz) * N + b.x + dx],
          q = o && !met.has(o) && g.bmap?.get(o);
        if (!q || q.prog < 1 || !this.ends[q.kind]) continue;
        met.add(o);
        const far = new THREE.Vector3(at.x + dx * 0.98, at.y, at.z + dz * 0.98);
        link(at, far, k);
        cog(new THREE.Vector3(at.x + dx * 0.3, at.y, at.z + dz * 0.3), dx, dz, k);
      }
    }
    for (const i of S) {
      const cx = (i % N) + 0.5,
        cz = ((i / N) | 0) + 0.5,
        h = y.get(i),
        k = net.get(i) ?? -1,
        at = new THREE.Vector3(cx, h, cz),
        dirs = [];
      for (const [dx, dz] of D4) {
        const j = i + dx + dz * N;
        if (S.has(j)) {
          dirs.push([dx, dz]);
          if (dx + dz > 0) link(at, new THREE.Vector3(cx + dx, y.get(j), cz + dz), k);
          continue;
        }
        const b = g.occ[j] && g.bmap?.get(g.occ[j]);
        const w = b && into.get(b.id + ':' + net.get(i));
        if (!w || w[1] !== i || w[2] !== j) continue;
        dirs.push([dx, dz]);
        link(at, new THREE.Vector3(cx + dx * 0.95, h, cz + dz * 0.95), k);
        if (b.kind === 'well') {
          P.push([cx + dx - 0.05, b.y + 0.4, cz + dz - 0.05, 0.1, h - b.y - 0.3, 0.1, C.s]);
          cog(new THREE.Vector3(cx + dx * 0.95, h, cz + dz * 0.95), dx, dz, k);
        }
      }
      const straight = dirs.length === 2 && dirs[0][0] === -dirs[1][0] && dirs[0][1] === -dirs[1][1];
      if (!straight)
        for (const [dx, dz] of dirs) if (dirs.length > 1) cog(new THREE.Vector3(cx + dx * 0.3, h, cz + dz * 0.3), dx, dz, k);
      if (straight && (g.road[i] || (cx + cz) % 2 > 0.5)) continue; // a post every other pace, and none in the middle of a road
      const along = !dirs.length || dirs[0][0] !== 0,
        low = g.terrain.bed[i] - 0.4,
        tall = h - low + 0.12;
      for (const e of [-0.36, 0.26]) P.push([cx + (along ? -0.05 : e), low, cz + (along ? e : -0.05), 0.1, tall, 0.1, C.a]);
      P.push([
        cx - (along ? 0.06 : 0.42),
        h - 0.2,
        cz - (along ? 0.42 : 0.06),
        along ? 0.12 : 0.84,
        0.1,
        along ? 0.84 : 0.12,
        C.b,
        { bottom: 1 },
      ]);
    }
    if (this.posts) {
      this.root.remove(this.posts);
      this.posts.geometry.dispose();
      this.posts = null;
    }
    if (P.length) {
      const m = (this.posts = new THREE.Mesh(mesh(P, 7), this.mat));
      m.castShadow = m.receiveShadow = true;
      this.root.add(m);
    }
    const need = Math.max(this.links.length, this.cogs.length);
    if (need > this.cap) this.room(need * 2);
    this.beam.count = this.links.length;
    this.cog.count = this.cogs.length;
  }
  /** Rebuilt when the line changes; after that only the turning parts are touched, and only while they turn. */
  update(g, dt) {
    let fresh = false;
    if (this.seen !== g || this.ver !== g.shaftV) {
      this.seen = g;
      this.ver = g.shaftV;
      this.build(g);
      fresh = true;
    }
    if (!this.links.length || (!fresh && dt <= 0)) return fresh;
    let turn = fresh;
    (g.nets || []).forEach((n, k) => {
      this.angle[k] = ((this.angle[k] || 0) + (n.spin || 0) * dt * 3.2) % 6.2832;
      if (n.spin > 0.02) turn = true;
    });
    if (!turn) return fresh;
    const M = (this.M ||= new THREE.Matrix4()),
      Q = (this.Q ||= new THREE.Quaternion()),
      R = (this.R ||= new THREE.Quaternion()),
      s = (this.s ||= new THREE.Vector3(1, 1, 1)),
      put = (m, L, long) => {
        L.forEach((o, n) => {
          R.setFromAxisAngle(X, this.angle[o.k] || 0);
          s.x = long ? o.L : 1;
          m.setMatrixAt(n, M.compose(o.p, Q.copy(o.q).multiply(R), s));
        });
        m.instanceMatrix.needsUpdate = true;
      };
    put(this.beam, this.links, true);
    put(this.cog, this.cogs, false);
    return fresh;
  }
}
