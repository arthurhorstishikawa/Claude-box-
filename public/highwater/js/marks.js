// What you have marked out on the ground: work still to be done, always, and work already done whenever you are laying something out.
import { N, KIND } from './terrain.js';
const THREE = window.THREE;

/** The colour of each kind of ground work, the same on its button as on the ground. */
export const MARK = {
  levee: '#ffc93c',
  ditch: '#35e0e6',
  path: '#ff7ac8',
  pave: '#b9a5ff',
  plant: '#86ee5a',
  shaft: '#ff9a3c',
  clear: '#ff5a4a',
  level: '#ffffff',
  cheap: '#3fe0b0',
  dear: '#e58bff',
  fair: '#4f9dff',
};
const KINDS = Object.keys(MARK);

/** Which kind of work lies finished on a square, if any. Trails worn by feet are nobody's plan, so they do not count. */
export function laidAt(g, i) {
  if (g.shaft?.has(i)) return 'shaft';
  const r = g.road[i];
  if (r === 1) return 'path';
  if (r === 2) return 'pave';
  if (g.water.levee[i] > 0.05) return 'levee';
  return g.terrain.kind[i] !== KIND.BED && g.terrain.bed[i] < g.terrain.base[i] - 0.1 && !g.occ[i] ? 'ditch' : null;
}
/** How many squares of a kind are finished, and how many are still to do. */
export function tally(g, kind) {
  let done = 0,
    todo = 0;
  for (let i = 0; i < N * N; i++) if (laidAt(g, i) === kind) done++;
  for (const w of g.works) if (w.mode === kind) todo++;
  return { done, todo };
}

/** Every square to mark: [square, kind, planned?, open sides], sides being west, east, north, south. */
export function marks(g, all, plan, prices) {
  const at = new Map();
  if (prices) {
    if (g.price && g.rents)
      for (let i = 0; i < N * N; i++) if (g.price[i]) at.set(i, KINDS.indexOf(['cheap', 'dear', 'fair'][g.price[i] - 1]) * 2);
  } else if (all)
    for (let i = 0; i < N * N; i++) {
      const k = laidAt(g, i);
      if (k) at.set(i, KINDS.indexOf(k) * 2);
    }
  if (!prices) for (const w of g.works) at.set(w.i, KINDS.indexOf(w.mode) * 2 + 1);
  if (plan) for (const i of plan.cells) at.set(i, KINDS.indexOf('level') * 2 + 1);
  const out = [];
  for (const [i, v] of at) {
    const x = i % N;
    out.push([
      i,
      v >> 1,
      v & 1,
      [
        x > 0 && at.get(i - 1) === v ? 0 : 1,
        x < N - 1 && at.get(i + 1) === v ? 0 : 1,
        at.get(i - N) === v ? 0 : 1,
        at.get(i + N) === v ? 0 : 1,
      ],
    ]);
  }
  return out;
}

const VS = `attribute vec4 aSide; attribute vec4 aAt; varying vec2 vU; varying vec4 vSide; varying float vPlan, vKind; varying vec3 vP;
  void main(){ vU = position.xz; vSide = aSide; vPlan = mod(aAt.w, 2.0); vKind = floor(aAt.w * 0.5 + 0.01); vP = vec3(position.x + aAt.x, aAt.y, position.z + aAt.z); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`;
const FS = `varying vec2 vU; varying vec4 vSide; varying float vPlan, vKind; varying vec3 vP; uniform vec3 uCols[${KINDS.length}]; uniform float uT, uPick, uSee, uFar;
  void main(){
    vec4 e = mix(vec4(9.0), vec4(vU.x, 1.0 - vU.x, vU.y, 1.0 - vU.y), vSide); float d = min(min(e.x, e.y), min(e.z, e.w)), wide = 0.1 + uFar * 0.12;
    float line = step(d, wide), dark = step(d, wide * 1.6) - line;
    float dash = step(0.42, fract((vP.x + vP.z) * 0.9 - uT * 0.5)); // planned work marches, finished work lies still
    float a = vPlan > 0.5 ? max(0.42 + 0.12 * sin(uT * 3.0), line * (0.45 + 0.55 * dash)) : max(vKind > ${KINDS.indexOf('cheap')}.0 - 0.5 ? 0.38 : 0.2, line * 0.95); // prices are read by their fill, over wide ground
    vec3 c = uCols[int(vKind + 0.5)]; c = mix(c, c * 0.18, dark * 0.8); a = max(a, dark * 0.45);
    a *= uSee * (uPick < -0.5 || abs(uPick - vKind) < 0.5 ? 1.0 : 0.72); gl_FragColor = vec4(c, a);
  }`;

