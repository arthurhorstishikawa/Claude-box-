/** The soil: its surface, the layers seen through the glass, loose debris, and standing water. */
import * as THREE from 'three';
import { World } from '../sim/world';
import { ContainerDef, perimeter, radiusAt, wallFrame } from '../sim/container';
import { fbm3, hash, noise3 } from '../sim/rng';
import { decorMesh } from '../sim/decor';
import { Assets } from './assets';
import { ENV_GLSL, FIELD_GLSL, TRIPLANAR, hook, shared } from './shaders';
import { Quality } from './quality';

const f8 = (x: number) => (x < 0 ? 0 : x > 1 ? 255 : x * 255);

/** Copies slow-changing soil fields into two small textures that every material can read. */
export class Fields {
  a: THREE.DataTexture; b: THREE.DataTexture; private da: Uint8Array; private db: Uint8Array;
  constructor(private w: World) {
    const t = w.ter; this.da = new Uint8Array(t.n * 4); this.db = new Uint8Array(t.n * 4);
    const mk = (d: Uint8Array) => { const x = new THREE.DataTexture(d as Uint8Array<ArrayBuffer>, t.nx, t.nz); x.minFilter = x.magFilter = THREE.LinearFilter; return x; }; this.a = mk(this.da); this.b = mk(this.db);
    shared.uFieldA.value = this.a; shared.uFieldB.value = this.b; shared.uFieldBox.value.set(t.ox, t.oz, -2 * t.ox, -2 * t.oz); this.update();
  }
  update() {
    const { ter: t, env: e } = this.w, A = e.A;
    for (let i = 0; i < t.n; i++) if (t.mask[i]) {
      const k = i * 4; this.da[k] = f8(e.wet(i)); this.da[k + 1] = f8(t.sand[i] / 0.35); this.da[k + 2] = f8(1 - (t.soil[i] + t.sand[i]) / 0.5); this.da[k + 3] = f8(e.moss[i] / A / 2.4);
      this.db[k] = f8((e.mic[i] / A - 0.35) * 0.9); this.db[k + 1] = f8(e.detC[i] / A / 9); this.db[k + 2] = f8(e.aer[i]); this.db[k + 3] = f8(e.surf[i] * 1.2);
    }
    // bleed outward so filtering at the glass does not fade to zero
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < t.n; i++) if (!t.mask[i]) { const x = i % t.nx, z = (i / t.nx) | 0; for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Z = z + dz; if (X < 0 || Z < 0 || X >= t.nx || Z >= t.nz) continue; const j = Z * t.nx + X; if (t.mask[j] || pass) { for (let c = 0; c < 4; c++) { if (this.da[j * 4 + c]) this.da[i * 4 + c] = this.da[j * 4 + c]; if (this.db[j * 4 + c]) this.db[i * 4 + c] = this.db[j * 4 + c]; } break; } } }
    this.a.needsUpdate = this.b.needsUpdate = true;
  }
  dispose() { this.a.dispose(); this.b.dispose(); }
}

const SOIL_PARS = /* glsl */ `${FIELD_GLSL}
uniform sampler2D tSoil,tSoilN,tSand,tSandN,tGrav,tGravN; float gWet; float gRough; vec3 gN;
// two rotated layers hide the tiling
void lay(sampler2D c,sampler2D n,vec2 p,float k,out vec3 col,out vec3 nh){ float m=smoothstep(.35,.65,vnoise(vec3(p*.33,3.))); vec2 q=mat2(.76,-.65,.65,.76)*p+4.7; vec3 a=texture2D(c,p*k).rgb,b=texture2D(c,q*k).rgb; vec3 na=texture2D(n,p*k).rgb,nb=texture2D(n,q*k).rgb; nb.xy=(nb.xy-.5)*mat2(.76,-.65,.65,.76)+.5; float t=clamp(m+(nb.z-na.z)*.6,0.,1.); t=smoothstep(.3,.7,t); col=mix(a,b,t); nh=mix(na,nb,t); }
// up close, crumbs within the crumbs
void crumb(sampler2D n,vec2 p,inout vec3 c,inout vec3 nh){ vec3 a=texture2D(n,p*.62+.3).rgb,b=texture2D(n,mat2(.6,-.8,.8,.6)*p*1.55).rgb; float h=a.z*.6+b.z*.4; c*=.42+1.15*h; nh.xy+=(a.xy-.5)*.75+(b.xy-.5)*.5; }
`;

