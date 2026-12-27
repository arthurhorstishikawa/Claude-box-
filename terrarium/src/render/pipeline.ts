/**
 * Frame pipeline. Opaque scene in HDR → ambient occlusion with one bounce of coloured light → glass and water
 * refracting that image → depth of field, bloom → film response and grade.
 */
import * as THREE from 'three';
import { Quality } from './quality';

const VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`;
const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); tri.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
const cam0 = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

class Pass {
  scene = new THREE.Scene(); mat: THREE.ShaderMaterial;
  constructor(frag: string, uniforms: Record<string, THREE.IUniform>, defines: Record<string, unknown> = {}) {
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: `varying vec2 vUv;\n${frag}`, uniforms, defines, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    const m = new THREE.Mesh(tri, this.mat); m.frustumCulled = false; this.scene.add(m);
  }
  render(r: THREE.WebGLRenderer, to: THREE.WebGLRenderTarget | null) { r.setRenderTarget(to); r.render(this.scene, cam0); }
}
const U = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { value: v }])) as Record<string, THREE.IUniform>;
const DEPTH = /* glsl */ `uniform sampler2D tDepth; uniform vec4 uProj; uniform vec2 uNF;
float lin(vec2 uv){ float z=texture2D(tDepth,uv).x*2.-1.; return 2.*uNF.x*uNF.y/(uNF.y+uNF.x-z*(uNF.y-uNF.x)); }
vec3 vpos(vec2 uv){ float d=lin(uv); return vec3((uv*2.-1.+uProj.zw)*uProj.xy*d,-d); }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }`;

const AO = /* glsl */ `${DEPTH}
uniform sampler2D tColor; uniform vec2 uPx; uniform float uRadius;
void main(){
  vec3 p=vpos(vUv); if(-p.z>uNF.y*.9){ gl_FragColor=vec4(0.,0.,0.,1.); return; }
  vec3 dx1=vpos(vUv+vec2(uPx.x,0.))-p, dx2=p-vpos(vUv-vec2(uPx.x,0.)), dy1=vpos(vUv+vec2(0.,uPx.y))-p, dy2=p-vpos(vUv-vec2(0.,uPx.y));
  vec3 n=normalize(cross(abs(dx1.z)<abs(dx2.z)?dx1:dx2, abs(dy1.z)<abs(dy2.z)?dy1:dy2));
  float rot=ign(gl_FragCoord.xy)*6.2831853, occ=0.; vec3 gi=vec3(0.);
  float rs=clamp(uRadius/(-p.z*uProj.y*2.),uPx.y*3.,.16);
  for(int i=0;i<SAMPLES;i++){
    float t=(float(i)+.5+.5*fract(rot))/float(SAMPLES), a=float(i)*2.3999632+rot; vec2 q=vUv+vec2(cos(a)*uProj.y/uProj.x,sin(a))*rs*t*t*1.1+vec2(0.);
    vec3 v=vpos(q)-p; float d2=dot(v,v), vn=dot(v,n), near=max(0.,1.-d2/(uRadius*uRadius)), o=max(0.,vn-.012*-p.z*.05-.004)/(sqrt(d2)+.01)*near; occ+=o;
    if(o>.03) gi+=min(textureLod(tColor,q,2.).rgb,vec3(3.))*o;
  }
  float k=1./float(SAMPLES); gl_FragColor=vec4(gi*k*1.6, pow(clamp(1.-occ*k*2.3,0.,1.),1.35));
}`;
const BLUR = /* glsl */ `${DEPTH} uniform sampler2D tAo; uniform vec2 uDir;
void main(){ float d=lin(vUv); vec4 s=texture2D(tAo,vUv); float w=1.;
  for(int i=-3;i<=3;i++){ if(i==0) continue; vec2 q=vUv+uDir*float(i); float k=exp(-float(i*i)*.12)*max(0.,1.-abs(lin(q)-d)/(d*.012+.05)); s+=texture2D(tAo,q)*k; w+=k; } gl_FragColor=s/w; }`;
const COMP = /* glsl */ `uniform sampler2D tColor; uniform sampler2D tAo; uniform float uAo;
void main(){ vec3 c=texture2D(tColor,vUv).rgb; if(uAo>0.){ vec4 a=texture2D(tAo,vUv); float l=dot(c,vec3(.25,.6,.15)), ao=mix(1.,a.a,uAo*(1.-.45*smoothstep(.5,2.2,l)));
  vec3 tint=c/(l+.12); vec3 m=max(vec3(ao),ao*(ao*(ao*(tint*.35)-tint*.25)+.95)); c=c*m+a.rgb*tint*.42*uAo; } gl_FragColor=vec4(min(c,vec3(60.)),1.); }`;
const MERGE = /* glsl */ `${DEPTH} uniform sampler2D tScene; uniform sampler2D tGlass; uniform sampler2D tFocus; uniform vec3 uFocus;
void main(){ float F0=clamp(texture2D(tFocus,vec2(.5)).r,uFocus.x*.45,uFocus.x*1.35); vec4 g=texture2D(tGlass,vUv); vec3 c=min(texture2D(tScene,vUv).rgb,vec3(60.))*(1.-g.a)+g.rgb; float d=lin(vUv); float coc=clamp((1./F0-1./min(d,F0*5.))*uFocus.y,-uFocus.z*.6,uFocus.z); gl_FragColor=vec4(max(c,vec3(0.)),coc); }`;
// Autofocus: nearest-weighted depth around the centre of the frame, eased over time by blending into one pixel
const AF = /* glsl */ `${DEPTH} uniform float uRate; uniform float uWant; void main(){ float s=0.,w=0.; for(int i=0;i<24;i++){ float r=sqrt((float(i)+.5)/24.)*.09,a=float(i)*2.3999632; float d=lin(vec2(.5)-.5*uProj.zw+vec2(cos(a),sin(a))*r); float k=1./(d*d); s+=d*k; w+=k; } float f=uWant>0.?uWant:s/w; gl_FragColor=vec4(f,0.,0.,uRate); }`;
const DOF = /* glsl */ `uniform sampler2D tScene; uniform vec2 uPx; float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
uniform float uMax;
void main(){ vec4 c=texture2D(tScene,vUv); float own=c.a; vec3 s=min(c.rgb,vec3(12.)); float w=1., rot=ign(gl_FragCoord.xy)*6.2831853, nearA=0.;
  for(int i=0;i<TAPS;i++){ float r=sqrt((float(i)+.5)/float(TAPS))*uMax, a=float(i)*2.3999632+rot; vec4 q=texture2D(tScene,vUv+vec2(cos(a),sin(a))*r*uPx); float k=q.a, reach=k<0.?-k:min(k,max(own,0.)+.6); float m=smoothstep(r-1.,r+1.,reach); vec3 col=min(q.rgb,vec3(12.)); m*=1.+dot(col,vec3(.06)); s+=col*m; w+=m; if(k<0.) nearA+=m; }
  gl_FragColor=vec4(s/w,clamp(max(smoothstep(.7,2.2,abs(own)),nearA/float(TAPS)*2.5),0.,1.)); }`;
const DOWN = /* glsl */ `uniform sampler2D t; uniform vec2 uPx; uniform float uFirst;
vec3 S(vec2 o){ vec3 c=texture2D(t,vUv+o*uPx).rgb; if(uFirst>.5){ c=min(c,vec3(24.)); float l=max(c.r,max(c.g,c.b)); c*=max(0.,l-1.05)/(l+.4); } return c; }
void main(){ vec3 a=S(vec2(-1.,-1.))+S(vec2(1.,-1.))+S(vec2(-1.,1.))+S(vec2(1.,1.)); vec3 b=S(vec2(-2.,0.))+S(vec2(2.,0.))+S(vec2(0.,-2.))+S(vec2(0.,2.)); gl_FragColor=vec4(a*.15+b*.075+S(vec2(0.))*.1,1.); }`;
const UP = /* glsl */ `uniform sampler2D t; uniform sampler2D tBase; uniform vec2 uPx;
void main(){ vec3 s=vec3(0.); for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) s+=texture2D(t,vUv+vec2(float(x),float(y))*uPx).rgb*(x==0?2.:1.)*(y==0?2.:1.); gl_FragColor=vec4(texture2D(tBase,vUv).rgb+s/16.*.85,1.); }`;
const FINAL = /* glsl */ `uniform sampler2D tScene; uniform sampler2D tDof; uniform sampler2D tBloom; uniform float uDof; uniform float uBloom; uniform float uExp; uniform float uTime; uniform float uNight; uniform float uAspect; uniform vec2 uPx; uniform float uWarm;
// AgX display transform (Troy Sobotka), with a punchier look
vec3 agx(vec3 v){
  const mat3 I=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104);
  const mat3 O=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116);
  v=I*v; v=clamp((log2(max(v,vec3(1e-10)))+12.47393)/16.5,0.,1.);
  vec3 a=v*v,b=a*a; v=15.5*b*a-40.14*b*v+31.96*b-6.868*a*v+.4298*a+.1191*v-.00232;
  float l=dot(v,vec3(.2126,.7152,.0722)); v=max(l+(pow(max(v,vec3(0.)),vec3(1.24))*1.05-l)*1.2,vec3(0.));
  return clamp(O*v,0.,1.); }
