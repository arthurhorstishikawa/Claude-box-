// The sky's side of the story: clouds, storm towers, rain, hail that bounces, snow,
// lightning, wind, smoke, fire and whatever the flood carries off.
import { N, idx } from './terrain.js';
import { clamp, hash2, lerp, smooth } from './util.js';
import { mesh, part } from './models.js';
import { BIG } from './weather.js';
import { BUILD } from './defs.js';
import { SUPER, UP, curtain, shelf, squall } from './stormcloud.js';
const THREE = window.THREE;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const BASE = 46; // cloud base height

const SKY_VS =
  'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }';
const SKY_FS = `varying vec3 vD; uniform vec3 uZen, uHor, uSun, uSunCol; uniform float uTime, uCover, uNight, uFlash, uGloom, uStorm; uniform float uDusty, uAur, uLow; uniform vec2 uOff, uStormDir, uLayDir; uniform vec4 uLay; uniform sampler2D uNoise;
  float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main(){ vec3 d = normalize(vD); float y = max(d.y, 0.0);
    vec3 c = mix(uHor, uZen, pow(smoothstep(0.0, 0.75, y), 0.65));
    float s = max(dot(d, uSun), 0.0); c += uSunCol * (pow(s, 900.0) * 6.0 * (1.0 - uGloom) + pow(s, 14.0) * 0.16 * (1.0 - uGloom)) * (1.0 - uNight * 0.55);
    if (uNight > 0.02) { vec2 q = d.xz / (0.35 + y) * 60.0; vec2 k = floor(q); float st = step(0.986, h(k)) * smoothstep(0.35, 0.0, length(fract(q) - 0.5)); c += st * uNight * (1.0 - uCover) * smoothstep(0.02, 0.3, y) * (0.6 + 0.4 * sin(uTime * 3.0 + h(k) * 50.0)); }
    // a low sun: fire along the horizon beneath it, rose and violet across from it
    if (uLow > 0.01) { float side = dot(normalize(d.xz + 1e-4), normalize(uSun.xz)) * 0.5 + 0.5;
      c = mix(c, mix(vec3(0.62, 0.40, 0.52), vec3(1.45, 0.52, 0.12), side * side), min(uLow * 1.15, 1.0) * exp(-y * mix(7.0, 3.2, side)) * (0.5 + 0.45 * side)); c = mix(c, c * vec3(0.82, 0.86, 1.08), uLow * smoothstep(0.2, 0.8, y)); }
    // northern lights: folded curtains low in the north, green at the hem and violet above
    if (uAur > 0.01 && d.y > 0.0) { float az = atan(d.x, -d.z), north = smoothstep(2.0, 0.5, abs(az)); vec3 au = vec3(0.0);
      for (int i = 0; i < 3; i++) { float fi = float(i), w = texture2D(uNoise, vec2(az * 0.09 + uTime * 0.003 + fi * 0.31, fi * 0.27 + uTime * 0.0016)).b, foot = 0.13 + fi * 0.10 + (w - 0.5) * 0.42 + 0.018 * sin(az * 17.0 + w * 14.0 + uTime * 0.25), up = y - foot;
        float ray = 0.12 + 1.15 * smoothstep(0.3, 0.75, texture2D(uNoise, vec2(az * 1.9 + w * 0.9 + uTime * 0.006, fi * 0.4 + up * 0.03)).a), k = smoothstep(-0.012, 0.02, up) * exp(-max(up, 0.0) * (5.5 + fi * 1.5)) * ray;
        au += mix(vec3(0.16, 1.0, 0.52), vec3(0.62, 0.28, 0.95), smoothstep(0.03, 0.34, up)) * k * (0.95 - fi * 0.22); }
      c += au * uAur * north * 0.85; }
    // layered cloud deck
    vec2 p = d.xz / (0.16 + y) * 0.16; float a = texture2D(uNoise, p * 0.55 + uOff * 0.7).b, b = texture2D(uNoise, p * 1.7 + uOff * 1.3).a, e = texture2D(uNoise, p * 4.3 + uOff * 2.2).b;
    // a cold front is one long roll of cloud from side to side of the sky, with broken blue behind it
    float x = dot(p, uLayDir) - uLay.y + (b - 0.5) * 0.07 + (e - 0.5) * 0.03, roll = smoothstep(-0.035, 0.01, x) * smoothstep(0.20, 0.05, x) * uLay.x, cv = clamp(uCover * (1.0 - 0.6 * smoothstep(0.08, 0.24, x) * uLay.x) + roll * 0.75, 0.0, 1.0);
    float n = a * 0.62 + b * 0.27 + e * 0.13; float cov = smoothstep(0.78 - cv * 0.62, 0.95 - cv * 0.45, n + roll * 0.12) * smoothstep(0.0, 0.09, d.y);
    // high, thin, combed-out cloud before a warm front, and the ring it puts around the sun
    if (uLay.z > 0.01) { float comb = texture2D(uNoise, vec2(dot(p, uLayDir) * 0.45, dot(p, vec2(-uLayDir.y, uLayDir.x)) * 2.4) + uOff * 0.4).a, veil = uLay.z * (0.35 + 0.65 * smoothstep(0.3, 0.7, comb)) * smoothstep(0.0, 0.12, d.y);
      c = mix(c, uHor * 1.1 + uSunCol * 0.03, veil * 0.5); float sd = dot(d, uSun); c += uSunCol * veil * (1.0 - uNight) * (0.22 * smoothstep(0.016, 0.0, abs(sd - 0.927)) - 0.025 * smoothstep(0.930, 0.945, sd)); }
    float thick = smoothstep(0.35, 0.8, n);
    vec3 lit = mix(uHor * 1.12 + uSunCol * 0.05, uZen * 0.55 + uHor * 0.18, clamp(uGloom * 1.1 + thick * 0.45 * uCover, 0.0, 1.0)); lit *= 0.84 + 0.32 * (1.0 - e); lit = mix(lit, lit * vec3(1.35, 0.92, 0.78), uLow * (1.0 - thick) * 0.9);
    lit = mix(lit, vec3(0.215, 0.245, 0.27) * dot(uHor, vec3(0.6)) * (0.75 + 0.8 * (1.0 - e)) * (1.0 + 0.9 * smoothstep(0.04, -0.02, x)), roll * 0.9); // slate grey, with light caught along its lip
    c = mix(c, lit, cov * 0.94);
    // the dark wall a storm pushes ahead of it
    float toward = dot(normalize(d.xz + 1e-4), uStormDir); float wall = smoothstep(0.25, 0.95, toward) * smoothstep(0.42, 0.02, d.y) * uStorm;
    c = mix(c, mix(vec3(0.10, 0.135, 0.15), vec3(0.42, 0.27, 0.13), uDusty) * (1.0 - uNight * 0.75), wall * 0.72);
    c += vec3(0.55, 0.65, 0.95) * uFlash * (0.25 + 0.75 * cov) * (0.35 + wall);
    if (d.y < 0.0) c = mix(c, uHor * 0.9, smoothstep(0.0, -0.05, d.y));
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** Where a spot on a building ends up once it is turned: chimneys go round with the house. */
const turned = (b, x, z) => {
  const a = (b.rot * Math.PI) / 2,
    s = Math.sin(a),
    c = Math.cos(a);
  return [b.x + b.w / 2 + x * c + z * s, b.z + b.d / 2 - x * s + z * c];
};
export class Fx {
  constructor(world) {
    this.w = world;
    this.U = world.U;
    this.grp = new THREE.Group();
    world.scene.add(this.grp);
    this.flash = 0;
    this.bolts = [];
    this.queue = [];
    this.makeSky();
    this.makeClouds();
    this.makePrecip();
    this.makeParticles();
    this.makeDebris();
    this.makeShafts();
    this.makeFunnel();
    this.makeWall();
    this.makeBow();
    this.makeStorms();
  }

  makeSky() {
    const u = (this.sky = {
      uZen: { value: new THREE.Color() },
      uHor: { value: new THREE.Color() },
      uSun: this.U.uSun,
      uSunCol: { value: new THREE.Color() },
      uTime: this.U.uTime,
      uCover: this.U.uCover,
      uLay: { value: new THREE.Vector4() }, // strength of a cold front's roll, where it lies, high thin cloud
      uLayDir: { value: new THREE.Vector2(-1, 0) },
      uNight: this.U.uNight,
      uFlash: this.U.uFlash,
      uGloom: { value: 0 },
      uStorm: { value: 0 },
      uDusty: { value: 0 },
      uAur: { value: 0 },
      uLow: this.U.uLow,
      uOff: this.U.uCloudOff,
      uStormDir: { value: new THREE.Vector2(-1, 0) },
      uNoise: this.U.uNoise,
    });
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(500, 32, 20),
      new THREE.ShaderMaterial({
        uniforms: u,
        vertexShader: SKY_VS,
        fragmentShader: SKY_FS,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    );
    m.frustumCulled = false;
    m.renderOrder = 9;
    this.grp.add(m); // drawn behind all else, and last, so only where it shows
  }

  makeClouds() {
    this.cu = {
      uTop: { value: new THREE.Color() },
      uBot: { value: new THREE.Color() },
      uFogCol: this.U.uFogCol,
      uSun: this.U.uSun,
      uCamDist: this.U.uCamDist,
      uFlash: this.U.uFlash,
      uBoltAt: { value: V() },
      uTime: this.U.uTime,
    };
    const mat = () =>
      new THREE.ShaderMaterial({
        uniforms: {
          ...this.cu,
          uFade: { value: 1 },
          uDark: { value: 0 },
          uGreen: { value: 0 },
          uInk: { value: 0 },
          uNear: (this.near ||= { value: 1 }),
        },
        vertexShader:
          'varying vec3 vW, vN; varying float vD, vH; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normal; vH = color.r; vec4 m = viewMatrix * w; vD = -m.z; gl_Position = projectionMatrix * m; }'.replace(
            'varying',
            'attribute vec3 color; varying',
          ),
        fragmentShader: `varying vec3 vW, vN; varying float vD, vH; uniform vec3 uTop, uBot, uFogCol, uSun, uBoltAt; uniform float uCamDist, uFlash, uFade, uDark, uTime, uGreen, uInk, uNear;
        float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
        void main(){
          // Clouds between the eye and the valley dissolve so the view stays clear.
          float a = smoothstep(mix(14.0, uCamDist * 1.25 + 12.0, uNear), mix(38.0, uCamDist * 1.25 + 60.0, uNear), vD) * uFade; if (a < ign(gl_FragCoord.xy) * 0.99 + 0.004) discard;
          float l = 0.55 + 0.45 * max(dot(vN, uSun), 0.0) + 0.12 * vN.y; float h = smoothstep(${BASE - 4}.0 + uInk * 9.0, ${BASE + 46}.0 + uInk * 8.0, vW.y);
          vec3 c = mix(mix(uBot, vec3(0.105, 0.135, 0.155) * (0.35 + 0.65 * length(uTop)), uInk), uTop, clamp(h * 0.9 + (vH * 0.25 + 0.28 * max(vN.y, 0.0)) * (1.0 - uInk * 0.62 * (1.0 - h)), 0.0, 1.0)) * l; c *= mix(1.0, 0.45 + 1.05 * vH, uInk * (1.0 - 0.75 * h)); c *= 1.0 - uDark * (1.0 - h) * 0.55; c = mix(c, c * vec3(0.72, 1.12, 0.92), uGreen * (1.0 - h));
          float g = uFlash * exp(-distance(vW, uBoltAt) * 0.022); c += vec3(0.75, 0.82, 1.2) * g * 2.2;
          c = mix(c, uFogCol, clamp(1.0 - exp(-vD * 0.0019), 0.0, 0.8) * (1.0 - 0.45 * uInk));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      });
    this.cloudMat = mat;
    const blob = (list, seed) => {
      const B = list.map(([x, y, z, s, sy], k) => {
        const v = Math.floor(hash2(k, seed) * 255);
        return [x - s / 2, y, z - s / 2, s, sy || s * 0.7, s, `rgb(${v},${v},${v})`, { bottom: 1 }];
      });
      return mesh(B, seed, 0);
    };
    // fair-weather puffs
    this.puffs = [];
    const geos = [0, 1, 2].map(k => {
      const L = [];
      for (let i = 0; i < 16; i++) {
        const a = hash2(i, k, 1) * 6.28,
          r = Math.sqrt(hash2(i, k, 2)) * 13;
        const s = 9 - r * 0.42 + hash2(i, k, 3) * 3;
        L.push([Math.cos(a) * r * 1.5, hash2(i, k, 4) * 2.4 + (13 - r) * 0.2, Math.sin(a) * r, s, s * 0.52]);
      }
      return blob(L, k + 3);
    });
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(geos[i % 3], mat());
      m.position.set(hash2(i, 1, 8) * 460 - 170, BASE + 4 + hash2(i, 2, 8) * 16, hash2(i, 3, 8) * 460 - 170);
      m.scale.setScalar(0.8 + hash2(i, 4, 8) * 0.8);
      m.frustumCulled = false;
      this.grp.add(m);
      this.puffs.push(m);
    }
    // cumulonimbus: a flat dark base, a boiling tower and an anvil sheared downwind
    this.towers = [];
    for (let t = 0; t < 3; t++) {
      const L = [];
      for (let i = 0; i < 90; i++) {
        const a = hash2(i, t, 11) * 6.28,
          r = Math.sqrt(hash2(i, t, 12)) * 46,
          s = 11 + hash2(i, t, 13) * 7;
        L.push([Math.cos(a) * r, hash2(i, t, 14) * 3 + r * 0.05, Math.sin(a) * r, s, 6 + hash2(i, t, 15) * 5]);
      }
      for (let i = 0; i < 130; i++) {
        const u = i / 130,
          a = hash2(i, t, 21) * 6.28,
          R = lerp(31, 15, Math.pow(u, 0.7)) * (0.86 + 0.25 * Math.sin(u * 19 + t)),
          r = R * (0.55 + 0.45 * hash2(i, t, 22)),
          s = 10 + hash2(i, t, 23) * 7;
        L.push([Math.cos(a) * r + u * 9, 5 + u * 66, Math.sin(a) * r, s, s * 0.85]);
      }
      for (let i = 0; i < 90; i++) {
        const a = hash2(i, t, 31) * 6.28,
          r = Math.sqrt(hash2(i, t, 32)) * 44,
          s = 12 + hash2(i, t, 33) * 7;
        L.push([Math.cos(a) * r * 1.25 + 24, 72 + r * 0.1 + hash2(i, t, 34) * 4, Math.sin(a) * r, s, 4 + (44 - r) * 0.1]);
      }
      const m = new THREE.Mesh(blob(L, 40 + t), mat());
      m.frustumCulled = false;
      m.visible = false;
      this.grp.add(m);
      this.towers.push(m);
    }
  }

  /** Grey curtains of rain hanging under distant storm cells. */
  makeShafts() {
    this.shafts = [];
    const round = () => {
      const g = new THREE.CylinderGeometry(30, 34, BASE + 6, 28, 1, true);
      g.translate(0, (BASE + 6) / 2, 0);
      return g;
    };
    for (const [g, rep] of [
      [round(), 1],
      [round(), 1],
      [round(), 1],
      [round(), 1],
      [curtain(BASE + 2), 6],
    ]) {
      // three cells, the hail core of a supercell, and a squall's curtain
      const m = new THREE.Mesh(
        g,
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          side: THREE.BackSide, // the far wall shows from within and without, at half the cost of drawing both
          uniforms: {
            uNoise: this.U.uNoise,
            uTime: this.U.uTime,
            uCamDist: this.U.uCamDist,
            uK: { value: 0 },
            uCol: { value: new THREE.Color('#5d6a70') },
            uRep: { value: rep },
            uFlash: this.U.uFlash,
          },
          vertexShader:
            'varying vec2 vU; varying float vD; varying vec3 vN2; void main(){ vU = uv; vec4 m = modelViewMatrix * vec4(position, 1.0); vD = -m.z; vN2 = normalize(normalMatrix * normal); gl_Position = projectionMatrix * m; }',
          fragmentShader:
            'varying vec2 vU; varying float vD; varying vec3 vN2; uniform sampler2D uNoise; uniform float uTime, uK, uCamDist, uFlash, uRep; uniform vec3 uCol; void main(){ float n = texture2D(uNoise, vec2(vU.x * 9.0 * uRep, vU.y * 0.35 + uTime * 0.35)).b * 0.6 + texture2D(uNoise, vec2(vU.x * 3.0 * uRep + 0.3, vU.y * 0.12 + uTime * 0.16)).a * 0.5; float a = smoothstep(0.2, 0.8, n) * uK * 0.8 * smoothstep(0.05, 0.6, abs(vN2.z)) * smoothstep(0.0, 0.12, vU.y) * smoothstep(uCamDist * 1.1 + 8.0, uCamDist * 1.1 + 70.0, vD); gl_FragColor = vec4(uCol * (1.0 + uFlash), a); \n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }',
        }),
      );
      m.visible = false;
      m.frustumCulled = false;
      m.renderOrder = 4;
      this.grp.add(m);
      this.shafts.push(m);
    }
  }

  /** The great storms are built one part at a time, between frames, so that nobody waits for them. */
  makeStorms() {
    const grp = () => {
        const g = new THREE.Group();
        g.visible = false;
        this.grp.add(g);
        return g;
      },
      add = (to, geo, mat) => {
        const m = new THREE.Mesh(geo, mat);
        m.frustumCulled = false;
        to.add(m);
        return m;
      };
    const S = (this.big = grp()),
      T = (this.lineCloud = grp()),
      sm = (S.mat = this.cloudMat()),
      lm = (T.mat = this.cloudMat());
    sm.uniforms.uDark.value = 0.7;
    lm.uniforms.uDark.value = 0.35;
    sm.uniforms.uInk.value = lm.uniforms.uInk.value = 0.85;
    const turn = (S.turn = new THREE.Group()),
      low = (S.low = new THREE.Group());
    for (const g of [turn, low]) {
      g.position.set(UP[0], 0, UP[1]);
      S.add(g);
    }
    this.lips = [0, 1, 2].map(() => {
      const g = grp();
      g.mat = this.cloudMat();
      g.mat.uniforms.uDark.value = 0.35;
      g.mat.uniforms.uInk.value = 0.7;
      return g;
    });
    this.build = [
      () => add(S, SUPER.deck(), sm),
      () => add(turn, SUPER.drum(), sm),
      () => add(low, SUPER.wall(), sm),
      () => {
        const m = add(S, SUPER.tail(), sm);
        m.position.set(UP[0], 0, UP[1]);
      },
      () => add(S, SUPER.head(), sm),
      () => add(S, SUPER.anvil(), sm),
      () => add(S, SUPER.mamma(), sm),
      ...[0, 1, 2, 3, 4].map(k => () => add(T, squall(k), lm)),
      () => {
        const g = shelf(40, 35, 5, 4);
        for (const l of this.lips) add(l, g, l.mat);
      },
    ];
  }
  /** Put every storm cloud where the weather says it stands. */
  updateStorms(gdt, time, cells, hor) {
    if (this.build.length && (cells.length || this.g.weather.line || (this.w.frame % 12 === 0 && time > 2))) this.build.shift()();
    this.near.value = smooth(0.2, 0.42, this.w.rig.pitch); // clouds only need to part for an eye that looks down through them
    const S = this.big,
      W = this.g.weather,
      hail = this.shafts[3],
      main = cells.find(c => c.form === 'super');
    S.visible = hail.visible = !!main;
    const T = this.lineCloud,
      L = W.line,
      C = this.shafts[4];
    T.visible = C.visible = !!L;
    this.lips.forEach((l, i) => {
      const c = cells[i];
      l.visible = !!c && c.form !== 'super' && c.p > 0.4;
      if (!l.visible) return;
      const t = this.towers[i],
        k = t.scale.x;
      l.position.set(c.x, BASE - 2, c.z);
      l.rotation.y = -c.sys.dir;
      l.scale.set(k * 1.35, k, k * 1.35);
      l.mat.uniforms.uFade.value = t.material.uniforms.uFade.value;
    });
    if (main) {
      const k = (main.rad / 50) * (0.9 + 0.2 * main.p),
        tall = 0.85 + main.p * 0.3,
        f = 1 - smooth(260, 350, Math.hypot(main.x - N / 2, main.z - N / 2)),
        u = S.mat.uniforms,
        spin = time * 0.05 * (0.6 + main.p);
      S.position.set(main.x, BASE - 2, main.z);
      S.rotation.y = -main.sys.dir;
      S.scale.set(k, k * tall, k * main.hand);
      S.turn.rotation.y = spin % 6.283;
      S.low.rotation.y = (spin * 4) % 6.283;
      u.uFade.value = f;
      u.uGreen.value = clamp(W.now.hail * 0.4 + (main.sys.type === 'thunder' ? 0.15 : 0.45)) * (1 - this.w.night);
      hail.position.set(main.hail.x, 4, main.hail.z);
      hail.scale.set(k * 0.36, 1, k * 0.36);
      hail.material.uniforms.uK.value = f * (main.sys.type === 'thunder' ? 0.45 : 1.1);
      hail.material.uniforms.uCol.value
        .copy(hor)
        .lerp((this._pale ||= new THREE.Color('#dfeee6')), 0.5)
        .multiplyScalar(0.95 * (1 - this.w.night * 0.6));
    }
    if (L) {
      const x = N / 2 + Math.cos(L.dir) * L.a,
        z = N / 2 + Math.sin(L.dir) * L.a,
        tall = 0.8 + 0.35 * L.p;
      T.position.set(x, BASE, z);
      T.rotation.y = -L.dir;
      T.scale.set(1, tall, 1);
      T.mat.uniforms.uFade.value = L.k;
      T.mat.uniforms.uGreen.value = 0.3 * L.p * (1 - this.w.night);
      C.position.set(x, 0, z);
      C.rotation.y = -L.dir;
      C.material.uniforms.uK.value = L.k * (0.9 + 0.5 * L.p);
      C.material.uniforms.uCol.value.copy(hor).multiplyScalar(0.6);
      if (Math.random() < gdt * 0.5 * L.p * L.k)
        this.sheet(
          x - Math.cos(L.dir) * 45 - Math.sin(L.dir) * (Math.random() * 300 - 150),
          z - Math.sin(L.dir) * 45 + Math.cos(L.dir) * (Math.random() * 300 - 150),
        );
    }
  }

  makePrecip() {
    const inst = (geo, n) => {
      const g = new THREE.InstancedBufferGeometry();
      g.index = geo.index;
      g.setAttribute('position', geo.attributes.position);
      if (geo.attributes.normal) g.setAttribute('normal', geo.attributes.normal);
      const s = new Float32Array(n * 4);
      for (let i = 0; i < n * 4; i++) s[i] = Math.random();
      g.setAttribute('seed', new THREE.InstancedBufferAttribute(s, 4));
      g.instanceCount = n;
      return g;
    };
    const small = Math.min(window.innerWidth, window.innerHeight) < 600;
    this.pu = {
      uTime: this.U.uTime,
      uC: { value: V() },
      uBox: { value: V(60, 34, 60) },
      uWindV: { value: new THREE.Vector2() },
      uDens: { value: 0 },
      uLight: { value: new THREE.Color() },
      uHgt: this.U.uHgt,
      uSpan: this.U.uSpan,
      uSize: { value: 0.1 },
      uFlash: this.U.uFlash,
      uFogCol: this.U.uFogCol,
      uFogD: this.U.uFogD,
    };
    const head = `attribute vec4 seed; uniform float uTime, uDens, uSize, uSpan; uniform vec3 uC, uBox; uniform vec2 uWindV; uniform sampler2D uHgt; varying float vA; varying vec2 vQ; varying float vD; varying vec3 vNn;
      vec2 ground(vec2 p){ if (p.x < 0.0 || p.y < 0.0 || p.x >= uSpan || p.y >= uSpan) return vec2(uC.y - 1.0, -99.0); return texelFetch(uHgt, ivec2(p), 0).rg; }
      vec2 wrap(vec2 p, vec2 c, vec2 b){ return c + (fract((p - c) / b + 0.5) - 0.5) * b; }
      float h1(float n){ return fract(sin(n) * 43758.5453); }`;
    const frag =
      'varying float vA; varying vec2 vQ; varying float vD; varying vec3 vNn; uniform vec3 uLight, uFogCol; uniform float uFlash, uFogD;';
    const tail =
      'float fog = 1.0 - exp(-uFogD * uFogD * vD * vD); gl_FragColor = vec4(mix(c + uFlash * 0.5, uFogCol, fog * 0.8), a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
    const mk = (geo, n, vs, fs, opt = {}) => {
      const m = new THREE.Mesh(
        inst(geo, n),
        new THREE.ShaderMaterial({
          uniforms: opt.u || this.pu,
          vertexShader: head + vs,
          fragmentShader: frag + fs.replace('TAIL', tail),
          transparent: true,
          depthWrite: !!opt.dw,
          side: THREE.DoubleSide,
        }),
      );
      m.frustumCulled = false;
      m.renderOrder = 5;
      m.visible = false;
      this.grp.add(m);
      return m;
    };
    const quad = new THREE.PlaneGeometry(1, 1),
      cube = new THREE.BoxGeometry(1, 1, 1);
    // rain: streaks stretched along their own velocity
    this.rain = mk(
      quad,
      small ? 2600 : 4200,
      `void main(){
        float sp = 26.0 + seed.w * 9.0; vec3 vel = vec3(uWindV.x, -sp, uWindV.y);
        float y = fract(seed.y - uTime * sp / uBox.y) * uBox.y; vec2 xz = seed.xz * uBox.xz + uWindV * (uBox.y - y) / sp;
        xz = wrap(xz, uC.xz, uBox.xz); vec3 p = vec3(xz.x, uC.y - 3.0 + y, xz.y);
        vec2 g = ground(xz); float keep = step(seed.w, uDens) * step(max(g.x, g.y), p.y);
        vec3 dir = normalize(vel), vw = normalize(cameraPosition - p), side = normalize(cross(dir, vw));
        float len = 0.75 + 0.65 * uDens; p += dir * position.y * len + side * position.x * uSize; vQ = position.xy; vA = keep; vec4 m = viewMatrix * vec4(p, 1.0); vD = -m.z; vA *= smoothstep(2.0, 6.0, vD); gl_Position = projectionMatrix * m * max(keep, 0.0001); if (keep < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
      'void main(){ float a = vA * 0.38 * smoothstep(0.5, 0.15, abs(vQ.x)) * smoothstep(0.5, 0.1, abs(vQ.y)); vec3 c = uLight * vec3(0.80, 0.88, 0.95); TAIL }',
    );
    // splash crowns where drops land
    this.splash = mk(
      quad,
      small ? 700 : 1300,
      `void main(){
        float ph = uTime * 3.2 + seed.w * 7.0, k = floor(ph), f = fract(ph); vec2 xz = uC.xz + (vec2(h1(seed.x * 91.7 + k * 1.37), h1(seed.z * 57.3 + k * 2.11)) - 0.5) * uBox.xz * 0.85;
        vec2 g = ground(xz); float y = max(g.x, g.y), keep = step(seed.y, uDens * 1.2);
        vec3 p = vec3(xz.x, y + 0.02, xz.y); vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), cameraPosition - p)); float s = 0.10 + 0.24 * f; p += r * position.x * s + vec3(0.0, (position.y + 0.5) * s * 0.7 * (1.0 - f * 0.5), 0.0);
        vQ = position.xy; vA = keep * (1.0 - f); vec4 m = viewMatrix * vec4(p, 1.0); vD = -m.z; gl_Position = keep < 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * m; }`,
      'void main(){ float x = abs(vQ.x) * 2.0, y = vQ.y + 0.5; float a = vA * 0.6 * smoothstep(0.30, 0.05, abs(y - x * x)); vec3 c = uLight; TAIL }',
    );
    // hail: hard cubes that fall fast, bounce on roofs and ground, then lie still
    this.hu = { ...this.pu, uDens: { value: 0 }, uSize: { value: 0.12 } };
    this.hail = mk(
      cube,
      small ? 900 : 1500,
      `void main(){
        float per = 1.5, ph = uTime / per + seed.w, k = floor(ph), f = fract(ph) * per; vec2 xz = uC.xz + (vec2(h1(seed.x * 71.3 + k * 1.93), h1(seed.z * 37.7 + k * 1.31)) - 0.5) * uBox.xz * 0.8;
        float fall = 0.55, sp = 34.0; vec2 g = ground(xz); float gy = g.x, wet = step(g.x + 0.12, g.y); float y; vec2 o = xz;
        if (f < fall) { y = gy + (fall - f) * sp; o -= uWindV * 0.8 * (fall - f); }
        else { float t = f - fall, v = 4.2 + 2.6 * h1(seed.y * 9.0 + k), T = 2.0 * v / 14.0; if (t < T) y = gy + v * t - 7.0 * t * t; else { t -= T; v *= 0.42; T = 2.0 * v / 14.0; y = gy + (t < T ? v * t - 7.0 * t * t : 0.0); } o += (vec2(h1(k + seed.x * 3.0), h1(k + seed.z * 5.0)) - 0.5) * min(f - fall, 0.8) * 2.4; if (wet > 0.5) y = -50.0; }
        float s = uSize * (0.6 + 0.8 * seed.y) * smoothstep(per, per - 0.15, f), a = uTime * 9.0 * step(f, fall + 0.8) + seed.x * 6.0; mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a)); vec3 q = position; q.xy = R * q.xy; q.yz = R * q.yz;
        vNn = normal; vNn.xy = R * vNn.xy; float stretch = f < fall ? 2.2 : 1.0; vec3 p = vec3(o.x, y + s * 0.5, o.y) + q * s * vec3(1.0, stretch, 1.0);
        float keep = step(seed.y * 0.999, uDens); vA = 1.0; vec4 m = viewMatrix * vec4(p, 1.0); vD = -m.z; gl_Position = keep < 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * m; }`,
      'void main(){ float a = 1.0; vec3 c = uLight * (vec3(0.86, 0.93, 1.0) * (0.95 + 0.35 * vNn.y)); TAIL }',
      { u: this.hu, dw: true },
    );
    // snow drifts and swirls
    this.su = { ...this.pu, uDens: { value: 0 }, uSize: { value: 0.1 } };
    this.snow = mk(
      quad,
      small ? 2200 : 3600,
      `void main(){
        float sp = 2.3 + seed.w * 1.6; float y = fract(seed.y - uTime * sp / uBox.y) * uBox.y; vec2 xz = seed.xz * uBox.xz + uWindV * uTime * (0.55 + 0.25 * seed.w) + vec2(sin(uTime * 1.3 + seed.x * 40.0), cos(uTime * 1.1 + seed.z * 40.0)) * 0.5;
        xz = wrap(xz, uC.xz, uBox.xz); vec3 p = vec3(xz.x, uC.y - 3.0 + y, xz.y); vec2 g = ground(xz); float keep = step(seed.w, uDens) * step(max(g.x, g.y), p.y);
        vec4 m = viewMatrix * vec4(p, 1.0); m.xy += position.xy * uSize * (0.7 + seed.x * 0.7); vQ = position.xy; vD = -m.z; vA = 1.0; gl_Position = keep < 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * m; }`,
      'void main(){ float a = 0.92; vec3 c = uLight * vec3(1.05, 1.08, 1.15); TAIL }',
      { u: this.su },
    );
    // wind made visible: long faint streaks and tumbling leaves
    this.gu = { ...this.pu, uDens: { value: 0 }, uSize: { value: 0.03 }, uLeafC: { value: new THREE.Color('#8a7a3a') } };
    this.wind = mk(
      quad,
      90,
      `void main(){
        vec2 dir = normalize(uWindV + 1e-4); float sp = length(uWindV) * 1.25; float life = fract(uTime * 0.38 + seed.w), k = floor(uTime * 0.38 + seed.w);
        vec2 xz = uC.xz + (vec2(h1(seed.x * 33.0 + k), h1(seed.z * 71.0 + k * 1.7)) - 0.5) * uBox.xz + dir * (life - 0.5) * sp * 2.2; float len = 3.0 + sp * 0.28; float u = position.x;
        xz += dir * u * len; float wob = sin(u * 5.0 + life * 8.0 + seed.y * 9.0) * 0.35; vec3 p = vec3(xz.x, uC.y + 0.4 + seed.y * 7.0 + wob, xz.y); p.y += position.y * uSize * (1.6 - 2.0 * abs(u));
        vQ = position.xy; vA = step(seed.y, uDens) * sin(life * 3.14159); vec4 m = viewMatrix * vec4(p, 1.0); vD = -m.z; gl_Position = projectionMatrix * m; }`,
      'void main(){ float a = vA * 0.34 * smoothstep(0.5, 0.0, abs(vQ.x)); vec3 c = uLight; TAIL }',
      { u: this.gu },
    );
    {
      const seg = new THREE.PlaneGeometry(1, 1, 14, 1);
      this.wind.geometry.index = seg.index;
      this.wind.geometry.setAttribute('position', seg.attributes.position);
    }
    this.leaves = mk(
      quad,
      260,
      `void main(){
        float sp = length(uWindV); vec2 xz = seed.xz * uBox.xz + uWindV * uTime * (0.75 + 0.4 * seed.w); xz = wrap(xz, uC.xz, uBox.xz); vec2 g = ground(xz); float b = max(g.x, g.y);
        float y = b + 0.15 + (0.5 + 0.5 * sin(uTime * (1.4 + seed.y * 2.0) + seed.x * 30.0)) * (0.8 + 4.5 * seed.y); float a = uTime * (5.0 + seed.w * 7.0) + seed.x * 9.0; vec3 q = vec3(position.x * cos(a), position.y * 0.7 + position.x * sin(a) * 0.6, position.x * sin(a)) * (0.13 + 0.1 * seed.y);
        vA = step(seed.w, uDens); vNn = vec3(seed.y); vec4 m = viewMatrix * vec4(vec3(xz.x, y, xz.y) + q, 1.0); vD = -m.z; gl_Position = vA < 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * m; }`,
      'uniform vec3 uLeafC; void main(){ float a = 0.95; vec3 c = uLeafC * uLight * (0.7 + 0.7 * vNn.x); TAIL }',
      { u: this.gu },
    );
  }

  makeParticles() {
    this.pmax = 420;
    const m = (this.pm = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ fog: true }),
      this.pmax,
    ));
    m.frustumCulled = false;
    m.count = 0;
    this.grp.add(m);
    this.ps = [];
    m.setColorAt(0, new THREE.Color());
  }
  puff(o) {
    if (this.ps.length < this.pmax)
      this.ps.push({
        life: 1,
        age: 0,
        grow: 0,
        g: 0,
        drag: 0.6,
        wind: 1,
        glow: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        spin: Math.random() * 6,
        ...o,
        c: new THREE.Color(o.c),
      });
  }

  makeDebris() {
    this.logs = [];
    const g = part([
        [-0.7, -0.12, -0.13, 1.4, 0.26, 0.26, '#7a5233'],
        [-0.5, 0.1, -0.06, 0.12, 0.2, 0.1, '#6d4a30'],
      ]),
      p = part([[-0.55, -0.05, -0.16, 1.1, 0.1, 0.32, '#a87d4f']]);
    this.logM = new THREE.InstancedMesh(g, this.w.matModel, 40);
    this.plankM = new THREE.InstancedMesh(p, this.w.matModel, 60);
    for (const m of [this.logM, this.plankM]) {
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = true;
      this.grp.add(m);
    }
  }
  float(x, z, kind) {
    if (this.logs.length < 90)
      this.logs.push({ x, z, kind, a: Math.random() * 6, va: 0, life: 70, y: this.g.ground(x, z) + 0.3 });
  }

  attach(g) {
    this.g = g;
    this.logs = [];
    this.ps = [];
    this.bolts.forEach(b => this.grp.remove(b.m));
    this.bolts = [];
    this.queue = [];
    g.on((t, d) => {
      if (t === 'bolt') this.bolt(d);
      if (t === 'deal')
        for (let k = 0; k < (d.coin ? 5 : 3); k++)
          this.puff({
            x: d.x,
            y: d.y + 1.5,
            z: d.z,
            vx: Math.random() * 0.8 - 0.4,
            vy: 1.6 + Math.random(),
            vz: Math.random() * 0.8 - 0.4,
            g: -3,
            s: 0.07,
            c: d.coin ? '#ffd35a' : '#e6dcc0',
            glow: d.coin ? 0.8 : 0.1,
            life: 1,
            wind: 0.1,
          });
      if (t === 'float') this.float(d.t.x + 0.5, d.t.z + 0.5, 0);
      if (t === 'treefall' && !d.cut)
        for (let k = 0; k < 8; k++)
          this.puff({
            x: d.t.x + 0.5,
            y: g.ground(d.t.x, d.t.z) + 2,
            z: d.t.z + 0.5,
            vx: Math.random() * 4 - 2,
            vy: Math.random() * 3,
            vz: Math.random() * 4 - 2,
            g: -6,
            s: 0.14,
            c: '#6f9a3f',
            life: 1.5,
            wind: 0.7,
          });
      if (t === 'wedding')
        for (let k = 0; k < 90; k++) {
          const a = Math.random() * 6.283,
            r = 1 + Math.random() * 3.5;
          this.puff({
            x: d.at.x + Math.cos(a) * r,
            y: g.ground(d.at.x, d.at.z) + 1.5 + Math.random() * 2.5,
            z: d.at.z + Math.sin(a) * r,
            vx: Math.random() - 0.5,
            vy: 1 + Math.random() * 1.5,
            vz: Math.random() - 0.5,
            g: -0.9,
            s: 0.1,
            c: ['#f4f1ff', '#e98aa0', '#ffe27a'][k % 3],
            life: 5 + Math.random() * 3,
            wind: 0.25,
            drag: 1.2,
          });
        }
      if (t === 'wrecked' || (t === 'damaged' && d.cause !== 'flood')) {
        const b = d.b,
          n = t === 'wrecked' ? 26 : 7;
        for (let k = 0; k < n; k++)
          this.puff({
            x: b.x + Math.random() * b.w,
            y: b.y + 1 + Math.random() * 1.5,
            z: b.z + Math.random() * b.d,
            vx: Math.random() * 5 - 2.5,
            vy: 2 + Math.random() * 5,
            vz: Math.random() * 5 - 2.5,
            g: -10,
            s: 0.13 + Math.random() * 0.2,
            c: ['#c9a455', '#a87d4f', '#7a5233'][k % 3],
            life: 2.4,
            wind: 0.8,
            drag: 0.4,
          });
        if (t === 'wrecked') for (let k = 0; k < 9; k++) this.float(b.x + Math.random() * b.w, b.z + Math.random() * b.d, 1);
      }
      if (t === 'roofoff') {
        const b = d.b,
          a = g.weather.now.dir;
        for (let k = 0; k < 22; k++)
          this.puff({
            x: b.x + Math.random() * b.w,
            y: b.y + 2.4 + Math.random(),
            z: b.z + Math.random() * b.d,
            vx: Math.cos(a) * 9 + Math.random() * 6 - 3,
            vy: 4 + Math.random() * 6,
            vz: Math.sin(a) * 9 + Math.random() * 6 - 3,
            g: -7,
            s: 0.2 + Math.random() * 0.3,
            c: k % 2 ? '#c9a455' : '#b78f43',
            life: 3,
            wind: 0.5,
            drag: 0.2,
          });
      }
      if (t === 'arrow') {
        const D = Math.hypot(d.tx - d.x, d.tz - d.z),
          T = Math.max(0.15, D / 24),
          G = -9;
        for (let k = 0; k < (d.big ? 5 : 3); k++) {
          const lag = k * 0.012;
          this.puff({
            x: d.x - ((d.tx - d.x) / T) * lag,
            y: d.y,
            z: d.z - ((d.tz - d.z) / T) * lag,
            vx: (d.tx - d.x) / T,
            vy: (d.ty - d.y) / T - (G * T) / 2,
            vz: (d.tz - d.z) / T,
            g: G,
            s: d.big ? 0.13 : 0.075,
            c: k ? '#8d6240' : '#dfe6e8',
            life: T,
            wind: 0,
            drag: 0,
          });
        }
      }
      if (t === 'clash')
        for (let k = 0; k < 4; k++)
          this.puff({
            x: d.x,
            y: d.y,
            z: d.z,
            vx: Math.random() * 4 - 2,
            vy: 1 + Math.random() * 2,
            vz: Math.random() * 4 - 2,
            g: -9,
            s: 0.06,
            c: '#ffe0a0',
            glow: 1,
            life: 0.35,
            wind: 0,
          });
      if (t === 'fell')
        for (let k = 0; k < 9; k++)
          this.puff({
            x: d.x,
            y: d.y + 0.4,
            z: d.z,
            vx: Math.random() * 2 - 1,
            vy: 0.8 + Math.random(),
            vz: Math.random() * 2 - 1,
            g: -3,
            s: 0.16,
            c: '#9a8f7c',
            life: 0.9,
            wind: 0.4,
          });
      if (t === 'water')
        for (let k = 0; k < (d.tree ? 9 : 4); k++)
          this.puff({
            x: d.x + Math.random() * 0.6 - 0.3,
            y: g.ground(d.x, d.z) + (d.tree ? 0.7 : 0.2),
            z: d.z + Math.random() * 0.6 - 0.3,
            vx: Math.random() * 1.6 - 0.8,
            vy: 0.6 + Math.random(),
            vz: Math.random() * 1.6 - 0.8,
            g: -7,
            s: 0.09,
            c: k % 3 ? '#7cc4f2' : '#d6f0ff',
            life: 0.6,
            wind: 0,
          });
      if (t === 'limb')
        for (let k = 0; k < 5; k++)
          this.puff({
            x: d.t.x + 0.5,
            y: g.ground(d.t.x, d.t.z) + 1.8,
            z: d.t.z + 0.5,
            vx: Math.random() * 3 - 1.5,
            vy: Math.random() * 2,
            vz: Math.random() * 3 - 1.5,
            g: -5,
            s: 0.12,
            c: k % 2 ? '#6f9a3f' : '#6d4a30',
            life: 1.4,
            wind: 0.8,
          });
      if (t === 'dug')
        for (let k = 0; k < 5; k++)
          this.puff({
            x: d.x + 0.5,
            y: g.ground(d.x, d.z) + 0.1,
            z: d.z + 0.5,
            vx: Math.random() * 2 - 1,
            vy: 1.5 + Math.random(),
            vz: Math.random() * 2 - 1,
            g: -8,
            s: 0.12,
            c: '#5a4030',
            life: 0.6,
            wind: 0,
          });
      if (t === 'swept')
        for (let k = 0; k < 10; k++)
          this.puff({
            x: d.p.x,
            y: d.p.y + 0.6,
            z: d.p.z,
            vx: Math.random() * 3 - 1.5,
            vy: 2 + Math.random() * 2,
            vz: Math.random() * 3 - 1.5,
            g: -9,
            s: 0.12,
            c: '#cfe3e6',
            life: 0.8,
            wind: 0.2,
          });
      if (t === 'slide') {
        // mud, stones and dust along the whole run, the head first
        const P = d.path;
        for (let k = 0; k < 90 + 90 * d.power; k++) {
          const c = P[Math.min(P.length - 1, Math.floor(Math.random() * P.length))],
            n = P[Math.min(P.length - 1, P.indexOf(c) + 2)],
            x = c % N,
            z = (c / N) | 0,
            far = Math.hypot((n % N) - x, ((n / N) | 0) - z) || 1,
            v = 2 + Math.random() * 5;
          this.puff({
            x: x + Math.random() * 4 - 1.5,
            y: g.ground(x, z) + 0.5 + Math.random(),
            z: z + Math.random() * 4 - 1.5,
            vx: (((n % N) - x) / far) * v + Math.random() * 2 - 1,
            vy: 1.5 + Math.random() * 3.5,
            vz: ((((n / N) | 0) - z) / far) * v + Math.random() * 2 - 1,
            g: -8,
            s: 0.12 + Math.random() * 0.26,
            c: ['#5a4030', '#6e5238', '#4a3426', '#8a7a66'][k % 4],
            life: 1 + Math.random() * 1.6,
            wind: 0.1,
          });
        }
      }
      if (t === 'breach') {
        const x = d.i % N,
          z = (d.i / N) | 0;
        for (let k = 0; k < 24; k++)
          this.puff({
            x: x + 0.5,
            y: g.ground(x, z) + 0.6,
            z: z + 0.5,
            vx: Math.random() * 5 - 2.5,
            vy: 2 + Math.random() * 3,
            vz: Math.random() * 5 - 2.5,
            g: -9,
            s: 0.16,
            c: k % 2 ? '#6b4c37' : '#bfae90',
            life: 1.1,
            wind: 0.2,
          });
      }
    });
  }

  /** A branching bolt from cloud to ground, then thunder at the speed of sound. */
  bolt(at) {
    const top = V(at.x + (Math.random() - 0.5) * 24, BASE + 8, at.z + (Math.random() - 0.5) * 24),
      end = V(at.x, at.y + 0.2, at.z),
      P = [],
      I = [];
    const cam = this.w.cam.position,
      w0 = clamp(cam.distanceTo(end) * 0.0042, 0.07, 0.5);
    const jag = (a, b, n, amp) => {
      let L = [a, b];
      for (let k = 0; k < n; k++) {
        const M = [L[0]];
        for (let i = 1; i < L.length; i++) {
          const m = L[i - 1].clone().lerp(L[i], 0.42 + Math.random() * 0.16);
          m.x += (Math.random() - 0.5) * amp;
          m.z += (Math.random() - 0.5) * amp;
          m.y += (Math.random() - 0.5) * amp * 0.4;
          M.push(m, L[i]);
        }
        L = M;
        amp *= 0.55;
      }
      return L;
    };
    const ribbon = (L, w) => {
      for (let i = 1; i < L.length; i++) {
        const a = L[i - 1],
          b = L[i],
          d = b.clone().sub(a),
          s = d
            .clone()
            .cross(cam.clone().sub(a))
            .normalize()
            .multiplyScalar(w * (1 - (0.35 * i) / L.length)),
          o = P.length / 3;
        for (const q of [a.clone().add(s), a.clone().sub(s), b.clone().sub(s), b.clone().add(s)]) P.push(q.x, q.y, q.z);
        I.push(o, o + 1, o + 2, o, o + 2, o + 3);
      }
    };
    const main = jag(top, end, 5, 13);
    ribbon(main, w0);
    for (let k = 0; k < 5; k++) {
      const s = main[4 + Math.floor(Math.random() * (main.length * 0.7))],
        e = s.clone().add(V((Math.random() - 0.5) * 22, -6 - Math.random() * 14, (Math.random() - 0.5) * 22));
      ribbon(jag(s, e, 3, 5), w0 * 0.45);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setIndex(I);
    const m = new THREE.Mesh(
      g,
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(5, 5.6, 8),
        transparent: true,
        side: THREE.DoubleSide,
        fog: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    m.frustumCulled = false;
    m.renderOrder = 6;
    this.grp.add(m);
    this.bolts.push({ m, t: 0 });
    this.cu.uBoltAt.value.copy(top).setY(BASE + 14);
    const r = this.w.rig,
      dist = Math.hypot(at.x - r.x, at.z - r.z) + r.dist * 0.4;
    this.flash = Math.max(this.flash, clamp(1.25 - dist / 150, 0.4, 1.1));
    if (this.audio) this.audio.thunder(dist);
    if (dist < 40) this.w.shake = Math.max(this.w.shake || 0, 0.35 * (1 - dist / 50));
    for (let k = 0; k < 16; k++)
      this.puff({
        x: at.x,
        y: at.y + 0.6,
        z: at.z,
        vx: Math.random() * 7 - 3.5,
        vy: 2 + Math.random() * 6,
        vz: Math.random() * 7 - 3.5,
        g: -11,
        s: 0.1,
        c: '#ffd9a0',
        glow: 1,
        life: 0.7,
        wind: 0.2,
      });
  }
  /** A rainbow stands opposite the sun at 42 degrees, with a faint second bow, colours reversed, at 51. */
  makeBow() {
    const n = 96,
      pos = [],
      uv = [],
      ix = [];
    for (let b = 0; b < 2; b++)
      for (let i = 0; i <= n; i++)
        for (let j = 0; j < 2; j++) {
          const o = [(i / n) * Math.PI * 2, (b ? 50 : 40.2) + j * (b ? 3.4 : 2.6)];
          pos.push(o[0], (o[1] * Math.PI) / 180, 0);
          uv.push(b ? 1 - j : j, b);
        }
    for (let b = 0; b < 2; b++)
      for (let i = 0; i < n; i++) {
        const a = (b * (n + 1) + i) * 2;
        ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(ix);
    this.bu = {
      uX: { value: V() },
      uY: { value: V() },
      uZ: { value: V() },
      uEye: { value: V() },
      uR: { value: 90 },
      uK: { value: 0 },
    };
    this.bow = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: this.bu,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader:
          'uniform vec3 uX, uY, uZ, uEye; uniform float uR; varying vec2 vU; void main(){ vU = uv; float s = sin(position.y); vec3 d = uZ * cos(position.y) + (uX * cos(position.x) + uY * sin(position.x)) * s; gl_Position = projectionMatrix * viewMatrix * vec4(uEye + d * uR, 1.0); }',
        fragmentShader:
          'varying vec2 vU; uniform float uK; void main(){ float h = clamp((0.8 - vU.x) / 0.64, 0.0, 1.0) * 0.76; vec3 c = clamp(abs(fract(h + vec3(0.0, 0.6667, 0.3333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); float e = smoothstep(0.0, 0.25, vU.x) * smoothstep(1.0, 0.8, vU.x); gl_FragColor = vec4(c * e * uK * mix(0.2, 0.07, vU.y), 1.0); }',
      }),
    );
    this.bow.frustumCulled = false;
    this.bow.visible = false;
    this.bow.renderOrder = 6;
    this.grp.add(this.bow);
  }
  updateBow(dt) {
    const S = this.g.sky || { bow: 0, lights: 0 },
      u = this.bu,
      k = Math.min(1, dt * 0.8);
    this.sky.uAur.value = lerp(this.sky.uAur.value, S.lights, k);
    u.uK.value = lerp(u.uK.value, S.bow, k);
    this.bow.visible = u.uK.value > 0.01;
    if (!this.bow.visible) return;
    const z = u.uZ.value.copy(this.w.sunDir).multiplyScalar(-1),
      low = Math.max(-0.3, z.y);
    z.y = 0;
    z.normalize().multiplyScalar(Math.sqrt(1 - low * low));
    z.y = low; // the sun in this sky never dips far, so keep the arch above the hills
    u.uX.value.set(0, 1, 0).cross(z).normalize();
    u.uY.value.copy(z).cross(u.uX.value).normalize();
    u.uEye.value.copy(this.w.cam.position);
    u.uR.value = this.w.rig.dist + 75;
  }

  /** A wall of dust rolling over the land: blocky billows, tallest in the middle, that break into haze on arrival. */
  makeWall() {
    const n = 1300,
      m = (this.wall = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.8, depthWrite: true }),
        n,
      ));
    m.frustumCulled = false;
    m.visible = false;
    m.setColorAt(0, new THREE.Color());
    this.grp.add(m);
    this.wseed = Array.from({ length: n }, (_, i) => ({
      s: hash2(i, 1, 8) * 2 - 1,
      y: Math.pow(hash2(i, 2, 8), 1.3),
      d: hash2(i, 3, 8),
      z: hash2(i, 4, 8),
      c: hash2(i, 5, 8),
    }));
  }
  updateWall(time) {
    const F = this.g.weather.dustFront(this.g.t),
      m = this.wall;
    m.visible = !!F;
    if (!F) return;
    const M = this._m || (this._m = new THREE.Matrix4()),
      Q = new THREE.Quaternion(),
      e = new THREE.Euler(),
      c = new THREE.Color(),
      dim = 1 - this.w.night * 0.75,
      cx = Math.cos(F.dir),
      cz = Math.sin(F.dir),
      cam = this.w.cam.position;
    const come = smooth(-190, -165, F.a) * (1 - smooth(-24, 0, F.a) * 0.7);
    this.wseed.forEach((q, i) => {
      const side = q.s * 125,
        tall = (20 + 18 * F.k) * (0.7 + 0.3 * Math.sin(side * 0.045 + F.id) + 0.18 * Math.sin(side * 0.13 + time * 0.25)),
        y = q.y * tall;
      const a =
          F.a -
          q.d * 20 * (1 - q.y * 0.4) +
          7 * Math.sin(q.y * 3) +
          4 * Math.sin(side * 0.16 + q.y * 5) +
          Math.sin(time * 0.9 + i) * 0.8,
        x = N / 2 + cx * a - cz * side,
        z = N / 2 + cz * a + cx * side,
        near = Math.hypot(x - cam.x, z - cam.z);
      const s = (1.9 + 2.8 * q.z * q.z + 1.6 * (1 - q.y)) * come * smooth(14, 40, near) + 0.001;
      e.set(0, -F.dir + Math.sin(time * 0.3 + i) * 0.12, 0);
      Q.setFromEuler(e);
      M.compose(
        V(x, this.g.ground(clamp(x, 1, N - 2), clamp(z, 1, N - 2)) - 1 + y + Math.sin(time * 0.6 + i * 1.7) * 0.7, z),
        Q,
        V(s, s * 0.85, s),
      );
      m.setMatrixAt(i, M);
      m.setColorAt(
        i,
        c
          .set(q.c > 0.5 ? '#c08a50' : '#a87340')
          .lerp(this.w.air.hor, 0.12)
          .multiplyScalar((0.62 + 0.4 * q.y + 0.16 * q.z) * dim),
      );
    });
    m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true;
  }

  /** The twister: rings of spinning blocks, narrow at the foot and lost in the cloud above. */
  makeFunnel() {
    const n = (this.fn = 620),
      m = (this.funnel = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.9 }),
        n,
      ));
    m.frustumCulled = false;
    m.visible = false;
    m.setColorAt(0, new THREE.Color());
    this.grp.add(m);
    this.fseed = Array.from({ length: n }, (_, i) => ({
      u: Math.pow(i / n, 1.25),
      a: hash2(i, 3, 1) * 6.283,
      r: hash2(i, 5, 2),
      s: hash2(i, 9, 3),
      junk: i % 7 === 0,
    }));
  }
  updateFunnel(gdt, time) {
    const g = this.g,
      T = g.weather.twister,
      m = this.funnel;
    m.visible = !!T;
    if (!T) return;
    const M = this._m || (this._m = new THREE.Matrix4()),
      Q = new THREE.Quaternion(),
      e = new THREE.Euler(),
      c = new THREE.Color(),
      base = new THREE.Color('#4a4a48').lerp(this.w.air.hor, 0.35).multiplyScalar(1 - this.w.night * 0.6),
      dirt = new THREE.Color('#6b5038').multiplyScalar(1 - this.w.night * 0.6);
    const way = g.weather.lat < 0 ? 1 : -1; // against the clock north of the equator, with it to the south
    const top = BASE - 6,
      foot = g.ground(clamp(T.x, 1, N - 2), clamp(T.z, 1, N - 2)),
      H = top - foot,
      reach = 0.15 + 0.85 * T.k; // it lowers from the cloud and lifts back into it
    this.fseed.forEach((q, i) => {
      const y = 1 - (1 - q.u) * reach,
        rad = T.rad * (0.32 + 0.5 * y + 3.6 * y * y * y) * (0.86 + 0.28 * q.r) * (q.junk && y < 0.25 ? 1.9 : 1);
      const a = q.a + time * way * (9 - 5.5 * y),
        sway = Math.sin(time * 0.9 + y * 4) * 2.2 * y * (1 - y) * 2,
        lean = -9 * y * (1 - y * 0.4);
      const cx = T.x + Math.cos(T.sys.dir) * lean + sway,
        cz = T.z + Math.sin(T.sys.dir) * lean + sway * 0.6,
        s = (0.45 + 1.5 * y) * (0.55 + q.s * 0.7) * (q.junk ? 0.7 : 1);
      e.set(q.junk ? time * 5 + i : 0, -a, 0);
      Q.setFromEuler(e);
      M.compose(V(cx + Math.cos(a) * rad, foot + y * H, cz + Math.sin(a) * rad), Q, V(s * 0.8, s * (1.1 + y), s * 2.1));
      m.setMatrixAt(i, M);
      m.setColorAt(
        i,
        c
          .copy(base)
          .lerp(dirt, y < 0.3 ? (1 - y / 0.3) * 0.7 : 0)
          .multiplyScalar(0.72 + 0.5 * q.s),
      );
    });
    m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true;
    if (T.k > 0.6 && T.x > 0 && T.x < N && T.z > 0 && T.z < N) {
      for (let k = 0; k < 3; k++) {
        const a = Math.random() * 6.283,
          r = T.rad * (0.6 + Math.random());
        this.puff({
          x: T.x + Math.cos(a) * r,
          y: foot + 0.3,
          z: T.z + Math.sin(a) * r,
          vx: -Math.sin(a) * 13 * way,
          vz: Math.cos(a) * 13 * way,
          vy: 3 + Math.random() * 7,
          g: -3,
          s: 0.35,
          grow: 0.5,
          c: k ? '#7a6248' : '#5c7a3a',
          life: 1.3,
          wind: 0.1,
          drag: 0.3,
        });
      }
      const d = Math.hypot(T.x - this.w.rig.x, T.z - this.w.rig.z);
      this.w.shake = Math.max(this.w.shake || 0, 0.16 * clamp(1 - d / 45));
    }
  }

  /** Lightning inside the cloud: glow without a stroke. */
  sheet(x, z) {
    this.cu.uBoltAt.value.set(x, BASE + 20 + Math.random() * 30, z);
    this.flash = Math.max(this.flash, 0.3 + Math.random() * 0.25);
    if (this.audio) this.audio.thunder(Math.hypot(x - N / 2, z - N / 2) + 70);
  }

  update(dt, gdt, time) {
    const g = this.g,
      W = g.weather,
      now = W.now,
      w = this.w,
      r = w.rig,
      U = this.U,
      S = w.air,
      night = w.night;
    // sky
    this.sky.uZen.value.copy(S.zen);
    this.sky.uHor.value.copy(S.hor);
    this.sky.uSunCol.value.copy(S.sun);
    this.sky.uGloom.value = lerp(this.sky.uGloom.value, w.gloom, Math.min(1, dt * 2));
    let next = null;
    for (const s of W.systems)
      if (BIG.includes(s.type) && s.type !== 'icejam' && !(s.ghost && s.t0 < g.t) && s.t0 + s.dur > g.t && s.t0 - g.t < 0.4) {
        next = s;
        break;
      }
    const near = next ? smooth(0.4, -0.05, next.t0 - g.t) * (1 - smooth(next.t0 + next.dur * 0.6, next.t0 + next.dur, g.t)) : 0;
    this.sky.uStorm.value = lerp(this.sky.uStorm.value, near, Math.min(1, dt));
    this.sky.uDusty.value = lerp(this.sky.uDusty.value, next && (next.type === 'dust' || next.front) ? 1 : 0, Math.min(1, dt));
    if (next) this.sky.uStormDir.value.set(-Math.cos(next.dir), -Math.sin(next.dir));
    const L = now.sky;
    if (L) {
      // the roll climbs from the horizon as it nears, stands overhead as it passes, and sinks away on the far side
      const D = -L.at / 0.03,
        up = 1 / Math.hypot(1, D);
      this.sky.uLay.value.set(L.band, (Math.sign(D) * Math.sqrt(1 - up * up) * 0.16) / (0.16 + up), L.veil, 0);
      if (L.band || L.veil) this.sky.uLayDir.value.set(-Math.cos(L.dir), -Math.sin(L.dir));
    }
    // flash decays with a flicker
    this.flash *= Math.exp(-dt * 7.5);
    w.flash = this.flash > 0.02 ? this.flash * (0.6 + 0.4 * Math.sin(time * 70)) : 0;
    for (const b of [...this.bolts]) {
      b.t += dt;
      b.m.material.opacity = b.t < 0.05 ? 1 : b.t < 0.09 ? 0.25 : Math.max(0, 1 - (b.t - 0.09) * 3.2);
      if (b.t > 0.42) {
        this.grp.remove(b.m);
        b.m.geometry.dispose();
        b.m.material.dispose();
        this.bolts.splice(this.bolts.indexOf(b), 1);
      }
    }
    // clouds
    const lum = 1 - night * 0.7;
    this.cu.uTop.value
      .set('#ffffff')
      .lerp(S.sun, 0.35 + 0.35 * (S.low || 0))
      .multiplyScalar(lerp(1.0, 0.6, w.gloom) * lum);
    this.cu.uBot.value
      .copy(S.zen)
      .lerp(S.hor, 0.4)
      .multiplyScalar(lerp(0.85, 0.42, w.gloom));
    const dx = Math.cos(now.dir),
      dz = Math.sin(now.dir),
      fair = clamp(now.cloud * 1.7) * (1 - smooth(0.7, 0.95, now.cloud));
    this.puffs.forEach((m, i) => {
      m.position.x += dx * gdt * (0.8 + now.wind * 0.09);
      m.position.z += dz * gdt * (0.8 + now.wind * 0.09);
      for (const k of ['x', 'z']) {
        if (m.position[k] > 300) m.position[k] -= 470;
        if (m.position[k] < -170) m.position[k] += 470;
      }
      m.material.uniforms.uFade.value = lerp(
        m.material.uniforms.uFade.value,
        i / 12 < fair + 0.12 ? 1 : 0,
        Math.min(1, dt * 0.7),
      );
      m.visible = m.material.uniforms.uFade.value > 0.02;
    });
    const cells = W.cells || [];
    for (let i = 0; i < 3; i++) {
      const c = cells[i],
        t = this.towers[i],
        sh = this.shafts[i];
      sh.visible = !!c;
      t.visible = !!c && c.form !== 'super';
      if (!c) continue;
      const o = c.rain || c;
      const far = Math.hypot(c.x - N / 2, c.z - N / 2),
        f = 1 - smooth(230, 330, far),
        k = (c.rad / 50) * (0.85 + 0.3 * c.p) * c.k ** 0.3;
      t.position.set(c.x, BASE - 2, c.z);
      t.scale.set(k, k * (0.85 + c.p * 0.35), k);
      t.rotation.y = -c.sys.dir;
      t.material.uniforms.uFade.value = f;
      t.material.uniforms.uDark.value = 0.75;
      sh.position.set(o.x, 4, o.z);
      sh.scale.set(k, 1, k * (c.rain ? 0.78 : 1));
      sh.rotation.y = -c.sys.dir;
      sh.material.uniforms.uK.value = f * (0.5 + c.p * 0.6);
      sh.material.uniforms.uCol.value.copy(S.hor).multiplyScalar(0.62);
      if (Math.random() < gdt * 0.16 * c.p * f && far < 260)
        this.sheet(c.x + Math.random() * 40 - 20, c.z + Math.random() * 40 - 20);
    }
    this.updateStorms(gdt, time, cells, S.hor);
    if (g.weather.demo && Math.random() < gdt * 0.2) this.sheet(N / 2 + Math.random() * 200 - 100, -60);
    // precipitation follows the eye
    const b = clamp(r.dist * 1.7, 30, 110),
      fx = r.x + Math.sin(r.yaw) * r.dist * 0.3,
      fz = r.z + Math.cos(r.yaw) * r.dist * 0.3;
    this.pu.uC.value.set(fx, r.y, fz);
    this.pu.uBox.value.set(b, clamp(r.dist * 0.9, 20, 46), b);
    const gust = W.gust * 0.2;
    this.pu.uWindV.value.set(dx * gust, dz * gust);
    const li = this.pu.uLight.value
      .copy(U.uAmb.value)
      .multiplyScalar(0.95)
      .add(new THREE.Color().copy(U.uSunCol.value).multiplyScalar(0.3));
    this.localRain = W.rainAt(r.x, r.z, now, cells);
    this.localHail = W.hailAt(r.x, r.z, now, cells);
    const ease = (u, v) => {
      u.value = lerp(u.value, v, Math.min(1, dt * 2.5));
      return u.value > 0.015;
    };
    this.pu.uSize.value = 0.022 + r.dist * 0.00055;
    this.rain.visible = this.splash.visible = ease(this.pu.uDens, this.localRain > 0.02 ? 0.12 + this.localRain * 0.95 : 0);
    this.hu.uSize.value = (0.05 + clamp(this.localHail / 5) * 0.11) * (0.8 + r.dist * 0.012);
    this.hail.visible = ease(this.hu.uDens, this.localHail > 0.25 ? clamp(0.12 + this.localHail * 0.24) : 0);
    this.su.uSize.value = 0.075 + r.dist * 0.0016;
    this.snow.visible = ease(this.su.uDens, now.snow > 0.02 ? 0.15 + now.snow : 0);
    this.gu.uSize.value = 0.03 + r.dist * 0.0012;
    this.wind.visible = this.leaves.visible = ease(this.gu.uDens, smooth(26, 95, W.gust));
    this.gu.uLeafC.value.set(g.t % 24 > 12 && g.t % 24 < 18 ? '#c47a2e' : now.temp < 1 ? '#dfe8f0' : '#7f8a3a');
    this.updateParticles(dt, gdt, dx * W.gust * 0.12, dz * W.gust * 0.12, li);
    this.updateDebris(gdt);
    this.updateFunnel(gdt, time);
    this.updateWall(time);
    this.updateBow(dt);
    if (now.dust > 0.15)
      for (let k = 0; k < 2; k++) {
        const a = Math.random() * 60 - 30,
          d = Math.random() * 50 - 40,
          x = r.x + dx * d - dz * a,
          z = r.z + dz * d + dx * a;
        this.puff({
          x,
          y: g.ground(x, z) + Math.random() * 5,
          z,
          vx: dx * W.gust * 0.15,
          vz: dz * W.gust * 0.15,
          vy: 0.4,
          s: 0.5,
          grow: 1.1,
          c: k ? '#c49a62' : '#a87c48',
          life: 1.8,
          wind: 1,
        });
      }
  }

  updateParticles(dt, gdt, wx, wz, light) {
    const g = this.g,
      M = new THREE.Matrix4(),
      Q = new THREE.Quaternion(),
      e = new THREE.Euler(),
      c = new THREE.Color(),
      night = g.isNight,
      U = Math.random;
    // smoke from the hearth and lived-in roofs
    this.smokeT = (this.smokeT || 0) - gdt;
    if (this.smokeT <= 0) {
      this.smokeT = 0.16;
      const h = g.center(g.hearth),
        wet = g.weather.now.rain;
      if (U() > wet)
        this.puff({
          x: h.x,
          y: g.hearth.y + 0.5,
          z: h.z + 0.4,
          vy: 1.4,
          vx: U() * 0.4 - 0.2,
          vz: U() * 0.4 - 0.2,
          s: 0.13,
          grow: 0.11,
          c: '#77767a',
          life: 2.8,
          drag: 0.5,
          wind: 0.9,
        });
      this.puff({
        x: h.x + U() * 0.4 - 0.2,
        y: g.hearth.y + 0.25,
        z: h.z + 0.4 + U() * 0.4 - 0.2,
        vy: 1.6,
        s: 0.2,
        grow: -0.25,
        c: U() > 0.5 ? '#ffb347' : '#ff7a2a',
        glow: 1,
        life: 0.55,
        wind: 0.35,
      });
      const homes = g.buildings.filter(b => (BUILD[b.kind].house > 3 || b.kind === 'healer') && b.prog >= 1);
      for (const b of g.buildings)
        if (b.lit > 0.2 && b.prog >= 1 && U() < 0.75) {
          const bath = b.kind === 'bath',
            tall =
              b.kind === 'furnace' || bath
                ? 2.95
                : b.kind === 'mint'
                  ? 3.2
                  : b.kind === 'engine'
                    ? 4.8
                    : b.kind === 'plant'
                      ? 7.7
                      : 2.05;
          if (bath && U() < 0.6) continue;
          const [X, Z] = turned(
            b,
            bath
              ? 0.8
              : b.kind === 'smithy'
                ? -0.7
                : b.kind === 'mint'
                  ? -0.75
                  : b.kind === 'engine'
                    ? -1.45
                    : b.kind === 'plant'
                      ? -1.75
                      : 0,
            bath ? -0.5 : b.kind === 'plant' ? -1.05 : -0.2,
          );
          this.puff({
            x: X,
            y: b.y + tall,
            z: Z,
            vy: 1.3,
            vx: U() * 0.3 - 0.15,
            s: 0.16,
            grow: 0.12,
            c: b.kind === 'kiln' ? '#8d8a88' : '#4d4a4a',
            life: 3,
            wind: 1,
            drag: 0.5,
          });
          if (b.kind === 'furnace' && U() < 0.6)
            this.puff({
              x: X,
              y: b.y + tall,
              z: Z,
              vy: 1.8 + U(),
              vx: U() - 0.5,
              s: 0.07,
              grow: -0.05,
              c: '#ffab4a',
              glow: 1,
              life: 0.9,
              wind: 0.8,
            });
        }
      if (homes.length && (night || g.weather.now.temp < 9)) {
        const b = homes[(U() * homes.length) | 0];
        const [X, Z] = turned(b, 0.7, -0.3);
        this.puff({
          x: X,
          y: g.floor(b) + 3.2,
          z: Z,
          vy: 0.9,
          s: 0.12,
          grow: 0.07,
          c: '#86868a',
          life: 2.6,
          wind: 0.9,
          drag: 0.5,
        });
      }
      for (const f of g.fires)
        if (f.hose) {
          const b = g.bmap?.get(f.hose);
          if (b) {
            const x = b.x + b.w / 2,
              z = b.z + b.d / 2,
              T = 1.1,
              dx = f.x - x,
              dz = f.z - z;
            for (let k = 0; k < 2; k++)
              this.puff({
                x: x + dx * 0.3,
                y: b.y + 1.6,
                z: z + dz * 0.3,
                vx: (dx * 0.7) / T + U() * 0.6 - 0.3,
                vz: (dz * 0.7) / T + U() * 0.6 - 0.3,
                vy: 4.2 + U(),
                g: -8,
                s: 0.1,
                grow: 0.06,
                c: '#cfe9f3',
                life: T,
                wind: 0.1,
                drag: 0,
              });
          }
        }
      for (const f of g.fires)
        for (let k = 0; k < 3; k++) {
          const y = g.ground(f.x, f.z),
            hy = f.b ? 1.6 : 1.4;
          this.puff({
            x: f.x + (U() - 0.5) * (f.b ? 2 : 0.9),
            y: y + 0.4 + U() * hy,
            z: f.z + (U() - 0.5) * (f.b ? 2 : 0.9),
            vy: 2.4 + U() * 2,
            s: 0.3 * f.heat + 0.12,
            grow: -0.3,
            c: ['#ffcf5a', '#ff8a2e', '#f2511b'][k],
            glow: 1,
            life: 0.7,
            wind: 0.6,
          });
          if (k === 0)
            this.puff({ x: f.x, y: y + hy + 0.8, z: f.z, vy: 2.6, s: 0.3, grow: 0.5, c: '#3c3a38', life: 3, wind: 1, drag: 0.5 });
        }
    }
    let n = 0;
    for (let i = this.ps.length - 1; i >= 0; i--) {
      const p = this.ps[i];
      p.age += gdt;
      if (p.age > p.life) {
        this.ps[i] = this.ps[this.ps.length - 1];
        this.ps.pop();
      }
    }
    for (const p of this.ps) {
      const k = Math.min(1, gdt * p.drag * 2);
      p.vx += (wx * p.wind - p.vx) * k * p.wind;
      p.vz += (wz * p.wind - p.vz) * k * p.wind;
      p.vy += p.g * gdt;
      p.x += p.vx * gdt;
      p.y += p.vy * gdt;
      p.z += p.vz * gdt;
      if (p.g < 0) {
        const gy = g.ground(p.x, p.z);
        if (p.y < gy + 0.05) {
          p.y = gy + 0.05;
          p.vy *= -0.3;
          p.vx *= 0.6;
          p.vz *= 0.6;
        }
      }
      const u = p.age / p.life,
        s = Math.max(0.01, (p.s + p.grow * p.age) * (u > 0.7 ? (1 - u) / 0.3 : 1));
      e.set(p.spin + p.age * (p.g ? 5 : 0.4), p.spin, 0);
      Q.setFromEuler(e);
      M.compose(V(p.x, p.y, p.z), Q, V(s, s, s));
      this.pm.setMatrixAt(n, M);
      c.copy(p.c);
      if (p.glow) c.multiplyScalar(1.9);
      else c.multiply(light);
      this.pm.setColorAt(n++, c);
    }
    this.pm.count = n;
    this.pm.instanceMatrix.needsUpdate = true;
    this.pm.instanceColor.needsUpdate = true;
  }

  updateDebris(dt) {
    const g = this.g,
      v = { x: 0, z: 0 },
      M = new THREE.Matrix4(),
      Q = new THREE.Quaternion(),
      e = new THREE.Euler();
    let a = 0,
      b = 0;
    // driftwood comes down the river when it runs high
    if (g.weather.discharge > 34 && Math.random() < dt * 0.35 * (g.weather.discharge / 60)) {
      const c = g.water.inCells;
      const i = c[(Math.random() * c.length) | 0];
      if (g.water.h[i] > 0.6) this.float((i % N) + 0.5, 1.5, Math.random() > 0.3 ? 0 : 1);
    }
    for (const l of [...this.logs]) {
      const i = idx(clamp(l.x | 0, 0, N - 1), clamp(l.z | 0, 0, N - 1)),
        d = g.water.h[i];
      l.life -= dt * (d > 0.15 ? 0.4 : 1.6);
      if (d > 0.15) {
        g.water.velocity(i, v);
        const nx = l.x + v.x * dt * 2.4,
          nz = l.z + v.z * dt * 2.4;
        const o = g.occ[idx(clamp(nx | 0, 0, N - 1), clamp(nz | 0, 0, N - 1))],
          B = o && g.bmap.get(o);
        if (!B || B.kind === 'field' || B.kind === 'bridge' || B.stilts) {
          l.x = nx;
          l.z = nz;
        }
        l.va += (v.x * Math.sin(l.a) - v.z * Math.cos(l.a)) * dt * 0.5;
        l.va *= 0.97;
        l.a += l.va * dt;
      }
      const y = g.terrain.bed[i] + (d > 0.15 ? d - 0.04 + Math.sin(g.real * 2 + l.a) * 0.03 : 0.08);
      l.y += (y - l.y) * Math.min(1, dt * 6);
      if (l.life < 0 || l.z > N - 1.2 || l.x < 0.5 || l.x > N - 0.5) {
        this.logs.splice(this.logs.indexOf(l), 1);
        continue;
      }
      e.set(0, l.a, d > 0.15 ? Math.sin(g.real * 1.7 + l.x) * 0.08 : 0);
      Q.setFromEuler(e);
      const s = Math.min(1, l.life / 4);
      M.compose(V(l.x, l.y, l.z), Q, V(s, s, s));
      if (l.kind) {
        if (b < 60) this.plankM.setMatrixAt(b++, M);
      } else if (a < 40) this.logM.setMatrixAt(a++, M);
    }
    this.logM.count = a;
    this.plankM.count = b;
    this.logM.instanceMatrix.needsUpdate = this.plankM.instanceMatrix.needsUpdate = true;
  }
}
