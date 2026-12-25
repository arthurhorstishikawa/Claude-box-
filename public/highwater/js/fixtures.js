// Things drawn beside the buildings: light lines with their lamps, rowing boats and weather balloons.
import { idx } from './terrain.js';
import { REACH, groups, isNode, joinAt } from './grid.js';
import { BUILD, LOW, WALLS } from './defs.js';
import { mesh } from './models.js';
import { balloonBoxes } from './balloon.js';
import { lerp } from './util.js';
const THREE = window.THREE,
  MOST = 110;

const boat = () =>
  mesh(
    [
      [-0.42, 0.02, -0.9, 0.84, 0.1, 1.7, '#7a5233'],
      [-0.5, 0.08, -0.9, 0.1, 0.26, 1.7, '#a87d4f'],
      [0.4, 0.08, -0.9, 0.1, 0.26, 1.7, '#a87d4f'],
      [-0.42, 0.08, -0.98, 0.84, 0.26, 0.1, '#a87d4f'],
      [-0.3, 0.1, 0.8, 0.6, 0.28, 0.24, '#a87d4f'],
      [-0.42, 0.24, -0.3, 0.84, 0.06, 0.2, '#b98c5b'],
      [-0.17, 0.3, -0.36, 0.34, 0.42, 0.24, '#2f7f7c'],
      [-0.13, 0.72, -0.35, 0.26, 0.24, 0.24, '#c78f63'],
      [-0.15, 0.94, -0.37, 0.3, 0.08, 0.28, '#e3b341'],
      [-1.25, 0.34, -0.05, 1.0, 0.05, 0.06, '#cbb58a'],
      [0.25, 0.34, -0.05, 1.0, 0.05, 0.06, '#cbb58a'],
      [-1.42, 0.28, -0.1, 0.24, 0.05, 0.16, '#cbb58a'],
      [1.18, 0.28, -0.1, 0.24, 0.05, 0.16, '#cbb58a'],
    ],
    5,
  );
const passenger = () =>
  mesh(
    [
      [-0.17, 0.3, 0.32, 0.34, 0.36, 0.24, '#b8432f'],
      [-0.13, 0.66, 0.33, 0.26, 0.24, 0.24, '#a86f48'],
    ],
    6,
  );
const flying = () =>
  mesh(
    [...balloonBoxes(1.1), [-0.02, 0.3, -0.02, 0.04, 0.85, 0.04, '#cbb58a'], [-0.16, 0, -0.16, 0.32, 0.3, 0.32, '#7a5233']],
    9,
  );

