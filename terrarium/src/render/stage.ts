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
  ground!: GroundView; decor!: DecorView; glass!: GlassView; plants!: PlantView; creatures!: CreatureView; litter!: LitterView; private fields!: Fields; private water = makeWaterMaterial(); private sun = new THREE.DirectionalLight(0xffffff, 5); private table!: THREE.Mesh; private pmrem: THREE.PMREMGenerator; private envRT = new Map<SceneId, THREE.Texture>(); private time = 0; private tickN = 0;
  /** Container size compared with the tank: the table, sun and focus all follow it. */
  private big = { value: 1 };
  world!: World; scale = 1; dof = 1; private frames: number[] = []; private css = { w: 1, h: 1 };
  /** Governor: resolution multiplier that keeps the frame rate up on slow devices. */
  dynamic = 1; governed = true; private slow = 0;
  constructor(canvas: HTMLCanvasElement, public as: Assets, id: QualityId) {
    this.q = QUALITY[id]; patchThree(this.q.shadowTaps); this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false }); const r = this.renderer; r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace; r.shadowMap.enabled = true; r.shadowMap.type = THREE.BasicShadowMap; r.info.autoReset = false;
    this.pmrem = new THREE.PMREMGenerator(r); this.rig = new CameraRig(canvas); this.pipe = new Pipeline(r, this.q); this.rig.onCut = () => { this.pipe.fresh = true; }; this.sun.castShadow = true; this.sun.shadow.mapSize.set(this.q.shadow, this.q.shadow); this.solid.add(this.sun, this.sun.target); this.backdrop();
  }
  private backdrop() {
    const m = new THREE.ShaderMaterial({ uniforms: shared, side: THREE.BackSide, depthWrite: false, vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); gl_Position=p.xyww; }', fragmentShader: `precision highp float; varying vec3 vD; ${ENV_GLSL} void main(){ gl_FragColor=vec4(envSoft(normalize(vD),1.9)*1.7,1.); }` });
    const s = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), m); s.frustumCulled = false; s.renderOrder = -10; this.solid.add(s);
    const T = this.as.tex.wood, g = new THREE.CircleGeometry(150, 96); g.rotateX(-Math.PI / 2); // a table top that dissolves into the backdrop
    const tm = hook(new THREE.MeshStandardMaterial({ roughness: 0.5, side: THREE.DoubleSide }), { key: 'table', uniforms: { ...shared, uBig: this.big, tA: { value: T.c }, tN: { value: T.n } }, fragPars: `uniform float uBig; uniform sampler2D tA,tN; ${ENV_GLSL}`, color: 'vec2 tp=vWorld.xz*.021/pow(uBig,.7)+.13; vec3 tc=texture2D(tA,tp).rgb; float tl=dot(tc,vec3(.3,.55,.15)); diffuseColor.rgb=mix(tc,vec3(tl)*vec3(1.42,.97,.60),.8)*.95;', rough: 'roughnessFactor=.5+.1*vnoise(vWorld*.23)+(1.-tc.r)*.12;', normal: '{ vec2 k=(texture2D(tN,tp).xy*2.-1.)*.55; normal=normalize((viewMatrix*vec4(normalize(vec3(k.x*.5,1.,-k.y*.5)),0.)).xyz); }', end: '{ float r=length(vWorld.xz); vec3 dv=normalize(vWorld-cameraPosition); gl_FragColor.rgb=mix(gl_FragColor.rgb,envSoft(normalize(vec3(dv.x,max(dv.y,-.02)*.5,dv.z)),2.4)*1.7,smoothstep(34.,uBig>1.5?84.:125.,r/uBig)); }' });
    this.table = new THREE.Mesh(g, tm); this.table.receiveShadow = true; this.solid.add(this.table);
  }
  async setScene(id: SceneId) { this.scene = id; const t = await this.as.env(id), s = SCENES[id]; shared.uEnv.value = t; shared.uEnvRot.value = s.rot; let e = this.envRT.get(id); if (!e) { e = this.pmrem.fromEquirectangular(t).texture; this.envRT.set(id, e); } this.solid.environment = e; this.solid.environmentRotation.set(0, s.rot, 0); }
  setWorld(w: World) {
    if (this.world) this.dropWorld(); this.world = w; const c = w.con; this.big.value = scaleOfCon(c); this.table.scale.setScalar(this.big.value); this.fields = new Fields(w); this.ground = new GroundView(w, this.as, this.q, this.water); this.decor = new DecorView(w, this.as, this.q); this.glass = new GlassView(w, this.as); this.plants = new PlantView(w, this.as, this.q, this.ground); this.litter = new LitterView(w, this.as); this.creatures = new CreatureView(w, this.as, this.q);
    this.solid.add(this.ground.group, this.decor.group, this.glass.solid, this.plants.group, this.litter.group, this.creatures.group); this.clear.add(this.ground.water, this.glass.clear); this.table.position.y = -this.glass.foot - 0.01; const R = Math.hypot(halfX(c), c.d / 2) + 1.5, cam = this.sun.shadow.camera; const S = Math.max(R, c.height * 0.62) * 1.12; cam.left = cam.bottom = -S; cam.right = cam.top = S; cam.near = 10; cam.far = 10 + 120 * this.big.value; cam.updateProjectionMatrix(); this.sun.shadow.radius = 1; this.sun.shadow.bias = -0.0009; this.sun.shadow.normalBias = 0.02; this.sun.target.position.set(0, c.height * 0.36, 0); this.pipe.fresh = true; this.rig.frame(halfX(c), c.height, w.env.wallBase, c.birds ? 1.56 : c.shape === 'box' ? 1.42 : 1.22);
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
  private govern(dt: number) { this.frames.push(dt); if (this.frames.length < 40) return; const s = [...this.frames].sort((a, b) => a - b)[20]; this.frames.length = 0; if (s > 0.029 && this.dynamic > 0.5) { if (++this.slow > 1) { this.dynamic = Math.max(0.5, this.dynamic * 0.87); this.resize(this.css.w, this.css.h); this.slow = 0; } } else if (s < 0.0175 && this.dynamic < 1) { if (--this.slow < -5) { this.dynamic = Math.min(1, this.dynamic * 1.08); this.resize(this.css.w, this.css.h); this.slow = 0; } } else this.slow = 0; }
  private ray = new THREE.Raycaster(); get caster() { return this.ray; }
  rayAt(x: number, y: number) { const r = this.renderer.domElement.getBoundingClientRect(); this.ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.rig.cam); return this.ray.ray; }
  /** Where a screen point meets the ground, rocks included. */
  groundAt(x: number, y: number): THREE.Vector3 | null {
    const r = this.rayAt(x, y), t = this.world.ter, c = this.world.con, p = new THREE.Vector3(), X = halfX(c), Z = c.shape === 'box' ? c.d / 2 : X; let last = 1e9;
    for (let d = Math.max(0, this.rig.dist - 45 * this.big.value); d < this.rig.dist + 60 * this.big.value; d += 0.1 * this.big.value) { p.copy(r.origin).addScaledVector(r.direction, d); if (p.y > c.height + 1) continue; const inside = c.shape === 'box' ? Math.abs(p.x) < X && Math.abs(p.z) < Z : Math.hypot(p.x, p.z) < X - 0.05; if (!inside) continue; const g = p.y - t.top(p.x, p.z); if (g <= 0) { if (last > 3 && g < -0.8) { p.y = t.top(p.x, p.z); } return p; } last = g; } return null;
  }
  snapshot(w: number, h: number): string { const src = this.renderer.domElement, c = document.createElement('canvas'); c.width = w; c.height = h; const k = Math.max(w / src.width, h / src.height); c.getContext('2d')!.drawImage(src, (w - src.width * k) / 2, (h - src.height * k) / 2, src.width * k, src.height * k); return c.toDataURL('image/jpeg', 0.82); }
}
