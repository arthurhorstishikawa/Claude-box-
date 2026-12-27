/** Glass, condensation and water. These are drawn after everything solid and refract the finished image behind them. */
import * as THREE from 'three';
import { ContainerDef, perimeter, wallFrame } from '../sim/container';
import { WU, WV } from '../sim/env';
import { World } from '../sim/world';
import { Assets } from './assets';
import { ENV_GLSL, noise, TRIPLANAR, hook, shared } from './shaders';

export const refractUniforms = { tScene: { value: null as THREE.Texture | null }, tSceneDepth: { value: null as THREE.Texture | null }, uRes: { value: new THREE.Vector2(1, 1) }, uNight: { value: 0 } };
const common = () => /* glsl */ `precision highp float; uniform sampler2D tScene; uniform sampler2D tSceneDepth; uniform vec2 uRes; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uTime; varying vec3 vW; varying vec3 vN; ${noise()} ${ENV_GLSL}
void occlude(){ if(texture2D(tSceneDepth,gl_FragCoord.xy/uRes).x<gl_FragCoord.z-1e-6) discard; }
vec3 behind(vec2 off,float lod){ return textureLod(tScene,clamp(gl_FragCoord.xy/uRes+off,vec2(.002),vec2(.998)),lod).rgb; }
float spec(vec3 n,vec3 v,float a){ vec3 h=normalize(v+uSunDir); float d=max(dot(n,h),0.); float k=d*d*(a*a-1.)+1.; return a*a/(3.1416*k*k)*.25; }`;
const VERT = /* glsl */ `attribute vec2 aWall; varying vec3 vW; varying vec3 vN; varying vec2 vWall; varying vec2 vCm; void main(){ vWall=aWall; vCm=uv; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`;

/** WALL: the inside surface, which carries fog, drops and algae. EDGE: a polished edge. Everything else is clear and costs very little. */
const glass = () => /* glsl */ `${common()} varying vec2 vWall; varying vec2 vCm; uniform sampler2D tWet; uniform sampler2D tDrops; uniform sampler2D tDropN; uniform float uBack; uniform float uTint;
void main(){ occlude(); vec3 v=normalize(cameraPosition-vW), n=normalize(vN); if(dot(n,v)<0.) n=-n; float nv=clamp(dot(n,v),0.,1.);
  vec3 wob=n+.012*(vec3(vnoise(vW*.7),vnoise(vW*.7+7.),vnoise(vW*.7+19.))-.5); wob=normalize(wob); // hand-made glass is never quite flat
  float F=.04+.96*pow(1.-nv,5.); float rim=pow(1.-nv,2.6); vec3 vn=(viewMatrix*vec4(n,0.)).xyz; vec2 off=-vn.xy*rim*.11; float drop=0.,fog=0.,al=0.; vec2 dn=vec2(0.);
#ifdef WALL
  // condensation: fine fog first, then beads that merge and grow as water collects
  // a lens held close looks between the drops: haze and algae thin out right in front of it
  vec4 st=vWall.x>-.5?texture2D(tWet,vWall):vec4(0.); float close=smoothstep(3.,16.,length(cameraPosition-vW)); close=mix(1.,close,1.-uBack); st.rg*=mix(.12,1.,close); float w=st.r; vec2 p=vCm*.24; float fine=length(fwidth(p))*32.;
  if(w>.004){
    float far1=smoothstep(.35,1.1,fine), far2=smoothstep(.35,1.1,fine*2.7); // beads finer than a pixel melt into haze
    // R holds size thresholds: small beads have low values, so they show first
    if(far1<1.){ float d=textureLod(tDrops,p,0.).r; vec3 m=textureLod(tDropN,p,0.).rgb; float g=smoothstep(.0,.06,w*1.15-d)*smoothstep(.02,.1,m.b)*step(d,.985)*(1.-far1); drop=g; dn=(m.rg*2.-1.)*g; }
    if(far2<1.){ vec2 p2=p*2.7+.4; float d=textureLod(tDrops,p2,0.).r; vec3 m=textureLod(tDropN,p2,0.).rgb; float g=smoothstep(0.,.08,w*1.7-d)*smoothstep(.02,.1,m.b)*step(d,.985)*(1.-far2); dn+=(m.rg*2.-1.)*g*(1.-drop); drop=max(drop,g*.9); }
    fog=smoothstep(.1,1.,w)*(1.-drop)*(.25+.75*vnoise(vec3(vCm*.9,1.))); off+=dn*.055*drop;
  }
  if(st.g>.004) al=clamp(st.g*2.6,0.,1.)*(.35+.65*smoothstep(.3,.7,fbm(vec3(vCm*1.9,2.))+st.g*.6));
#endif
#ifdef EDGE
  float a=.8;
#else
  float a=clamp(rim*1.35+drop*.94+fog*.3,0.,1.);
#endif
  vec3 r=vec3(0.); if(a>.003){ r=behind(off,fog*1.7+drop*.5)*mix(vec3(1.),vec3(.80,.90,.865),clamp(rim*1.6*uTint,0.,1.)); }
#ifdef EDGE
  r=r*vec3(.5,.74,.66)+skyMap(normalize(vec3(n.x,.35,n.z)),6.)*vec3(.10,.20,.17);
#endif
  if(fog>.01) r=mix(r,r*.86+skyMap(normalize(vec3(0.,.4,0.)+n*.3),7.)*.055,fog);
  vec3 ref=skyMap(reflect(-v,wob),1.6)*F*mix(1.,.45,uBack); float s=spec(wob,v,.035)*F*2.*(1.-drop);
  if(drop>.01){ vec3 bn=normalize(n+(dn.x*normalize(cross(vec3(0.,1.,0.),n)+1e-4)+vec3(0.,dn.y,0.))*1.1); s+=spec(bn,v,.14)*drop*1.1; ref+=skyMap(reflect(-v,bn),3.)*drop*.05; } ref+=uSunCol*min(s,5.)*.5;
  vec3 col=r*a; if(al>.003){ vec3 green=vec3(.045,.10,.018)*(uSunCol*.5+skyMap(vec3(0.,1.,0.),8.)*.5+.02); col=col*(1.-al)+green*al; a=a*(1.-al)+al*.9; } gl_FragColor=vec4(col+ref,a); }`;