void main(){
  vec2 q=vUv-.5; float r2=dot(q*vec2(uAspect>1.?1.:uAspect*1.15,1.),q*vec2(uAspect>1.?1.:uAspect*1.15,1.)); vec2 ca=q*r2*.0035;
  vec3 c=vec3(texture2D(tScene,vUv+ca).r,texture2D(tScene,vUv).g,texture2D(tScene,vUv-ca).b);
  if(uDof>.5){ vec4 d=texture2D(tDof,vUv); c=mix(c,d.rgb,d.a); }
  c+=texture2D(tBloom,vUv).rgb*uBloom; c*=uExp*(1.-r2*.85);
  c*=mix(vec3(1.),vec3(1.05,1.,.93),uWarm); float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(c,l*vec3(.72,.86,1.16),uNight*.5*(1.-smoothstep(.05,1.2,l)));
  c=agx(c); // stored values are already display-referred
  c+=(fract(sin(dot(gl_FragCoord.xy+fract(uTime)*61.,vec2(12.9898,78.233)))*43758.5453)-.5)*.018*(1.-.6*l);
  gl_FragColor=vec4(c,1.); }`;

export class Pipeline {
  color!: THREE.WebGLRenderTarget; scene!: THREE.WebGLRenderTarget; glass!: THREE.WebGLRenderTarget; merged!: THREE.WebGLRenderTarget;
  private aoA!: THREE.WebGLRenderTarget; private aoB!: THREE.WebGLRenderTarget; private dofT!: THREE.WebGLRenderTarget; private mips: THREE.WebGLRenderTarget[] = [];
  private ao: Pass; private blur: Pass; private comp: Pass; private merge: Pass; private dof: Pass; private down: Pass; private up: Pass; private fin: Pass; private af: Pass; private afT: THREE.WebGLRenderTarget; /** Known distance to keep sharp, or 0 to focus on whatever is in the middle. */ lock = 0; fresh = true;
  /** Set each frame by the stage. */
  private made = ''; exposure = 1; night = 0; warm = 0.4; focus = 40; aperture = 1; w = 1; h = 1;
  constructor(private r: THREE.WebGLRenderer, public q: Quality) {
    const d = { tDepth: null, uProj: new THREE.Vector4(), uNF: new THREE.Vector2() };
    this.ao = new Pass(AO, U({ ...d, tColor: null, uPx: new THREE.Vector2(), uRadius: 1.5 }), { SAMPLES: Math.max(4, q.aoSamples) }); this.blur = new Pass(BLUR, U({ ...d, tAo: null, uDir: new THREE.Vector2() }));
    this.comp = new Pass(COMP, U({ tColor: null, tAo: null, uAo: 1 })); this.merge = new Pass(MERGE, U({ ...d, tScene: null, tGlass: null, uFocus: new THREE.Vector3(), tFocus: null })); this.af = new Pass(AF, U({ ...d, uRate: 1, uWant: 0 })); this.af.mat.transparent = true; this.af.mat.blending = THREE.NormalBlending; this.afT = this.rt(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.dof = new Pass(DOF, U({ tScene: null, uPx: new THREE.Vector2(), uMax: 10 }), { TAPS: q.dofTaps || 1 }); this.down = new Pass(DOWN, U({ t: null, uPx: new THREE.Vector2(), uFirst: 0 })); this.up = new Pass(UP, U({ t: null, tBase: null, uPx: new THREE.Vector2() }));
    this.fin = new Pass(FINAL, U({ tScene: null, tDof: null, tBloom: null, uDof: 0, uBloom: 0.35, uExp: 1, uTime: 0, uNight: 0, uAspect: 1, uPx: new THREE.Vector2(), uWarm: 0.4 }));
  }
  private rt(w: number, h: number, o: THREE.RenderTargetOptions = {}) { return new THREE.WebGLRenderTarget(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)), { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o }); }
  setSize(w: number, h: number) {
    if (w === this.w && h === this.h && this.made === `${this.q.msaa}${this.q.ao}`) return; this.dispose(); this.w = w; this.h = h; const q = this.q;
    this.color = this.rt(w, h, { depthBuffer: true, samples: q.msaa, ...(q.ao ? {} : { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }) }); this.made = `${q.msaa}${q.ao}`; this.color.depthTexture = new THREE.DepthTexture(this.color.width, this.color.height, THREE.UnsignedIntType);
    this.scene = q.ao ? this.rt(w, h, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }) : this.color; /* nothing to composite: the glass refracts the plain image */ this.glass = this.rt(w, h, { samples: q.msaa }); this.merged = this.rt(w, h);
    const a = q.aoScale; this.aoA = this.rt(w * a, h * a); this.aoB = this.rt(w * a, h * a); this.dofT = this.rt(w / 2, h / 2); this.mips = []; for (let i = 1; i <= 6; i++) this.mips.push(this.rt(w / 2 ** i, h / 2 ** i));
  }
  dispose() { for (const t of [this.color, this.scene, this.glass, this.merged, this.aoA, this.aoB, this.dofT, ...this.mips]) if (t) { t.depthTexture?.dispose(); t.dispose(); } }
  private camera(p: Pass, c: THREE.PerspectiveCamera) { const u = p.mat.uniforms, t = Math.tan((c.fov * Math.PI) / 360); u.tDepth.value = this.color.depthTexture; (u.uProj.value as THREE.Vector4).set(t * c.aspect, t, c.projectionMatrix.elements[8], c.projectionMatrix.elements[9]); (u.uNF.value as THREE.Vector2).set(c.near, c.far); }
  render(solid: THREE.Scene, clear: THREE.Scene, cam: THREE.PerspectiveCamera, time: number, to: THREE.WebGLRenderTarget | null = null) {
    const { r, q } = this; r.autoClear = true; r.setRenderTarget(this.color); r.render(solid, cam);
    if (q.ao) {
      // last frame's composite supplies the bounced light, so the mip chain is already there
      this.camera(this.ao, cam); let u = this.ao.mat.uniforms; u.tColor.value = this.scene.texture; u.uPx.value.set(1 / this.color.width, 1 / this.color.height); this.ao.render(r, this.aoA);
      this.camera(this.blur, cam); u = this.blur.mat.uniforms; u.tAo.value = this.aoA.texture; u.uDir.value.set(1 / this.aoA.width, 0); this.blur.render(r, this.aoB); u.tAo.value = this.aoB.texture; u.uDir.value.set(0, 1 / this.aoA.height); this.blur.render(r, this.aoA);
    }
    let u = this.comp.mat.uniforms; if (q.ao) { u.tColor.value = this.color.texture; u.tAo.value = this.aoA.texture; this.comp.render(r, this.scene); }
    r.setClearColor(0, 0); r.setRenderTarget(this.glass); r.clear(); r.render(clear, cam);
    this.camera(this.af, cam); u = this.af.mat.uniforms; u.uRate.value = this.fresh ? 1 : 0.14; u.uWant.value = this.lock; this.fresh = false; r.autoClear = false; this.af.render(r, this.afT); r.autoClear = true;
    this.merge.mat.uniforms.tFocus.value = this.afT.texture; this.camera(this.merge, cam); u = this.merge.mat.uniforms; u.tScene.value = this.scene.texture; u.tGlass.value = this.glass.texture; const px = this.h / 1080; u.uFocus.value.set(this.focus, this.aperture * this.focus * 26 * px, 15 * px); this.merge.render(r, this.merged);
    if (q.dofTaps) { u = this.dof.mat.uniforms; u.tScene.value = this.merged.texture; u.uPx.value.set(1 / this.w, 1 / this.h); u.uMax.value = 15 * px; this.dof.render(r, this.dofT); }
    let src: THREE.Texture = this.merged.texture, sw = this.w, sh = this.h; this.mips.forEach((m, i) => { u = this.down.mat.uniforms; u.t.value = src; u.uPx.value.set(1 / sw, 1 / sh); u.uFirst.value = i ? 0 : 1; this.down.render(r, m); src = m.texture; sw = m.width; sh = m.height; });
    // Accumulate upward; each step needs its own target, so the two smaller chains share the glass-pass sizes
    if (!this.ups.length || this.ups[0].width !== this.mips[0].width) { this.ups.forEach((t) => t.dispose()); this.ups = this.mips.slice(0, -1).map((m) => this.rt(m.width, m.height)); }
    let top = this.mips[this.mips.length - 1]; for (let i = this.mips.length - 2; i >= 0; i--) { u = this.up.mat.uniforms; u.t.value = top.texture; u.tBase.value = this.mips[i].texture; u.uPx.value.set(1 / top.width, 1 / top.height); this.up.render(r, this.ups[i]); top = this.ups[i]; }
    u = this.fin.mat.uniforms; u.tScene.value = this.merged.texture; u.tDof.value = this.dofT.texture; u.tBloom.value = top.texture; u.uDof.value = q.dofTaps ? 1 : 0; u.uExp.value = this.exposure; u.uTime.value = time; u.uNight.value = this.night; u.uAspect.value = this.w / this.h; u.uWarm.value = this.warm; this.fin.render(r, to);
  }
  private ups: THREE.WebGLRenderTarget[] = [];
}
