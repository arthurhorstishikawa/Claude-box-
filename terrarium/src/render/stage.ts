/** Puts a World on screen. It only reads the simulation; it never changes it. */
import * as THREE from 'three';
import { World } from '../sim/world';
import { halfX, scaleOfCon } from '../sim/container';
import { clamp, lerp, smooth } from '../sim/rng';
import { Assets } from './assets';
import { CameraRig } from './camera';
import { DecorView, Fields, GroundView } from './ground';
import { GlassView, makeWaterMaterial, refractUniforms } from './glass';
import { Pipeline } from './pipeline';
import { QUALITY, Quality, QualityId } from './quality';
import { ENV_GLSL, hook, patchThree, shared } from './shaders';
import { PlantView } from './plantsView';
import { CreatureView } from './creatures';
import { LitterView } from './litterView';

export type SceneId = 'forest' | 'apartment' | 'studio' | 'dawn';
/** Each backdrop: a photograph, where its main light comes from, and how bright it is. */
export const SCENES: Record<SceneId, { name: string; rot: number; sun: [number, number]; col: number; power: number; env: number; exp: number; warm: number }> = {
  forest: { name: 'Woodland', rot: 1.2, sun: [1.95, 0.84], col: 0xfff0d4, power: 7.2, env: 1.0, exp: 1.12, warm: 0.35 },
  apartment: { name: 'Window sill', rot: 1.61, sun: [2.3, 0.72], col: 0xffecd0, power: 6.6, env: 0.85, exp: 1.05, warm: 0.5 },
  studio: { name: 'Studio', rot: 0.43, sun: [0.9, 0.95], col: 0xffffff, power: 5.2, env: 0.5, exp: 0.86, warm: 0 },
  dawn: { name: 'Dawn', rot: 1.73, sun: [2.5, 0.5], col: 0xffd2a4, power: 6.8, env: 0.75, exp: 0.95, warm: 0.7 },
};

