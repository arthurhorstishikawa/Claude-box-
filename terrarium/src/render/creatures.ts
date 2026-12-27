/** Animals on screen. The simulation gives each one a place and a heading; this turns that into a posed, walking body. */
import * as THREE from 'three';
import { Agent, On, lengthOf } from '../sim/agents';
import { radiusAt, wallDistance, wallFrame, WallFrame } from '../sim/container';
import { ANIMALS, SMALL_IDS, AnimalId, isBird } from '../sim/species';
import { clamp, hash, lerp } from '../sim/rng';
import { World } from '../sim/world';
import { BODY, GAIT, Small } from './anatomy';
import { Assets, TexName } from './assets';
import { Quality } from './quality';
import { BirdView } from './birdView';
import { TRIPLANAR, SurfaceHooks, depthFor, hook, shared } from './shaders';

const K = 12, COLS = K * 2 + 2, MAX = 420;
const VERT = (sp: Small) => { const g = GAIT[sp]; return /* glsl */ `
uniform highp sampler2D tRig; attribute float iRow; attribute vec4 aRig; attribute vec2 aHip; attribute vec3 aCol,aMat,aLoc; varying vec3 vCol,vMt,vLoc,vF,vU; varying vec4 vIn;
vec4 tx(int i){ return texelFetch(tRig,ivec2(i,int(iRow+.5)),0); }
void turn(inout vec2 v,float a){ float c=cos(a),s=sin(a); v=vec2(v.x*c+v.y*s,-v.x*s+v.y*c); }
void rig(inout vec3 p,inout vec3 n){
  vec4 A=tx(${K * 2}),B=tx(${K * 2 + 1}); float L=A.x,ph=A.y*${g.cycles.toFixed(2)},amp=A.z,curl=A.w,w=aRig.w,ty=aRig.y,a=aRig.x,t=uTime,air=B.z,dead=B.w; vec3 q=p,h=vec3(a,aHip); int k=int(ty+.5);
  if(k==1){ float f=(ph+aRig.z)*6.2831853,sd=sign(h.z); vec3 d=q-h; float th=amp*${g.swing.toFixed(2)}*sin(f)*sd-air*.7*sd; vec2 r=d.xz; turn(r,-th); d.xz=vec2(r.x,r.y); turn(n.xz,-th); d.y+=max(0.,cos(f))*amp*${g.lift.toFixed(3)}*sin(min(w,1.)*2.2)*1.2+air*.05*w; float fold=max(${sp === 'woodlouse' ? 'curl' : '0.'},dead*.75); d*=1.-fold*.62; d.y+=fold*w*.05; q=h+d; }
  else if(k==2){ float s=aRig.z; vec3 d=q-h; float on=B.y*(1.-dead); float yw=on*(.22*sin(t*2.1+s*1.7+iRow)+.13*sin(t*5.3+s*4.+iRow*2.)), pt=on*(.16*sin(t*2.9+s*2.6+iRow*3.)+.08*sin(t*7.1+s)); yw*=.4+w; pt*=.4+w; turn(d.xz,yw); turn(d.xy,pt); float fold=${sp === 'woodlouse' ? 'curl' : '0.'}+dead*.4; d.x*=1.-1.55*fold; d*=1.-.4*fold; q=h+d; }
  else if(k==3){ vec3 d=q-h; float th=-air*2.7; turn(d.xy,th); turn(n.xy,th); q=h+d; }
  else if(k==4){ vec3 d=q-h; float s=aRig.z,ex=B.y*(1.-smoothstep(.0,.35,curl))*(.86+.14*sin(t*.7+s*2.+iRow)); d*=mix(.06,1.,ex*(1.-dead)); d.z+=.035*w*sin(t*.9+s*3.+iRow)*ex; d.x+=.03*w*sin(t*1.3+s*5.)*ex; q=h+d; q.yz=mix(q.yz,vec2(.08,0.),smoothstep(.2,1.,curl)); q.x=mix(q.x,-.06,smoothstep(.1,1.,curl)); a=clamp(q.x,-.5,.5); }
  else if(k==5){ q.y-=curl*.075; q.z+=.006*sin(ph*6.28)*amp; a=-.08; }
  else if(k==6){ float s=smoothstep(.1,1.,curl),wv=.5+.5*sin(q.x*70.+ph*6.28); q.z*=1.+.02*wv*amp; q.x*=1.+.03*sin(ph*6.28)*amp; q=mix(q,vec3(-.06+q.x*.12,.03+q.y*.3,q.z*.4),s); a=clamp(q.x,-.5,.5); }
  ${sp === 'worm' ? 'if(k==0){ float wv=sin(p.x*21.+ph*6.2831853)*(.05+.10*amp)+.03*sin(p.x*9.+t*.8); vec2 c=vec2(.031,0.); q.yz=c+(q.yz-c)*(1.+wv)*(1.-.25*dead); }' : 'q.y*=1.+.008*sin(t*1.7+iRow);'}
  ${sp === 'woodlouse' ? '{ float e=smoothstep(.25,1.,curl),end=smoothstep(.26,.5,abs(a)); if(k==0){ q.z*=1.+e*end*.75; q.y=mix(q.y,q.y*(1.+.5*end)+.02*end,e); q.y=mix(q.y,-.055,e*smoothstep(.085,.03,q.y)); } else if(k==1||k==2){ q.z*=1.-.55*e; q.y=mix(q.y,.0,e*.7); } }' : ''}
  // frame of the spine at a
  float u=clamp(a+.5,0.,1.)*${(K - 1).toFixed(1)}; int i=int(min(floor(u),${(K - 2).toFixed(1)})); float f=u-float(i); vec3 P0=tx(max(i-1,0)).xyz,P1=tx(i).xyz,P2=tx(i+1).xyz,P3=tx(min(i+2,${K - 1})).xyz; vec3 c1=.5*(P2-P0),c2=P0-2.5*P1+2.*P2-.5*P3,c3=.5*(P3-P0)+1.5*(P1-P2);
  vec3 C=P1+f*(c1+f*(c2+f*c3)),T=normalize(c1+f*(2.*c2+3.*f*c3)+vec3(1e-6,0.,0.)),U=mix(tx(i+${K}).xyz,tx(i+${K + 1}).xyz,f); vec3 S=normalize(cross(T,U)); U=cross(S,T);
  p=C+(T*(q.x-a)+U*q.y+S*q.z)*L; n=normalize(T*n.x+U*n.y+S*n.z); vF=T; vU=U; vIn=vec4(B.x,B.y,curl,dead);
}`; };
interface Skin { tex: TexName; scale: number; bump: number; color: string; rough?: string }
const SKIN: Record<Small, Skin> = {
  woodlouse: { tex: 'cuticle', scale: 2.6, bump: 0.45, color: 'if(id==1){ float sp=vnoise(vLoc*vec3(26.,30.,30.))*.7+vnoise(vLoc*vec3(71.,83.,83.))*.36; float row=smoothstep(.62,.8,sp)*smoothstep(.12,.05,abs(abs(vLoc.z)-.1)-.03); vec3 yel=mix(vec3(.42,.36,.25),vec3(.55,.42,.12),vIn.x); c=mix(c,yel,row*(.25+.75*smoothstep(.35,.9,vIn.x))); c*=mix(vec3(.62,.68,.8),vec3(1.35,1.05,.85),vIn.x)*(.8+.45*vnoise(vLoc*60.)); }' },
  springtail: { tex: 'cuticle', scale: 4.2, bump: 0.35, color: 'if(id==1){ float s=vnoise(vLoc*vec3(120.,120.,120.)); float fr=pow(1.-max(dot(normalize(vNormal),normalize(vViewPosition)),0.),2.); vec3 ir=.5+.5*cos(6.28*(fr*1.4+s*.35+vec3(0.,.33,.62))); c=c*(.65+.75*s)+ir*.05*(.3+fr); c*=mix(vec3(.85,.92,1.1),vec3(1.25,1.05,.8),vIn.x); }' },
  worm: { tex: 'skin', scale: 7, bump: 0.3, color: 'rg=fract((vLoc.x+.5)*118.); float gr=smoothstep(.16,0.,min(rg,1.-rg)); c*=(1.-.38*gr)*(.85+.3*vnoise(vLoc*vec3(40.,90.,90.))); c*=mix(vec3(.85,.8,.85),vec3(1.15,1.05,.95),vIn.x); float irid=pow(1.-max(dot(normalize(vNormal),normalize(vViewPosition)),0.),3.); c+=vec3(.03,.035,.06)*irid;' },
  snail: { tex: 'skin', scale: 3.6, bump: 0.75, color: 'if(id==5){ float ph=vLoc.x, st=sin(ph*3.6+.5*sin(vLoc.y)+vnoise(vec3(ph*1.1,2.,3.))*1.6); float up=smoothstep(-.55,.2,sin(vLoc.y)+cos(vLoc.y)*.35); vec3 horn=mix(vec3(.24,.16,.08),vec3(.36,.27,.15),vIn.x); c=mix(horn,vec3(.075,.026,.013),smoothstep(.15,.6,st)*mix(.35,.95,up)); float rb=.5+.5*sin(ph*11.); c*=.55+.6*rb; c*=mix(.8,1.1,vnoise(vec3(ph*9.,vLoc.y*3.,1.))); c*=mix(.75,1.,smoothstep(0.,.35,vLoc.z)); } else if(id==1) c*=.75+.5*vnoise(vLoc*46.);' },
  spider: { tex: 'cuticle', scale: 3, bump: 0.3, color: 'if(id!=7) c*=.45+1.*vnoise(vLoc*vec3(38.,110.,110.)); if(id==1||id==3||id==9) c*=mix(vec3(.85,.85,.95),vec3(1.2,1.05,.85),vIn.x);' },
  centipede: { tex: 'cuticle', scale: 5, bump: 0.22, color: 'c*=mix(vec3(.8,.78,.8),vec3(1.3,1.12,.9),vIn.x)*(.85+.3*vnoise(vLoc*55.));' },
};
function materials(sp: Small, as: Assets, rows: THREE.DataTexture) {
  const s = SKIN[sp], h: SurfaceHooks = {
    key: 'an' + sp, uniforms: { ...shared, tRig: { value: rows }, tN: { value: as.tex[s.tex].n } }, vertPars: 'uniform float uTime;' + VERT(sp), vertNormal: 'vec3 rp=position; rig(rp,objectNormal);', vert: 'transformed=rp; vCol=aCol; vMt=aMat; vLoc=aLoc;',
    fragPars: `${TRIPLANAR} uniform sampler2D tN; varying vec3 vCol,vMt,vLoc,vF,vU; varying vec4 vIn; vec3 gC; float rg=.5;`, color: `vec3 c=vCol; int id=int(vMt.z+.5); if(id!=7){ ${s.color} } c=mix(c,vec3(dot(c,vec3(.33)))*vec3(1.15,.95,.7)*.6,vIn.w*.7); gC=c; diffuseColor.rgb=c;`,
    rough: 'roughnessFactor=mix(vMt.x+.12*(vnoise(vLoc*70.)-.5),.8,vIn.w*.6); if(id==7) roughnessFactor=.05;',
    normal: `if(id!=7&&id!=9){ vec3 e=${sp === 'snail' ? 'id==5?vec3(vLoc.x*.15,vLoc.y*.12,vLoc.z):vLoc' : 'vLoc'}; vec3 S=cross(vF,vU), nl=vec3(dot(vWNormal,vF),dot(vWNormal,vU),dot(vWNormal,S)), tw=triW(nl), d=triN(tN,e*${s.scale.toFixed(1)},nl,tw,${s.bump.toFixed(2)})-nl; ${sp === 'worm' ? 'd.x+=(rg<.5?1.:-1.)*(1.-smoothstep(0.,.22,min(rg,1.-rg)))*.55;' : ''}${sp === 'snail' ? 'if(id==5) d*=.6;' : ''} vec3 wn=normalize(vWNormal*(gl_FrontFacing?1.:-1.)+vF*d.x+vU*d.y+S*d.z); normal=normalize((viewMatrix*vec4(wn,0.)).xyz); }`,
    sss: 'sssColor=gC*vMt.y*vec3(1.3,1.05,.9); sssWrap=.5;',
  };
  const m = hook(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }), h); return { m, d: depthFor(h) };
}