export class GroundView {
  group = new THREE.Group(); water: THREE.Mesh; private surf: THREE.Mesh; private side: THREE.Mesh; private rings = 0; private segs = 0; private nx = 0; private nz = 0; private debris: THREE.InstancedMesh[] = []; private wp: THREE.BufferAttribute;
  private version = -1; private wetAt = -1;
  constructor(private w: World, private as: Assets, q: Quality, waterMat: THREE.Material) {
    const T = as.tex, u = { ...shared, tSoil: { value: T.soil.c }, tSoilN: { value: T.soil.n }, tSand: { value: T.sand.c }, tSandN: { value: T.sand.n }, tGrav: { value: T.gravel.c }, tGravN: { value: T.gravel.n } };
    const top = hook(new THREE.MeshStandardMaterial({ roughness: 0.95 }), { key: 'soil-top', uniforms: u, fragPars: SOIL_PARS, color: /* glsl */ `
      vec2 P=vWorld.xz; vec4 A=smoothField(uFieldA,fieldUv(P)),B=smoothField(uFieldB,fieldUv(P)); vec3 c0,n0,c1,n1,c2,n2; lay(tSoil,tSoilN,P,.135,c0,n0); crumb(tSoilN,P,c0,n0); lay(tSand,tSandN,P,.11,c1,n1); lay(tGrav,tGravN,P,.13,c2,n2);
      float s=smoothstep(.25,.75,A.g+(n1.z-n0.z)*.45+(vnoise(vec3(P*2.3,1.))-.5)*.4), g=smoothstep(.3,.7,A.b+(n2.z-.5)*.5);
      vec3 col=mix(mix(c0,c1,s),c2,g), nh=mix(mix(n0,n1,s),n2,g);
      col*=.8+.5*vnoise(vec3(P*.9,7.)); col=mix(col,col*vec3(1.12,.94,.78)+vec3(.012,.007,.002),clamp(B.g,0.,1.)*(1.-s)*.8);
      float mossy=smoothstep(.04,.4,A.a+(vnoise(vec3(P*3.7,2.))-.5)*.3); col=mix(col,vec3(.028,.05,.012)*(.6+nh.z),mossy*.85);
      // threads of mould
      float hy=pow(1.-abs(vnoise(vec3(P*9.,B.r*2.))*2.-1.),7.)+pow(1.-abs(vnoise(vec3(P*21.,5.))*2.-1.),6.)*.6; col=mix(col,vec3(.62,.6,.54),clamp(B.r*hy*smoothstep(.25,.75,vnoise(vec3(P*1.3,9.)))*1.1,0.,.75));
      gWet=smoothstep(.25,.95,A.r-(nh.z-.5)*.35); gWet=max(gWet,smoothstep(.02,.1,B.a)); col*=mix(1.,.42,gWet); gRough=mix(.96,mix(.42,.3,s),gWet*gWet); gRough=mix(gRough,.9,mossy); gN=nh; diffuseColor.rgb=col;`,
      rough: 'roughnessFactor=gRough;', normal: /* glsl */ `{ vec2 k=(gN.xy*2.-1.)*1.05; vec3 wn=normalize(vWNormal+vec3(k.x,0.,-k.y)); normal=normalize((viewMatrix*vec4(wn,0.)).xyz); }` });
    const side = hook(new THREE.MeshStandardMaterial({ roughness: 0.9 }), { key: 'soil-side', uniforms: u, vertPars: 'attribute vec4 aLay; attribute vec2 aUv; varying vec4 vLay; varying vec2 vSu;', vert: 'vLay=aLay; vSu=aUv;', fragPars: SOIL_PARS + 'varying vec4 vLay; varying vec2 vSu;', color: /* glsl */ `
      vec2 P=vSu; float y=P.y+(vnoise(vec3(P*2.2,1.))-.5)*.34+(vnoise(vec3(P*7.,2.))-.5)*.12; vec4 B=texture2D(uFieldB,fieldUv(vWorld.xz)), A=texture2D(uFieldA,fieldUv(vWorld.xz)); vec3 c0,n0,c1,n1,c2,n2; lay(tSoil,tSoilN,P,.15,c0,n0); crumb(tSoilN,P,c0,n0); lay(tSand,tSandN,P,.11,c1,n1); lay(tGrav,tGravN,P,.17,c2,n2);
      float g=smoothstep(.12,-.12,y-vLay.x-(n2.z-.5)*.3), s=smoothstep(-.1,.1,y-vLay.y), ch=smoothstep(.2,.05,abs(y-vLay.x-.22)); vec3 col=mix(mix(c0,c1,s),c2,g), nh=mix(mix(n0,n1,s),n2,g); col*=mix(1.,.3,ch*(1.-g));
      float depth=vLay.z-y; col*=mix(vec3(1.25,1.1,.95),vec3(.85,.87,.9),smoothstep(0.,2.4,depth));
      float tun=smoothstep(.055,.0,abs(vnoise(vec3(P*vec2(.75,1.1),4.))-.5)-.012)*smoothstep(.15,.6,B.b)*(1.-g); col*=1.-tun*.75; // worm galleries
      float wet=clamp(mix(vLay.w,A.r,smoothstep(1.6,.2,depth))+g*.0,0.,1.); gWet=smoothstep(.2,.95,wet+(.5-nh.z)*.3); col*=mix(1.,.5,gWet); gRough=mix(.95,.4,gWet); gN=nh; gN.xy=mix(gN.xy,vec2(.5),tun); diffuseColor.rgb=col;`,
      rough: 'roughnessFactor=gRough;', normal: /* glsl */ `{ vec2 k=(gN.xy*2.-1.)*1.1; vec3 t=normalize(cross(vec3(0.,1.,0.),vWNormal)); vec3 wn=normalize(vWNormal+t*k.x+vec3(0.,k.y,0.)); normal=normalize((viewMatrix*vec4(wn,0.)).xyz); }` });
    this.surf = new THREE.Mesh(this.topGeometry(w.con, q), top); this.side = new THREE.Mesh(this.sideGeometry(w.con), side); this.surf.receiveShadow = true; this.surf.castShadow = true; this.side.receiveShadow = true;
    const wg = this.surf.geometry.clone(); this.wp = wg.getAttribute('position') as THREE.BufferAttribute; wg.setAttribute('aDepth', new THREE.BufferAttribute(new Float32Array(this.wp.count), 1)); this.water = new THREE.Mesh(wg, waterMat); this.water.renderOrder = 2;
    this.group.add(this.surf, this.side); this.makeDebris(q); this.update(true);
  }
  private topGeometry(c: ContainerDef, q: Quality) {
    const pos: number[] = [], idx: number[] = [], k = Math.sqrt(q.lod);
    if (c.shape === 'round') { // concentric rings, so the edge meets the glass exactly
      const R = (this.rings = Math.round(66 * k)), S = (this.segs = Math.round(200 * k)); for (let i = 0; i <= R; i++) for (let j = 0; j <= S; j++) { const a = (j / S) * Math.PI * 2, r = i / R; pos.push(Math.cos(a) * r, 0, Math.sin(a) * r); }
      for (let i = 0; i < R; i++) for (let j = 0; j < S; j++) { const a = i * (S + 1) + j, b = a + S + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    } else { const X = (this.nx = Math.round((c.birds ? 300 : 230) * k)), Z = (this.nz = Math.round((c.birds ? 170 : 136) * k)); for (let j = 0; j <= Z; j++) for (let i = 0; i <= X; i++) pos.push((i / X - 0.5) * c.w, 0, (j / Z - 0.5) * c.d); for (let j = 0; j < Z; j++) for (let i = 0; i < X; i++) { const a = j * (X + 1) + i, b = a + X + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3)); g.setIndex(idx); g.userData.unit = Float32Array.from(pos); return g;
  }
  private sideGeometry(c: ContainerDef) {
    const S = 220, V = 22, n = (S + 1) * (V + 1), g = new THREE.BufferGeometry(), idx: number[] = []; for (let i = 0; i < S; i++) for (let j = 0; j < V; j++) { const a = i * (V + 1) + j, b = a + V + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    if (c.shape === 'round') { const m = n; for (let i = 0; i < S; i++) idx.push(m, i * (V + 1), (i + 1) * (V + 1)); }
    for (const [k, s] of [['position', 3], ['normal', 3], ['aLay', 4], ['aUv', 2]] as const) g.setAttribute(k, new THREE.Float32BufferAttribute(new Float32Array((n + 1) * s), s)); g.setIndex(idx); g.userData = { S, V }; return g;
  }
  /** In a big container crumbs and hummocks are bigger too, so that it does not look like a lawn seen from the air. */
  private get coarseness() { return this.w.con.birds ? 2 : 1; }
  /** Drawn ground height: the simulated surface plus fine relief it does not need to know about. */
  height(x: number, z: number) { const t = this.w.ter, m = this.w.env.moss[t.at(x, z)] ?? 0; return t.sample(t.h, x, z) + fbm3(x * 1.7 / this.coarseness, 0, z * 1.7 / this.coarseness, 3, 5) * 0.12 * this.coarseness + Math.min(0.16, m * 0.2); }
  update(force = false) {
    const { w } = this, t = w.ter, c = w.con;
    if (force || this.version !== t.version) {
      this.version = t.version; const g = this.surf.geometry, P = g.getAttribute('position') as THREE.BufferAttribute, U = g.userData.unit as Float32Array;
      for (let i = 0; i < P.count; i++) {
        let x = U[i * 3], z = U[i * 3 + 2], y: number; if (c.shape === 'round') { let r = radiusAt(c, c.soil); for (let k = 0; k < 3; k++) { y = this.height(x * r, z * r); r = radiusAt(c, y) - 0.015; } x *= r; z *= r; } y = this.height(x, z); P.setXYZ(i, x, y, z);
      }
      P.needsUpdate = true; g.computeVertexNormals(); if (c.shape === 'round') this.weld(g); g.computeBoundingSphere(); this.sides(); this.placeDebris();
    }
    if (force || w.env.clock - this.wetAt > 0.004 || w.env.clock < this.wetAt) { this.wetAt = w.env.clock; this.pond(); }
  }
  private weld(g: THREE.BufferGeometry) { const N = g.getAttribute('normal') as THREE.BufferAttribute, S = this.segs; for (let i = 0; i <= this.rings; i++) { const a = i * (S + 1), b = a + S, x = N.getX(a) + N.getX(b), y = N.getY(a) + N.getY(b), z = N.getZ(a) + N.getZ(b), l = 1 / Math.hypot(x, y, z); N.setXYZ(a, x * l, y * l, z * l); N.setXYZ(b, x * l, y * l, z * l); } for (let j = 0; j <= S; j++) N.setXYZ(j, 0, 1, 0); N.needsUpdate = true; }
  private sides() {
    const { w } = this, t = w.ter, c = w.con, g = this.side.geometry, { S, V } = g.userData, P = g.getAttribute('position') as THREE.BufferAttribute, N = g.getAttribute('normal') as THREE.BufferAttribute, L = g.getAttribute('aLay') as THREE.BufferAttribute, U = g.getAttribute('aUv') as THREE.BufferAttribute, per = perimeter(c), f = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, tx: 0, tz: 0 };
    for (let i = 0; i <= S; i++) {
      const u = (i / S) % 1; wallFrame(c, u, c.soil, f); const ix = f.x + f.nx * 0.02, iz = f.z + f.nz * 0.02, H = this.height(ix, iz), cell = t.cell(f.x * 0.95, f.z * 0.95), wetDeep = w.env.deepCap(cell) > 0 ? w.env.deep[cell] / w.env.deepCap(cell) : 0;
      for (let j = 0; j <= V; j++) { const y = (j / V) * H, k = i * (V + 1) + j; wallFrame(c, u, y, f); P.setXYZ(k, f.x + f.nx * 0.015, y, f.z + f.nz * 0.015); N.setXYZ(k, -f.nx, -f.ny, -f.nz); L.setXYZW(k, t.gravel[cell], t.gravel[cell] + t.soil[cell], H, wetDeep); U.setXY(k, (i / S) * per, y); }
    }
    const m = (S + 1) * (V + 1); P.setXYZ(m, 0, 0, 0); N.setXYZ(m, 0, -1, 0); for (const a of [P, N, L, U]) a.needsUpdate = true; g.computeBoundingSphere();
  }
  private pond() {
    const { w } = this, t = w.ter, s = w.env.surf, src = this.surf.geometry.getAttribute('position') as THREE.BufferAttribute, D = this.water.geometry.getAttribute('aDepth') as THREE.BufferAttribute; let any = false;
    // water level is spread from wet cells into the dry ones beside them, so the sheet meets the shore in a curve
    const lv = new Float64Array(t.n), wt = new Float64Array(t.n); for (const i of t.cells) if (s[i] > 0.012) for (const j of [i, i + 1, i - 1, i + t.nx, i - t.nx, i + t.nx + 1, i + t.nx - 1, i - t.nx + 1, i - t.nx - 1]) if (j >= 0 && j < t.n) { const k = s[i] * (i === j ? 4 : 1); lv[j] += (t.h[i] + s[i]) * k; wt[j] += k; any = true; }
    this.water.visible = any; if (!any) return; for (let i = 0; i < t.n; i++) lv[i] = wt[i] ? lv[i] / wt[i] : t.h[i] - 0.4;
    for (let i = 0; i < src.count; i++) { const x = src.getX(i), z = src.getZ(i), l = t.sample(lv, x, z); this.wp.setXYZ(i, x, l, z); D.setX(i, l - src.getY(i)); } this.wp.needsUpdate = D.needsUpdate = true; this.water.geometry.computeVertexNormals(); this.water.geometry.computeBoundingSphere();
  }
  private makeDebris(q: Quality) {
    const T = this.as.tex, geo = (kind: 'rock' | 'chip' | 'twig', seed: number) => { const m = kind === 'twig' ? decorMesh({ id: 0, kind: 'branch', x: 0, y: 0, z: 0, rot: 0, tilt: -0.1, size: 1, seed }, 0.8) : decorMesh({ id: 0, kind: 'rock', x: 0, y: 0, z: 0, rot: 0, tilt: 0, size: 1, seed }, kind === 'rock' ? 0.24 : 0.16), g = new THREE.BufferGeometry(); if (kind === 'chip') for (let i = 1; i < m.pos.length; i += 3) m.pos[i] *= 0.35; if (kind === 'twig') for (let i = 0; i < m.pos.length; i += 3) { m.pos[i + 1] *= 0.55; m.pos[i + 2] *= 0.55; } g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3)); g.setIndex(m.idx); g.computeVertexNormals(); return g; };
    const mat = (p: { c: THREE.Texture; n: THREE.Texture }, scale: number, key: string) => hook(new THREE.MeshStandardMaterial({ roughness: 0.9 }), { key: 'debris' + key, uniforms: { ...shared, tA: { value: p.c }, tN: { value: p.n } }, vertPars: 'varying vec3 vLoc; varying vec3 vLn;', vert: 'vLoc=transformed+vec3(float(gl_InstanceID)*.37); vLn=objectNormal;', fragPars: `${FIELD_GLSL}${TRIPLANAR} uniform sampler2D tA,tN; varying vec3 vLoc; varying vec3 vLn; float gWet;`, color: `vec3 tw=triW(normalize(vLn)); vec3 dc=tri(tA,vLoc*${scale.toFixed(3)},tw).rgb; diffuseColor.rgb*=dc; gWet=smoothstep(.3,.95,texture2D(uFieldA,fieldUv(vWorld.xz)).r); diffuseColor.rgb*=mix(1.,.5,gWet);`, rough: 'roughnessFactor=mix(.92,.4,gWet);', normal: `{ vec3 wn=triN(tN,vLoc*${scale.toFixed(3)},normalize(vWNormal),tw,.8); normal=normalize((viewMatrix*vec4(wn,0.)).xyz); }` });
    const area = Math.min(1500, this.w.ter.cells.length * this.w.env.A); const add = (g: THREE.BufferGeometry, m: THREE.Material, n: number) => { const im = new THREE.InstancedMesh(g, m, Math.round(n * q.debris * area)); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; this.debris.push(im); this.group.add(im); this.fine.push(g);
      // seen from across the room a crumb covers a pixel or two, so a faceted pebble of the same shape will do
      const rough = new THREE.IcosahedronGeometry(1, 0), box = new THREE.Box3().setFromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute), s = box.getSize(new THREE.Vector3()).multiplyScalar(0.52), m0 = box.getCenter(new THREE.Vector3()); rough.scale(s.x, s.y, s.z); rough.translate(m0.x, m0.y, m0.z); rough.computeVertexNormals(); this.coarse.push(rough); };
    add(geo('rock', 3), mat(T.soil, 0.45, 's'), 3.2); add(geo('rock', 8), mat(T.soil, 0.45, 's'), 2.4); add(geo('rock', 5), mat(T.gravel, 0.3, 'g'), 0.55); add(geo('chip', 6), mat(T.bark, 0.3, 'b'), 0.9); add(geo('twig', 9), mat(T.bark, 0.5, 'w'), 0.5);
  }
  private placeDebris() {
    const t = this.w.ter, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), V = new THREE.Vector3(), col = new THREE.Color(), smooth = (a: number, b: number, x: number) => Math.max(0, Math.min(1, (x - a) / (b - a)));
    this.debris.forEach((m, k) => {
      for (let i = 0; i < m.count; i++) {
        const h = (q: number) => hash(i * 13 + k * 7001, q), c = t.cells[Math.floor(h(0) * t.cells.length)], x = t.cx(c) + (h(1) - 0.5) * t.s, z = t.cz(c) + (h(2) - 0.5) * t.s, sandy = t.sand[c] > 0.12;
        const cl = smooth(-0.35, 0.45, noise3(x * 0.6, k, z * 0.6, 3)); let s = [0.05 + 0.13 * h(3) ** 3, 0.04 + 0.1 * h(3) ** 3, 0.06 + 0.16 * h(3) ** 3, 0.07 + 0.13 * h(3) ** 2, 0.4 + 1.0 * h(3) ** 2][k] * (0.5 + 0.7 * cl) * (this.coarseness > 1 ? 1.9 : 1); if ((sandy && k < 2) || t.clay[c]) s *= 0.25;
        if (k === 4) E.set((h(4) - 0.5) * 0.3, h(5) * 6.28, (h(6) - 0.5) * 0.3); else if (k === 3) E.set((h(4) - 0.5) * 0.9, h(5) * 6.28, (h(6) - 0.5) * 0.9); else E.set(h(4) * 6.28, h(5) * 6.28, h(6) * 6.28);
        const wall = this.w.con.shape === 'round' ? Math.hypot(x, z) > radiusAt(this.w.con, t.h[c]) - s * 0.7 : Math.abs(x) > this.w.con.w / 2 - s * 0.7 || Math.abs(z) > this.w.con.d / 2 - s * 0.7; if (wall) s = 0.0001;
        V.set(x, this.height(x, z) + s * (k === 4 ? 0.05 : k === 3 ? 0.12 : 0.22), z); M.compose(V, Q.setFromEuler(E), S.setScalar(s)); m.setMatrixAt(i, M); col.setScalar(0.75 + 0.6 * h(7)); m.setColorAt(i, col);
      } m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
    });
  }
  private fine: THREE.BufferGeometry[] = []; private coarse: THREE.BufferGeometry[] = []; private near = true;
  detail(dist: number) { const near = dist < (this.near ? 25 : 23) * this.coarseness; if (near === this.near) return; this.near = near; this.debris.forEach((m, i) => { m.geometry = (near ? this.fine : this.coarse)[i]; m.castShadow = near || i > 1; }); }
  dispose() { for (const g of [...this.fine, ...this.coarse]) g.dispose(); this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } }); this.water.geometry.dispose(); }
}

