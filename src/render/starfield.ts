import * as THREE from 'three';
import { Rng } from '../core/rng';
import { blackbodyRGB } from '../stars/blackbody';
import { eclipticFromRaDec } from '../sim/factory';
import { NOISE_GLSL } from './glsl';
import { toThreeDir } from './units';
import { view } from './viewSettings';
import { smoothstep } from '../core/math';

/**
 * Looking out through an atmosphere: extinction along the line of sight (Kasten–Young air
 * mass; the vertical optical depth per RGB channel comes from the planet's Rayleigh and haze
 * scattering), and scintillation — twinkling grows with air mass, and near the horizon
 * dispersion splits a star's colours so they flicker separately.
 */
const SKY_GLSL = /* glsl */ `
  uniform vec3 uUp; uniform vec3 uTau; uniform float uAtm; uniform float uTime;
  float airMass(vec3 d){
    float s = clamp(dot(d, uUp), -1.0, 1.0);
    float altD = max(degrees(asin(s)), 0.0);
    return 1.0 / (max(s, 0.0) + 0.50572 * pow(altD + 6.07995, -1.6364));
  }
  vec3 skyTransmission(vec3 d){
    if (uAtm <= 0.0) return vec3(1.0);
    return exp(-uTau * airMass(d));
  }
  vec3 starTwinkle(vec3 d, float ph){
    if (uAtm <= 0.0) return vec3(1.0);
    float X = airMass(d);
    vec3 T = exp(-uTau * X);
    float amp = min(0.1 * pow(X, 1.5), 0.8) * min(uAtm, 1.5);
    float t = uTime;
    float p = ph * 6.2832;
    float n = 0.5 * sin(t * 11.0 + p * 7.0) + 0.3 * sin(t * 23.7 + p * 13.0) + 0.2 * sin(t * 47.3 + p * 3.0);
    vec3 nc = vec3(sin(t * 17.0 + p * 5.0), sin(t * 19.3 + p * 9.0 + 1.0), sin(t * 21.1 + p * 11.0 + 2.0));
    vec3 f = 1.0 + amp * mix(vec3(n), nc, smoothstep(2.0, 8.0, X));
    return T * max(f, vec3(0.0));
  }
`;

/**
 * Background sky: ~12k procedural stars concentrated toward a Milky Way band, plus a diffuse
 * galactic glow with dust lanes. Brightness is physical in Realistic mode (only visible once
 * the eye dark-adapts) and boosted in Enhanced mode.
 */
/**
 * Faintest star visible against a sky of luminance B (cd/m²), after Schaefer (1993):
 * threshold illuminance I = c1·(1 + √(c2·B))², rods below ~1500 nL and cones above.
 */
export function skyLimitingMagnitude(B: number): number {
  if (!(B > 0)) return 99;
  const nL = B * 3.1416e5;
  const [c1, c2] = nL < 1500 ? [Math.pow(10, -9.8), Math.pow(10, -1.9)] : [Math.pow(10, -8.35), Math.pow(10, -5.9)];
  const I = c1 * Math.pow(1 + Math.sqrt(c2 * nL), 2);
  return -16.57 - 2.5 * Math.log10(I);
}

export class Starfield {
  group = new THREE.Group();
  private points: THREE.Points;
  private sky: THREE.Mesh;
  private starMat: THREE.ShaderMaterial;
  private skyMat: THREE.ShaderMaterial;
  /** Shared by the stars and the diffuse glow: the air the camera looks out through. */
  private atm = {
    uUp: { value: new THREE.Vector3(0, 1, 0) },
    uTau: { value: new THREE.Vector3() },
    uAtm: { value: 0 },
    uTime: { value: 0 },
  };
  /** Faintest star the sky's own brightness lets through (magnitude; 99 in space or a dark sky). */
  private skyLimit = 99;
  /** Hide the background Milky Way (inside a galaxy the sandbox draws itself). */
  hideBand = false;