export class Fixtures {
  constructor(root, mat) {
    this.root = root;
    this.mat = mat;
    this.boats = [];
    this.up = [];
    this.key = '';
    this.glow = 0;
    this.drop = 0;
    this.wire = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#20262a' }));
    this.wire.frustumCulled = false;
    this.wire.visible = false;
    root.add(this.wire);
    this.bulb = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.2, 0.24, 0.2),
      new THREE.MeshBasicMaterial({ color: '#fff' }),
      MOST,
    );
    this.bulb.count = 0;
    this.bulb.frustumCulled = false;
    root.add(this.bulb);
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d'),
      gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,214,140,.95)');
    gr.addColorStop(0.35, 'rgba(255,196,110,.42)');
    gr.addColorStop(1, 'rgba(255,180,90,0)');
    x.fillStyle = gr;
    x.fillRect(0, 0, 64, 64);
    this.pool = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: '#ffb35c',
        map: new THREE.CanvasTexture(c),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
      MOST,
    );
    this.pool.count = 0;
    this.pool.frustumCulled = false;
    this.pool.renderOrder = 3;
    root.add(this.pool);
  }
  /** Lamps on posts beside the buildings, each hung from the nearest one already on the line. */
  lines(g) {
    const S = g.buildings.filter(b => isNode(b) && b.prog >= 1),
      key =
        S.map(b => b.id + (b.down ? 'd' : '')).join() +
        '|' +
        (S.length ? g.buildings.filter(b => b.prog >= 1).length + ':' + g.shaftV : '');
    if (key === this.key) return false;
    this.key = key;
    if (this.posts) {
      this.root.remove(this.posts);
      this.posts.geometry.dispose();
      this.posts = null;
    }
    const P = [],
      W = [],
      L = [];
    this.wire.visible = S.length > 0;
    this.bulb.count = this.pool.count = 0;
    if (!S.length) return true;
    const spot = b => {
      let best = null,
        bd = 1e9;
      for (let z = b.z - 1; z <= b.z + b.d; z++)
        for (let x = b.x - 1; x <= b.x + b.w; x++) {
          const i = idx(x, z);
          if (x < 1 || z < 1 || g.occ[i] || g.road[i] || g.shaft.has(i) || g.terrain.lip[i] < 2) continue;
          const e = (x === b.x - 1 || x === b.x + b.w) + (z === b.z - 1 || z === b.z + b.d),
            d = (e < 2 ? 5 : 0) + (x < b.x ? 1 : 0) + (z < b.z ? 2 : 0);
          if (d < bd) {
            bd = d;
            best = [x + 0.5, g.terrain.bed[i], z + 0.5];
          }
        }
      return best;
    };
    const HIGH = { dynamo: 2.55, pylon: 4.4, hydro: 2.6, plant: 3.3, cell: 1.45 },
      top = b => [b.x + b.w / 2, b.y + HIGH[b.kind], b.z + b.d / 2],
      span = (a, e, loose) => {
        const l = Math.hypot(a[0] - e[0], a[2] - e[2]);
        let was = a;
        for (let n = 1; n <= 7; n++) {
          const u = n / 7,
            sag = Math.sin(u * Math.PI) * Math.min(loose, l * 0.05),
            c = [lerp(a[0], e[0], u), lerp(a[1], e[1], u) - sag, lerp(a[2], e[2], u)];
          W.push(...was, ...c);
          was = c;
        }
      };
    // sources, poles and batteries first, each hung from the nearest that is already on the line; then the lamps of every building in reach
    const D = (a, b) => Math.hypot(a.x + a.w / 2 - b.x - b.w / 2, a.z + a.d / 2 - b.z - b.d / 2),
      lamps = new Set(),
      one = new Set();
    for (const G of groups(S)) {
      const on = [G[0]],
        left = G.slice(1);
      while (left.length) {
        let bd = 1e9,
          k = 0,
          from = null;
        left.forEach((q, n) => {
          for (const o of on) {
            const d = D(o, q);
            if (d <= joinAt(o, q) && d < bd) {
              bd = d;
              k = n;
              from = o;
            }
          }
        });
        if (!from) break;
        const q = left.splice(k, 1)[0],
          a = top(from),
          e = top(q);
        span(a, e, 1.4);
        if (from.kind === 'pylon' && q.kind === 'pylon') span([a[0], a[1] - 0.52, a[2]], [e[0], e[1] - 0.52, e[2]], 1.4);
        on.push(q);
      }
    }
    for (const s of S) {
      if (s.down && s.kind === 'pylon') continue;
      const on = [top(s)],
        todo = g.buildings
          .filter(
            b =>
              b.prog >= 1 &&
              !lamps.has(b.id) &&
              !isNode(b) &&
              !LOW.includes(b.kind) &&
              !WALLS.includes(b.kind) &&
              !['bridge', 'rod', 'hive', 'dryer'].includes(b.kind) &&
              D(s, b) < REACH[s.kind],
          )
          .map(b => {
            lamps.add(b.id);
            return spot(b);
          })
          .filter(Boolean);
      while (todo.length && L.length < MOST) {
        let k = 0,
          near = 1e9,
          from = null;
        todo.forEach((q, n) => {
          for (const o of on) {
            const d = Math.hypot(o[0] - q[0], o[2] - q[2]);
            if (d < near) {
              near = d;
              k = n;
              from = o;
            }
          }
        });
        const q = todo.splice(k, 1)[0],
          at = Math.round(q[0]) + ',' + Math.round(q[2]);
        if (near < 2.6 || one.has(at)) continue;
        one.add(at); // one lamp serves two neighbours
        const head = [q[0], q[1] + 2.5, q[2]],
          fell = s.down && L.length % 2 === 0;
        P.push(
          [q[0] - 0.07, q[1] - 0.3, q[2] - 0.07, 0.14, fell ? 1.3 : 2.95, 0.14, '#5d4029'],
          ...(fell
            ? [[q[0] - 0.05, q[1] + 0.02, q[2], 0.12, 0.12, 1.7, '#5d4029']]
            : [
                [q[0] - 0.34, q[1] + 2.46, q[2] - 0.05, 0.68, 0.08, 0.1, '#6e4b31'],
                [q[0] + 0.16, q[1] + 2.12, q[2] - 0.14, 0.28, 0.06, 0.28, '#4a5056'],
              ]),
        );
        span(from, fell ? [q[0], q[1] + 0.1, q[2] + 1.6] : head, 0.9);
        on.push(head);
        L.push(fell ? null : [q[0] + 0.3, q[1] + 1.95, q[2], q[1]]);
      }
    }
    if (P.length) {
      const m = (this.posts = new THREE.Mesh(mesh(P, 11), this.mat));
      m.castShadow = true;
      this.root.add(m);
    }
    this.wire.geometry.dispose();
    this.wire.geometry = new THREE.BufferGeometry();
    this.wire.geometry.setAttribute('position', new THREE.Float32BufferAttribute(W, 3));
    const M = new THREE.Matrix4();
    let n = 0;
    for (const q of L)
      if (q) {
        this.bulb.setMatrixAt(n, M.makeTranslation(q[0], q[1], q[2]));
        this.pool.setMatrixAt(n++, M.makeTranslation(q[0], q[3] + 0.08, q[2]));
      }
    this.bulb.count = this.pool.count = n;
    this.bulb.instanceMatrix.needsUpdate = this.pool.instanceMatrix.needsUpdate = true;
    return true;
  }
  launch(b, g) {
    if (this.up.length > 2) return;
    const m = new THREE.Mesh((this.gBall ||= flying()), this.mat);
    m.position.set(b.x + b.w / 2, b.y + 1.2, b.z + b.d / 2);
    this.root.add(m);
    this.up.push({ m, t: 0 });
  }
  /** `night` runs from 0 to 1, `dt` is game seconds. */
  update(g, night, dt) {
    const fresh = this.lines(g);
    const on = g.buildings.some(b => b.on && isNode(b)) ? night : 0;
    this.glow += (on - this.glow) * 0.08;
    if (this.bulb.count) {
      this.bulb.material.color.setRGB(lerp(0.5, 1.5, this.glow), lerp(0.5, 1.25, this.glow), lerp(0.48, 0.75, this.glow));
      this.pool.visible = this.glow > 0.02;
      this.pool.material.opacity = this.glow * 0.6;
    }
    const L = g.boats || [];
    while (this.boats.length < L.length) {
      const m = new THREE.Mesh((this.gBoat ||= boat()), this.mat),
        q = new THREE.Mesh((this.gRide ||= passenger()), this.mat);
      m.castShadow = true;
      m.add(q);
      this.root.add(m);
      this.boats.push(m);
    }
    this.boats.forEach((m, k) => {
      const o = L[k];
      m.visible = !!o;
      if (!o) return;
      const i = idx(o.x | 0, o.z | 0),
        h = g.water.h[i];
      m.position.set(o.x, g.terrain.bed[i] + Math.max(0, h) + Math.sin(g.real * 3 + k) * 0.05, o.z);
      m.rotation.set(Math.sin(g.real * 2.1) * 0.05, o.a, Math.sin(g.real * 2.7) * 0.06);
      m.children[0].visible = !o.out && !!o.p;
    });
    const now = g.weather.now;
    for (const o of [...this.up]) {
      o.t += dt;
      const v = Math.min(1, o.t / 6) * now.wind * 0.12;
      o.m.position.x += Math.cos(now.dir) * v * dt;
      o.m.position.z += Math.sin(now.dir) * v * dt;
      o.m.position.y += Math.min(2.4, 0.5 + o.t * 0.3) * dt;
      o.m.rotation.y += dt * 0.2;
      o.m.scale.setScalar(1 + o.t * 0.012);
      if (o.t > 34) {
        this.root.remove(o.m);
        this.up.splice(this.up.indexOf(o), 1);
      }
    }
    return fresh;
  }
}