const water = () => /* glsl */ `${common()} varying float vD; uniform float uCalm;
void main(){ occlude(); if(vD<.004) discard; vec3 v=normalize(cameraPosition-vW); float e=.12; vec2 q=vW.xz*2.4; float t=uTime*.35; float h0=vnoise(vec3(q,t)),hx=vnoise(vec3(q+vec2(e,0.),t)),hz=vnoise(vec3(q+vec2(0.,e),t)); float edge=smoothstep(.22,0.,vD); vec3 n=normalize(normalize(vN)+vec3((h0-hx),0.,(h0-hz))*.09*uCalm); if(dot(n,v)<0.) n=-n; float F=.02+.98*pow(1.-clamp(dot(n,v),0.,1.),5.);
  vec3 vn=(viewMatrix*vec4(n,0.)).xyz, vz=(viewMatrix*vec4(0.,1.,0.,0.)).xyz; vec3 r=behind((vn.xy-vz.xy)*.16-vz.xy*min(vD,1.)*.018,min(vD*2.,2.)); r*=exp(-vD*vec3(1.3,.75,.95)*.8); r+=vec3(.012,.018,.008)*(1.-exp(-vD*1.2))*(uSunCol*.3+.2);
  vec3 ref=skyMap(reflect(-v,n),2.)*F+uSunCol*min(spec(n,v,.06),14.)*F*2.; float a=smoothstep(.004,.05,vD); gl_FragColor=vec4((r*(1.-F)+ref)*a,a); }`;

export function makeWaterMaterial() { return new THREE.ShaderMaterial({ uniforms: { ...shared, ...refractUniforms, uCalm: { value: 1 } }, vertexShader: `attribute float aDepth; varying float vD; varying vec3 vW; varying vec3 vN; void main(){ vD=aDepth; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`, fragmentShader: water(), transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }); }