  constructor() {
    const rng = new Rng(20261102);
    const n = 12000;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const mag = new Float32Array(n);
    const phase = new Float32Array(n);
    const gp = toThreeDir(eclipticFromRaDec(192.86, 27.13));
    const gc = toThreeDir(eclipticFromRaDec(266.4, -28.94));
    const gpV = new THREE.Vector3(gp[0], gp[1], gp[2]);
    const gcV = new THREE.Vector3(gc[0], gc[1], gc[2]);
    const tmp = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      // Concentrate fainter stars toward the galactic plane.
      let d: THREE.Vector3;
      // Real star counts: the number of stars brighter than m grows ~10^(0.47 m), so most are
      // faint (a handful brighter than magnitude 1, a few thousand to the naked-eye limit).
      const m = 7.2 + Math.log10(Math.max(rng.next(), 1e-9)) / 0.47;
      const planeBias = m > 4 ? 0.65 : 0.2;
      for (;;) {
        const z = rng.range(-1, 1);
        const a = rng.range(0, Math.PI * 2);
        const s = Math.sqrt(1 - z * z);
        d = tmp.set(s * Math.cos(a), z, s * Math.sin(a)).clone();
        const b = Math.abs(d.dot(gpV));
        if (rng.next() < 1 - planeBias * b) break;
      }
      pos[3 * i] = d.x;
      pos[3 * i + 1] = d.y;
      pos[3 * i + 2] = d.z;
      mag[i] = m;
      phase[i] = rng.next();
      const T = Math.exp(rng.range(Math.log(2800), Math.log(26000)) * 0.5 + Math.log(5200) * 0.5 * (rng.next() < 0.7 ? 1 : 1.12));
      const [r, g, b] = blackbodyRGB(T);
      col[3 * i] = r;
      col[3 * i + 1] = g;
      col[3 * i + 2] = b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('mag', new THREE.BufferAttribute(mag, 1));
    geo.setAttribute('phase', new THREE.BufferAttribute(phase, 1));
    this.starMat = new THREE.ShaderMaterial({
      uniforms: {
        uScale: { value: 1 },
        uPx: { value: 1 },
        uDist: { value: 1e18 },
        uRealistic: { value: 1 },
        ...this.atm,
      },
      vertexShader: /* glsl */ `
        attribute float mag; attribute vec3 color; attribute float phase;
        uniform float uScale, uPx, uDist, uRealistic;
        ${SKY_GLSL}
        varying vec3 vCol; varying float vSize; varying float vSigma; varying float vHalo;
        void main(){
          vec3 dir = normalize(position);
          // Flux relative to a magnitude-0 star, dimmed and reddened by the air it crosses and
          // flickering with atmospheric seeing (scintillation, stronger near the horizon).
          // (Enhanced mode compresses the range so faint stars still show.)
          float flux = pow(10.0, -0.4 * mag * (uRealistic > 0.5 ? 1.0 : 0.7));
          vec3 tw = starTwinkle(dir, phase);
          // Faint stars look white: colour vision needs more light than they give (only the
          // brightest few show their colour). Enhanced mode keeps every star's colour.
          float sat = uRealistic > 0.5 ? clamp((2.8 - mag) / 3.2, 0.12, 1.0) : 1.15;
          float lum = dot(color, vec3(0.2126, 0.7152, 0.0722));
          vec3 c = max(mix(vec3(lum), color, sat), vec3(0.0));
          // Total energy of the star on screen (display units × device pixels²).
          vec3 E = c * flux * uScale * tw * uPx * uPx;
          float Ey = dot(E, vec3(0.2126, 0.7152, 0.0722));
          // Point-spread function: a core about a pixel wide holding most of the light, plus a
          // faint wide halo (light scattered in the eye) that only shows for bright stars, so
          // they look bigger without the total light ever changing.
          vSigma = 0.62 * uPx;
          vHalo = 0.05;
          // Radius where the halo falls to ~1/200 of white (Moffat profile, beta = 2.5).
          float a = 1.6 * uPx;
          float k = Ey * vHalo * 1.5 / (3.14159 * a * a);
          float rH = a * sqrt(max(pow(max(k / 0.005, 1.0), 0.4) - 1.0, 0.0));
          float size = clamp(2.0 * max(3.0 * vSigma, rH) + 1.0, 2.0 * uPx, 48.0 * uPx);
          vSize = size;
          vCol = E;
          vec4 mv = modelViewMatrix * vec4(position * uDist, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_Position.z = gl_Position.w * 0.99999;
          gl_PointSize = size;
          if (Ey <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCol; varying float vSize; varying float vSigma; varying float vHalo;
        void main(){
          float r = length(gl_PointCoord - 0.5) * vSize;
          float s2 = vSigma * vSigma;
          float core = exp(-r * r / (2.0 * s2)) / (6.28318 * s2);
          float a = 1.6 * vSigma / 0.62;
          float halo = 1.5 / (3.14159 * a * a) * pow(1.0 + r * r / (a * a), -2.5);
          float I = (1.0 - vHalo) * core + vHalo * halo;
          // Fade the sprite's edge so its square never shows.
          I *= 1.0 - smoothstep(0.42, 0.5, r / vSize);
          gl_FragColor = vec4(vCol * I, 1.0);
        }`,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      // Depth-tested so planets hide the stars behind them (points sit just inside the far plane).
      depthTest: true,
      transparent: true,
    });
    this.points = new THREE.Points(geo, this.starMat);
    this.points.frustumCulled = false;
    this.points.renderOrder = -20;
    this.group.add(this.points);

    this.skyMat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 1 }, uGalPole: { value: gpV }, uGalCenter: { value: gcV }, uProjInv: { value: new THREE.Matrix4() }, uCamRot: { value: new THREE.Matrix3() }, ...this.atm },
      // A full-screen pass: each pixel's view direction comes from the inverse projection, so
      // the sky stays smooth at any distance (a giant sky sphere broke into flat facets).
      vertexShader: /* glsl */ `
        uniform mat4 uProjInv; uniform mat3 uCamRot;
        varying vec3 vDir;
        void main(){
          vec4 v = uProjInv * vec4(position.xy, -1.0, 1.0); // near plane: finite even with a 1e21 m far plane
          vDir = uCamRot * (v.xyz / v.w);
          gl_Position = vec4(position.xy, 1.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uScale; uniform vec3 uGalPole; uniform vec3 uGalCenter;
        varying vec3 vDir;
        ${NOISE_GLSL}
        ${SKY_GLSL}
        void main(){
          vec3 d = normalize(vDir);
          float b = dot(d, uGalPole);
          float band = exp(-b * b / 0.012) + 0.35 * exp(-b * b / 0.06);
          float bulge = exp(-pow(acos(clamp(dot(d, uGalCenter), -1.0, 1.0)), 2.0) / 0.12);
          float n = fbm3(d * 6.0, 5) * 0.5 + 0.5;
          float dust = smoothstep(0.35, 0.75, fbm3(d * 9.0 + 3.0, 5) * 0.5 + 0.5) * exp(-b * b / 0.004);
          float glow = (band * (0.55 + 0.6 * n) + 1.6 * bulge * (0.6 + 0.4 * n)) * (1.0 - 0.75 * dust);
          vec3 col = mix(vec3(0.75, 0.78, 0.95), vec3(1.0, 0.86, 0.66), clamp(bulge * 1.4, 0.0, 1.0));
          gl_FragColor = vec4(col * glow * uScale * skyTransmission(d), 1.0);
        }`,
      depthWrite: false,
      depthTest: false,
    });
    this.sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -30;
    this.group.add(this.sky);
  }

  /**
   * Set the air the camera looks out through: local zenith (render frame), vertical optical
   * depth per channel above the camera, and twinkle strength (0 in space).
   */
  setSky(up: THREE.Vector3 | null, tau: THREE.Vector3 | null, strength: number, time: number, skyLuminance = 0): void {
    this.atm.uTime.value = time;
    this.skyLimit = skyLimitingMagnitude(skyLuminance);
    if (!up || !tau || strength <= 0) {
      this.atm.uAtm.value = 0;
      return;
    }
    this.atm.uUp.value.copy(up);
    this.atm.uTau.value.copy(tau);
    this.atm.uAtm.value = strength;
  }

  update(exposure: number, pixelRatio: number, _viewportHeight: number, camera: THREE.PerspectiveCamera, starExposure = exposure): void {
    (this.skyMat.uniforms.uProjInv.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
    (this.skyMat.uniforms.uCamRot.value as THREE.Matrix3).setFromMatrix4(camera.matrixWorld);
    const realistic = view.mode === 'realistic';
    this.group.visible = view.background !== 'black';
    this.sky.visible = view.background === 'milkyway' && !this.hideBand;
    // The eye sees point sources by their total light, whatever the field of view: fully dark-
    // adapted it reaches about magnitude 6.5; every 10× less sensitivity (moonlight, twilight,
    // a bright planet in view) costs 2.5 magnitudes. Scale so that a star at the limit peaks
    // just above black on screen (~1/80 of white).
    // A bright sky hides stars however well adapted the eye is (Venus can show by day; the
    // first bright stars come out at the end of civil twilight).
    const mLim = Math.min(6.5 + 2.5 * Math.log10(Math.max(starExposure, 1e-12) / 3e5), this.skyLimit);
    const atLimit = 0.012 / (0.95 / (2 * Math.PI * 0.62 * 0.62));
    this.starMat.uniforms.uScale.value = realistic ? atLimit * Math.pow(10, 0.4 * mLim) / (pixelRatio * pixelRatio) : 2.0;
    this.starMat.uniforms.uRealistic.value = realistic ? 1 : 0;
    this.starMat.uniforms.uPx.value = pixelRatio;
    // Diffuse Milky Way ≈ 3e-9 of sunlit-white radiance (dark-sky surface brightness).
    // The Milky Way needs a truly dark sky: it fades out as the sky's limiting magnitude falls.
    this.skyMat.uniforms.uScale.value = realistic ? 4e-9 * Math.sqrt(exposure * starExposure) * smoothstep(4, 6, this.skyLimit) : 0.035;
  }
}
