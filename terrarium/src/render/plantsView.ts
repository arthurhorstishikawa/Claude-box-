/** Leaves, stems and moss. Every leaf drawn here is a leaf in the simulation, including bites taken out of it. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { World } from '../sim/world';
import { PLANTS, PlantId, leafPose, stemNode, stemsOf } from '../sim/plants';
import { clamp, hash, noise3, smooth } from '../sim/rng';
import { Assets, TexName } from './assets';
import { GroundView } from './ground';
import { Quality } from './quality';
import { depthFor, hook, shared, SurfaceHooks } from './shaders';

const lin = (hex: number) => new THREE.Color(hex);
type Outline = (u: number) => number; // half width at u, 0..1

/** A leaf blade lying in xz, base at the origin, tip at x = 1, width 1 at its broadest. */
function blade(nu: number, nv: number, w: Outline, shape: (u: number, v: number) => number, wave = 0, bias = 1): THREE.BufferGeometry {
  const p: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const u = 1 - Math.pow(1 - i / nu, bias), v = (j / nv) * 2 - 1, h = w(u); p.push(u, shape(u, v * h * 2) + wave * Math.sin(u * 17 + v * 2) * Math.abs(v) ** 2 * h, v * h); uv.push(u, 0.5 + v * 0.5 * Math.min(1, h * 2 + 0.05)); }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j, b = a + nv + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aLf', new THREE.Float32BufferAttribute(new Float32Array((p.length / 3) * 2), 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const oval = (peak: number, tip = 1): Outline => (u) => 0.5 * Math.pow(Math.sin(Math.PI * Math.pow(clamp(u, 0, 1), Math.log(0.5) / Math.log(peak))), tip) + 0.004;

