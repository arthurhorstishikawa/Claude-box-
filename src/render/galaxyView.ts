import * as THREE from 'three';
import { V3 } from '../core/vec3';
import type { Body } from '../physics/body';
import { toThree } from './units';
import { view } from './viewSettings';

/** Radius of the glow volume, in units of the halo edge. */
const RV = 0.55;

const VS = /* glsl */ `
  varying vec3 vRel;
  uniform float uUnit;
  void main(){
    vec4 w = modelMatrix * vec4(position, 1.0);
    // Camera-relative (the render origin is the camera), in units of the halo edge: in metres
    // the squared length (~10⁴²) would overflow 32-bit floats and normalize() return NaN.
    vRel = w.xyz * uUnit;
    vec4 clip = projectionMatrix * viewMatrix * w;
    // Pin to mid-depth (at ~10²¹ m z/w rounds past the far plane in 32-bit floats; depth testing
    // is off and the glow is drawn first, behind everything), and rescale the homogeneous vector
    // (same point): with w ~ 10²¹ perspective-correct interpolation underflows to NaN.
    clip.z = 0.0;
    gl_Position = clip * uUnit;
  }`;

const FS = /* glsl */ `
  varying vec3 vRel;
  uniform mat3 uToLocal;
  uniform vec3 uCam;
  uniform float uRv, uType, uArms, uTanP, uRc, uSeed, uPhase, uBright, uSteps;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)) + uSeed) * 43758.5453); }
  float vnoise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p){ return 0.5 * vnoise(p) + 0.3 * vnoise(p * 2.03 + 7.1) + 0.2 * vnoise(p * 4.07 + 3.3); }

  void main(){
    vec3 d = normalize(uToLocal * normalize(vRel));
    vec3 o = uCam;
    // The glow volume (a sphere): from the camera, or from where the ray enters it.
    float b = dot(o, d);
    float c = dot(o, o) - uRv * uRv;
    float disc = b * b - c;
    if (disc <= 0.0) discard;
    float sq = sqrt(disc);
    float t0 = max(-b - sq, 0.0), t1 = -b + sq;
    if (t1 <= 0.0) discard;

    bool spiral = uType < 0.5;
    bool dwarf = uType > 0.5 && uType < 1.5;
    // Disc scale length and thickness (units of the halo edge).
    float Rd = dwarf ? 0.12 : 0.11;
    float hz = dwarf ? 0.035 : 0.006;
    vec3 col = vec3(0.0);
    float tau = 0.0;

    if (uType < 1.5) {
      // March through the slab |z| < 5h where the disc's light and dust are.
      float H = 5.0 * hz;
      float a0 = t0, a1 = t1;
      if (abs(d.z) > 1e-6) {
        float za = (-H - o.z) / d.z, zb = (H - o.z) / d.z;
        a0 = max(a0, min(za, zb));
        a1 = min(a1, max(za, zb));
      } else if (abs(o.z) > H) a1 = a0;
      if (a1 > a0) {
        float dt = (a1 - a0) / uSteps;
        float t = a0 + dt * hash(gl_FragCoord.xy * 0.37);
        for (int i = 0; i < 48; i++) {
          if (float(i) >= uSteps) break;
          vec3 p = o + d * t;
          float R = length(p.xy);
          float th = atan(p.y, p.x) - uPhase;
          float vert = exp(-abs(p.z) / hz) / (2.0 * hz);
          float base = exp(-R / Rd) * vert;
          vec3 em;
          float dust;
          if (spiral) {
            // Logarithmic spiral arms (density waves) with star-forming knots strung along them.
            float psi = th - log(max(R, 1e-4) / uRc) / uTanP;
            float arm = pow(0.5 + 0.5 * cos(uArms * psi), 3.0);
            float knots = fbm(vec2(R * 60.0, psi * 5.0));
            float inner = smoothstep(0.6 * uRc, 2.0 * uRc, R);
            em = vec3(1.0, 0.9, 0.78) * 0.55 + (vec3(0.55, 0.72, 1.0) * (1.0 + 1.6 * knots) + vec3(1.0, 0.42, 0.62) * 5.0 * pow(knots, 7.0)) * arm * inner;
            // Dust lanes on the inner (leading) edge of each arm, in a thinner layer.
            float lane = pow(0.5 + 0.5 * cos(uArms * (psi + 0.45)), 4.0);
            dust = exp(-R / Rd) * exp(-abs(p.z) / (0.45 * hz)) / (0.9 * hz) * (0.25 + 1.6 * lane * inner) * (0.5 + fbm(p.xy * 80.0));
          } else {
            // Dwarf irregular: lumpy, blue, with scattered bright star-forming regions.
            float lump = fbm(p.xy * 26.0 + 3.0);
            em = vec3(0.72, 0.82, 1.0) * (0.4 + 1.8 * pow(lump, 2.0)) + vec3(1.0, 0.45, 0.65) * 4.0 * pow(lump, 8.0);
            dust = 0.05 * base;
          }
          col += em * base * exp(-tau) * dt;
          tau += 1.1 * dust * dt;
          t += dt;
        }
      }
    }

    // The spheroid (bulge, or the whole of an elliptical): a Sérsic profile, oblate, seen
    // through the disc's dust (the dark lane across an edge-on bulge).
    vec3 sc = vec3(1.0, 1.0, uType > 1.5 ? 1.35 : 1.6);
    vec3 os = o * sc, ds = d * sc;
    float tc = clamp(-dot(os, ds) / dot(ds, ds), t0, t1);
    float rp = length(os + ds * tc);
    float re = uType > 1.5 ? 0.07 : (dwarf ? 0.01 : 0.022);
    float amp = uType > 1.5 ? 0.9 : (dwarf ? 0.15 : 0.35);
    float bulge = amp * exp(-3.67 * (sqrt(rp / re) - 1.0));
    bulge = min(bulge, amp * 60.0);
    col += vec3(1.0, 0.84, 0.64) * bulge * exp(-0.5 * tau);

    gl_FragColor = vec4(col * uBright, 1.0);
  }`;