/** Rocks and wood, with moss creeping up from below and damp near the soil. */
export class DecorView {
  group = new THREE.Group(); private version = -1;
  constructor(private w: World, private as: Assets, private q: Quality) {}
  update() {
    if (this.version === this.w.ter.decorVersion) return; this.version = this.w.ter.decorVersion; this.clear();
    for (const d of this.w.decor) {
      const m = decorMesh(d, (d.kind === 'rock' || d.kind === 'slate' ? 1.9 : 1.2) * Math.sqrt(this.q.lod)), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3)); g.setIndex(m.idx); g.computeVertexNormals(); const wood = d.kind === 'branch' || d.kind === 'bark' || d.kind === 'tree', board = d.kind === 'nestbox';
      if (wood || board) { g.setAttribute('uv', new THREE.Float32BufferAttribute(m.uv, 2)); }
      const mesh = new THREE.Mesh(g, board ? this.board() : d.kind === 'dish' ? this.glaze() : this.material(wood, d.kind === 'slate')); mesh.castShadow = mesh.receiveShadow = true; mesh.userData.decor = d.id; this.group.add(mesh);
    }
  }
  /** The nearest standing thing of these kinds under a ray. */
  pick(r: THREE.Raycaster, kinds: string[]) { const hit = r.intersectObjects(this.group.children.filter((m) => kinds.includes(this.w.decor.find((d) => d.id === m.userData.decor)?.kind ?? '')), false)[0]; return hit ? { id: hit.object.userData.decor as number, dist: hit.distance } : null; }
  private mats = new Map<string, THREE.Material>();
  /** Weathered boards for the nest box. */
  private board() { let m = this.mats.get('b'); if (m) return m; const T = this.as.tex.wood; m = hook(new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide }), { key: 'board', uniforms: { ...shared, tA: { value: T.c }, tN: { value: T.n } }, vertPars: 'varying vec2 vU;', vert: 'vU=uv;', fragPars: 'uniform sampler2D tA,tN; varying vec2 vU;', color: 'vec3 bc=texture2D(tA,vU.yx*vec2(.12,1.)).rgb; float bl=dot(bc,vec3(.4,.45,.15)); bc=mix(bc*vec3(1.05,.86,.66),vec3(bl)*vec3(1.05,1.,.92),.45+.3*fbm(vWorld*.35)); diffuseColor.rgb=bc*(.72+.4*vnoise(vWorld*vec3(.9,.9,.9)));', rough: 'roughnessFactor=.78;' }); this.mats.set('b', m); return m; }
  private glaze() { let m = this.mats.get('g'); if (m) return m; m = hook(new THREE.MeshStandardMaterial({ roughness: 0.3, side: THREE.DoubleSide }), { key: 'glaze', uniforms: shared, color: 'float gl=vnoise(vWorld*3.)*.5+vnoise(vWorld*11.)*.3; diffuseColor.rgb=mix(vec3(.30,.36,.34),vec3(.44,.47,.42),gl); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.33,.20,.11),smoothstep(.62,.8,vnoise(vWorld*vec3(8.,8.,8.)))*.5);', rough: 'roughnessFactor=.22+.2*vnoise(vWorld*5.);' }); this.mats.set('g', m); return m; }
  private material(wood: boolean, slate: boolean) {
    const key = wood ? 'w' : slate ? 's' : 'r'; let m = this.mats.get(key); if (m) return m; const T = this.as.tex[wood ? 'bark' : 'rock'];
    m = hook(new THREE.MeshStandardMaterial({ roughness: 0.85, side: wood ? THREE.DoubleSide : THREE.FrontSide }), { key: 'decor' + key, uniforms: { ...shared, tA: { value: T.c }, tN: { value: T.n } }, vertPars: wood ? 'varying vec2 vU;' : '', vert: wood ? 'vU=uv;' : '', fragPars: `${FIELD_GLSL}${TRIPLANAR} uniform sampler2D tA,tN; float gWet,gMoss; vec3 gTw;${wood ? 'varying vec2 vU;' : ''}`,
      color: /* glsl */ `vec3 nw=normalize(vWNormal); vec4 A=texture2D(uFieldA,fieldUv(vWorld.xz)); ${wood ? 'vec3 dc=texture2D(tA,vec2(vU.x,vU.y*.16)).rgb*1.25;' : `gTw=triW(nw); vec3 dc=mix(tri(tA,vWorld*.21,gTw).rgb,tri(tA,vWorld.zxy*.083+.3,gTw).rgb,.4)*${slate ? 'vec3(.62,.68,.74)' : '1.06'};`}
        float n=fbm(vWorld*1.7), h=nw.y*.75+n*1.15-.62; gMoss=smoothstep(.16,.42,h+A.a*.55-.32+(vnoise(vWorld*9.)-.5)*.25-.6*smoothstep(12.,34.,vWorld.y))*smoothstep(.02,.35,A.a+n*.25); dc=mix(dc,mix(vec3(.05,.085,.018),vec3(.13,.19,.035),vnoise(vWorld*26.)),gMoss);
        ${wood ? 'float li=smoothstep(.6,.72,fbm(vWorld*.55+9.)+.1*vnoise(vWorld*7.))*(1.-gMoss)*smoothstep(8.,24.,vWorld.y); dc=mix(dc,mix(vec3(.30,.35,.24),vec3(.46,.46,.36),vnoise(vWorld*4.))*(.75+.5*vnoise(vWorld*13.)),li*.8);' : ''}
        gWet=smoothstep(.35,.95,A.r)*smoothstep(.75,.1,n+.12); dc*=mix(1.,.58,gWet*(1.-gMoss)); diffuseColor.rgb=dc;`,
      rough: 'roughnessFactor=mix(mix(.88,.36,gWet),.95,gMoss);', normal: wood ? /* glsl */ `{ vec2 k=(texture2D(tN,vec2(vU.x,vU.y*.16)).xy*2.-1.)*1.5; vec3 dp1=dFdx(vWorld),dp2=dFdy(vWorld); vec2 du1=dFdx(vU),du2=dFdy(vU); vec3 nn=nw*(gl_FrontFacing?1.:-1.), a=cross(dp2,nn),b=cross(nn,dp1), tt=a*du1.x+b*du2.x, bb=a*du1.y+b*du2.y; float inv=inversesqrt(max(dot(tt,tt),dot(bb,bb))+1e-9); vec3 wn=normalize(nn+(tt*k.x+bb*k.y)*inv); wn=normalize(wn+gMoss*.7*(vec3(vnoise(vWorld*22.),vnoise(vWorld*22.+9.),vnoise(vWorld*22.+20.))-.5)); normal=normalize((viewMatrix*vec4(wn,0.)).xyz); }`
        : /* glsl */ `{ vec3 wn=triN(tN,vWorld*.21,nw,gTw,1.25); wn=normalize(wn+gMoss*.8*(vec3(vnoise(vWorld*22.),vnoise(vWorld*22.+9.),vnoise(vWorld*22.+20.))-.5)); normal=normalize((viewMatrix*vec4(wn,0.)).xyz); }` }); this.mats.set(key, m); return m;
  }
  private clear() { for (const c of [...this.group.children]) { (c as THREE.Mesh).geometry.dispose(); this.group.remove(c); } }
  dispose() { this.clear(); this.mats.forEach((m) => m.dispose()); }
}
export { ENV_GLSL };