const GEO: Record<string, (k: number) => THREE.BufferGeometry> = {
  fittonia: (k) => blade(Math.round(12 * k), 8, oval(0.44, 0.75), (u, v) => -0.10 * v * v + 0.04 * Math.abs(v) - 0.03 * Math.sin(u * 3.1), 0.03),
  peperomia: (k) => blade(Math.round(11 * k), 8, oval(0.55, 0.6), (_, v) => 0.10 * v * v, 0),
  beech: (k) => blade(Math.round(26 * k), 12, oval(0.46, 0.85), (u, v) => 0.12 * Math.abs(v) + 0.018 * Math.sin(u * 40) * Math.abs(v) - 0.10 * u * u, 0.05),
  grass: (k) => blade(Math.round(14 * k), 2, (u) => 0.5 * Math.pow(1 - u, 0.55) * Math.min(1, 0.45 + u * 3), (_, v) => 0.05 * Math.abs(v), 0),
  oxalis(k) { // three heart-shaped leaflets that hinge where they meet
    const parts: THREE.BufferGeometry[] = []; for (const a of [0, 2.094, -2.094]) {
      const g = blade(Math.round(11 * k), 8, (u) => 0.56 * Math.pow(u, 0.75) * Math.sqrt(Math.max(0, 1 - Math.pow(u, 5.5))) + 0.004, (u, v) => 0.13 * Math.abs(v) - 0.12 * u * u - 0.10 * v * v, 0.03, 1.9); const P = g.getAttribute('position'), F = g.getAttribute('aLf'); const c = Math.cos(a), s = Math.sin(a);
      for (let i = 0; i < P.count; i++) { let x = P.getX(i) ; const z = P.getZ(i); if (x > 0.7) x += (Math.min(Math.abs(z), 0.24) - 0.17) * 0.7 * smooth(0.7, 1, x); P.setXYZ(i, x * c - z * s, P.getY(i), x * s + z * c); F.setXY(i, c, s); } g.computeVertexNormals(); parts.push(g);
    } return mergeGeometries(parts);
  },
  fern(k) { // rachis with opposite toothed pinnae, shortest at base and tip
    const parts: THREE.BufferGeometry[] = [], N = 23; for (let i = 0; i < N; i++) for (const side of [1, -1]) {
      const u = 0.07 + 0.9 * (i / N) + side * 0.012, len = 0.5 * Math.pow(Math.sin(Math.PI * clamp(0.1 + u * 0.88)), 0.7) * (0.9 + 0.2 * hash(i, side + 3)), wd = 0.0205; const g = blade(Math.max(3, Math.round(5 * k)), 2, (t) => 0.5 * Math.pow(Math.max(0, 1 - Math.pow(t * 1.0, 3.5)), 0.6) * (0.75 + 0.3 * Math.sin(t * 24) ** 2) + 0.02, (t, v) => 0.05 * v * v - 0.12 * t * t);
      const P = g.getAttribute('position'), q = 0.24; for (let j = 0; j < P.count; j++) { const x = P.getX(j) * len, z = P.getZ(j) * wd * 2; P.setXYZ(j, u + z + x * q * 0.25, P.getY(j) * 0.045 + x * 0.02, side * x); } if (side < 0) { const ix = g.getIndex()!; for (let j = 0; j < ix.count; j += 3) { const a = ix.getX(j + 1); ix.setX(j + 1, ix.getX(j + 2)); ix.setX(j + 2, a); } } g.computeVertexNormals(); parts.push(g);
    } const r = blade(22, 2, (u) => 0.018 * (1 - 0.7 * u), () => -0.004); const uv = r.getAttribute('uv'), F = r.getAttribute('aLf'); for (let i = 0; i < uv.count; i++) { uv.setXY(i, 0.02, 0.5); F.setXY(i, 9, 9); } parts.push(r); return mergeGeometries(parts);
  },
  creeper(k) { // a sprig of small round leaves on a thread-like stem
    const parts: THREE.BufferGeometry[] = []; for (let i = 0; i < 6; i++) { const a = i * 2.4, h = 0.12 + 0.13 * i, s = 0.42 - i * 0.03; const g = blade(Math.max(4, Math.round(6 * k)), 4, oval(0.5, 0.5), (_, v) => 0.08 * v * v); g.scale(s, s, s); g.rotateZ(0.25 + 0.1 * (i % 3)); g.translate(0.05, 0, 0); g.rotateY(a); g.rotateZ(-1.2); g.translate(h, 0, 0); parts.push(g); } return mergeGeometries(parts);
  },
};
interface Look { tex: TexName; rough: number; sss: number; tint: [number, number, number]; gloss?: number }
const LOOK: Record<string, Look> = {
  fittonia: { tex: 'fittonia', rough: 0.5, sss: 0.55, tint: [0.74, 0.92, 0.42] }, peperomia: { tex: 'peperomia', rough: 0.24, sss: 0.22, tint: [1.15, 1.2, 1.05] }, beech: { tex: 'dead', rough: 0.72, sss: 0.5, tint: [1, 1, 1] }, grass: { tex: 'blade', rough: 0.46, sss: 0.7, tint: [0.9, 0.93, 0.55] },
  oxalis: { tex: 'soft', rough: 0.55, sss: 0.8, tint: [0.7, 0.68, 0.34] }, fern: { tex: 'fern', rough: 0.52, sss: 0.75, tint: [0.78, 0.74, 0.5] }, creeper: { tex: 'soft', rough: 0.45, sss: 0.75, tint: [0.66, 0.8, 0.34] },
};
const LEAF_V = /* glsl */ `attribute vec4 iA; attribute vec4 iB; attribute vec2 aLf; varying vec4 vA; varying vec4 vB; varying vec2 vL; varying vec3 vP;
void leafBend(inout vec3 p,inout vec3 n){ // iA: curl, withering, eaten, seed   iB: fold, uncoil, tint, age
  if(aLf.x!=0.&&aLf.x<2.){ float ca=cos(iB.x*1.45),sa=sin(iB.x*1.45); vec3 d=vec3(aLf.x,0.,aLf.y),s=vec3(-aLf.y,0.,aLf.x); float r=dot(p,d),l=dot(p,s); vec3 dd=d*ca-vec3(0.,sa,0.),up=vec3(0.,ca,0.)+d*sa; float nr=dot(n,d),nl=dot(n,s),ny=n.y; p=dd*r+s*l*(1.-.35*iB.x)+up*(p.y-abs(l)*iB.x*.35); n=normalize(dd*nr+s*nl+up*ny); }
  float x=max(p.x,0.),y=p.y; vec2 q=vec2(min(p.x,0.),0.); float th=0.; for(int i=0;i<7;i++){ float t=(float(i)+.5)/7.*x; th=iA.x*t-iB.y*11.*t*t+iA.y*1.2*sin(t*5.+iA.w*40.)*.4; q+=vec2(cos(th),-sin(th))*x/7.; } vec2 u=vec2(sin(th),cos(th)); float nx=n.x,ny=n.y; n.x=nx*u.y+ny*u.x; n.y=-nx*u.x+ny*u.y; p.x=q.x+u.x*y; p.y=q.y+u.y*y;
  p.y+=iA.y*.22*(p.z*p.z*3.+.25*sin(p.z*9.+iA.w*60.)*x); p.z*=1.-iB.y*.75; }`;