export class Stage {
  solid = new THREE.Scene(); clear = new THREE.Scene(); renderer: THREE.WebGLRenderer; rig: CameraRig; pipe!: Pipeline; q: Quality; scene: SceneId = 'forest';
  ground!: GroundView; decor!: DecorView; glass!: GlassView; plants!: PlantView; creatures!: CreatureView; litter!: LitterView; private fields!: Fields; private water!: THREE.Material; private sun = new THREE.DirectionalLight(0xffffff, 5); private table!: THREE.Mesh; private pmrem: THREE.PMREMGenerator; private envRT = new Map<SceneId, THREE.Texture>(); private time = 0; private tickN = 0;
  /** Container size compared with the tank: the table, sun and focus all follow it. */
  private big = { value: 1 };
  world!: World; scale = 1; dof = 1; private frames: number[] = []; private css = { w: 1, h: 1 };
  /** Governor: resolution multiplier that keeps the frame rate up on slow devices. */
  dynamic = 1; governed = true;
  constructor(canvas: HTMLCanvasElement, public as: Assets, private id: QualityId) {
    this.q = { ...QUALITY[id] }; patchThree(this.q.shadowTaps, id === 'low' || id === 'medium'); this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false }); const r = this.renderer; r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace; r.shadowMap.enabled = true; r.shadowMap.type = THREE.BasicShadowMap; r.info.autoReset = false;
    this.pmrem = new THREE.PMREMGenerator(r); this.rig = new CameraRig(canvas); this.pipe = new Pipeline(r, this.q); this.water = makeWaterMaterial(); this.rig.onCut = () => { this.pipe.fresh = true; }; this.sun.castShadow = true; this.sun.shadow.mapSize.set(this.q.shadow, this.q.shadow); this.solid.add(this.sun, this.sun.target); this.backdrop();
  }
  private backdrop() {
    const m = new THREE.ShaderMaterial({ uniforms: shared, side: THREE.BackSide, depthWrite: false, vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); gl_Position=p.xyww; }', fragmentShader: `precision highp float; varying vec3 vD; ${ENV_GLSL} void main(){ gl_FragColor=vec4(skySoft(normalize(vD))*1.7,1.); }` });
    const s = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), m); s.frustumCulled = false; s.renderOrder = 20; /* last, so only what still shows is painted */ this.solid.add(s);
    const T = this.as.tex.wood, g = new THREE.CircleGeometry(150, 96); g.rotateX(-Math.PI / 2); // a table top that dissolves into the backdrop
    const tm = hook(new THREE.MeshStandardMaterial({ roughness: 0.5, side: THREE.DoubleSide }), { key: 'table', uniforms: { ...shared, uBig: this.big, tA: { value: T.c }, tN: { value: T.n } }, fragPars: `uniform float uBig; uniform sampler2D tA,tN; ${ENV_GLSL}`, color: 'vec2 tp=vWorld.xz*.021/pow(uBig,.7)+.13; vec3 tc=texture2D(tA,tp).rgb; float tl=dot(tc,vec3(.3,.55,.15)); diffuseColor.rgb=mix(tc,vec3(tl)*vec3(1.42,.97,.60),.8)*.95;', rough: 'roughnessFactor=.5+.1*vnoise(vWorld*.23)+(1.-tc.r)*.12;', normal: '{ vec2 k=(texture2D(tN,tp).xy*2.-1.)*.55; normal=normalize((viewMatrix*vec4(normalize(vec3(k.x*.5,1.,-k.y*.5)),0.)).xyz); }', end: '{ float r=length(vWorld.xz); vec3 dv=normalize(vWorld-cameraPosition); gl_FragColor.rgb=mix(gl_FragColor.rgb,skySoft(normalize(vec3(dv.x,max(dv.y,-.02)*.5,dv.z)))*1.7,smoothstep(34.,uBig>1.5?84.:125.,r/uBig)); }' });
    this.table = new THREE.Mesh(g, tm); this.table.receiveShadow = true; this.table.renderOrder = 10; this.solid.add(this.table);
  }
  /** Blurs the surroundings once, so that the backdrop costs a single lookup per pixel. */
  private bake(env: THREE.Texture) {
    const r = this.renderer, t = this.sky ??= new THREE.WebGLRenderTarget(1024, 512, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }), m = new THREE.ShaderMaterial({ uniforms: { uEnv: { value: env }, uEnvRot: { value: 0 }, uEnvGain: { value: 1 }, uSky: { value: null } }, depthTest: false, vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: `varying vec2 vU; ${ENV_GLSL} void main(){ float a=(vU.x-.5)*6.2831853,e=(vU.y-.5)*3.14159265; gl_FragColor=vec4(envSoft(vec3(cos(a)*cos(e),sin(e),sin(a)*cos(e)),1.9),1.); }` });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m), s = new THREE.Scene(); q.frustumCulled = false; s.add(q); r.setRenderTarget(t); r.render(s, this.rig.cam); r.setRenderTarget(null); q.geometry.dispose(); m.dispose(); shared.uSky.value = t.texture;
  }
  private sky?: THREE.WebGLRenderTarget;
  async setScene(id: SceneId) { this.scene = id; const t = await this.as.env(id), s = SCENES[id]; shared.uEnv.value = t; this.bake(t); shared.uEnvRot.value = s.rot; let e = this.envRT.get(id); if (!e) { e = this.pmrem.fromEquirectangular(t).texture; this.envRT.set(id, e); } this.solid.environment = e; this.solid.environmentRotation.set(0, s.rot, 0); }
  setWorld(w: World) {
    if (this.world) this.dropWorld(); this.world = w; const c = w.con; this.big.value = scaleOfCon(c); this.table.scale.setScalar(this.big.value); this.fields = new Fields(w); this.ground = new GroundView(w, this.as, this.q, this.water); this.decor = new DecorView(w, this.as, this.q); this.glass = new GlassView(w, this.as); this.glass.light = this.lean; this.plants = new PlantView(w, this.as, this.q, this.ground); this.litter = new LitterView(w, this.as); this.creatures = new CreatureView(w, this.as, this.q);
    this.ground.group.traverse((o) => (o.renderOrder ||= 5)); this.solid.add(this.ground.group, this.decor.group, this.glass.solid, this.plants.group, this.litter.group, this.creatures.group); this.clear.add(this.ground.water, this.glass.clear); this.table.position.y = -this.glass.foot - 0.01; const R = Math.hypot(halfX(c), c.d / 2) + 1.5, cam = this.sun.shadow.camera; const S = Math.max(R, c.height * 0.62) * 1.12; cam.left = cam.bottom = -S; cam.right = cam.top = S; cam.near = 10; cam.far = 10 + 120 * this.big.value; cam.updateProjectionMatrix(); this.sun.shadow.radius = 1; this.sun.shadow.bias = -0.0009; this.sun.shadow.normalBias = 0.02; this.sun.target.position.set(0, c.height * 0.36, 0); this.pipe.fresh = true; this.rig.frame(halfX(c), c.height, w.env.wallBase, c.birds ? 1.56 : c.shape === 'box' ? 1.42 : 1.22);
  }
  private dropWorld() { this.solid.remove(this.ground.group, this.decor.group, this.glass.solid, this.plants.group, this.litter.group, this.creatures.group); this.clear.remove(this.ground.water, this.glass.clear); this.ground.dispose(); this.decor.dispose(); this.glass.dispose(); this.plants.dispose(); this.litter.dispose(); this.creatures.dispose(); this.fields.dispose(); }
  resize(w: number, h: number) { this.css = { w, h }; const k = Math.min(window.devicePixelRatio || 1, this.q.pixel) * this.scale * this.dynamic, W = Math.max(64, Math.round(w * k)), H = Math.max(64, Math.round(h * k)); this.renderer.setPixelRatio(1); this.renderer.setSize(W, H, false); this.pipe.setSize(W, H); this.rig.resize(w, h); refractUniforms.uRes.value.set(W, H); }
  private light() {
    const e = this.world.env, s = SCENES[this.scene], day = e.sun, L = 0.35 + 0.65 * e.set.light, t = (e.clock % 1) - 0.5, az = s.sun[0] + t * 0.9, el = s.sun[1] * (0.72 + 0.28 * day), low = 1 - smooth(0.1, 0.85, day), night = 1 - smooth(0, 0.35, day);
    const nAz = s.sun[0] + 1.7, a = night > 0.98 ? nAz : az, ev = night > 0.98 ? 0.95 : el; const d = shared.uSunDir.value.set(Math.sin(a) * Math.cos(ev), Math.sin(ev), Math.cos(a) * Math.cos(ev)); this.sun.position.copy(this.sun.target.position).addScaledVector(d, 70 * this.big.value);
    const col = this.sun.color.set(s.col).lerp(new THREE.Color(0xff9a52), low * 0.55 * (1 - night)); if (night > 0.98) col.set(0x9db8ff); this.sun.intensity = night > 0.98 ? 1.5 : s.power * L * smooth(0, 0.5, day); shared.uSunCol.value.copy(col).multiplyScalar(this.sun.intensity * 0.6);
    const eg = s.env * lerp(0.13, 0.42 + 0.58 * L, day); this.solid.environmentIntensity = eg; shared.uEnvGain.value = eg; this.pipe.night = night; this.pipe.warm = s.warm * (1 - night) + low * (1 - night) * 0.4; this.pipe.exposure = s.exp * lerp(2.7, 1, smooth(0, 0.6, day)) * lerp(1.25, 1, L);
  }
  /** \`alpha\` is how far we are between the last two simulation steps. */
  render(dt: number, alpha: number, speed: number) {
    this.time += dt; shared.uTime.value = this.time; this.rig.update(dt); this.light(); this.fields.update(); this.ground.update(); this.ground.detail(this.rig.dist); const sh = this.renderer.shadowMap; sh.autoUpdate = false; if (this.tickN++ % this.q.shadowEvery === 0 || this.rig.dist < 9) sh.needsUpdate = true; this.decor.update(); this.glass.update(dt); this.plants.update(this.rig.cam); this.litter.update(); this.creatures.height = this.css.h; this.creatures.update(dt, alpha, speed, this.rig.cam);
    const p = this.pipe; p.focus = Math.max(1, this.rig.dist); p.aperture = this.dof * clamp(1.15 - this.rig.dist / 130, 0.32 / Math.sqrt(this.big.value), 1.1); refractUniforms.tScene.value = p.scene.texture; refractUniforms.tSceneDepth.value = p.color.depthTexture; this.renderer.info.reset(); p.render(this.solid, this.clear, this.rig.cam, this.time);
    if (this.governed) this.govern(dt);
  }
  /** What has been given up to stay smooth, cheapest loss first: 1 depth of field, 2 ambient occlusion and the outer glass, 3 antialiasing, 4 frequent shadows. */
  trim = 0; private wait = 6; private good = 0; onTune: (() => void) | null = null;
  tune(trim: number, dynamic: number) {
    const full = QUALITY[this.id], q = this.q; this.trim = clamp(Math.round(trim), 0, 4); this.dynamic = clamp(dynamic, 0.4, 1);
    q.dofTaps = this.trim > 0 ? 0 : full.dofTaps; q.ao = this.trim > 1 ? false : full.ao; q.msaa = this.trim > 2 ? 0 : full.msaa; q.shadowEvery = this.trim > 3 ? 8 : full.shadowEvery; if (this.glass) this.glass.light = this.lean; this.resize(this.css.w, this.css.h); this.frames.length = 0; this.skip = 4;
  }
  get quality() { return this.id; }
  private get lean() { return this.trim > 1 || !QUALITY[this.id].ao; }
  /** Times real frames behind the loading screen and settles on what this device can carry, before anyone sees it. */
  calibrate() {
    const gl = this.renderer.getContext(), px = new Uint8Array(4), one = () => { const t = performance.now(); this.render(0.016, 1, 1); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - t; }, end = performance.now() + 2500, was = this.governed; this.governed = false; one();
    for (let round = 0; round < 6 && performance.now() < end; round++) { const a = one(), s = a > 60 ? a : Math.min(a, one(), one()), over = s / 15; if (over < 1.1) break; if (this.trim < 4) this.tune(this.trim + (over > 3 ? 4 : over > 1.7 ? 2 : 1), this.dynamic * clamp(1 / Math.sqrt(over), over > 3 ? 0.5 : 0.75, 1)); else if (this.dynamic > 0.4) this.tune(4, this.dynamic * clamp(1 / Math.sqrt(over), 0.5, 0.92)); else break; one(); }
    this.governed = was;
  }
  private skip = 4;
  /** Looks at a fifth of a second to a second at a time and answers in proportion, so that a slow phone is smooth almost at once. */
  private govern(dt: number) {
    if (this.skip > 0) { this.skip--; return; } this.frames.push(dt); const n = this.frames.length; let sum = 0; for (const f of this.frames) sum += f; if (n < 5 || (sum < 0.7 && n < 40)) return;
    const s = [...this.frames].sort((a, b) => a - b)[n >> 1], over = s / 0.0185; this.frames.length = 0;
    if (over > 1.18) { // spend resolution first while it is cheap to lose, then effects, then the rest of the resolution
      this.good = 0; this.wait = Math.min(120, this.wait * 2); let d = this.dynamic, t = this.trim; if (over > 3) { t += 3; d *= 0.6; } else if (over > 1.8) { t += 2; d *= 0.75; } else if (d > 0.8) d *= 0.86; else if (t < 4) t++; else d *= 0.86; if (t > this.trim || d < this.dynamic - 0.01) { if (this.trim < 4 || this.dynamic > 0.4) { this.tune(t, d); this.onTune?.(); } }
    } else if (over < 1.02 && (this.trim > 0 || this.dynamic < 1) && ++this.good > this.wait) { this.good = 0; if (this.dynamic < 0.8 || !this.trim) this.tune(this.trim, this.dynamic * 1.12); else this.tune(this.trim - 1, this.dynamic); this.onTune?.(); }
  }
  private ray = new THREE.Raycaster(); get caster() { return this.ray; }
  rayAt(x: number, y: number) { const r = this.renderer.domElement.getBoundingClientRect(); this.ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.rig.cam); return this.ray.ray; }
  /** Where a screen point meets the ground, rocks included. */
  groundAt(x: number, y: number): THREE.Vector3 | null {
    const r = this.rayAt(x, y), t = this.world.ter, c = this.world.con, p = new THREE.Vector3(), X = halfX(c), Z = c.shape === 'box' ? c.d / 2 : X; let last = 1e9;
    for (let d = Math.max(0, this.rig.dist - 45 * this.big.value); d < this.rig.dist + 60 * this.big.value; d += 0.1 * this.big.value) { p.copy(r.origin).addScaledVector(r.direction, d); if (p.y > c.height + 1) continue; const inside = c.shape === 'box' ? Math.abs(p.x) < X && Math.abs(p.z) < Z : Math.hypot(p.x, p.z) < X - 0.05; if (!inside) continue; const g = p.y - t.top(p.x, p.z); if (g <= 0) { if (last > 3 && g < -0.8) { p.y = t.top(p.x, p.z); } return p; } last = g; } return null;
  }
  snapshot(w: number, h: number): string { const src = this.renderer.domElement, c = document.createElement('canvas'); c.width = w; c.height = h; const k = Math.max(w / src.width, h / src.height); c.getContext('2d')!.drawImage(src, (w - src.width * k) / 2, (h - src.height * k) / 2, src.width * k, src.height * k); return c.toDataURL('image/jpeg', 0.82); }
}