interface View { a: { sp: AnimalId; id: number }; pos: THREE.Vector3; up: THREE.Vector3; fwd: THREE.Vector3; trail: THREE.Vector3[]; ups: THREE.Vector3[]; dist: number; amp: number; air: number; act: number; seen: number; len: number }
const wf: WallFrame = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, tx: 0, tz: 0 }, v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const TRAILS: Partial<Record<AnimalId, number>> = { worm: 0.22, centipede: 0.14, snail: 0.3 }; // share of the body that leads the simulated point

class Herd {
  near: THREE.Mesh; far: THREE.Mesh; tiny: THREE.Mesh; rt: THREE.InstancedBufferAttribute; nt = 0; data = new Float32Array(MAX * COLS * 4); tex: THREE.DataTexture; rn: THREE.InstancedBufferAttribute; rf: THREE.InstancedBufferAttribute; n = 0; nn = 0; nf = 0; private mats: ReturnType<typeof materials>;
  constructor(sp: Small, as: Assets, q: Quality) {
    this.tex = new THREE.DataTexture(this.data, COLS, MAX, THREE.RGBAFormat, THREE.FloatType); this.mats = materials(sp, as, this.tex); const mk = (k: number): [THREE.Mesh, THREE.InstancedBufferAttribute] => { const b = BODY[sp](k), g = new THREE.InstancedBufferGeometry(); for (const n of Object.keys(b.attributes)) g.setAttribute(n, b.attributes[n]); g.setIndex(b.index); const r = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1); g.setAttribute('iRow', r); const m = new THREE.Mesh(g, this.mats.m); m.customDepthMaterial = this.mats.d; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; return [m, r]; };
    [this.near, this.rn] = mk(q.lod < 0.7 ? 0.82 : 1); [this.far, this.rf] = mk(0.5); [this.tiny, this.rt] = mk(0.22);
  }
  flush() { for (const [m, r, n] of [[this.near, this.rn, this.nn], [this.far, this.rf, this.nf], [this.tiny, this.rt, this.nt]] as const) { (m.geometry as THREE.InstancedBufferGeometry).instanceCount = n; m.visible = n > 0; r.needsUpdate = true; } if (this.n) this.tex.needsUpdate = true; this.n = this.nn = this.nf = this.nt = 0; }
  dispose() { this.near.geometry.dispose(); this.far.geometry.dispose(); this.tiny.geometry.dispose(); this.mats.m.dispose(); this.mats.d.dispose(); this.tex.dispose(); }
}