const CUT = /* glsl */ `if(vA.z>.004){ vec2 q=vUvL; float e=min(min(q.y,1.-q.y)*2.2,(1.-q.x)*1.1); float hz=vnoise(vec3(q*vec2(7.,5.)+vA.w*50.,1.))*.62+vnoise(vec3(q*vec2(17.,12.)+vA.w*90.,2.))*.16+e*.42; bite=hz-vA.z*1.12; if(bite<0.) discard; }`;

const MAXI = 1400;
/** One instanced draw for each kind of leaf. */
class Batch {
  mesh: THREE.InstancedMesh; a: THREE.InstancedBufferAttribute; b: THREE.InstancedBufferAttribute; n = 0; private shapes: THREE.BufferGeometry[];
  /** A lighter cut of the same leaf, for when the whole aviary is in view. */
  far(on: boolean) { const g = this.shapes[on ? 1 : 0]; if (this.mesh.geometry !== g) this.mesh.geometry = g; }
  constructor(kind: string, as: Assets, q: Quality) {
    const g = GEO[kind](Math.min(1.4, 0.6 + q.lod * 0.45)), L = LOOK[kind], T = as.tex[L.tex]; this.a = new THREE.InstancedBufferAttribute(new Float32Array(MAXI * 4), 4); this.b = new THREE.InstancedBufferAttribute(new Float32Array(MAXI * 4), 4); this.a.setUsage(THREE.DynamicDrawUsage); this.b.setUsage(THREE.DynamicDrawUsage); this.shapes = [g, GEO[kind](0.4)]; for (const s of this.shapes) { s.setAttribute('iA', this.a); s.setAttribute('iB', this.b); }
    const h: SurfaceHooks = { key: 'leaf' + kind, uniforms: { ...shared, tA: { value: T.c }, tN: { value: T.n }, uTint: { value: new THREE.Vector3(...L.tint) } }, vertPars: LEAF_V + 'varying vec2 vUvL;', vertNormal: 'vec3 lp=position; leafBend(lp,objectNormal);', vert: 'transformed=lp; vA=iA; vB=iB; vL=aLf; vUvL=uv; vP=position;',
      fragPars: `uniform sampler2D tA,tN; uniform vec3 uTint; varying vec4 vA,vB; varying vec2 vL,vUvL; varying vec3 vP; vec3 gLeaf; float gDead;`,
      color: /* glsl */ `float bite=1.; ${CUT} vec3 lc=texture2D(tA,vUvL).rgb*uTint; float lum=dot(lc,vec3(.3,.6,.1)); lc=mix(lc,lc*vec3(1.35,1.18,.7)+vec3(.01,.016,0.),clamp((.45-vB.w)*1.3,0.,.6)); lc*=.82+.36*vB.z;
        // withering runs from edges and between veins: yellow, then brown
        float ed=1.-min(min(vUvL.y,1.-vUvL.y)*2.6,(1.-vUvL.x)*1.6), sn=clamp(vA.y*1.9-.75+ed*.35+(vnoise(vec3(vUvL*6.,vA.w*31.))-.5)*.7,0.,1.); gDead=${kind === 'beech' ? '1.' : 'sn'}; ${kind === 'beech' ? 'lc*=mix(vec3(1.),vec3(.62,.56,.52),clamp(vB.w,0.,1.))*(.8+.5*vB.z);' : 'vec3 yel=vec3(.52,.40,.07)*(.35+lum*3.2), brn=vec3(.17,.092,.042)*(.6+lum*3.); lc=mix(lc,yel,smoothstep(0.,.45,sn)*.85); lc=mix(lc,brn,smoothstep(.35,.95,sn));'}
        ${kind === 'fern' ? 'if(vL.x>8.) lc=vec3(.045,.018,.01);' : ''} lc=mix(vec3(.09,.05,.02),lc,smoothstep(0.,.045,bite)); if(!gl_FrontFacing) lc=mix(lc,vec3(dot(lc,vec3(.33)))*vec3(1.,1.1,.75),.25)*1.18; gLeaf=lc; diffuseColor.rgb=lc;`,
      rough: `roughnessFactor=mix(${L.rough.toFixed(2)}+(gl_FrontFacing?0.:.2),.85,gDead)+.12*(vnoise(vec3(vUvL*30.,1.))-.5);`,
      normal: /* glsl */ `{ vec2 k=(texture2D(tN,vUvL).xy*2.-1.)*${kind === 'creeper' ? '.6' : '1.15'}; vec3 dp1=dFdx(-vViewPosition),dp2=dFdy(-vViewPosition); vec2 d1=dFdx(vUvL),d2=dFdy(vUvL); vec3 a=cross(dp2,normal),b=cross(normal,dp1),tt=a*d1.x+b*d2.x,bb=a*d1.y+b*d2.y; float inv=inversesqrt(max(dot(tt,tt),dot(bb,bb))+1e-12); normal=normalize(normal+(tt*k.x+bb*k.y)*inv*faceDirection); }`,
      sss: `sssColor=gLeaf*vec3(1.35,1.5,.55)*${L.sss.toFixed(2)}*mix(1.,.45,gDead); sssWrap=.25;` };
    const m = hook(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }), h); this.mesh = new THREE.InstancedMesh(g, m, MAXI); this.mesh.customDepthMaterial = depthFor({ ...h, cut: `float bite; ${CUT}`, cutPars: 'varying vec4 vA; varying vec2 vUvL;' }); this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.count = 0;
  }
  private static M = new THREE.Matrix4();
  add(x: number, y: number, z: number, d: THREE.Vector3Like, n: THREE.Vector3Like, len: number, wid: number, a: number[], b: number[]) {
    if (this.n >= MAXI) return; const sx = d.y * n.z - d.z * n.y, sy = d.z * n.x - d.x * n.z, sz = d.x * n.y - d.y * n.x, i = this.n++; Batch.M.set(d.x * len, n.x * len, sx * wid, x, d.y * len, n.y * len, sy * wid, y, d.z * len, n.z * len, sz * wid, z, 0, 0, 0, 1); this.mesh.setMatrixAt(i, Batch.M); this.a.setXYZW(i, a[0], a[1], a[2], a[3]); this.b.setXYZW(i, b[0], b[1], b[2], b[3]);
  }
  flush() { this.mesh.count = this.n; this.mesh.visible = this.n > 0; this.mesh.instanceMatrix.needsUpdate = this.a.needsUpdate = this.b.needsUpdate = true; for (const t of [this.mesh.instanceMatrix, this.a, this.b]) { t.clearUpdateRanges(); t.addUpdateRange(0, this.n * t.itemSize); } this.n = 0; }
}