export class Marks {
  constructor(root) {
    const g = (this.geo = new THREE.InstancedBufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1], 3));
    g.setIndex([0, 2, 1, 0, 3, 2]);
    this.room(256);
    const u = (this.u = {
      uT: { value: 0 },
      uPick: { value: -1 },
      uFar: { value: 0 },
      uCols: {
        value: KINDS.map(k => {
          const c = new THREE.Color().setStyle(MARK[k], THREE.LinearSRGBColorSpace);
          return new THREE.Vector3(c.r, c.g, c.b);
        }),
      },
    }); // straight to the screen, so they read the same by night
    const mk = (see, o) => {
      const m = new THREE.Mesh(
        g,
        new THREE.ShaderMaterial({
          uniforms: { ...u, uSee: { value: see } },
          vertexShader: VS,
          fragmentShader: FS,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          ...o,
        }),
      );
      m.frustumCulled = false;
      m.renderOrder = 8;
      m.visible = false;
      root.add(m);
      return m;
    };
    this.slab = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: '#dff4ff',
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    ); // where the ground will be: hills poke through it, hollows lie under it
    this.rim = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(
        [
          [-0.5, -0.5],
          [0.5, -0.5],
          [0.5, 0.5],
          [-0.5, 0.5],
        ].map(([x, z]) => new THREE.Vector3(x, 0, z)),
      ),
      new THREE.LineBasicMaterial({ color: '#ffffff', depthTest: false, transparent: true }),
    );
    for (const m of [this.slab, this.rim]) {
      m.visible = false;
      m.frustumCulled = false;
      m.renderOrder = 7;
      root.add(m);
    }
    this.top = mk(1, {});
    this.through = mk(0.42, { depthFunc: THREE.GreaterDepth });
    this.wait = 0;
    this.n = 0;
  }
  room(n) {
    this.cap = n;
    for (const k of ['aSide', 'aAt']) {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(k, a);
    }
    this.geo._maxInstanceCount = undefined;
  }
  /** `mode` is what the player is laying out or placing, or null in ordinary play. */
  update(dt, g, mode, dist) {
    this.u.uT.value = (this.u.uT.value + dt) % 1000;
    const all = !!mode,
      prices = mode?.what === 'price',
      plan = mode?.what === 'level' && mode.box ? mode.plan : null,
      key = `${plan ? mode.box + '@' + mode.to + ':' + plan.cells.length : ''}|${all}|${prices ? `${g.priceV}${g.rents}` : ''}|${g.works.length}|${g.works.at(-1)?.i}|${g.works[0]?.i}`;
    this.wait -= dt;
    this.u.uPick.value = mode?.kind === 'dig' && mode.what !== 'clear' ? KINDS.indexOf(mode.what) : -1;
    if (mode?.what === 'save' || prices) this.u.uPick.value = prices ? -1 : 99;
    this.u.uFar.value = Math.min(1, Math.max(0, (dist - 24) / 50));
    if (key !== this.key || (this.wait <= 0 && (all || this.n))) {
      this.key = key;
      this.wait = 0.4;
      const L = marks(g, all, plan, prices);
      this.n = L.length;
      if (L.length > this.cap) {
        this.geo.dispose();
        this.room(L.length * 2);
      }
      const S = this.geo.attributes.aSide,
        A = this.geo.attributes.aAt;
      L.forEach(([i, k, p, s], n) => {
        S.array.set(s, n * 4);
        A.array.set(
          [
            i % N,
            Math.max(g.terrain.bed[i], g.water.h[i] > 0.02 ? g.terrain.bed[i] + g.water.h[i] : -99) + 0.07,
            (i / N) | 0,
            k * 2 + p,
          ],
          n * 4,
        );
      });
      S.needsUpdate = A.needsUpdate = true;
      this.geo.instanceCount = L.length;
    }
    for (const m of [this.slab, this.rim])
      if ((m.visible = !!plan)) {
        const [a, b, c, d] = mode.box;
        m.position.set((a + c + 1) / 2, mode.to + 0.05, (b + d + 1) / 2);
        m.scale.set(c - a + 1, 1, d - b + 1);
      }
    this.top.visible = this.n > 0;
    this.through.visible = this.n > 0 && all;
  }
}