/** A box with its long edges eased, as a joiner would leave them. */
function rounded(w: number, h: number, d: number, r: number) { const s = new THREE.Shape(), long = w >= h && w >= d ? 'x' : h >= d ? 'y' : 'z', [a, b, l] = long === 'x' ? [d, h, w] : long === 'y' ? [w, d, h] : [w, h, d], x = a / 2 - r, y = b / 2 - r; s.moveTo(-x, -y); s.lineTo(x, -y); s.lineTo(x, y); s.lineTo(-x, y); s.closePath(); const g = new THREE.ExtrudeGeometry(s, { depth: l - 2 * r, bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: 2, curveSegments: 1 }); g.translate(0, 0, -l / 2 + r); if (long === 'x') g.rotateY(Math.PI / 2); if (long === 'y') g.rotateX(Math.PI / 2); return g; }
export class GlassView {
  clear = new THREE.Group(); solid = new THREE.Group(); lid = new THREE.Group(); lidSolid = new THREE.Group(); private data = new Uint8Array(WU * WV * 4); private tex: THREE.DataTexture; private mats: THREE.ShaderMaterial[] = []; private at = -1; private lidY = 0;
  constructor(private w: World, private as: Assets) {
    this.tex = new THREE.DataTexture(this.data, WU, WV); this.tex.wrapS = THREE.RepeatWrapping; this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter; this.build(w.con); this.clear.add(this.lid); this.solid.add(this.lidSolid);
  }
  private mat(back: boolean, tint: number, wall: boolean) {
    const m = new THREE.ShaderMaterial({ defines: { ...(wall ? { WALL: 1 } : {}), ...(tint > 2.5 ? { EDGE: 1 } : {}) }, uniforms: { ...shared, ...refractUniforms, tWet: { value: this.tex }, tDrops: { value: this.as.tex.drops.c }, tDropN: { value: this.as.tex.drops.n }, uBack: { value: back ? 1 : 0 }, uTint: { value: tint } }, vertexShader: VERT, fragmentShader: glass(), side: back ? THREE.BackSide : THREE.FrontSide, transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }); this.mats.push(m); return m;
  }
  private add(g: THREE.BufferGeometry, to: THREE.Group, tint = 1) { const wall = (g.getAttribute('aWall').array as Float32Array).some((x, i) => !(i & 1) && x > -0.5); for (const back of [true, false]) { const m = new THREE.Mesh(g, this.mat(back, tint, wall)); m.renderOrder = back ? 1 : 4; m.frustumCulled = false; to.add(m); if (back && !wall && tint < 2) this.extra.push(m); } }
  /** Skins that add little to the picture: the far side of the outer surface. */
  private extra: THREE.Mesh[] = []; set light(on: boolean) { for (const m of this.extra) m.visible = !on; }
  private lathe(pts: [number, number][], wall: boolean, seg = 128) {
    const c = this.w.con, g = new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), seg), P = g.getAttribute('position'), n = P.count, a = new Float32Array(n * 2).fill(-1), uv = new Float32Array(n * 2), per = perimeter(c), base = this.w.env.wallBase;
    for (let i = 0; i < n; i++) { const y = P.getY(i), f = 0.25 - Math.floor(i / pts.length) / seg; uv[i * 2] = f * per; uv[i * 2 + 1] = y; if (wall) { a[i * 2] = f + 1; a[i * 2 + 1] = (y - base) / (c.height - base); } } g.setAttribute('aWall', new THREE.BufferAttribute(a, 2)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
  }
  private build(c: ContainerDef) {
    const G = c.glass;
    if (c.shape === 'round') {
      const pr = c.profile, out: [number, number][] = pr.map(([r, y], i) => { const a = pr[Math.max(0, i - 1)], b = pr[Math.min(pr.length - 1, i + 1)], tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1; return [Math.max(0.01, r + (ty / l) * G), y - (tx / l) * G]; });
      const inner = pr.map((p) => [...p] as [number, number]);
      if (c.lid === 'dome') { this.add(this.lathe(inner, true), this.lid, 0.8); this.knob(c.height + 0.2, this.lid); this.woodBase(pr[0][0]); }
      else { // one skin per surface, joined by a rolled lip
        const t = pr[pr.length - 1], o = out[out.length - 1], m = (t[0] + o[0]) / 2, R = 0.28 + G / 2, lip: [number, number][] = Array.from({ length: 11 }, (_, i) => { const a = -0.6 + (i / 10) * (Math.PI + 1.2); return [m + Math.cos(a) * R * 1.05, t[1] + 0.12 + Math.sin(a) * R * 0.9]; });
        this.add(this.lathe([[0.01, -G], ...out], false), this.clear); this.add(this.lathe(inner, true), this.clear, 0.5); this.add(this.lathe(lip, false), this.clear, 1.5);
        if (c.lid === 'cork') this.cork(t[0], c.height);
      }
    } else {
      const X = c.w / 2, Z = c.d / 2, H = c.height, per = perimeter(c), quad = (u0: number, u1: number, off: number, wall: boolean) => { const p: number[] = [], n: number[] = [], a: number[] = [], uv: number[] = [], f = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, tx: 0, tz: 0 }, b = this.w.env.wallBase; for (const [s, y] of [[0, 0], [1, 0], [1, H], [0, H]]) { const u = u0 + (u1 - u0) * (s ? 0.99999 : 0.00001); wallFrame(c, u, y, f); p.push(f.x - f.nx * off + (off && f.nx === 0 ? Math.sign(f.x) * off : 0), y, f.z - f.nz * off + (off && f.nz === 0 ? Math.sign(f.z) * off : 0)); n.push(-f.nx, 0, -f.nz); a.push(...(wall ? [u, (y - b) / (H - b)] : [-1, 0])); uv.push(u * per, y); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('aWall', new THREE.Float32BufferAttribute(a, 2)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; };
      const s = [0, c.w / per, (c.w + c.d) / per, (2 * c.w + c.d) / per, 1]; for (let i = 0; i < 4; i++) { this.add(quad(s[i], s[i + 1], 0, true), this.clear); this.add(quad(s[i], s[i + 1], G, false), this.clear); }
      const bar = (x: number, y: number, z: number, w: number, h: number, d: number, to: THREE.Group) => { const g = new THREE.BoxGeometry(w, h, d), n = g.getAttribute('position').count; g.setAttribute('aWall', new THREE.BufferAttribute(new Float32Array(n * 2).fill(-1), 2)); g.translate(x, y, z); this.add(g, to, 3); }; // polished edges read darker and greener
      if (c.lid === 'mesh') { this.frame(X + G, Z + G, H); return; }
      const e = G; for (const sx of [-1, 1]) { for (const sz of [-1, 1]) bar(sx * (X + e / 2), H / 2, sz * (Z + e / 2), e, H, e, this.clear); bar(sx * (X + e / 2), H - 0.02, 0, e, 0.1, c.d, this.clear); bar(0, H - 0.02, sx * (Z + e / 2), c.w, 0.1, e, this.clear); }
      bar(0, -G / 2, 0, c.w + 2 * e, G, c.d + 2 * e, this.clear); bar(0, H + 0.24, 0, c.w + 2 * e + 0.5, 0.36, c.d + 2 * e + 0.5, this.lid); this.knob(H + 0.4, this.lid);
    }
  }
  /** An oak frame round the panes, with a wire roof that lets the air through. */
  private frame(X: number, Z: number, H: number) {
    const m = this.wood('oak'), T = 2.6, put = (x: number, y: number, z: number, w: number, h: number, d: number) => { const o = new THREE.Mesh(rounded(w, h, d, 0.22), m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; this.solid.add(o); };
    const top = H + 1.1, foot = -3.3; for (const a of [-1, 1]) { for (const b of [-1, 1]) put(a * (X + T / 2 - 0.4), (top + T / 2 + foot) / 2, b * (Z + T / 2 - 0.4), T, top + T / 2 - foot, T); for (const [y, h] of [[-1.5, 3.4], [top, T - 0.25]]) { put(0, y, a * (Z + T / 2 - 0.4), X * 2 - 0.6, h, T - 0.35); put(a * (X + T / 2 - 0.4), y, 0, T - 0.35, h, Z * 2 - 0.6); } } put(0, -1.2, 0, X * 2, 1.6, Z * 2); put(0, top, 0, T * 0.7, T * 0.7, Z * 2);
    const g = new THREE.PlaneGeometry(X * 2, Z * 2); g.rotateX(-Math.PI / 2); const wire = hook(new THREE.MeshStandardMaterial({ color: 0x3a3c38, metalness: 0.6, roughness: 0.5, transparent: true, depthWrite: false, side: THREE.DoubleSide }), { key: 'wire', color: 'vec2 wq=vWorld.xz/1.27, wf=fwidth(wq)+1e-4, wd=abs(fract(wq)-.5); vec2 wl=clamp((wd-(.5-.055)+wf*.5)/wf,0.,1.); float cov=1.-(1.-wl.x)*(1.-wl.y); cov=mix(cov,.2,smoothstep(.35,.9,max(wf.x,wf.y))); diffuseColor.a=cov;' }); const w = new THREE.Mesh(g, wire); w.position.y = H + 1.1; this.solid.add(w);
  }
  private knob(y: number, to: THREE.Group) { const p: [number, number][] = [[0.01, 0], [0.55, 0.02], [0.42, 0.25], [0.36, 0.5], [0.62, 0.78], [0.86, 1.15], [0.8, 1.5], [0.45, 1.76], [0.01, 1.84]]; const g = this.lathe(new THREE.SplineCurve(p.map((q) => new THREE.Vector2(...q))).getPoints(40).map((v) => [Math.max(0.01, v.x), v.y + y]), false, 48); this.add(g, to, 1.6); }
  private wood(kind: 'wood' | 'cork' | 'oak') {
    const T = this.as.tex.wood; return hook(new THREE.MeshStandardMaterial({ roughness: 0.6 }), { key: 'turn' + kind, uniforms: { ...shared, tA: { value: T.c }, tN: { value: T.n } }, fragPars: `${TRIPLANAR} uniform sampler2D tA,tN; vec3 gTw;`, color: kind === 'oak' ? 'gTw=triW(normalize(vWNormal)); vec3 oc=tri(tA,vWorld.yxz*.045+.2,gTw).rgb; float ol=dot(oc,vec3(.35,.5,.15)); diffuseColor.rgb=mix(oc,vec3(ol),.55)*vec3(3.1,2.45,1.62)*(.9+.2*vnoise(vWorld*.6));' : kind === 'wood' ? 'gTw=triW(normalize(vWNormal)); diffuseColor.rgb=tri(tA,vWorld.xzy*.07,gTw).rgb*vec3(.62,.52,.45);'
      : `float pits=smoothstep(.60,.72,fbm(vWorld*3.1))+smoothstep(.66,.74,vnoise(vWorld*9.)); vec3 ck=mix(vec3(.50,.335,.195),vec3(.63,.46,.29),fbm(vWorld*5.)); ck*=.8+.4*vnoise(vWorld*24.); diffuseColor.rgb=mix(ck,vec3(.16,.085,.045),clamp(pits,0.,1.)*.85);`, rough: kind !== 'cork' ? 'roughnessFactor=.42;' : 'roughnessFactor=.93;', normal: kind !== 'cork' ? '' : `{ vec3 e=vec3(.03,0.,0.); float a=fbm(vWorld*3.1); vec3 gr=vec3(fbm((vWorld+e.xyy)*3.1)-a,fbm((vWorld+e.yxy)*3.1)-a,fbm((vWorld+e.yyx)*3.1)-a); vec3 wn=normalize(vWNormal+gr*4.); normal=normalize((viewMatrix*vec4(wn,0.)).xyz); }` });
  }
  private cork(r: number, y: number) { const p: [number, number][] = [[0.01, -2.1], [r * 0.86, -2.1], [r * 0.9, -1.98], [r * 0.985, 0], [r * 1.02, 1.55], [r * 1.0, 1.78], [r * 0.95, 1.86], [0.01, 1.88]]; const g = new THREE.LatheGeometry(p.map((q) => new THREE.Vector2(q[0], q[1] + y)), 72); const m = new THREE.Mesh(g, this.wood('cork')); m.castShadow = m.receiveShadow = true; this.lidSolid.add(m); }
  private woodBase(r: number) { const R = r + 1.3, p = [[0.01, 0], [r + 0.05, 0], [r + 0.08, 0.28], [r + 0.5, 0.42], [R, 0.3], [R + 0.18, -0.05], [R + 0.05, -0.42], [R - 0.35, -0.62], [R - 0.2, -0.9], [R + 0.12, -1.1], [R + 0.1, -1.4], [0.01, -1.42]].reverse(); const m = new THREE.Mesh(new THREE.LatheGeometry(p.map((q) => new THREE.Vector2(q[0], q[1])), 96), this.wood('wood')); m.castShadow = m.receiveShadow = true; this.solid.add(m); }
  /** Height of the table top below the container's floor. */
  get foot() { return this.w.con.lid === 'mesh' ? 3.4 : this.w.con.lid === 'dome' ? 1.42 : this.w.con.glass; }
  update(dt: number) {
    const e = this.w.env; if (Math.abs(e.clock - this.at) > 0.003) { this.at = e.clock; for (let i = 0; i < WU * WV; i++) { this.data[i * 4] = Math.min(255, (e.wallW[i] / 0.022) * 255); this.data[i * 4 + 1] = Math.min(255, e.algae[i] * 260); this.data[i * 4 + 3] = 255; } this.tex.needsUpdate = true; }
    if (this.w.con.lid !== 'none' && this.w.con.lid !== 'mesh') { const target = e.set.lid * (this.w.con.lid === 'cork' ? 3.4 : 2.2); this.lidY += (target - this.lidY) * Math.min(1, dt * 3); for (const g of [this.lid, this.lidSolid]) { g.position.y = this.lidY; g.rotation.z = this.lidY * 0.035; } }
  }
  dispose() { this.tex.dispose(); for (const g of [this.clear, this.solid]) g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } }); }
}