/** Petioles, stems and runners: a bent tube per instance. */
class Stems {
  mesh: THREE.Mesh; private g = new THREE.InstancedBufferGeometry(); private at: THREE.InstancedBufferAttribute[]; n = 0; static MAX = 1800;
  constructor() {
    const S = 7, V = 7, p: number[] = [], idx: number[] = []; for (let i = 0; i <= V; i++) for (let j = 0; j <= S; j++) p.push(i / V, (j / S) * 6.28318, 0); for (let i = 0; i < V; i++) for (let j = 0; j < S; j++) { const a = i * (S + 1) + j, b = a + S + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    this.g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); this.g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(p.length), 3)); this.g.setIndex(idx); this.at = ['iP0', 'iP1', 'iP2', 'iC'].map((k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(Stems.MAX * 4), 4); a.setUsage(THREE.DynamicDrawUsage); this.g.setAttribute(k, a); return a; });
    const h: SurfaceHooks = { key: 'stem', uniforms: shared, vertPars: `attribute vec4 iP0,iP1,iP2,iC; varying vec4 vC; varying float vT; void stem(out vec3 p,out vec3 n){ float t=position.x,a=position.y; vec3 q=mix(mix(iP0.xyz,iP1.xyz,t),mix(iP1.xyz,iP2.xyz,t),t),d=normalize(mix(iP1.xyz-iP0.xyz,iP2.xyz-iP1.xyz,t)+1e-5); vec3 u=normalize(cross(d,vec3(.31,.2,.93))),v=cross(d,u); n=u*cos(a)+v*sin(a); float r=mix(iP0.w,iP2.w,t); p=q+n*r; }`, vertNormal: 'vec3 sp; stem(sp,objectNormal);', vert: 'transformed=sp; vC=iC; vT=position.x;', fragPars: 'varying vec4 vC; varying float vT;', color: 'diffuseColor.rgb=vC.rgb*(.75+.5*vnoise(vWorld*vec3(9.,3.,9.)));', rough: 'roughnessFactor=.5;', sss: 'sssColor=vC.rgb*vec3(1.1,1.1,.6)*vC.a; sssWrap=.4;' };
    this.mesh = new THREE.Mesh(this.g, hook(new THREE.MeshStandardMaterial(), h)); this.mesh.customDepthMaterial = depthFor(h); this.mesh.frustumCulled = false; this.mesh.castShadow = this.mesh.receiveShadow = true;
  }
  add(a: THREE.Vector3Like, m: THREE.Vector3Like, b: THREE.Vector3Like, r0: number, r1: number, c: THREE.Color, thin = 0.6) { if (this.n >= Stems.MAX) return; const i = this.n++; this.at[0].setXYZW(i, a.x, a.y, a.z, r0); this.at[1].setXYZW(i, m.x, m.y, m.z, 0); this.at[2].setXYZW(i, b.x, b.y, b.z, r1); this.at[3].setXYZW(i, c.r, c.g, c.b, thin); }
  flush() { this.g.instanceCount = this.n; for (const a of this.at) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * 4); a.needsUpdate = true; } this.n = 0; }
}

