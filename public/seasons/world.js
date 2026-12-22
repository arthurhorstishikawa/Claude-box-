// The 3D world: terrain, woods, buildings made of real boards, people, animals and weather.
import * as THREE from './vendor/three.module.min.js';
import { clamp, lerp, smooth } from './storms.js';
import { PLANS, MW, MD, MH, OPEN, COAL, IRON, DOOR, at, block } from './structure.js';
import { NODES, EDGES } from './power.js';

export { THREE };
export const hash = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const C = c => new THREE.Color(c), V = (x, y, z) => new THREE.Vector3(x, y, z), PI = Math.PI;

// ---------- Places (metres; x east, z south) ----------
export const HOUSE = { x: 0, z: 0, w: 8, d: 6, h: 3 }, SHED = { x: 13, z: 1, w: 4.4, d: 3.4 }, FENCE = { x: 20.5, z: 12 }, MINE = { x: 60, z: -14 }, GENSET = { x: 20.6, z: -7.6 }, MILL = { x: 36.6, z: -21.5 };
export const PLOTS = [0, 1, 2, 3, 4, 5].map(i => [25 + (i % 3) * 4.4, 6.4 + (i / 3 | 0) * 4.8]);
export const BOUNDS = [-66, 66, -58, 58];
const flat = (x, z, X, Z, r) => smooth(r, r + 14, Math.hypot(x - X, z - Z));
export function height(x, z) {
  const f = Math.min(flat(x, z, 5, 0, 12), flat(x, z, 28, 8, 9), flat(x, z, MINE.x, MINE.z, 7)), r = Math.hypot(x, z);
  const near = (Math.sin(x * .07 + 1) * Math.cos(z * .06) * 1.1 + Math.sin(x * .031 - z * .043) * 1.3) * f;
  const far = smooth(75, 330, r) * (26 + 20 * Math.sin(x * .013 + 2) * Math.cos(z * .011) + 9 * Math.sin(x * .034 + z * .027)) + smooth(300, 900, r) * 40;
  return near + far;
}

// ---------- Mesh helpers: many coloured parts become one draw call ----------
const col = (g, c, k = 1) => { const n = g.attributes.position.count, a = new Float32Array(n * 3), q = C(c); for (let i = 0; i < n; i++) { a[i * 3] = q.r * k; a[i * 3 + 1] = q.g * k; a[i * 3 + 2] = q.b * k; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
export function merge(parts) {
  const gs = parts.map(([g, c, m]) => { g = g.index ? g.toNonIndexed() : g.clone(); if (m) g.applyMatrix4(m); return col(g, c); });
  const n = gs.reduce((a, g) => a + g.attributes.position.count, 0), out = new THREE.BufferGeometry();
  for (const k of ['position', 'color']) { const a = new Float32Array(n * 3); let o = 0; for (const g of gs) { a.set(g.attributes[k].array, o); o += g.attributes[k].array.length; } out.setAttribute(k, new THREE.BufferAttribute(a, 3)); }
  out.computeVertexNormals(); return out;
}
const M = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(sx, sy, sz));
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d), ball = (r, d = 1) => new THREE.IcosahedronGeometry(r, d), cyl = (a, b, h, n = 7) => new THREE.CylinderGeometry(a, b, h, n), cone = (r, h, n = 7) => new THREE.ConeGeometry(r, h, n);
const mat = (o = {}) => new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, ...o });
const limb = (parts, w = mat()) => { const m = new THREE.Mesh(merge(parts), w); m.castShadow = true; return m; };

// Seasonal palettes, blended continuously through the year.
const PAL = [
  { leaf: '#83bb4b', leaf2: '#eba6bd', grass: '#6fa83f', amt: .85 }, { leaf: '#3f8f3a', leaf2: '#5aa844', grass: '#7da53a', amt: 1 },
  { leaf: '#d5661a', leaf2: '#e6a626', grass: '#a98e3c', amt: .85 }, { leaf: '#8a7256', leaf2: '#8a7256', grass: '#8b8868', amt: .05 },
];
export function palette(year) {
  const f = ((year * 4 - .15) + 4) % 4, i = Math.floor(f), u = smooth(.5, 1.05, f - i), a = PAL[i], b = PAL[(i + 1) % 4];
  return { leaf: C(a.leaf).lerp(C(b.leaf), u), leaf2: C(a.leaf2).lerp(C(b.leaf2), u), grass: C(a.grass).lerp(C(b.grass), u), amt: lerp(a.amt, b.amt, u) };
}