export class CreatureView {
  group = new THREE.Group(); private herds = {} as Record<Small, Herd>; views = new Map<number, View>(); private frame = 0; height = 900; birds: BirdView | null = null;
  constructor(private w: World, as: Assets, q: Quality) { for (const sp of SMALL_IDS as Small[]) { const h = (this.herds[sp] = new Herd(sp, as, q)); this.group.add(h.near, h.far, h.tiny); } if (w.con.birds) { this.birds = new BirdView(w, q); this.group.add(this.birds.group); } }
  /** Where an animal is drawn right now. */
  posOf(id: number) { const v = this.views.get(id); return v ? v.pos : this.birds?.posOf(id) ?? null; }
  /** The animal nearest to a ray, allowing a finger's width. */
  pick(ray: THREE.Ray, slack: number): number { let best = 0, bs = 1; for (const [id, v] of this.views) { if (v.a.id !== id || !this.w.agentById(id)) continue; let d = 1e9; for (let i = 0; i < v.trail.length; i += 3) d = Math.min(d, ray.distanceToPoint(v.trail[i])); d = Math.min(d, ray.distanceToPoint(v.pos)); const t = v0.copy(v.pos).sub(ray.origin).dot(ray.direction), s = d / (v.len * 0.3 + slack * t); if (this.buried(this.w.agentById(id)!)) continue; if (s < bs) { bs = s; best = id; } } this.birds?.each((id, p, len) => { if (id < 0) return; const t = v0.copy(p).sub(ray.origin).dot(ray.direction), s = ray.distanceToPoint(p) / (len * 0.24 + slack * t); if (s < bs) { bs = s; best = id; } }); return best; }
  private buried(a: Agent) { return a.on === On.Soil && a.y < this.w.ter.ground(a.x, a.z) - 0.25 && wallDistance(this.w.con, a.x, a.z, a.y) > 0.5; }
  private view(id: number, sp: AnimalId, x: number, y: number, z: number, hd: number, L: number): View {
    let v = this.views.get(id); if (!v) { v = { a: { sp, id }, pos: new THREE.Vector3(x, y, z), up: new THREE.Vector3(0, 1, 0), fwd: new THREE.Vector3(Math.cos(hd), 0, Math.sin(hd)), trail: [], ups: [], dist: hash(id, 5) * 9, amp: 0, air: 0, act: 1, seen: 0, len: L }; this.views.set(id, v); } v.seen = this.frame; v.len = L; return v;
  }
  private footY(x: number, z: number, under: number) { const w = this.w; if (under === 1) return w.ter.ground(x, z); let y = w.ter.top(x, z); const c = w.ter.at(x, z); if (w.ter.mask[c]) { if (w.env.surf[c] > 0.05) y = Math.max(y, w.ter.ground(x, z) + w.env.surf[c]); y += Math.min(0.32, w.env.moss[c] * 0.34); } return y; }
  update(dt: number, alpha: number, speed: number, cam: THREE.PerspectiveCamera) {
    this.frame++; const { w } = this, k = Math.min(1, dt), calm = Math.min(speed, 3); cam.getWorldPosition(v2); const px = this.height / (2 * Math.tan((cam.fov * Math.PI) / 360));
    for (const a of w.agents) {
      if (isBird(a.sp)) continue; if (this.buried(a)) { this.views.delete(a.id); continue; } const had = this.views.has(a.id), L = lengthOf(a), d = ANIMALS[a.sp], x = lerp(a.px, a.x, alpha), y = lerp(a.py, a.y, alpha), z = lerp(a.pz, a.z, alpha), v = this.view(a.id, a.sp, x, y, z, a.hd, L), was = v0.copy(v.pos), wall = a.on === On.Wall;
      // where the surface is, and which way is out of it
      const up = v1.set(0, 1, 0), born = !had, f = new THREE.Vector3(Math.cos(a.hd), 0, Math.sin(a.hd)); const soil = a.on === On.Soil;
      if (wall) { wallFrame(w.con, a.u, y, wf); up.set(wf.nx, wf.ny, wf.nz); const s = Math.sin(a.hd), c = Math.cos(a.hd); f.set(wf.tx * c, 0, wf.tz * c).addScaledVector(new THREE.Vector3().crossVectors(new THREE.Vector3(wf.tx, 0, wf.tz), up).multiplyScalar(new THREE.Vector3().crossVectors(new THREE.Vector3(wf.tx, 0, wf.tz), up).y < 0 ? -1 : 1), s); }
      else if (a.on === On.Ground && a.sp !== 'worm') { const e = Math.max(0.12, L * 0.3), hx = (this.footY(x + e, z, a.under) - this.footY(x - e, z, a.under)) / (2 * e), hz = (this.footY(x, z + e, a.under) - this.footY(x, z - e, a.under)) / (2 * e); up.set(-clamp(hx, -1.4, 1.4), 1, -clamp(hz, -1.4, 1.4)).normalize(); }
      else if (a.on === On.Air) { f.set(a.vx, a.vy * 0.8, a.vz).normalize(); up.set(-f.x * f.y, 1 - f.y * f.y, -f.z * f.y).normalize(); }
      else if (a.on === On.Plant && a.path) { const n = a.path.length / 3 - 1, i = Math.min(n - 1, Math.floor(a.vx)), q = new THREE.Vector3(a.path[i * 3 + 3] - a.path[i * 3], a.path[i * 3 + 4] - a.path[i * 3 + 1], a.path[i * 3 + 5] - a.path[i * 3 + 2]).normalize(); if (q.y > 0.2 && q.y < 0.999) up.set(-q.x * q.y, 1 - q.y * q.y, -q.z * q.y).normalize(); else if (q.y >= 0.999) up.set(-f.x, 0.05, -f.z).normalize(); if (i === n - 1) { up.set(0, 1, 0); } }
      v2.set(x, y, z); const jump = born || was.distanceTo(v2) > Math.max(1.6, L * 1.5), s = 1 - Math.exp(-k * (a.on === On.Air ? 60 : 16 * Math.max(1, calm))); if (jump) { v.pos.set(x, y, z); v.trail.length = 0; } else v.pos.lerp(v2, s); v.up.lerp(up, jump ? 1 : 1 - Math.exp(-k * 9 * Math.max(1, calm))).normalize(); f.addScaledVector(v.up, -f.dot(v.up)).normalize(); v.fwd.lerp(f, jump ? 1 : 1 - Math.exp(-k * 12 * Math.max(1, calm))).normalize();
      const step = v.pos.distanceTo(was); v.dist += jump || a.on === On.Air ? 0 : step / L; v.amp += (clamp(step / Math.max(1e-4, dt) / (d.speed * 0.35)) - v.amp) * Math.min(1, dt * 9); v.air += ((a.on === On.Air ? 1 : 0) - v.air) * Math.min(1, dt * 26); const asleep = a.act === 'sleep' || a.act === 'dormant' || a.act === 'curl'; v.act += ((asleep ? 0.08 : a.act === 'rest' ? 0.55 : 1) - v.act) * Math.min(1, dt * 3);
      this.pose(v, a.sp, L, { curl: a.curl, tint: a.genes.tint, dead: 0, wall, soil, under: a.under, air: a.on === On.Air, plant: a.on === On.Plant }, cam, px);
    }
    for (const it of w.items) if (it.kind === 'corpse' && !isBird(it.sp as AnimalId)) { // carcasses keep their owner's shape and shrink as they are eaten
      const sp = it.sp as AnimalId, L = it.len * Math.cbrt(clamp(it.c / it.c0, 0.12, 1)), id = -it.id, v = this.view(id, sp, it.x, it.y, it.z, it.rot, L); v.pos.set(it.x, it.holder ? it.y : w.ter.top(it.x, it.z), it.z); v.amp = 0; v.act = 0; const side = sp === 'snail' || sp === 'worm' ? 0 : 1; v.up.set(side * 0.9, side ? -0.4 : 1, 0.2).normalize(); v.fwd.set(Math.cos(it.rot), 0, Math.sin(it.rot)); v.fwd.addScaledVector(v.up, -v.fwd.dot(v.up)).normalize(); if (sp !== 'worm') v.trail.length = 0; if (side) v.pos.y += L * 0.12;
      this.pose(v, sp, L, { curl: sp === 'woodlouse' ? 0.35 : sp === 'snail' ? 0.9 : 0, tint: it.wid, dead: clamp(0.35 + it.age * 0.5), wall: false, soil: false, under: 0, air: true, plant: false }, cam, px);
    }
    for (const [id, v] of this.views) if (v.seen !== this.frame) this.views.delete(id); for (const sp of SMALL_IDS as Small[]) this.herds[sp].flush(); this.birds?.update(dt, alpha, speed, cam, this.height);
  }
  private pose(v: View, sp: AnimalId, L: number, o: { curl: number; tint: number; dead: number; wall: boolean; soil: boolean; under: number; air: boolean; plant: boolean }, cam: THREE.PerspectiveCamera, px: number) {
    const c = this.w.con, H = this.herds[sp as Small]; if (H.n >= MAX) return; const size = (L / Math.max(0.1, cam.position.distanceTo(v.pos))) * px; if (c.birds && size < 2.2) return; /* smaller than a dot */ H.tiny.castShadow = !c.birds; const D = H.data, row = H.n++, base = row * COLS * 4, lead = TRAILS[sp]; if (size > 46) H.rn.setX(H.nn++, row); else if (size > 17) H.rf.setX(H.nf++, row); else H.rt.setX(H.nt++, row);
    const put = (i: number, x: number, y: number, z: number, ux: number, uy: number, uz: number) => { const p = base + i * 4, q = base + (K + i) * 4; D[p] = x; D[p + 1] = y; D[p + 2] = z; D[q] = ux; D[q + 1] = uy; D[q + 2] = uz; };
    if (lead !== undefined && !(sp === 'centipede' && o.dead)) { // long bodies follow the path their head took
      const gap = L / 22, T = v.trail, Us = v.ups; if (!T.length) { Us.length = 0; for (let i = 0; i < 26; i++) { const p = v.pos.clone().addScaledVector(v.fwd, -i * gap); if (!o.wall && !o.soil && !o.air) p.y = lerp(v.pos.y, this.footY(p.x, p.z, o.under), 0.85); T.push(p); Us.push(v.up.clone()); } }
      if (T[0].distanceTo(v.pos) > gap) { T.unshift(v.pos.clone()); Us.unshift(v.up.clone()); if (T.length > 30) { T.pop(); Us.pop(); } }
      const r = sp === 'worm' ? 0.031 * L : 0; let j = 0, acc = 0, prev = v.pos, pu = v.up; const behind = L * (1 - lead);
      for (let i = K - 1; i >= 0; i--) {
        const s = i / (K - 1), off = (s - (1 - lead)) * L; let x, y, z, ux, uy, uz;
        if (off >= 0) { x = v.pos.x + v.fwd.x * off; y = v.pos.y + v.fwd.y * off; z = v.pos.z + v.fwd.z * off; ux = v.up.x; uy = v.up.y; uz = v.up.z; if (!o.wall && !o.soil && !o.air && !o.plant) y = lerp(y, this.footY(x, z, o.under), 0.8); }
        else { const want = -off; while (j < T.length && acc + prev.distanceTo(T[j]) < want) { acc += prev.distanceTo(T[j]); prev = T[j]; pu = Us[j]; j++; } if (j < T.length) { const l = prev.distanceTo(T[j]) || 1, f = (want - acc) / l; x = lerp(prev.x, T[j].x, f); y = lerp(prev.y, T[j].y, f); z = lerp(prev.z, T[j].z, f); ux = lerp(pu.x, Us[j].x, f); uy = lerp(pu.y, Us[j].y, f); uz = lerp(pu.z, Us[j].z, f); } else { const e = want - acc; x = prev.x - v.fwd.x * e; y = prev.y - v.fwd.y * e; z = prev.z - v.fwd.z * e; ux = pu.x; uy = pu.y; uz = pu.z; } void behind; }
        if (sp === 'worm') { const R = c.shape === 'round' ? radiusAt(c, y) - r * 1.1 : 0, q = Math.hypot(x, z); if (R && q > R) { x *= R / q; z *= R / q; } else if (!R) { x = clamp(x, -c.w / 2 + r, c.w / 2 - r); z = clamp(z, -c.d / 2 + r, c.d / 2 - r); } y = Math.max(y, r) - (o.soil ? r : 0); }
        put(i, x, y, z, ux, uy, uz);
      }
    } else if (sp === 'woodlouse' && o.curl > 0.02) { // rolls about its middle until head meets tail
      const e = o.curl * o.curl * (3 - 2 * o.curl), rr = L * lerp(3, 0.075, Math.pow(e, 0.35)), arc = Math.min(L, 6.5 * rr) , up = v.up, f = v.fwd, tip = e * 1.1, ct = Math.cos(tip), st = Math.sin(tip), F = new THREE.Vector3().copy(f).multiplyScalar(ct).addScaledVector(up, st), U = new THREE.Vector3().copy(up).multiplyScalar(ct).addScaledVector(f, -st), cy = L * 0.27 * e;
      for (let i = 0; i < K; i++) { const t = ((i / (K - 1) - 0.5) * arc) / rr, s = Math.sin(t) * rr, h = (Math.cos(t) - (1 - e)) * rr - e * 0 , ux = Math.sin(t), uy = Math.cos(t), hh = e < 1 ? (Math.cos(t) - 1) * rr + e * rr : h; put(i, v.pos.x + F.x * s + U.x * hh + up.x * cy, v.pos.y + F.y * s + U.y * hh + up.y * cy, v.pos.z + F.z * s + U.z * hh + up.z * cy, F.x * ux + U.x * uy, F.y * ux + U.y * uy, F.z * ux + U.z * uy); }
    } else { const drape = !o.wall && !o.air && !o.plant && sp !== 'spider'; for (let i = 0; i < K; i++) { const s = (i / (K - 1) - 0.5) * L, x = v.pos.x + v.fwd.x * s, z = v.pos.z + v.fwd.z * s; let y = v.pos.y + v.fwd.y * s; if (drape) y = lerp(y, this.footY(x, z, o.under), 0.5); put(i, x, y, z, v.up.x, v.up.y, v.up.z); } }
    const p = base + K * 8; D[p] = L; D[p + 1] = v.dist % 1000; D[p + 2] = v.amp; D[p + 3] = o.curl; D[p + 4] = o.tint; D[p + 5] = v.act; D[p + 6] = o.dead ? 0 : v.air; D[p + 7] = o.dead;
  }
  dispose() { for (const sp of SMALL_IDS as Small[]) this.herds[sp].dispose(); this.birds?.dispose(); }
}
export { UP };