function mossGeometry(shoots: number, whorls: number, leaves: number): THREE.BufferGeometry {
  const p: number[] = [], n: number[] = [], c: number[] = []; const lo = [0.02, 0.032, 0.006], hi = [0.12, 0.22, 0.035], tip = [0.24, 0.36, 0.08];
  for (let s = 0; s < shoots; s++) {
    const a = s * 2.4, r = 0.42 * Math.sqrt((s + 0.3) / shoots), sx = Math.cos(a) * r, sz = Math.sin(a) * r, H = 0.75 + 0.35 * hash(s, 1) - r * 0.35, lx = sx * 0.5 + (hash(s, 2) - 0.5) * 0.2, lz = sz * 0.5 + (hash(s, 3) - 0.5) * 0.2;
    for (let w = 0; w < whorls; w++) { const t = (w + 0.6) / whorls, cx = sx + lx * t, cz = sz + lz * t, cy = H * t, L = 0.26 * (1.12 - t * 0.55), e = 0.35 + 0.95 * t; for (let l = 0; l < leaves; l++) { const b = l * (6.283 / leaves) + w * 1.1 + s, cb = Math.cos(b), sb = Math.sin(b), W = 0.034 * 1.5; const T = [cx + cb * L * Math.cos(e * 0.8), cy + L * Math.sin(e), cz + sb * L * Math.cos(e * 0.8)], A = [cx - sb * W, cy, cz + cb * W], B = [cx + sb * W, cy, cz - cb * W]; p.push(...A, ...B, ...T); for (let q = 0; q < 3; q++) { n.push(cb * 0.45, 0.85, sb * 0.45); const k = q === 2 ? t : t * 0.6, col = q === 2 && w === whorls - 1 ? tip : hi; c.push(...lo.map((v, z) => v + (col[z] - v) * k)); } } }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); return g;
}