// Wind sway for anything rooted: displacement grows with the square of height.
const wind = { uW: { value: 0 }, uT: { value: 0 } };
const sway = (m, k) => { m.onBeforeCompile = s => { Object.assign(s.uniforms, wind); s.vertexShader = 'uniform float uW,uT;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
vec3 ip=instanceMatrix[3].xyz;
#else
vec3 ip=modelMatrix[3].xyz;
#endif
float yy=transformed.y*transformed.y*${k.toFixed(4)};float ph=ip.x*.7+ip.z*.9;
transformed.x+=yy*(uW*(.8+.3*sin(uT*4.+ph))+.12*sin(uT*1.4+ph));transformed.z+=yy*.4*sin(uT*2.1+ph)*(.15+abs(uW)*.5);`); }; m.customProgramCacheKey = () => 'sway' + k; return m; };

const TRUNK = '#6b4c34';
const UP = V(0, 1, 0), T4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), P3 = V(0, 0, 0), S3 = V(1, 1, 1), HIDE = new THREE.Matrix4().makeScale(0, 0, 0);
const put = (im, i, x, y, z, ry = 0, s = 1, rz = 0, sy = s) => { Q.setFromEuler(new THREE.Euler(0, ry, rz, 'YZX')); im.setMatrixAt(i, T4.compose(P3.set(x, y, z), Q, S3.set(s, sy, s))); };
const inst = (g, m, n, sh = true) => { const i = new THREE.InstancedMesh(g, m, n); i.castShadow = sh; i.receiveShadow = false; i.frustumCulled = false; for (let k = 0; k < n; k++) i.setMatrixAt(k, HIDE); return i; };

// ---------- Buildings: every piece is a stack of boards or stones that can be lost ----------
// Each piece gives a list of slabs [w,h,d, x,y,z, rx,ry,rz] in building space.
function slabs(kind, id, stone) {
  const o = [], wall = (len, h, x, z, ry, thick, gap) => {
    const rows = Math.round(h / (stone ? .38 : .34)), rh = h / rows;
    for (let r = 0; r < rows; r++) {
      if (!stone && !gap) { for (const s of [-1, 1]) o.push([len / 2 - .02, rh - .025, thick, s * len / 4, (r + .5) * rh, 0]); continue; }
      const n = Math.max(2, Math.round(len / (stone ? .72 : 1.4))), w = len / n;
      for (let i = 0; i < n; i++) { const X = (i + .5) * w - len / 2 + (stone && r % 2 ? w * .25 : 0); if (gap && X > gap[0] && X < gap[1] && (r + .5) * rh < gap[2] && (r + .5) * rh > (gap[3] || 0)) continue; o.push([w - .03, rh - .03, thick, X, (r + .5) * rh, 0]); }
    }
    return o.map(([a, b, c, X, Y, Z]) => { const s = Math.sin(ry), k = Math.cos(ry); return [a, b, c, x + X * k + Z * s, Y, z - X * s + Z * k, 0, ry, 0]; });
  };
  const roof = (side, W, D, y0, rise, over) => {
    const run = W / 2 + over, len = Math.hypot(run, rise), a = Math.atan2(rise, run), n = 6, m = 5, dd = D + over * 2;
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const t = (i + .5) / n; o.push([len / n + .1, .12, dd / m - .02, side * run * (1 - t), y0 + rise * t + .02 * (i % 2), (j + .5) * dd / m - dd / 2, 0, 0, -side * a]); }
    return o;
  };
  if (kind === 'house') {
    const { w, d, h } = HOUSE, t = stone ? .34 : .22;
    if (id === 'wallL') return wall(d, h, -w / 2, 0, PI / 2, t); if (id === 'wallR') return wall(d, h, w / 2, 0, PI / 2, t);
    if (id === 'back') return wall(w, h, 0, -d / 2, 0, t, [-2.6, -1, 2.3, 1.1]); if (id === 'front') return wall(w, h, 0, d / 2, 0, t, [-.95, .95, 2.5]);
    if (id === 'post') { for (const z of [-d / 2, d / 2]) for (let i = 0; i < 4; i++) o.push([.26, 1.2, .26, 0, h - .1 + i * .55 - (i > 1 ? .55 : 0), z * 1.02]); for (let i = 0; i < 4; i++) o.push([.24, .24, d / 4 + .1, 0, h + 1.95, (i + .5) * d / 4 - d / 2]); return o; }
    if (id === 'roofL') return roof(-1, w, d, h - .25, 2.5, .7); if (id === 'roofR') return roof(1, w, d, h - .25, 2.5, .7);
    if (id === 'chimney') { for (let i = 0; i < 9; i++) o.push([.95, .42, .95, 2.5, h + .3 + i * .4, -1.6, 0, (i % 2) * .06]); return o; }
  }
  if (kind === 'shed') {
    const { w, d } = SHED, t = stone ? .3 : .16;
    if (id === 'back') return wall(w, 2.3, 0, -d / 2, 0, t); if (id === 'wallL') return wall(d, 2.1, -w / 2, 0, PI / 2, t); if (id === 'wallR') return wall(d, 2.5, w / 2, 0, PI / 2, t);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) { const X = (i + .5) * (w + .9) / 5 - (w + .9) / 2; o.push([(w + .9) / 5 + .04, .12, (d + 1) / 3 - .02, X, 2.42 + X * .1, (j + .5) * (d + 1) / 3 - (d + 1) / 2 + .1, 0, 0, .1]); } return o;
  }
  const i = +id[1]; if (stone) return wall(2.7, 2, 0, -4.2 + i * 2.8, PI / 2, .3);
  for (let k = 0; k < 8; k++) o.push([.34, 1.95 + hash(k + i * 9) * .25, .1, 0, 1, -4.2 + i * 2.8 + (k - 3.5) * .34, 0, PI / 2]); for (const y of [.5, 1.5]) o.push([2.7, .14, .1, .1, y, -4.2 + i * 2.8, 0, PI / 2]); return o;
}
const TINT = [['#a5733f', '#96673a', '#b27f49'], ['#94979b', '#85898e', '#a3a5a6'], ['#7f8790', '#737b84', '#8a929a']], RTINT = [['#c39a4e', '#b48b43', '#cda65c'], ['#5a6a7a', '#506070', '#64748a'], ['#46525f', '#3e4954', '#505d6b']];

export class Building {
  constructor(kind, at, scene) { this.kind = kind; this.g = new THREE.Group(); this.g.position.set(at.x, height(at.x, at.z), at.z); scene.add(this.g); this.m = {}; this.key = {}; this.mats = { wall: mat(), roof: mat() }; for (const p of PLANS[kind].pieces) { const q = new THREE.Mesh(new THREE.BufferGeometry(), p.kind === 'roof' ? this.mats.roof : p.id === 'front' ? (this.mats.front = mat()) : this.mats.wall); q.castShadow = q.receiveShadow = true; this.m[p.id] = q; this.g.add(q); } }
  /** Rebuild pieces whose damage moved a step. Returns where boards came off. */
  sync(b, snow) {
    const lost = [], sk = snow > .3 ? 1 : 0;
    for (const p of PLANS[this.kind].pieces) {
      const s = b.parts[p.id], lv = s.hp <= 0 ? 0 : Math.ceil(s.hp * 14), key = `${lv},${s.mat},${sk}`, was = this.key[p.id]; if (was === key) continue; this.key[p.id] = key;
      const all = slabs(this.kind, p.id, s.mat > 0 || p.id === 'chimney'), keep = lv === 0 ? 0 : clamp(.3 + lv / 14 * .74), tint = p.kind === 'roof' ? RTINT[s.mat] : p.id === 'chimney' ? ['#a4553b', '#8f4a34', '#b06448'] : TINT[s.mat], parts = [], wp = this.lv?.[p.id] ?? 1;
      all.forEach((q, i) => {
        const h = hash(i * 7.3 + p.id.length * 3 + p.id.charCodeAt(p.id.length - 1)); if (h > keep) { if (h <= wp) lost.push([this.g.position.x + q[3], this.g.position.y + q[4], this.g.position.z + q[5], tint[i % 3]]); return; }
        const wob = (1 - lv / 14) * (hash(i + 5) - .5) * .5, c = p.kind === 'roof' && sk ? '#f1f5f8' : tint[i % 3];
        parts.push([box(q[0], q[1], q[2]), c, M(q[3], q[4], q[5], (q[6] || 0) + wob * .4, q[7] || 0, (q[8] || 0) + wob)]);
      });
      if (s.mat === 2 && lv && p.kind !== 'chimney') { all.filter((_, i) => i % 5 === 0).forEach(q => parts.push([box(q[0] * .5, q[1] * 1.3, q[2] + .08), '#2f363d', M(q[3], q[4], q[5], q[6] || 0, q[7] || 0, q[8] || 0)])); }
      (this.lv ||= {})[p.id] = keep; const m = this.m[p.id]; m.geometry.dispose(); m.visible = parts.length > 0; if (parts.length) m.geometry = merge(parts);
    }
    return this.ready ? lost : (this.ready = true, []);
  }
  /** Fade the near side so the inside can be seen. */
  open(k) { for (const [n, f] of [['roof', .9], ['front', .8], ['wall', .5]]) { const m = this.mats[n]; if (!m) continue; const t = k > .02; if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true; } m.opacity = 1 - k * f; m.depthWrite = k < .3; } }
}

// ---------- People and animals ----------
export function makePlayer() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body); const o = { g, body };
  const torso = (c, d, fur) => limb([[cyl(.2, .32, .72, 8), c, M(0, 1.06, 0)], [cyl(.33, .33, .06, 8), fur, M(0, .72, 0)], [cyl(.285, .3, .07, 8), '#4b3021', M(0, .93, 0)], [new THREE.TorusGeometry(.17, .075, 5, 9), '#f0c24a', M(0, 1.42, 0, PI / 2)], [box(.1, .42, .05), '#f0c24a', M(-.1, 1.2, .24, -.15)], [cyl(.05, .07, .6, 5), '#6b4526', M(.14, 1.15, .27, 0, 0, .45)], [box(.02, .2, .1), '#e8dcc0', M(.27, 1.44, .27, 0, 0, .45)], [box(.26, .3, .14), d, M(-.05, 1.02, .28)]]);
  o.coat0 = torso('#c4512d', '#93371f', '#93371f'); o.coat1 = torso('#7d5a3a', '#5e4129', '#e8dcc4'); body.add(o.coat0, o.coat1);
  o.head = limb([[ball(.19, 2), '#e2ae85', M(0, 0, 0, 0, 0, 0, 1, 1.08, 1)], [box(.06, .06, .06), '#d2966d', M(0, -.01, -.19)], [box(.035, .045, .02), '#231814', M(-.075, .035, -.178)], [box(.035, .045, .02), '#231814', M(.075, .035, -.178)], [cyl(.36, .38, .035, 12), '#5a4630', M(0, .12, 0)], [cyl(.16, .21, .22, 9), '#725a3c', M(0, .23, 0)], [cyl(.215, .215, .05, 9), '#c4512d', M(0, .15, 0)]]); o.head.position.y = 1.64; body.add(o.head);
  const leg = x => { const p = new THREE.Group(); p.position.set(x, .74, 0); p.add(limb([[box(.17, .62, .19), '#3d4a57', M(0, -.32, 0)], [box(.18, .16, .3), '#4b3021', M(0, -.66, -.05)]])); body.add(p); return p; }; o.lL = leg(-.12); o.lR = leg(.12);
  const arm = x => { const p = new THREE.Group(); p.position.set(x, 1.36, 0); const s = limb([[box(.14, .5, .15), '#a8432a', M(0, -.24, 0)], [box(.11, .12, .12), '#e2ae85', M(0, -.55, 0)]]); p.add(s); body.add(p); return p; }; o.aL = arm(-.3); o.aR = arm(.3);
  const tool = parts => { const t = limb(parts); t.position.set(0, -.55, 0); t.rotation.x = -PI / 2; t.visible = false; o.aR.add(t); return t; };
  o.axe = tool([[cyl(.028, .032, .85, 5), '#8a5f38', M(0, .3, 0)], [box(.05, .2, .26), '#aab4bd', M(0, .64, -.13)]]); o.pick = tool([[cyl(.028, .032, .85, 5), '#8a5f38', M(0, .3, 0)], [box(.06, .07, .62), '#8d959d', M(0, .7, 0)]]);
  o.bow = limb([[new THREE.TorusGeometry(.52, .022, 4, 12, PI * .8), '#7a4f2b', M(0, 0, 0, 0, 0, PI * 1.1)], [cyl(.005, .005, .99, 3), '#fff', M(0, -.16, 0, 0, 0, PI / 2)]]); o.bow.position.set(0, -.55, 0); o.bow.rotation.set(0, PI / 2, 0); o.bow.visible = false; o.aL.add(o.bow);
  return o;
}
export function posePlayer(o, p, t) {
  const run = clamp(p.speed / 6), s = Math.sin(p.walk) * .85 * run, bob = Math.abs(Math.cos(p.walk)) * .06 * run;
  o.coat0.visible = !p.coat; o.coat1.visible = !!p.coat; o.body.position.y = bob; o.body.rotation.x = -run * .12; o.lL.rotation.x = s; o.lR.rotation.x = -s; o.head.position.y = 1.64 + Math.sin(t * 2) * .006;
  o.aL.rotation.set(-s * .8, 0, -.12); o.aR.rotation.set(s * .8, 0, .12); o.axe.visible = o.pick.visible = o.bow.visible = false; o.head.rotation.y = 0;
  if (p.draw > 0) { o.bow.visible = true; o.aL.rotation.set(PI / 2 + p.aim, 0, 0); o.aR.rotation.set(PI / 2 + p.aim, .5 * p.draw, .5 - p.draw * .2); o.body.rotation.x = 0; }
  else if (p.tool) { o[p.tool === 'pick' ? 'pick' : 'axe'].visible = true; o.aR.rotation.x = 1.1 + Math.sin(p.act * 9) * .95; o.aL.rotation.x = .9 + Math.sin(p.act * 9) * .7; o.body.rotation.x = -.08 - Math.sin(p.act * 9) * .08; }
  else if (p.act > 0) { o.body.rotation.x = -.45; o.aL.rotation.x = o.aR.rotation.x = 1 + Math.sin(p.act * 8) * .3; }
  o.g.visible = !(p.hurt > 0 && Math.sin(t * 45) > .4);
}
export function makeAnimal(a) {
  const g = new THREE.Group(), legs = []; let parts;
  if (a.k === 'rabbit') { const c = '#a5805a', d = '#8b6a48'; parts = [[ball(.2, 1), c, M(0, .2, .04, 0, 0, 0, .85, .9, 1.25)], [ball(.12, 1), c, M(0, .34, -.2)], [box(.05, .22, .03), d, M(-.05, .52, -.17, .25)], [box(.05, .22, .03), d, M(.05, .52, -.17, .25)], [ball(.07, 0), '#ffffff', M(0, .24, .3)], [box(.07, .08, .2), d, M(-.09, .04, .08)], [box(.07, .08, .2), d, M(.09, .04, .08)], [box(.02, .03, .03), '#1b1210', M(-.1, .37, -.24)], [box(.02, .03, .03), '#1b1210', M(.1, .37, -.24)]]; }
  else {
    const c = '#a3673a', d = '#7d4c2a', l = '#e3c7a2'; parts = [[ball(.42, 1), c, M(0, 1.0, .05, 0, 0, 0, .75, .82, 1.6)], [ball(.3, 1), l, M(0, .84, .05, 0, 0, 0, .8, .7, 1.7)], [cyl(.13, .2, .75, 6), c, M(0, 1.38, -.62, .55)], [ball(.17, 1), c, M(0, 1.74, -.86, 0, 0, 0, .85, .9, 1.35)], [box(.12, .1, .14), '#33231b', M(0, 1.7, -1.09)], [box(.05, .2, .09), d, M(-.17, 1.9, -.76, 0, 0, .8)], [box(.05, .2, .09), d, M(.17, 1.9, -.76, 0, 0, -.8)], [ball(.1, 0), '#fff', M(0, 1.12, .72)], [box(.02, .05, .05), '#14100e', M(-.14, 1.78, -.93)], [box(.02, .05, .05), '#14100e', M(.14, 1.78, -.93)]];
    if (a.stag) for (const s of [-1, 1]) parts.push([cyl(.018, .03, .5, 4), '#dcc6a0', M(s * .14, 2.1, -.78, .2, 0, -s * .5)], [cyl(.014, .02, .34, 4), '#dcc6a0', M(s * .3, 2.38, -.76, 0, 0, s * .15)], [cyl(.012, .018, .24, 4), '#dcc6a0', M(s * .2, 2.22, -.9, -.9, 0, 0)]);
    for (const [x, z] of [[-.17, -.45], [.17, -.45], [-.17, .5], [.17, .5]]) { const p = new THREE.Group(); p.position.set(x, .82, z); p.add(limb([[box(.09, .8, .1), d, M(0, -.4, 0)]])); g.add(p); legs.push(p); }
  }
  const b = limb(parts); g.add(b); return { g, b, legs };
}

// ---------- The open world ----------
export class World {
  constructor() {
    const s = this.scene = new THREE.Scene(); s.fog = new THREE.FogExp2('#cde', .003);
    this.hemi = new THREE.HemisphereLight('#fff', '#665', 1.6); this.sun = new THREE.DirectionalLight('#fff', 2.4); const sh = this.sun.shadow; this.sun.castShadow = true; sh.mapSize.set(1024, 1024); Object.assign(sh.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 130 }); sh.bias = -.0012; sh.normalBias = .05; s.add(this.hemi, this.sun, this.sun.target);
    this.terrain(); this.flora(); this.ridge();
    this.b = { house: new Building('house', HOUSE, s), shed: new Building('shed', SHED, s), fence: new Building('fence', FENCE, s) };
    this.inside(); this.weather(); this.fields();
    this.power = new PowerView(s); this.me = makePlayer(); s.add(this.me.g); this.an = new Map();
    this.arrows = inst(merge([[cyl(.018, .018, .9, 4), '#d9c79c', M(0, 0, 0, PI / 2)], [cone(.045, .14, 4), '#5b6570', M(0, 0, -.5, -PI / 2)], [box(.1, .01, .16), '#c4512d', M(0, 0, .4)]]), mat(), 24); s.add(this.arrows);
    this.dots = inst(ball(.07, 1), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: .85, fog: false }), 16, false); s.add(this.dots);
  }
  terrain() {
    const R = 72, A = 110, pos = [0, height(0, 0), 0], c = [1, 1, 1], ix = [];
    for (let r = 1; r <= R; r++) { const rad = r < 42 ? r * 2 : 84 * Math.pow(1.092, r - 42); for (let a = 0; a < A; a++) { const t = a / A * PI * 2 + (r % 2) * PI / A, x = Math.cos(t) * rad, z = Math.sin(t) * rad, n = .86 + .2 * hash(r * 131 + a) + .07 * Math.sin(x * .2) * Math.cos(z * .17); pos.push(x, height(x, z), z); const path = Math.max(1 - Math.abs(z - 5 - Math.sin(x * .2)) / 1.6, 0) * (x > -1 && x < 24 ? 1 : 0); c.push(n + path * .5, n * (1 - path * .08), n * (1 - path * .1)); const i = 1 + (r - 1) * A + a, j = 1 + (r - 1) * A + (a + 1) % A; if (r === 1) ix.push(0, j, i); else { const k = i - A, l = j - A; if (r % 2) ix.push(k, l, i, l, j, i); else ix.push(k, j, i, k, l, j); } } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(ix); g.computeVertexNormals();
    this.gm = new THREE.MeshLambertMaterial({ vertexColors: true }); const m = new THREE.Mesh(g, this.gm); m.receiveShadow = true; this.scene.add(m);
    const blade = new THREE.BufferGeometry(), p = []; for (let i = 0; i < 4; i++) { const a = i * 2.4, x = Math.cos(a) * .1, z = Math.sin(a) * .1, w = .032, A = [x - w * Math.sin(a), 0, z + w * Math.cos(a)], B = [x + w * Math.sin(a), 0, z - w * Math.cos(a)], D = [x * 2, .24 + (i % 2) * .12, z * 2]; p.push(...A, ...B, ...D, ...B, ...A, ...D); } blade.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); blade.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => i % 3 === 1 ? 1 : 0), 3));
    this.grassM = sway(new THREE.MeshLambertMaterial(), 3); this.grass = inst(blade, this.grassM, 6500, false); const q = C(0);
    for (let i = 0; i < 6500; i++) { const x = (hash(i) - .5) * 150, z = (hash(i + .37) - .5) * 130; if ((Math.abs(x) < 4.6 && Math.abs(z) < 3.6) || (x > 22 && x < 37 && z > 4 && z < 14) || (Math.abs(x - 13) < 2.6 && Math.abs(z - 1) < 2.2) || (x > 52 && z < 2 && z > -30)) continue; put(this.grass, i, x, height(x, z) - .02, z, hash(i + 2) * 6, .7 + hash(i + 3) * .9); q.setScalar(.8 + hash(i + 9) * .5); this.grass.setColorAt(i, q); } this.scene.add(this.grass);
  }
  flora() {
    const s = this.scene, leafM = this.leafM = sway(mat({ color: '#fff' }), .0125), pineM = this.pineM = sway(mat({ color: '#fff' }), .0125), woodM = sway(mat(), .0125);
    const pine = merge([0, 1, 2, 3].map(i => [cone(1.75 - i * .36, 2.1, 8), ['#2c6147', '#31694c', '#377253', '#3e7c5a'][i], M(0, 2.1 + i * 1.25, 0, 0, i * .5)]));
    const oak = merge([[0, 4.4, 0, 1.6], [1.25, 3.7, .3, 1.15], [-1.15, 3.8, .5, 1.2], [.2, 3.6, -1.2, 1.15], [-.3, 5.4, -.2, 1.15], [.7, 4.9, .8, 1]].map(([x, y, z, r], i) => [ball(r, 1), ['#ffffff', '#e6e6e6', '#d9d9d9', '#ececec', '#ffffff', '#f2f2f2'][i], M(x, y, z, i, i, 0, 1, .85, 1)]));
    const N = this.nT = 130, B = 520;
    const trunk = merge([[cyl(.16, .3, 3.4, 7), TRUNK, M(0, 1.7, 0)], [cyl(.06, .13, 2, 5), TRUNK, M(.55, 3.5, .1, 0, 0, -.7)], [cyl(.06, .13, 2, 5), TRUNK, M(-.5, 3.5, .2, .1, 0, .7)], [cyl(.05, .13, 2.1, 5), TRUNK, M(.05, 4.1, -.2, -.25)], [cyl(.05, .1, 1.7, 5), TRUNK, M(.1, 3.5, -.6, -.8)]]);
    this.tk = inst(trunk, woodM, N); this.lv = inst(oak, leafM, N); this.pn = inst(pine, pineM, N); this.st = inst(merge([[cyl(.27, .34, .5, 8), TRUNK, M(0, .25, 0)], [cyl(.25, .25, .03, 8), '#d2a872', M(0, .51, 0)]]), mat(), N); s.add(this.tk, this.lv, this.pn, this.st);
    this.farP = inst(pine, pineM, B, false); this.farO = inst(oak, leafM, 160, false); const c = C(0); let o = 0;
    for (let i = 0; i < B + 160; i++) { const a = hash(i + .1) * PI * 2, r = 82 + 230 * Math.pow(hash(i + .7), 1.4), x = Math.cos(a) * r, z = Math.sin(a) * r; if (x > 55 && Math.abs(z + 14) < 32 && r < 130) continue; if (i < B) put(this.farP, i, x, height(x, z) - .3, z, a, 1.1 + hash(i + 4) * 1.3); else { put(this.farO, i - B, x, height(x, z) - .3, z, a, 1.2 + hash(i) * .8); this.farO.setColorAt(i - B, c.setScalar(.85 + hash(i) * .25)); } } s.add(this.farP, this.farO);
    this.bushM = sway(mat({ color: '#fff' }), .06); this.bushes = inst(merge([[ball(.6, 1), '#fff', M(0, .45, 0, 0, 0, 0, 1, .8, 1)], [ball(.45, 1), '#e2e2e2', M(.5, .38, .2)], [ball(.42, 1), '#ededed', M(-.45, .36, .25)], [ball(.42, 1), '#d8d8d8', M(0, .36, -.45)]]), this.bushM, 24); this.berries = inst(ball(.065, 1), new THREE.MeshLambertMaterial({ color: '#c71f45' }), 24 * 15, false); s.add(this.bushes, this.berries);
  }
  ridge() {
    const g = new THREE.Group(), y = height(MINE.x, MINE.z), P = []; const c = ['#807b78', '#8d8783', '#75706e', '#98928c'];
    for (let i = 0; i < 46; i++) { const u = hash(i + .3), v = hash(i + .9), x = 5 + u * 30, z = (v - .5) * 52, r = 4 + hash(i) * 5.5 + u * 5; if (x - r * .75 < 1.2 && Math.abs(z) < r * .75 + 1.7) continue; P.push([ball(r, 1), c[i % 4], M(x, r * .28 + u * 3, z, i, i * 2, 0, 1, 1.05 + u * .5, 1)]); }
    P.push([ball(5.5, 1), c[1], M(6.4, 5.8, 0, 1, 2)], [ball(4, 1), c[0], M(4.4, 1.8, 4.9, 2, 1)], [ball(4, 1), c[3], M(4.4, 1.8, -4.9, 1, 3)]);
    this.rockM = mat(); const m = new THREE.Mesh(merge(P), this.rockM); m.castShadow = m.receiveShadow = true; g.add(m);
    g.add(limb([[box(.35, 3, .35), '#7f5735', M(.4, 1.5, -1.45)], [box(.35, 3, .35), '#7f5735', M(.4, 1.5, 1.45)], [box(.45, .4, 3.9), '#94673f', M(.4, 3.1, 0)], [box(.09, .1, 9), '#6b7178', M(-2, .06, .45, 0, PI / 2)], [box(.09, .1, 9), '#6b7178', M(-2, .06, -.45, 0, PI / 2)], ...[0, 1, 2, 3, 4, 5].map(i => [box(.22, .06, 1.5), '#5f432c', M(-5.8 + i * 1.3, .03, 0)])]));
    const dark = new THREE.Mesh(box(2.4, 3, 2.7), new THREE.MeshBasicMaterial({ color: '#0d0a09' })); dark.position.set(1.75, 1.45, 0); g.add(dark); const lamp = new THREE.Mesh(ball(.16, 1), new THREE.MeshBasicMaterial({ color: '#ffd27a' })); lamp.position.set(.05, 2.55, 1.05); g.add(lamp);
    g.position.set(MINE.x, y, MINE.z); this.scene.add(g);
  }
  inside() {
    const s = new THREE.Group(); s.position.set(HOUSE.x, height(0, 0), HOUSE.z); this.scene.add(s); const f = new THREE.Mesh(merge([[box(8.2, .12, 6.2), '#7d5a3a', M(0, .02, 0)], [box(1.5, 1.6, .9), '#77706a', M(2.5, .8, -2.35)], [box(.95, .85, .3), '#17110f', M(2.5, .5, -1.9)], [box(1.3, .4, 2.3), '#7a4b38', M(-3, .3, -1.4)], [box(1.3, .2, .6), '#efe6d2', M(-3, .55, -2.2)], [box(1.32, .1, 1.5), '#3f6b82', M(-3, .53, -1)], [box(1.7, .12, .8), '#9a6d42', M(2.3, .95, 1.7)], [box(.1, .9, .1), '#6d4a2c', M(1.6, .45, 1.4)], [box(.1, .9, .1), '#6d4a2c', M(3, .45, 1.4)], [box(.1, .9, .1), '#6d4a2c', M(1.6, .45, 2)], [box(.1, .9, .1), '#6d4a2c', M(3, .45, 2)], [box(.4, .12, .16), '#8d959d', M(2.1, 1.07, 1.7, 0, .5)]]), mat()); f.receiveShadow = f.castShadow = true; s.add(f);
    this.room = f; this.camp = limb([...[0, 1, 2, 3, 4, 5, 6, 7].map(i => [ball(.2, 0), i % 2 ? '#8d8883' : '#76716c', M(2.5 + Math.cos(i * .785) * .62, .1, -1.8 + Math.sin(i * .785) * .62, i, i)]), [cyl(.08, .09, 1, 6), '#5f432c', M(2.5, .14, -1.8, PI / 2, 0, .5)], [cyl(.08, .09, 1, 6), '#6d4a2c', M(2.5, .2, -1.8, PI / 2, 0, -.7)]]); this.camp.visible = false; s.add(this.camp);
    this.stakes = limb([[-4, -3], [4, -3], [-4, 3], [4, 3]].flatMap(([x, z]) => [[box(.1, .8, .1), '#b98a55', M(x, .35, z)], [box(.16, .12, .16), '#c4512d', M(x, .75, z)]])); s.add(this.stakes);
    this.rocks = inst(merge([[ball(.3, 0), '#b4aea7', M(0, .05, 0, 0, 0, 0, 1.2, .8, 1)], [ball(.17, 0), '#98928b', M(.3, -.02, .12, 1)]]), mat(), 24); this.scene.add(this.rocks);
    this.hatch = limb([[box(1.3, .12, 1.3), '#5a3f28', M(-.9, .1, -1.8)], [box(.4, .06, .08), '#c9b28a', M(-.9, .18, -1.5)]]); s.add(this.hatch);
    this.flames = [0, 1, 2, 3].map(i => { const m = new THREE.Mesh(cone(.16, .6, 5), new THREE.MeshBasicMaterial({ color: ['#ff9a2e', '#ffd257', '#ff7420', '#ffbf40'][i] })); m.position.set(2.24 + i * .17, .4, -1.85 + (i % 2) * .1); s.add(m); return m; }); this.fire = new THREE.PointLight('#ff9a48', 0, 14, 1.6); this.fire.position.set(2.3, 1.2, -1.2); s.add(this.fire);
    this.smoke = [0, 1, 2, 3, 4, 5, 6].map(() => { const m = new THREE.Mesh(ball(.4, 1), new THREE.MeshLambertMaterial({ color: '#dcdcdc', transparent: true, depthWrite: false })); s.add(m); return m; });
    this.food = inst(ball(.2, 1), new THREE.MeshLambertMaterial({ color: '#fff' }), 10); [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].forEach(i => this.food.setColorAt(i, C(['#d9963b', '#b3503b', '#e4c869'][i % 3]))); this.scene.add(this.food);
  }
  fields() {
    const soil = new THREE.BufferGeometry(); this.soils = PLOTS.map(([x, z]) => { const m = new THREE.Mesh(merge([[box(3.4, .22, 3.6), '#fff', M(0, .02, 0)], ...[-1.1, 0, 1.1].map(q => [box(.6, .16, 3.5), '#e8e0d8', M(q, .16, 0)])]), mat({ color: '#7a5437' })); m.position.set(x, height(x, z), z); m.receiveShadow = true; this.scene.add(m); return m; }); soil.dispose();
    const spots = []; for (const x of [-1.1, 0, 1.1]) for (const z of [-1.2, 0, 1.2]) spots.push([x, z]);
    const corn = ear => merge([[cyl(.03, .05, 2, 5), '#5f8f35', M(0, 1, 0)], ...[0, 1, 2, 3, 4].map(i => [box(.7, .03, .1), i % 2 ? '#7cb043' : '#6da23b', M(Math.cos(i * 2.2) * .3, .5 + i * .3, Math.sin(i * 2.2) * .3, 0, -i * 2.2, .5)]), ...(ear ? [[cyl(.07, .09, .4, 6), '#f4c83c', M(.12, 1.25, .05, 0, 0, -.25)], [cyl(.07, .09, .36, 6), '#f4c83c', M(-.12, 1, .03, 0, 0, .3)]] : [])]);
    const tur = ripe => merge([...[0, 1, 2, 3, 4].map(i => [box(.09, .55, .16), i % 2 ? '#5fa045' : '#71b552', M(Math.cos(i * 1.26) * .12, .3, Math.sin(i * 1.26) * .12, Math.sin(i * 1.26) * .5, 0, -Math.cos(i * 1.26) * .5)]), ...(ripe ? [[ball(.2, 1), '#f3eadf', M(0, .08, 0)], [ball(.17, 1), '#b0487f', M(0, .15, 0)]] : [])]);
    this.crop = {}; for (const [k, f] of [['corn', corn], ['turnip', tur]]) for (const r of [0, 1]) { const m = this.crop[k + r] = inst(f(r), sway(mat({ color: '#fff' }), .05), 54); this.scene.add(m); } this.spots = spots;
    const cv = new THREE.CylinderGeometry(1.85, 1.85, 3.9, 10, 1, true, 0, PI); cv.rotateZ(PI / 2); cv.rotateY(PI / 2); cv.rotateZ(0); this.covers = inst(cv, new THREE.MeshLambertMaterial({ color: '#dccb9f', side: THREE.DoubleSide, flatShading: true }), 6); this.scene.add(this.covers);
  }
  weather() {
    // Rain, snow and hail live in a box that follows the camera; the shader wraps them.
    const N = 2600, p = new Float32Array(N * 6), k = new Float32Array(N * 2); for (let i = 0; i < N; i++) { const a = [Math.random(), Math.random(), Math.random()]; p.set([...a, ...a], i * 6); k[i * 2] = 0; k[i * 2 + 1] = 1; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('e', new THREE.BufferAttribute(k, 1));
    const U = this.ru = { off: { value: V(0, 0, 0) }, cam: { value: V(0, 0, 0) }, vel: { value: V(0, -1, 0) }, amt: { value: 0 }, a: { value: 0 }, roof: { value: new THREE.Vector2(1, 1) }, y0: { value: height(0, 0) } };
    const head = `uniform vec3 off,cam,vel;uniform float amt,y0;uniform vec2 roof;varying float k;
vec3 at(vec3 q){vec3 b=vec3(34.,18.,34.);return mod(q*b+off-cam,b)-b*.5+cam+vec3(0.,4.,0.);}
float dry(vec3 p){return (roof.x>.5&&abs(p.x)<4.6&&abs(p.z)<3.6&&p.y<y0+5.)||(roof.y>.5&&abs(p.x-13.)<2.6&&abs(p.z-1.)<2.1&&p.y<y0+2.6)?0.:1.;}\n`;
    this.rain = new THREE.LineSegments(g, new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, vertexShader: head + 'attribute float e;void main(){vec3 p=at(position);k=dry(p)*step(fract(position.x*91.7),amt);p-=vel*.032*e;gl_Position=k>.5?projectionMatrix*viewMatrix*vec4(p,1.):vec4(2.,2.,2.,1.);}', fragmentShader: 'uniform float a;void main(){gl_FragColor=vec4(.80,.88,.95,a);}' }));
    const pts = (n, size, c) => { const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, Math.random), 3)); const u = { ...U, off: { value: V(0, 0, 0) }, amt: { value: 0 }, px: { value: 1 } }; const m = new THREE.Points(q, new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, vertexShader: head + `uniform float px;void main(){vec3 p=at(position);k=dry(p)*step(fract(position.x*91.7),amt);vec4 v=viewMatrix*vec4(p,1.);gl_Position=k>.5?projectionMatrix*v:vec4(2.,2.,2.,1.);gl_PointSize=clamp(px*${size}/-v.z,1.5,14.);}`, fragmentShader: `void main(){vec2 q=gl_PointCoord-.5;if(dot(q,q)>.25)discard;gl_FragColor=vec4(${c});}` })); m.frustumCulled = false; this.scene.add(m); return m; };
    this.rain.frustumCulled = false; this.scene.add(this.rain); this.snow = pts(2400, '.055', '1.,1.,1.,.92'); this.hail = pts(700, '.09', '.95,.98,1.,1.');
    this.bits = inst(box(1, 1, 1), new THREE.MeshLambertMaterial({ color: '#fff' }), 240); this.bitN = 0; this.bit = Array.from({ length: 240 }, () => ({ l: 0 })); this.scene.add(this.bits); for (let i = 0; i < 240; i++) this.bits.setColorAt(i, C('#fff'));
    this.boltM = new THREE.MeshBasicMaterial({ color: '#f3f6ff', fog: false, transparent: true }); this.bolt = inst(cyl(.5, .5, 1, 5), this.boltM, 34, false); this.scene.add(this.bolt); this.boltL = 0;
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(2.6, .07, 5, 28), new THREE.MeshBasicMaterial({ color: '#ffe98a' })); this.ring.rotation.x = PI / 2; this.ring.visible = false; this.scene.add(this.ring);
  }
  spawn(o) { const b = this.bit[this.bitN = (this.bitN + 1) % 240]; Object.assign(b, { l: 2, vx: 0, vy: 0, vz: 0, s: [.12, .12, .12], c: '#fff', g: 9.8, r: Math.random() * 6, w: (Math.random() - .5) * 12 }, o); this.bits.setColorAt(this.bitN, C(b.c)); this.bits.instanceColor.needsUpdate = true; }
  stepBits(dt) { for (let i = 0; i < 240; i++) { const b = this.bit[i]; if (b.l <= 0) { if (b.on) { this.bits.setMatrixAt(i, HIDE); b.on = 0; } continue; } b.on = 1; b.l -= dt; b.vy -= b.g * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; const f = height(b.x, b.z) + .06; if (b.y < f) { b.y = f; b.vy *= -.3; b.vx *= .7; b.vz *= .7; b.w *= .6; } b.r += b.w * dt; Q.setFromEuler(new THREE.Euler(b.r, b.r * .7, b.r * .4)); const k = Math.min(1, b.l * 2); this.bits.setMatrixAt(i, T4.compose(P3.set(b.x, b.y, b.z), Q, S3.set(b.s[0] * k, b.s[1] * k, b.s[2] * k))); } this.bits.instanceMatrix.needsUpdate = true; }
  strike(x, z) { let p = V(x + (Math.random() - .5) * 30, 130, z + (Math.random() - .5) * 30); const e = V(x, height(x, z), z), d = V(0, 0, 0); for (let i = 0; i < 34; i++) { const n = i < 22 ? p.clone().lerp(e, 1 / (22 - i)) : p.clone(); if (i < 21) { n.x += (Math.random() - .5) * 7; n.z += (Math.random() - .5) * 7; } if (i === 22) p = this._m; if (i >= 22) n.copy(p).add(V((Math.random() - .3) * 7, -4, (Math.random() - .5) * 7)); if (i === 9) this._m = n.clone(); d.subVectors(n, p); const l = d.length(), w = i < 22 ? .3 : .12; Q.setFromUnitVectors(UP, d.normalize()); this.bolt.setMatrixAt(i, T4.compose(P3.copy(n).add(p).multiplyScalar(.5), Q, S3.set(w, l, w))); p = n; } this.bolt.instanceMatrix.needsUpdate = true; this.boltL = .4; }

  /** Trees, bushes and crops follow the game state; matrices are rebuilt only when it changes. */
  sync(S, pal, snow) {
    const key = S.trees.map(t => t.st).join('') + (pal.amt * 25 | 0) + S.id0;
    if (key !== this.tkey) {
      this.tkey = key; const am = Math.pow(pal.amt, .5), c = C(0);
      S.trees.forEach((t, i) => { const y = height(t.x, t.z), up = t.st === 0, dn = t.st === 2, r = hash(i) * 6; for (const m of [this.tk, this.lv, this.pn, this.st]) m.setMatrixAt(i, HIDE); if (t.st === 1) return put(this.st, i, t.x, y, t.z, r); if (dn) { put(this.tk, i, t.x, y + .35, t.z, 0, t.s, -1.5); if (t.pine) put(this.pn, i, t.x, y + .35, t.z, 0, t.s, -1.5); return; } if (up) { if (t.pine) { put(this.pn, i, t.x, y, t.z, r, t.s); put(this.tk, i, t.x, y, t.z, r, t.s * .7); } else { put(this.tk, i, t.x, y, t.z, r, t.s); if (pal.amt > .1) put(this.lv, i, t.x, y + (1 - am) * 1.5, t.z, r, t.s * am); this.lv.setColorAt(i, c.copy(hash(i + 3) > .6 ? pal.leaf2 : pal.leaf)); } } });
      for (const m of [this.tk, this.lv, this.pn, this.st]) m.instanceMatrix.needsUpdate = true; this.farO.visible = pal.amt > .15;
    }
    if (this.lv.instanceColor && this.ckey !== (this.ckey = pal.leaf.getHexString())) { const c = C(0); S.trees.forEach((t, i) => this.lv.setColorAt(i, c.copy(hash(i + 3) > .6 ? pal.leaf2 : pal.leaf).multiplyScalar(.9 + hash(i) * .2))); this.lv.instanceColor.needsUpdate = true; for (let i = 0; i < 160; i++) this.farO.setColorAt(i, c.copy(hash(i) > .6 ? pal.leaf2 : pal.leaf).multiplyScalar(.8 + hash(i) * .2)); this.farO.instanceColor.needsUpdate = true; }
    const W = C('#f4f8fb'); this.pineM.color.set('#fff').lerp(C('#fff'), 0); this.pineM.emissive.set('#c9d6df').multiplyScalar(snow * .3); this.leafM.emissive.set('#fff').multiplyScalar(snow * .12); this.gm.color.copy(pal.grass).lerp(W, snow * .95); this.grassM.color.copy(pal.grass).multiplyScalar(1.12).lerp(W, snow * .6); this.grass.visible = snow < .8; this.rockM.color.set('#fff'); this.rockM.emissive.set('#dfe8ee').multiplyScalar(snow * .28);
    const bk = S.bushes.map(b => b.n).join(''); if (bk !== this.bkey) { this.bkey = bk; S.bushes.forEach((b, i) => { const y = height(b.x, b.z); put(this.bushes, i, b.x, y, b.z, i, 1.15); for (let j = 0; j < 15; j++) { const n = i * 15 + j, a = j * 2.4, h = .25 + hash(n) * .6; j < b.n * 5 ? put(this.berries, n, b.x + Math.cos(a) * (.98 - h * .5), y + h, b.z + Math.sin(a) * (.95 - h * .5)) : this.berries.setMatrixAt(n, HIDE); } }); this.bushes.instanceMatrix.needsUpdate = this.berries.instanceMatrix.needsUpdate = true; }
    this.bushM.color.copy(pal.leaf).lerp(C('#4d6b38'), .4).lerp(W, snow * .5);
    const rk = S.rocks.map(r => +r.n).join('') + S.id0; if (rk !== this.rkey) { this.rkey = rk; for (let i = 0; i < 24; i++) { const r = S.rocks[i]; r?.n ? put(this.rocks, i, r.x, height(r.x, r.z) + .1, r.z, i * 1.7, .8 + hash(i) * .5) : this.rocks.setMatrixAt(i, HIDE); } this.rocks.instanceMatrix.needsUpdate = true; }
    const up = Object.values(S.house.parts).some(p => p.hp > 0); this.room.visible = up; this.stakes.visible = !up; this.camp.visible = !up && !!S.up.hearth;
    const ck = S.plots.map(p => [p.k, p.g * 30 | 0, p.hp * 8 | 0, p.cov]).join(); if (ck !== this.crk) {
      this.crk = ck; const n = {}, c = C(0); for (const m of Object.values(this.crop)) for (let i = 0; i < 54; i++) m.setMatrixAt(i, HIDE);
      S.plots.forEach((p, i) => { const [x, z] = PLOTS[i], y = height(x, z); p.cov ? put(this.covers, i, x, y - .05, z) : this.covers.setMatrixAt(i, HIDE); if (!p.k) return; const id = p.k + (p.g > .8 ? 1 : 0), m = this.crop[id], g = .18 + .82 * p.g, d = p.hp <= 0; this.spots.forEach(([a, b], j) => { const q = n[id] = (n[id] ?? -1) + 1; put(m, q, x + a, y + .2, z + b, hash(i * 9 + j) * 6, g * (.9 + hash(j) * .2), d ? 1.3 : (1 - p.hp) * .7 * (hash(j + 4) - .2)); m.setColorAt(q, c.set('#fff').lerp(C('#8a7448'), d ? 1 : (1 - p.hp) * .8)); }); });
      for (const m of [...Object.values(this.crop), this.covers]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    }
    S.plots.forEach((p, i) => { this.soils[i].visible = !p.raw; });
    S.plots.forEach((p, i) => this.soils[i].material.color.set('#93694a').lerp(C('#4a3222'), p.wet).lerp(W, snow * .6));
    const live = new Set(); for (const a of S.animals) { live.add(a.id); let m = this.an.get(a.id); if (!m) { m = makeAnimal(a); this.an.set(a.id, m); this.scene.add(m.g); } const run = Math.min(1, (a.v || 0) / 3), hop = a.k === 'rabbit' && !a.dead ? Math.abs(Math.sin(a.ph)) * .28 * run : 0; m.g.position.set(a.x, height(a.x, a.z) + hop + (a.dead ? .25 : 0), a.z); m.g.rotation.set(0, a.yaw, a.dead ? PI / 2 : 0, 'YXZ'); m.legs.forEach((l, i) => { l.rotation.x = Math.sin(a.ph + (i % 3 ? PI : 0)) * .7 * run; }); if (a.k === 'rabbit') m.b.material.emissive.set('#d8dcdc').multiplyScalar(snow * .5); } for (const [id, m] of this.an) if (!live.has(id)) { this.scene.remove(m.g); this.an.delete(id); }
  }
}
export { wind };

// ---------- Underground: the same grid as before, cut open and lit by a lantern ----------
export const TS = 2.4;
export class MineView {
  constructor() {
    const s = this.scene = new THREE.Scene(); s.background = C('#050405'); s.fog = new THREE.Fog('#050405', 7, 24); this.hemi = new THREE.HemisphereLight('#7d7f96', '#2a201a', .4); s.add(this.hemi);
    this.lamp = new THREE.SpotLight('#ffdcae', 90, 22, .82, .75, 1.5); this.lamp.castShadow = true; this.lamp.shadow.mapSize.set(512, 512); this.lamp.shadow.camera.near = .3; this.lamp.shadow.bias = -.004; this.glow = new THREE.PointLight('#ffb877', 1.6, 6, 1.8); s.add(this.lamp, this.lamp.target, this.glow);
    this.day = new THREE.PointLight('#cfe6ff', 0, 12, 1.4); this.day.position.set(TS * .7, -TS * .45, (DOOR.d + .5) * TS); s.add(this.day);
    const N = MW * MD * (MH + 2), K = this.K = TS / 2, rock = new THREE.BoxGeometry(2.05, 2.05, 2.05, 4, 4, 4), a = rock.attributes.position; for (let i = 0; i < a.count; i++) { const x = a.getX(i), y = a.getY(i), z = a.getZ(i), q = Math.round(x * 50) * 7 + Math.round(y * 50) * 131 + Math.round(z * 50) * 17, edge = [x, y, z].filter(v => Math.abs(v) > 1).length, h = 1 - (edge === 1 ? hash(q) * .13 : .015 + hash(q) * .03), g = v => (hash(q + v) - .5) * .14; a.setXYZ(i, x * h + (Math.abs(x) < 1 ? g(1) : 0), y * h + (Math.abs(y) < 1 ? g(2) : 0), z * h + (Math.abs(z) < 1 ? g(3) : 0)); } rock.computeVertexNormals();
    this.blocks = inst(rock, new THREE.MeshLambertMaterial({ flatShading: true }), N); this.blocks.receiveShadow = true;
    this.ore = inst(new THREE.OctahedronGeometry(.17), new THREE.MeshPhongMaterial({ flatShading: true, shininess: 60, specular: '#887766' }), 2600, false); s.add(this.blocks, this.ore);
    const wood = mat(); this.props = inst(merge([[cyl(.11, .13, TS - .2, 7), '#8a5f38', M(-.92, 0, 0)], [cyl(.11, .13, TS - .2, 7), '#8a5f38', M(.92, 0, 0)], [box(2.3, .22, .28), '#a2734a', M(0, .98, 0)], [box(.3, .1, .5), '#7d5636', M(-.92, .84, 0)], [box(.3, .1, .5), '#7d5636', M(.92, .84, 0)]]), wood, 160); this.props.receiveShadow = true;
    this.ladders = inst(merge([[cyl(.04, .04, TS * 1.35, 5), '#b98a55', M(-.28, .35, 0)], [cyl(.04, .04, TS * 1.35, 5), '#b98a55', M(.28, .35, 0)], ...[0, 1, 2, 3, 4, 5, 6, 7].map(i => [cyl(.03, .03, .56, 5), '#c99a63', M(0, -1.05 + i * .4, 0, 0, 0, PI / 2)])]), wood, 90); s.add(this.props, this.ladders);
    this.bulbM = new THREE.MeshBasicMaterial({ color: '#4a4540' }); this.bulbs = inst(ball(.1, 1), this.bulbM, 160, false); s.add(this.bulbs); this.near = [0, 1, 2].map(() => { const l = new THREE.PointLight('#ffd9a0', 0, 9, 1.5); s.add(l); return l; });
    this.sky = new THREE.Mesh(new THREE.PlaneGeometry(TS * .82, TS * .86), new THREE.MeshBasicMaterial({ color: '#cfe4f2', fog: false })); this.sky.rotation.y = PI / 2; this.sky.position.set(TS * 1.03, -TS * .52, (DOOR.d + .5) * TS); s.add(this.sky);
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(MW * TS, MD * TS, 1, 1), new THREE.MeshPhongMaterial({ color: '#1f5f78', transparent: true, opacity: .72, shininess: 120, specular: '#ffd9a0', side: THREE.DoubleSide })); this.water.rotation.x = -PI / 2; s.add(this.water);
    this.dust = inst(box(.05, .07, .05), new THREE.MeshLambertMaterial({ color: '#c9b497' }), 90, false); s.add(this.dust); this.mark = new THREE.LineSegments(new THREE.EdgesGeometry(box(TS * 1.01, TS * 1.01, TS * 1.01)), new THREE.LineBasicMaterial({ color: '#ffe9b8', transparent: true, opacity: .55 })); s.add(this.mark);
    this.chips = Array.from({ length: 24 }, () => { const m = new THREE.Mesh(box(.1, .08, .12), new THREE.MeshLambertMaterial()); m.visible = false; m.l = 0; m.v = V(0, 0, 0); s.add(m); return m; });
    // The pick in your hands is its own small scene, so it never sinks into the rock
    const h = this.hand = new THREE.Scene(); h.add(new THREE.HemisphereLight('#ffe2bd', '#3a2a20', 2.2)); this.arm = new THREE.Group(); this.arm.add(new THREE.Mesh(merge([[cyl(.022, .026, .85, 7), '#9a6d42', M(0, .1, 0)], [box(.05, .055, .3), '#6f7880', M(0, .5, -.06)], [cone(.03, .22, 4), '#8d979e', M(0, .49, -.31, -PI / 2 - .25)], [cone(.03, .18, 4), '#8d979e', M(0, .49, .17, PI / 2 + .25)], [box(.09, .1, .11), '#e0a981', M(.01, -.2, .02)], [box(.12, .12, .5), '#b8402f', M(.05, -.24, .29, .12)], [box(.09, .1, .11), '#e0a981', M(-.02, -.02, .02)], [box(.12, .12, .55), '#b8402f', M(-.1, -.08, .3, .12, .35)]]), mat())); h.add(this.arm);
  }
  spark(x, y, z, c, n = 7) { for (const m of this.chips) { if (n < 1) break; if (m.l > 0) continue; n--; m.l = .8; m.visible = true; m.material.color.set(c); m.position.set(x, y, z); m.v.set((Math.random() - .5) * 3, Math.random() * 2.5, (Math.random() - .5) * 3); } }
  /** eye: camera; target: block being worked, or null; o = { power, daylight, swing, walk, water } */
  update(m, t, dt, eye, target, o) {
    const key = m.t.join('') + m.prop.join('') + m.str.map(v => v * 6 | 0).join(''), c = C(0), put3 = (im, i, x, y, z, ry = 0, s = 1) => put(im, i, x * TS, -y * TS, z * TS, ry, s);
    if (key !== this.key) {
      this.key = key; let n = 0, q = 0, p = 0, l = 0; this.lamps = [[DOOR.c + 1.5, .12, DOOR.d + .5]]; const open = (C, R, D) => block(m, C, R, D) === OPEN;
      for (let r = -1; r <= MH; r++) for (let d = 0; d < MD; d++) for (let e = 0; e < MW; e++) {
        const v = block(m, e, r, d), i = at(e, r, d), h = hash(i + 400);
        if (v === OPEN) {
          if (m.prop[i]) { const along = open(e - 1, r, d) || open(e + 1, r, d); put3(this.props, p++, e + .5, r + .54, d + .5, along ? PI / 2 : 0); this.lamps.push([e + .5 + (along ? .12 : 0), r + .2, d + .5 + (along ? 0 : .12)]); }
          if (open(e, r - 1, d)) { const w = [[-1, 0, PI / 2], [1, 0, PI / 2], [0, -1, 0], [0, 1, 0]].find(([x, z]) => !open(e + x, r, d + z)) || [-1, 0, PI / 2]; put3(this.ladders, l++, e + .5 + w[0] * .4, r + .5, d + .5 + w[1] * .4, w[2]); }
          continue;
        }
        let seen = false; for (let x = -1; x < 2 && !seen; x++) for (let y = -1; y < 2 && !seen; y++) for (let z = -1; z < 2; z++) if (open(e + x, r + y, d + z)) { seen = true; break; } if (!seen) continue;
        const strain = r + 1 < MH && r >= -1 && open(e, r + 1, d) ? m.str[at(e, r + 1, d)] : 0;
        put3(this.blocks, n, e + .5, r + .5, d + .5, (h * 4 | 0) * PI / 2, this.K); this.blocks.setColorAt(n++, c.set(['#000', '#8a6244', '#8b8783', '#6c6968', '#80746b', '#4c484b'][v]).multiplyScalar(.82 + h * .34).lerp(C('#c4472a'), strain * .55));
        if (v === COAL || v === IRON) for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) if (open(e + x, r + y, d + z)) for (let k = 0; k < 7 && q < 2600; k++) { const o1 = (hash(i * 9 + k + x * 3 + y * 5 + z * 7) - .5) * .74, o2 = (hash(i * 5 + k * 3 + x + y + z) - .5) * .74; put3(this.ore, q, e + .5 + (x ? x * .49 : o1), r + .5 + (y ? y * .49 : x ? o1 : o2), d + .5 + (z ? z * .49 : o2), k * 1.7, .7 + hash(k + i) * .9); this.ore.setColorAt(q++, c.set(v === COAL ? '#1d1d24' : k % 3 ? '#d9763a' : '#f0a964')); }
      }
      for (const [im, k] of [[this.blocks, n], [this.ore, q], [this.props, p], [this.ladders, l]]) { im.count = k; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
      this.lamps.forEach(([x, y, z], i) => put3(this.bulbs, i, x, y, z)); this.bulbs.count = this.lamps.length; this.bulbs.instanceMatrix.needsUpdate = true;
    }
    let n = 0; for (let i = 0; i < m.str.length && n < 86; i++) if (m.str[i] > .3) for (let k = 0; k < 4; k++) { const f = (t * .8 + hash(i + k)) % 1; put3(this.dust, n++, i % MW + hash(i * 3 + k), (i / (MW * MD) | 0) + f * f, (i / MW | 0) % MD + hash(k * 7 + i), f * 6, .6 + m.str[i]); } this.dust.count = n; this.dust.instanceMatrix.needsUpdate = true;
    const E = eye.position, F = eye.getWorldDirection(P3); this.lamp.position.set(E.x, E.y + .2, E.z); this.lamp.target.position.set(E.x + F.x * 4, E.y + F.y * 4, E.z + F.z * 4); this.glow.position.set(E.x, E.y + .1, E.z); this.lamp.intensity = 40 + Math.sin(t * 9) * 1.5;
    const on = o.power > .4 ? o.power * (o.power < .9 ? .75 + .25 * Math.sin(t * 23) : 1) : 0; this.bulbM.color.setRGB(.28 + on * .72, .25 + on * .62, .22 + on * .4); this.hemi.intensity = .34 + on * .3;
    const by = this.lamps.map(p => [Math.hypot(p[0] * TS - E.x, (-p[1] * TS - E.y) * 1.6, p[2] * TS - E.z), p]).sort((a, b) => a[0] - b[0]); this.near.forEach((l, i) => { const p = by[i]?.[1]; l.intensity = p ? on * 4.5 * clamp(by[i][0] / 1.6) : 0; if (p) l.position.set(p[0] * TS, -(p[1] + .12) * TS, p[2] * TS); });
    this.day.intensity = 7 * o.daylight; this.sky.material.color.setRGB(.05 + .76 * o.daylight, .07 + .82 * o.daylight, .12 + .83 * o.daylight);
    this.water.visible = m.water > .03; this.water.position.set(MW * TS / 2, -(MH - m.water) * TS + Math.sin(t * 1.4) * .02, MD * TS / 2);
    this.mark.visible = !!target; if (target) this.mark.position.set((target.c + .5) * TS, -(target.r + .5) * TS, (target.d + .5) * TS);
    for (const q of this.chips) if (q.l > 0) { q.l -= dt; q.v.y -= 9 * dt; q.position.addScaledVector(q.v, dt); q.rotation.x += dt * 9; if (q.l <= 0) q.visible = false; }
    const w = o.swing ? Math.pow(Math.abs(Math.sin(o.swing * PI / .36 / 2 + .4)), 1.5) : 0; this.arm.scale.setScalar(.82); this.arm.position.set(.44 + Math.sin(o.walk * 1.1) * .012, -.4 + Math.abs(Math.cos(o.walk * 1.1)) * .02 + w * .1, -.72 - w * .16); this.arm.rotation.set(-.1 - w * 1.05, .12, -.22 + w * .22);
  }
}

// ---------- Power: poles, hanging wires, the generator hut and the wind turbine ----------
const POLE = 6.6, SEG = 12;
export class PowerView {
  constructor(scene) {
    this.y = NODES.map(n => height(n.x, n.z)); const wood = mat();
    // Crossarms sit square to the average direction of the wires they carry
    this.yaw = NODES.map((n, i) => { let x = 0, z = 0; for (const [a, b] of EDGES) if (a === i || b === i) { const o = NODES[a === i ? b : a]; let dx = o.x - n.x, dz = o.z - n.z; const l = Math.hypot(dx, dz); if (dx < 0) { dx = -dx; dz = -dz; } x += dx / l; z += dz / l; } return Math.atan2(-z, x); });
    const g = merge([[cyl(.11, .17, POLE + .5, 7), '#75583f', M(0, POLE / 2, 0)], [box(.14, .16, 2.1), '#82644a', M(0, POLE - .35, 0)], [cyl(.05, .07, .2, 6), '#c9d6d8', M(0, POLE - .17, -.9)], [cyl(.05, .07, .2, 6), '#c9d6d8', M(0, POLE - .17, .9)]]);
    const tf = merge([[cyl(.27, .27, .8, 9), '#8b979c', M(.36, POLE - 1.5, 0)], [box(.3, .1, .3), '#6e797e', M(.2, POLE - 1.1, 0)]]), brace = merge([[box(.3, 1.9, .3), '#59636a', M(0, .9, 0)], [box(.05, 3.2, .05), '#59636a', M(-.8, 1.4, 0, 0, 0, -.5)], [box(.05, 3.2, .05), '#59636a', M(.8, 1.4, 0, 0, 0, .5)]]);
    this.lampM = NODES.map(() => new THREE.MeshBasicMaterial({ color: '#555' }));
    this.poles = NODES.map((n, i) => { const o = new THREE.Group(), top = new THREE.Group(); top.add(new THREE.Mesh(g, wood)); top.rotation.y = this.yaw[i]; if (['house', 'gen', 'mine', 'field'].includes(n.id)) top.add(new THREE.Mesh(tf, wood)); const lamp = new THREE.Mesh(ball(.13, 1), this.lampM[i]); lamp.position.set(-.3, POLE - 1.2, 0); const b = new THREE.Mesh(brace, wood); top.add(lamp); o.add(top, b); o.b = b; o.traverse(m => { if (m.isMesh) m.castShadow = true; }); o.position.set(n.x, this.y[i], n.z); o.fall = 0; scene.add(o); return o; });
    // Two conductors per span as thin three-sided tubes, reshaped every frame
    const E = EDGES.length * 2 * 2, V3 = E * (SEG + 1) * 3, ix = []; for (let e = 0; e < E; e++) for (let k = 0; k < SEG; k++) for (let j = 0; j < 3; j++) { const a = (e * (SEG + 1) + k) * 3, b = a + j, c = a + (j + 1) % 3; ix.push(b, c, b + 3, c, c + 3, b + 3); }
    this.wg = new THREE.BufferGeometry(); this.wg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(V3 * 3), 3).setUsage(THREE.DynamicDrawUsage)); this.wg.setIndex(ix); this.wm = new THREE.MeshBasicMaterial({ color: '#22282c' }); this.wires = new THREE.Mesh(this.wg, this.wm); this.wires.frustumCulled = false; scene.add(this.wires);
    this.arc = new THREE.PointLight('#a8d4ff', 0, 22, 1.6); this.porch = new THREE.PointLight('#ffd08a', 0, 13, 1.6); this.porch.position.set(0, height(0, 0) + 2.5, 1); scene.add(this.arc, this.porch);
    this.bulb = new THREE.MeshBasicMaterial({ color: '#555' }); const bb = new THREE.Mesh(ball(.12, 1), this.bulb); bb.position.set(0, height(0, 0) + 2.7, 1); scene.add(this.bb = bb);
    // Generator hut
    const gy = height(GENSET.x, GENSET.z), h = this.gen = limb([[box(2.3, .16, 1.7), '#6d6a66', M(0, .08, 0)], [box(1.7, .95, .95), '#3f7a58', M(-.1, .7, 0)], [box(.5, .75, .8), '#2f3a40', M(.95, .6, 0)], [cyl(.07, .07, 1.3, 7), '#4b4f52', M(-.6, 1.7, -.2)], [box(.5, .3, .05), '#d9c36a', M(-.3, .85, .5)], ...[0, 1, 2, 3].map(i => [box(.42, .04, .04), '#26313a', M(.35, .5 + i * .13, .5)])]); h.position.set(GENSET.x, gy, GENSET.z); scene.add(h);
    scene.add(this.hut = Object.assign(limb([[box(.12, 2.5, .12), '#7f5735', M(-1.4, 1.25, -1)], [box(.12, 2.5, .12), '#7f5735', M(1.4, 1.25, -1)], [box(.12, 2.2, .12), '#7f5735', M(-1.4, 1.1, 1)], [box(.12, 2.2, .12), '#7f5735', M(1.4, 1.1, 1)], [box(3.3, .1, 2.6), '#8a6a4a', M(0, 2.42, 0, .15)]])).translateX(GENSET.x).translateY(gy).translateZ(GENSET.z));
    const f = NODES[11], pump = limb([[box(.9, .7, .6), '#3d6f8e', M(0, .35, 0)], [cyl(.06, .06, 1.4, 6), '#7b868c', M(.3, .7, 0)]]); pump.position.set(f.x + .2, this.y[11], f.z + 1.1); scene.add(this.pump = pump);
    // Pegs mark where a pole can go
    this.pegs = NODES.map((n, i) => { const o = limb([[box(.1, .9, .1), '#b98a55', M(0, .4, 0)], [box(.17, .14, .17), '#f0c24a', M(0, .85, 0)]]); o.position.set(n.x, this.y[i], n.z); scene.add(o); return o; });
    // Turbine
    const ty = height(MILL.x, MILL.z), T = this.mill = new THREE.Group(), leg = []; for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) leg.push([cyl(.05, .07, 11.2, 5), '#aeb8bd', M(x * .62, 5.5, z * .62, -z * .1, 0, x * .1)]); for (let i = 0; i < 6; i++) { const w = 2.2 - i * .33; for (const r of [0, PI / 2]) for (const s of [-1, 1]) leg.push([box(w, .05, .05), '#98a4aa', M(r ? s * w / 2 : 0, .9 + i * 1.75, r ? 0 : s * w / 2, 0, r)]); }
    T.add(limb([...leg, [box(1.5, .42, .42), '#dfe6e8', M(.2, 11.2, 0)], [box(.9, .75, .04), '#c4512d', M(1.3, 11.3, 0)]])); this.rotor = limb([[cyl(.2, .13, .35, 8), '#c4512d', M(0, 0, 0, 0, 0, PI / 2)], ...[0, 1, 2].map(i => [box(.05, 2.5, .3), '#f1f4f5', new THREE.Matrix4().makeRotationX(i * PI * 2 / 3).multiply(M(0, 1.35, 0, 0, .35))])]); this.rotor.position.set(-.75, 11.2, 0); T.add(this.rotor); T.position.set(MILL.x, ty, MILL.z); scene.add(T); this.spin = 0;
    this.plinth = limb([[box(2.4, .2, 2.4), '#8d8883', M(0, .1, 0)], [box(.1, .6, .1), '#c4512d', M(1.1, .4, 1.1)], [box(.1, .6, .1), '#c4512d', M(-1.1, .4, -1.1)]]); this.plinth.position.set(MILL.x, ty, MILL.z); scene.add(this.plinth);
  }
  top(i, s, o) { const f = this.poles[i].fall, h = POLE + .02 - .1, c = Math.cos(this.yaw[i]), n = Math.sin(this.yaw[i]); return o.set(NODES[i].x + Math.sin(f) * h + n * .9 * s, this.y[i] + Math.max(.12, Math.cos(f) * h), NODES[i].z + c * .9 * s); }
  update(p, sol, t, dt, wind, night, spawn, room = true) {
    this.gen.visible = this.hut.visible = !p.gen.none; this.pump.visible = !p.pole[11].no; this.bb.visible = room; this.pegs.forEach((o, i) => { o.visible = !!p.pole[i].no; });
    this.poles.forEach((o, i) => { const q = p.pole[i], to = q.hp <= 0 ? 1.5 : (1 - q.hp) * .16; o.fall = Math.abs(to - o.fall) > .001 ? o.fall + (to - o.fall) * Math.min(1, dt * (to > 1 ? 1.2 + o.fall * 4 : 4)) : to; o.children[0].rotation.set(0, this.yaw[i], 0); o.children[0].position.set(0, 0, 0); o.rotation.z = -o.fall; o.b.visible = q.mat > 0; o.visible = !q.no; const l = sol.node[i] > .4 && q.hp > .05 ? sol.node[i] : 0; this.lampM[i].color.setRGB(.3 + l * .7, .3 + l * .56, .28 + l * .3); });
    const P = this.wg.attributes.position.array, A = V(0, 0, 0), B = V(0, 0, 0), pts = []; let v = 0; const r = .024 + p.ice * .035;
    const tube = n => { for (let k = 0; k <= SEG; k++) { const q = pts[Math.min(k, n)]; for (let j = 0; j < 3; j++) { const a = j * PI * 2 / 3; P[v++] = q[0] + Math.sin(a) * r * .6; P[v++] = q[1] + Math.cos(a) * r; P[v++] = q[2] + Math.sin(a) * r; } } };
    let arc = null; EDGES.forEach(([a, b], e) => { const w = p.wire[e], hide = (p.turb <= 0 && b === 12) || w.no; for (const s of [-1, 1]) {
      this.top(a, s, A); this.top(b, s, B); const len = Math.hypot(B.x - A.x, B.z - A.z), sag = .25 + len * .045 + p.ice * .9, blow = wind * .028 + Math.sin(t * 2.3 + e) * Math.abs(wind) * .007;
      if (hide) { pts.length = 0; pts.push([0, -9, 0]); tube(0); tube(0); continue; }
      if (w.ok) { for (let h = 0; h < 2; h++) { for (let k = 0; k <= SEG; k++) { const u = (h + k / SEG) / 2, q = 4 * u * (1 - u); pts[k] = [lerp(A.x, B.x, u) + q * blow, lerp(A.y, B.y, u) - q * sag * (1 - Math.min(.3, Math.abs(blow) * .25)), lerp(A.z, B.z, u) + q * blow * .3]; } tube(SEG); } }
      else for (const [X, Y] of [[A, B], [B, A]]) { for (let k = 0; k <= SEG; k++) { const u = k / SEG, x = lerp(X.x, Y.x, u * .46) + Math.sin(u * 5 + e) * u * .5, z = lerp(X.z, Y.z, u * .46) + Math.sin(u * 7 + s) * u * .6, gy = height(x, z) + .06; pts[k] = [x, Math.max(gy, X.y - (X.y - gy) * Math.min(1, Math.pow(u * 1.9, .75))), z]; } tube(SEG); if (w.arc > 0 && s > 0) { const q = pts[SEG]; if (!arc || Math.random() < .5) arc = q; if (Math.random() < dt * 26) spawn({ x: q[0], y: q[1] + .1, z: q[2], vx: (Math.random() - .5) * 6, vy: 2 + Math.random() * 5, vz: (Math.random() - .5) * 6, c: Math.random() < .5 ? '#fff3b0' : '#9fd0ff', s: [.07, .07, .07], l: .5 }); } }
    } }); this.wg.attributes.position.needsUpdate = true; this.wm.color.set(p.ice > .15 ? '#c6d6de' : '#22282c');
    this.arc.intensity = arc && Math.random() < .7 ? 40 + Math.random() * 90 : 0; if (arc) this.arc.position.set(arc[0], arc[1] + .5, arc[2]);
    const on = room ? sol.on.house : 0; this.bulb.color.setRGB(.35 + on * .65, .33 + on * .5, .3 + on * .28); this.porch.intensity = on > .4 ? on * (5 + night * 15) * (on < .9 ? .8 + .2 * Math.sin(t * 21) : 1) : 0;
    const run = p.gen.on && p.gen.fuel > 0; this.gen.position.y = height(GENSET.x, GENSET.z) + (run ? Math.sin(t * 60) * .012 : 0); if (run && Math.random() < dt * 7) spawn({ x: GENSET.x - .6, y: this.gen.position.y + 2.4, z: GENSET.z - .2, vx: wind * .4, vy: 1.8, vz: 0, g: -.4, c: '#5b5b5e', s: [.22, .22, .22], l: 1.3 });
    this.mill.visible = p.turb > 0; this.plinth.visible = p.turb <= 0; const W = Math.abs(wind); this.spin += dt * (p.turb > .3 ? Math.min(9, W * .8) * smooth(29, 24, W) : 0); this.rotor.rotation.x = this.spin; this.rotor.scale.setScalar(p.turb > .3 ? 1 : .45);
    if (sol.on.pump > .4 && Math.random() < dt * 30) { const a = t * 1.6 + (Math.random() < .5 ? PI : 0); spawn({ x: 29.4, y: height(29, 9) + 1.1, z: 8.8, vx: Math.cos(a) * 4, vy: 3.4, vz: Math.sin(a) * 3, c: '#bfe6ff', s: [.05, .05, .05], l: .8 }); }
  }
}