/**
 * The unresolved starlight of a galaxy — disc, spiral arms, star-forming knots, dust lanes and
 * bulge, or the smooth glow of an elliptical — drawn as a volume around its core. A back-faced
 * sphere covers it from outside and from within (where it becomes a band across the sky).
 */
export class GalaxyGlow {
  mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;

  constructor(private body: Body) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uToLocal: { value: new THREE.Matrix3() },
        uCam: { value: new THREE.Vector3() },
        uRv: { value: RV },
        uType: { value: 0 },
        uArms: { value: 2 },
        uTanP: { value: Math.tan(0.22) },
        uRc: { value: 0.04 },
        uSeed: { value: 0 },
        uPhase: { value: 0 },
        uBright: { value: 1 },
        uSteps: { value: 24 },
        uUnit: { value: 1 },
      },
      vertexShader: VS,
      fragmentShader: FS,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      transparent: true,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
  }

  /** Whether the camera is inside this galaxy's glow volume. */
  contains(camPos: V3): boolean {
    const g = this.body.galaxy;
    return !!g && camPos.distTo(this.body.pos) < RV * g.rt;
  }

  /** Place and set up for this frame (`exposure`: the eye's, for Realistic brightness). */
  update(camPos: V3, simTime: number, realistic: boolean, exposure: number): void {
    const b = this.body;
    const g = b.galaxy;
    this.mesh.visible = !!g;
    if (!g) return;
    this.mesh.scale.setScalar(RV * g.rt);
    this.mat.uniforms.uUnit.value = 1 / g.rt;
    // Galaxy frame: z along the disc's axis; fixed x so the pattern does not follow the
    // black hole's own spin.
    const z = b.spinAxis.clone().normalize();
    const x = b.primeRef.clone().addScaled(z, -b.primeRef.dot(z)).normalize();
    const y = z.cross(x);
    // Render-frame direction → galaxy-local: rows are the local axes in render coordinates.
    const X = toThree(x),
      Y = toThree(y),
      Z = toThree(z);
    (this.mat.uniforms.uToLocal.value as THREE.Matrix3).set(X.x, X.y, X.z, Y.x, Y.y, Y.z, Z.x, Z.y, Z.z);
    const rc = V3.sub(camPos, b.pos).scale(1 / g.rt);
    (this.mat.uniforms.uCam.value as THREE.Vector3).set(rc.dot(x), rc.dot(y), rc.dot(z));
    const u = this.mat.uniforms;
    u.uType.value = g.type === 'spiral' ? 0 : g.type === 'dwarf' ? 1 : 2;
    u.uArms.value = Math.max(1, g.arms);
    u.uTanP.value = Math.tan(Math.max(g.pitch, 0.05));
    u.uRc.value = g.rc / g.rt;
    u.uSeed.value = (g.seed % 997) * 0.731;
    // The arm pattern turns slowly (a density wave: about 1/4 of the stars' angular speed at
    // a quarter of the way out), so stars drift through the arms.
    const omegaP = g.v0 / (0.25 * g.rt) / 4;
    u.uPhase.value = (simTime * omegaP) % (2 * Math.PI);
    u.uSteps.value = view.quality === 'low' ? 14 : view.quality === 'high' ? 40 : 24;
    // Realistic: a faint smudge that needs dark-adapted eyes (it fades when a nearby star sets
    // the exposure); Enhanced: vivid.
    u.uBright.value = realistic ? 0.3 * Math.min(1, Math.max(exposure / 40, 0.02)) : 0.5;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