export class PlantView {
  group = new THREE.Group(); private batches: Record<string, Batch> = {}; private stems = new Stems(); private moss: THREE.InstancedMesh; private mossFar: THREE.InstancedMesh; private spores: THREE.InstancedMesh; private seen = -1; private at = 0; private mossAt = -1; private mossMax: number; private terV = -1;
  constructor(private w: World, as: Assets, private q: Quality, private ground: GroundView) {
    for (const k of Object.keys(GEO)) { this.batches[k] = new Batch(k, as, q); this.group.add(this.batches[k].mesh); } this.group.add(this.stems.mesh);
    this.mossMax = Math.round(Math.min(w.con.birds ? 7000 : 5200, w.ter.cells.length * (w.con.birds ? 4 : 2.6)) * q.moss); const h: SurfaceHooks = { key: 'moss', uniforms: shared, fragPars: 'varying float vDry; varying vec3 vRnd;', vertPars: 'attribute vec2 iM; varying float vDry; varying vec3 vRnd;', vert: 'vDry=iM.x; vRnd=vec3(iM.y,fract(iM.y*7.7),fract(iM.y*31.3)); transformed.xz*=mix(1.,.62,iM.x); transformed.y*=mix(1.,.8,iM.x);', color: 'vec3 mc=diffuseColor.rgb*(.7+.6*vRnd.x)*mix(vec3(1.),vec3(1.18,1.0,.8),vRnd.y); float ml=dot(mc,vec3(.35,.6,.05)); diffuseColor.rgb=mix(mc,vec3(.62,.45,.2)*ml*1.5+vec3(.012,.008,.003),vDry*.9);', rough: 'roughnessFactor=.82;', sss: 'sssColor=diffuseColor.rgb*vec3(1.2,1.4,.5)*.6; sssWrap=.6;' };
    const mk = (g: THREE.BufferGeometry) => { g.setAttribute('iM', this.mossA); const m = new THREE.InstancedMesh(g, hook(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }), h), this.mossMax); m.instanceMatrix = this.mossI; m.customDepthMaterial = depthFor(h); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; this.group.add(m); return m; }; this.mossA = new THREE.InstancedBufferAttribute(new Float32Array(this.mossMax * 2), 2); this.mossI = new THREE.InstancedBufferAttribute(new Float32Array(this.mossMax * 16), 16);
    this.moss = mk(mossGeometry(q.lod > 0.9 ? 11 : 8, 5, 5)); this.mossFar = mk(mossGeometry(7, 3, 4)); this.spores = new THREE.InstancedMesh(this.sporeGeometry(), hook(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 }), { key: 'spore', sss: 'sssColor=diffuseColor.rgb*.8; sssWrap=.4;' }), 260); this.spores.castShadow = true; this.spores.frustumCulled = false; this.group.add(this.spores);
  }
  private mossA: THREE.InstancedBufferAttribute; private mossI: THREE.InstancedBufferAttribute;
  private sporeGeometry() { const path = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.03, 0.45, 0), new THREE.Vector3(0.0, 0.85, 0.03), new THREE.Vector3(0.09, 1, 0.06)]), a = new THREE.TubeGeometry(path, 12, 0.012, 5), b = new THREE.SphereGeometry(0.05, 8, 6); b.scale(1, 1.7, 1); b.rotateZ(-0.9); b.translate(0.14, 0.99, 0.07); const tint = (g: THREE.BufferGeometry, c: THREE.Color) => g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.getAttribute('position').count }, () => [c.r, c.g, c.b]).flat(), 3)); tint(a, lin(0x9a4a22)); tint(b, lin(0x8c7a2c)); return mergeGeometries([a, b])!; }
  update(cam: THREE.PerspectiveCamera) {
    const now = performance.now(), near = cam.position.length() < 34 * Math.min(2, this.w.con.flora ?? 1); this.moss.visible = near; this.mossFar.visible = !near; this.mossFar.castShadow = !this.w.con.birds; for (const k in this.batches) this.batches[k].far(!!this.w.con.birds && !near);
    if ((this.seen !== this.w.plantVersion && now - this.at > 140) || this.terV !== this.w.ter.decorVersion) { this.seen = this.w.plantVersion; this.at = now; this.leaves(); }
    if (Math.abs(this.w.env.clock - this.mossAt) > 0.03 || this.terV !== this.w.ter.decorVersion) { this.mossAt = this.w.env.clock; this.mosses(); } this.terV = this.w.ter.decorVersion;
  }
  private leaves() {
    const { w } = this, night = 1 - smooth(0.05, 0.6, w.env.sun), up = { x: 0, y: 0, z: 0 }, last = { x: 0, y: 0, z: 0 }, green = lin(0x6f8f3a), red = lin(0x7a4a38), pale = lin(0x9aa86a), black = lin(0x2c1a12), dry = lin(0x6b4a2c), c = new THREE.Color();
    for (const p of w.plants) {
      const d = PLANTS[p.sp], b = this.batches[p.sp], y0 = this.ground.height(p.x, p.z); let top = 0; const wilt = 1 - p.turgor;
      for (const l of p.leaves) {
        const o = leafPose(p, l, w.ter, w.con, night), t = hash(p.seed + l.i, 77), age = clamp((p.age - l.born) / d.leafLife); let curl = o.curl, fold = 0, coil = 0; if (p.sp === 'oxalis') { fold = o.curl; curl = 0.1; } if (p.sp === 'fern') { curl = 0.15 + age * 0.5 + wilt * 0.9 + l.sen; coil = (1 - l.g) ** 1.4; }
        b.add(o.bx, o.by, o.bz, { x: o.dx, y: o.dy, z: o.dz }, { x: o.nx, y: o.ny, z: o.nz }, o.len, o.wid, [curl, Math.max(l.sen, wilt * 0.25), l.eat, hash(p.seed, l.i)], [fold, coil, t, age]);
        c.copy(p.sp === 'fern' ? black : p.sp === 'oxalis' ? (t < 0.5 ? red : pale) : p.sp === 'fittonia' ? pale : green).lerp(dry, clamp(l.sen * 1.2)); const r = p.sp === 'oxalis' ? 0.024 : p.sp === 'peperomia' ? 0.05 : p.sp === 'fern' ? 0.026 : 0.034; const F = w.con.flora ?? 1;
        if (p.sp !== 'grass' && !(p.sp === 'creeper' && t > 0.7)) this.stems.add({ x: o.ax, y: o.ay, z: o.az }, { x: o.mx, y: o.my, z: o.mz }, { x: o.bx + o.dx * 0.02, y: o.by + o.dy * 0.02, z: o.bz + o.dz * 0.02 }, r * F * (0.6 + 0.4 * l.g) * 1.2, r * F * (0.5 + 0.5 * l.g), c); if (d.form === 'stem') top = Math.max(top, Math.floor(l.i / (2 * stemsOf(p))));
      }
      if (d.form === 'stem') { const S = stemsOf(p); c.copy(p.sp === 'fittonia' ? pale : green).lerp(red, 0.35); for (let k = 0; k < S; k++) { let hi = -1; for (const l of p.leaves) if (Math.floor(l.i / 2) % S === k) hi = Math.max(hi, Math.floor(l.i / (2 * S))); if (hi < 0) continue; last.x = p.x; last.z = p.z; last.y = y0 - 0.15; for (let j = 0; j <= hi; j++) { stemNode(p, k, j, up, w.ter.ground(p.x, p.z), w.ter); const r = (p.sp === 'peperomia' ? 0.1 : 0.062) * p.size * (1 - 0.35 * j / (hi + 3)); this.stems.add(last, { x: (last.x + up.x) / 2, y: (last.y + up.y) / 2 + 0.02, z: (last.z + up.z) / 2 }, up, r, r * 0.95, c, 0.35); last.x = up.x; last.y = up.y; last.z = up.z; } } }
      if (d.form === 'runner') { c.copy(red).lerp(green, 0.4); const runs: Record<number, { j: number; o: { x: number; y: number; z: number } }> = {}; for (const l of p.leaves) { const o = leafPose(p, l, w.ter, w.con, night), k = l.i % 7, j = Math.floor(l.i / 7), pt = { x: o.ax, y: o.ay + 0.07, z: o.az }, q = runs[k]; if (q && j - q.j < 4 && Math.hypot(q.o.x - pt.x, q.o.z - pt.z) < 1.6) this.stems.add(q.o, { x: (q.o.x + pt.x) / 2, y: Math.max(q.o.y, pt.y) + 0.03, z: (q.o.z + pt.z) / 2 }, pt, 0.02, 0.018, c, 0.5); runs[k] = { j, o: pt }; } }
    }
    for (const it of w.items) if (it.kind === 'leaf') { // fallen leaves lie on whatever is beneath them, tilted to the slope
      const b = this.batches[it.sp === 'beech' ? 'beech' : it.sp]; if (!b) continue; const h = (k: number) => hash(it.seed, k), ca = Math.cos(it.rot), sa = Math.sin(it.rot), e = it.len * 0.4, y1 = w.ter.top(it.x + ca * e, it.z + sa * e), y0 = w.ter.top(it.x - ca * e, it.z - sa * e), z1 = w.ter.top(it.x - sa * e * 0.5, it.z + ca * e * 0.5), z0 = w.ter.top(it.x + sa * e * 0.5, it.z - ca * e * 0.5);
      const D = new THREE.Vector3(ca, clamp((y1 - y0) / (2 * e) + (h(1) - 0.5) * 0.25, -0.9, 0.9), sa).normalize(), Z = new THREE.Vector3(-sa, clamp((z1 - z0) / e + (h(2) - 0.5) * 0.5, -0.9, 0.9), ca), N = new THREE.Vector3().crossVectors(Z, D).normalize(); if (N.y < 0) N.negate(); const flat = clamp(it.age / 12), eat = clamp(1 - it.c / it.c0), k = Math.max(y0, y1, w.ter.top(it.x, it.z)) * 0.5 + (y0 + y1) * 0.25;
      b.add(it.x - D.x * it.len * 0.5, k + 0.07 + 0.1 * h(5) * (1 - flat) - D.y * it.len * 0.5, it.z - D.z * it.len * 0.5, D, N, it.len, it.sp === 'grass' ? it.wid : it.sp === 'fern' ? it.wid : it.wid, [(it.sp === 'beech' ? -0.45 + h(3) * 1.0 : 0.4) * (1 - flat * 0.6), it.sp === 'beech' ? 0.12 + 0.5 * h(4) ** 2 * (1 - flat) : 0.75 + 0.25 * flat, clamp(eat * 0.95, 0, 0.92), h(6)], [0.25, 0, h(7), flat]);
    }
    for (const k in this.batches) this.batches[k].flush(); this.stems.flush();
  }
  private mosses() {
    const { w } = this, t = w.ter, A = w.env.A, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), V = new THREE.Vector3(), N = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), Q2 = new THREE.Quaternion(), G = w.con.birds ? 2.3 : 1; let n = 0, sp = 0; const per = Math.max(1, Math.round(this.mossMax / t.cells.length * 1.6));
    for (let k = 0; k < per; k++) for (const i of t.cells) {
      const m = w.env.moss[i] / A; if (m < 0.06 || n >= this.mossMax) continue; const h = (q: number) => hash(i * 7 + k * 100003, q), x = t.cx(i) + (h(0) - 0.5) * t.s * 1.25, z = t.cz(i) + (h(1) - 0.5) * t.s * 1.25, cl = noise3(x * 0.8 / G, 2, z * 0.8 / G, 9), dens = smooth(0.0, 1.5, m + cl * 0.7) ; if (h(2) > dens * 1.3) continue; if (t.owner[t.fx * Math.min(t.fz - 1, Math.floor((z - t.oz) / (t.s / 3))) + Math.min(t.fx - 1, Math.floor((x - t.ox) / (t.s / 3)))] >= 0 && t.top(x, z) - t.ground(x, z) > 2.2) continue;
      const e = 0.25, dx = (t.top(x + e, z) - t.top(x - e, z)) / (2 * e), dz = (t.top(x, z + e) - t.top(x, z - e)) / (2 * e); N.set(-dx, 1, -dz).normalize(); if (N.y < 0.5) continue; const s = (0.3 + 0.32 * Math.min(1.3, m / 2.2)) * (0.75 + 0.5 * h(3)) * (1 + cl * 0.35) * G, on = t.top(x, z) > t.ground(x, z) + 0.1, y = (on ? t.top(x, z) : this.ground.height(x, z)) - 0.05;
      if (w.con.shape === 'round' ? Math.hypot(x, z) > t.groundRadius() - 0.2 && w.con.id !== 'globe' : Math.abs(x) > w.con.w / 2 - 0.2 || Math.abs(z) > w.con.d / 2 - 0.2) continue;
      Q.setFromUnitVectors(Y, N).multiply(Q2.setFromAxisAngle(Y, h(4) * 6.28)); M.compose(V.set(x, y, z), Q, S.set(s * 1.15, s, s * 1.15)); M.toArray(this.mossI.array, n * 16); this.mossA.setXY(n, w.env.mossDry[i], h(5)); n++;
      if (sp < 260 && h(6) < 0.07 && m > 0.9) { M.compose(V.set(x, y + s * 0.4, z), Q, S.setScalar((0.55 + h(7) * 0.5) * G)); this.spores.setMatrixAt(sp++, M); }
    } this.moss.count = this.mossFar.count = n; this.mossI.needsUpdate = this.mossA.needsUpdate = true; this.spores.count = sp; this.spores.instanceMatrix.needsUpdate = true;
  }
  /** Plant whose leaves pass nearest to a ray, for picking. */
  dispose() { this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); (m.customDepthMaterial as THREE.Material | undefined)?.dispose(); } }); }
}
export type { PlantId };
