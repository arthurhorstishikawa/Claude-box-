// The world you see: blocky ground, living water, trees that bend, people, light and fog.
import { CORE, N, KIND, cousin, idx } from './terrain.js';
import { PLOT, SIDE } from './plots.js';
import { Globe, LAND } from './globe.js';
import { clamp, hash2, lerp, noise2, smooth } from './util.js';
import { YEAR } from './weather.js';
import { GROWN, OLD, PACE, ageOf } from './people.js';
import { Tracks } from './tracks.js';
import { Shore } from './shore.js';
import { Fixtures } from './fixtures.js';
import { Shafts } from './shafts.js';
import {
  MILL_Y,
  PUMP_Y,
  wheelAt,
  snowman,
  beast,
  rotor,
  building,
  forest,
  leafTone,
  remains,
  things,
  part,
  mesh,
} from './models.js';
import { thinned } from './forest.js';
import { Outland, TALL } from './outland.js';
import { Marks, laidAt } from './marks.js';
import { halfDay } from './climate.js';
import { Ground } from './ground.js';
import { BUILD, WHEELS, faces } from './defs.js';
const THREE = window.THREE;

const CH = 32; // terrain chunk size
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Tiling noise: slope in RG, value in B, a second value in A. */
function noiseTexture(n = 128) {
  const a = new Float32Array(n * n),
    b = new Float32Array(n * n);
  const tile = (x, y, s, f) => {
    let v = 0,
      amp = 0.5,
      q = f;
    for (let o = 0; o < 4; o++) {
      const X = (x / n) * q,
        Y = (y / n) * q,
        xi = Math.floor(X),
        yi = Math.floor(Y);
      let u = X - xi,
        w = Y - yi;
      u = u * u * (3 - 2 * u);
      w = w * w * (3 - 2 * w);
      const h = (i, j) => hash2(((i % q) + q) % q, ((j % q) + q) % q, s + o);
      v += amp * lerp(lerp(h(xi, yi), h(xi + 1, yi), u), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), u), w);
      amp *= 0.5;
      q *= 2;
    }
    return v;
  };
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      a[y * n + x] = tile(x, y, 11, 6);
      b[y * n + x] = tile(x, y, 47, 4);
    }
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * n + x,
        dx = a[y * n + ((x + 1) % n)] - a[y * n + ((x + n - 1) % n)],
        dy = a[((y + 1) % n) * n + x] - a[((y + n - 1) % n) * n + x];
      d[i * 4] = clamp(dx * 4 + 0.5) * 255;
      d[i * 4 + 1] = clamp(dy * 4 + 0.5) * 255;
      d[i * 4 + 2] = clamp(a[i]) * 255;
      d[i * 4 + 3] = clamp(b[i]) * 255;
    }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

const FALL = 0.8; // how far water drops between two cells before it hangs as a fall
const EDGE = [
    [1, 2],
    [3, 0],
    [0, 1],
    [2, 3],
  ],
  TWIN = [
    [0, 3],
    [2, 1],
    [3, 2],
    [1, 0],
  ]; // corners on each side of a cell, and the same corners as its neighbour counts them
/** Buildings with a wheel or sails, buildings that change by themselves, and how those look just now. */
const TURNS = new Set(['mill', 'wheel', 'sawmill', 'watermill', 'hydro', 'windpump']),
  MOVES = new Set([
    ...TURNS,
    'cistern',
    'mine',
    'colliery',
    'raft',
    'orchard',
    'icehouse',
    'lighthouse',
    'harbour',
    'memorial',
    'dryer',
    'cell',
    'watertower',
    'radio',
    'earthpit',
    'gauge',
  ]),
  lookOf = b =>
    b.kind === 'gauge'
      ? `${(b.marks || []).map(m => m.v).join()}${b.rung ? '!' : ''}`
      : b.kind === 'earthpit'
        ? '' + (b.pile || 0)
        : b.kind === 'dryer'
          ? Math.ceil((b.dried || 0) / 24) + (b.hung > 0.03 ? 'h' : '')
          : b.kind === 'cell'
            ? '' + Math.round((b.charge || 0) * 4)
            : b.kind === 'watertower'
              ? b.iced
                ? 'i'
                : ''
              : b.kind === 'radio'
                ? b.on
                  ? 'on'
                  : ''
                : b.kind === 'lighthouse'
                  ? b.lit
                    ? 'on'
                    : ''
                  : b.kind === 'harbour'
                    ? b.atsea
                      ? 'out'
                      : ''
                    : b.kind === 'memorial'
                      ? '' + (b.tale || 0)
                      : b.kind === 'orchard'
                        ? b.look || ''
                        : b.kind === 'icehouse'
                          ? '' + Math.round((b.ice || 0) * 5)
                          : '';
// Most squares of ground are wholly in the sun or wholly in the shade, so five looks at the shadow map settle them and only the
// edges pay for all sixteen. A face turned away from the sun is dark already and needs none.
{
  const C = THREE.ShaderChunk,
    soft = 'shadow = (\n\t\t\t\ttexture2DCompare( shadowMap, uv, shadowCoord.z ) +',
    at = C.shadowmap_pars_fragment.indexOf(soft),
    end = C.shadowmap_pars_fragment.indexOf('( 1.0 / 9.0 );', at);
  if (at > 0 && end > at)
    C.shadowmap_pars_fragment =
      C.shadowmap_pars_fragment.slice(0, at) +
      `float look = texture2DCompare( shadowMap, uv - texelSize, shadowCoord.z ) + texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, -dy ), shadowCoord.z ) + texture2DCompare( shadowMap, uv + vec2( -dx, 2.0 * dy ), shadowCoord.z ) + texture2DCompare( shadowMap, uv + 2.0 * texelSize, shadowCoord.z ) + texture2DCompare( shadowMap, uv, shadowCoord.z );
			if ( look < 0.5 ) shadow = 0.0; else if ( look > 4.5 ) shadow = 1.0; else ` +
      C.shadowmap_pars_fragment.slice(at);
  C.lights_fragment_begin = C.lights_fragment_begin.replace(
    '( directLight.visible && receiveShadow ) ? getShadow(',
    '( directLight.visible && receiveShadow && dot( geometryNormal, directLight.direction ) > 0.0 ) ? getShadow(',
  );
}
/** A colour by its name, read only once. The colour given back is the caller's own to change. */
let SPOTS = null; // where grass may grow, the same in every valley
const HUES = new Map(),
  hue = h => {
    let c = HUES.get(h);
    if (!c) HUES.set(h, (c = new THREE.Color(h)));
    return c;
  };
/** Give a mesh its colours before it is first drawn. Colours that turn up later can miss their way to the graphics card, when they come
 *  in the frame after a shadow pass, and then whatever wears them stays black. */
const tinted = m => {
  m.setColorAt(0, hue('#ffffff'));
  m.instanceColor.array.fill(1); // plain white, for things that are painted in their own colours
  return m;
};

export class World {
  constructor(canvas) {
    const r = (this.r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' }));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.shadowMap.autoUpdate = false;
    this.maxPR = Math.min(window.devicePixelRatio || 1, 2);
    this.pr = Math.min(this.maxPR, 1.75);
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x9fb4bd, 0.005);
    this.cam = new THREE.PerspectiveCamera(50, 1, 0.5, 900);
    this.rig = {
      x: 64,
      z: 64,
      y: 8,
      yaw: 0.6,
      pitch: 0.5,
      dist: 34,
      tx: 64,
      tz: 64,
      tyaw: 0.6,
      tpitch: 0.5,
      tdist: 34,
      lift: 0,
      tlift: 0,
    };
    this.noise = noiseTexture();
    this.data = new Uint8Array(N * N * 4);
    this.dataTex = new THREE.DataTexture(this.data, N, N, THREE.RGBAFormat);
    this.dataTex.magFilter = this.dataTex.minFilter = THREE.LinearFilter;
    this.hgt = new Float32Array(N * N * 4);
    this.hgtTex = new THREE.DataTexture(this.hgt, N, N, THREE.RGBAFormat, THREE.FloatType);
    this.hgtTex.magFilter = this.hgtTex.minFilter = THREE.NearestFilter;
    this.ground = new Ground();
    this.U = {
      uSit: { value: this.ground.tex },
      uSpan: { value: N },
      uLow: { value: 0 },
      uTime: { value: 0 },
      uWind: { value: new THREE.Vector2(1, 0) },
      uGust: { value: 0.2 },
      uSnow: { value: 0 },
      uIced: { value: 0 },
      uWet: { value: 0 },
      uHail: { value: 0 },
      uFlash: { value: 0 },
      uNight: { value: 0 },
      uGrass: { value: new THREE.Color('#7fae45') },
      uLeaf: { value: new THREE.Color('#5f9a3a') },
      uAutumn: { value: 0 },
      uBare: { value: 0 },
      uNoise: { value: this.noise },
      uData: { value: this.dataTex },
      uHgt: { value: this.hgtTex },
      uCover: { value: 0.3 },
      uCloudOff: { value: new THREE.Vector2() },
      uOverlay: { value: 0 },
      uWater: { value: 0 },
      uSky: { value: new THREE.Color('#a9c6d6') },
      uSun: { value: V(0.5, 0.8, 0.2) },
      uSunCol: { value: new THREE.Color('#fff') },
      uAmb: { value: new THREE.Color('#fff') },
      uRain: { value: 0 },
      uIce: { value: 0 },
      uFogCol: { value: new THREE.Color() },
      uFogD: { value: 0.005 },
      uCamDist: { value: 30 },
      uLamp: { value: new THREE.Vector4() },
      uLampCol: { value: new THREE.Color(0xffa04a) },
    };
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x6b5a45, 1);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 2);
    this.sun.castShadow = true;
    const small = Math.min(window.innerWidth, window.innerHeight) < 600;
    this.sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.sun, this.sun.target);
    this.lamp = { position: V(0, 0, 0), intensity: 0 };
    this.lampCol = new THREE.Color(0xffa04a); // the hearth's light is worked out in our own shaders, and only after dark

    this.matGround = this.patch(new THREE.MeshLambertMaterial({ vertexColors: true }), 'GROUND');
    this.matModel = this.patch(new THREE.MeshLambertMaterial({ vertexColors: true }), 'MODEL');
    this.matTree = this.patch(new THREE.MeshLambertMaterial({ vertexColors: true }), 'TREE');
    this.matGrass = this.patch(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 'TUFT');
    this.matCrop = this.patch(new THREE.MeshLambertMaterial({ vertexColors: true }), 'CROP');
    this.ghostOk = new THREE.MeshLambertMaterial({ color: '#c8f7e0', transparent: true, opacity: 0.72, depthWrite: true });
    this.ghostNo = new THREE.MeshLambertMaterial({ color: '#ff6a50', transparent: true, opacity: 0.6 });
    this.makeWaterMaterial();
    this.frame = 0;
    this.slow = 0;
    this.fast = 0;
  }

  /** Add weather to a stock Lambert material: wind, wetness, mud, snow, hail, cloud shadow, lightning. */
  patch(mat, kind) {
    const U = this.U;
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
        varying vec3 vW; varying vec3 vWN; varying float vGlow; varying float vMask; varying float vThin;
        uniform float uTime, uGust, uSnow; uniform vec2 uWind; uniform sampler2D uNoise;
        ${kind === 'GROUND' ? 'attribute float mask;' : ''} ${kind === 'MODEL' ? 'attribute float glow;' : ''} ${kind === 'TREE' ? 'attribute float leaf;' : ''}`,
        )
        .replace(
          '#include <project_vertex>',
          `
        vec4 wp = vec4(transformed, 1.0); vec3 wn = objectNormal;
        #ifdef USE_INSTANCING
          vec3 org = instanceMatrix[3].xyz; wp = instanceMatrix * wp; wn = mat3(instanceMatrix) * wn;
        #else
          vec3 org = vec3(0.0);
        #endif
        wp = modelMatrix * wp; wn = mat3(modelMatrix) * wn;
        vGlow = 0.0; vMask = 0.0; vThin = 0.0;
        ${kind === 'GROUND' ? 'vMask = mask;' : ''} ${kind === 'MODEL' ? 'vGlow = glow;' : ''} ${
          kind === 'TREE'
            ? `vMask = leaf; vGlow = clamp((position.y - 0.7) * 0.36, 0.0, 1.0); // how high in the crown
        #ifdef USE_INSTANCING_COLOR
          vThin = floor(instanceColor.r / 8.0 + 0.001) / 8.0; vColor.rgb = leaf > 0.5 ? color * vec3(instanceColor.r - vThin * 64.0, instanceColor.gb) : color * instanceColor.g; // bark keeps its own colour, and the red channel also carries how thin the crown is
        #endif`
            : ''
        }
        ${
          kind === 'TREE' || kind === 'TUFT' || kind === 'CROP'
            ? `
          float wave = texture2D(uNoise, org.xz * 0.011 - uWind * uTime * 0.05).b * 2.0 - 0.55;
          float fl = sin(uTime * (3.0 + uGust * 5.0) + org.x * 1.7 + org.z * 2.3);
          float up = max(0.0, wp.y - org.y);
          float bend = ${kind === 'TREE' ? '0.028 * up * up' : kind === 'CROP' ? '0.32 * up' : '0.5 * up'} * (uGust * 1.5 * wave + 0.10 * fl * (0.35 + uGust));
          wp.xz += uWind * bend; wp.y -= abs(bend) * 0.22 * ${kind === 'TREE' ? '1.0' : 'up'};`
            : ''
        }
        ${kind === 'TUFT' ? 'wp.y -= uSnow * 0.35;' : ''}
        vW = wp.xyz; vWN = normalize(wn);
        vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
        varying vec3 vW; varying vec3 vWN; varying float vGlow; varying float vMask; varying float vThin;
        uniform vec4 uLamp; uniform vec3 uLampCol; uniform float uTime, uSnow, uIced, uWet, uHail, uFlash, uNight, uCover, uOverlay, uWater, uAutumn, uBare; uniform vec3 uGrass, uLeaf, uSky, uSun, uSunCol; uniform vec2 uCloudOff; uniform sampler2D uNoise, uData, uSit; uniform float uLow, uSpan;
        float h13(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
        vec3 cell = floor(vW * 4.0 - vWN * 0.02 + 0.001);
        float grain = h13(cell); float up = smoothstep(0.5, 0.8, vWN.y); float gloss = uWet * 0.35;
        ${
          kind === 'GROUND'
            ? `
          vec2 uv = vW.xz / uSpan; float on = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
          vec4 dt = mix(vec4(0.45, 0.0, 0.0, 0.0), texture2D(uData, uv), on);
          float patchy = texture2D(uNoise, vW.xz * 0.021).b;
          vec3 g = uGrass * (0.86 + 0.3 * patchy) * mix(vec3(1.13, 1.04, 0.72), vec3(0.92, 1.0, 0.95), smoothstep(0.05, 0.55, dt.r));
          diffuseColor.rgb *= mix(vec3(1.0), g, vMask);
          diffuseColor.rgb *= 0.9 + 0.2 * grain;
          vec2 sit = texture2D(uSit, uv).rg * on; diffuseColor.rgb *= 1.0 - 0.72 * sit.r * (0.55 + 0.45 * up); // shade gathers where things stand
          float mud = smoothstep(0.04, 0.5, dt.g + (grain - 0.5) * 0.12) * up;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.215, 0.135) * (0.85 + 0.3 * grain), mud * 0.88);
          float damp = max(uWet * 0.75, smoothstep(0.6, 1.0, dt.r));
          diffuseColor.rgb *= 1.0 - 0.34 * damp; gloss = damp * 0.55 + mud * 0.25;
          float lie = smoothstep(0.0, 0.55, uSnow + (patchy - 0.5) * 0.5 * step(0.01, uSnow)) * (1.0 - smoothstep(0.0, 0.05, dt.b));
          if (uOverlay > 0.0) {
            // risk is a warm hatching on the ground, never to be taken for water; only a forecast flood is blue
            float r = dt.a, reach = step(0.06, r) * uOverlay * up; float band = 0.75 + 0.25 * step(0.5, fract((vW.x + vW.z) * 0.5 - uTime * 0.25));
            vec3 flood = mix(diffuseColor.rgb, mix(vec3(0.25, 0.62, 0.85), vec3(0.02, 0.10, 0.55), r) * band, reach * (0.45 + 0.35 * r));
            float hatch = step(0.66, fract((vW.x + vW.z) * 0.55)); vec3 warn = mix(vec3(0.95, 0.60, 0.10), vec3(0.80, 0.10, 0.03), smoothstep(0.25, 0.95, r));
            vec3 risky = mix(diffuseColor.rgb, warn, reach * (0.16 + 0.62 * hatch) * (1.0 - smoothstep(0.02, 0.06, dt.b)));
            diffuseColor.rgb = mix(risky, flood, uWater);
          }`
            : `
          diffuseColor.rgb *= 0.93 + 0.14 * grain; diffuseColor.rgb *= 1.0 - 0.22 * uWet;
          float lie = smoothstep(0.02, 0.5, uSnow);`
        }
        ${
          kind === 'TREE'
            ? `
          float id = h13(floor(vW * 0.2)); vec3 leafC = uLeaf;
          diffuseColor.rgb *= mix(vec3(1.0), leafC, vMask);
          diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.62, 0.74, 0.86), vec3(1.20, 1.12, 0.92), vGlow), vMask); // deep shade low in the crown, sunlit tips
          if (vMask > 0.5 && grain < max(uBare, vThin)) discard; lie *= mix(1.0, 0.9, vMask);`
            : ''
        }
        ${kind === 'TUFT' ? 'diffuseColor.rgb *= uGrass; lie *= 0.0;' : ''}
        vec3 snowC = vec3(0.90, 0.94, 1.0) * (0.95 + 0.07 * grain);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.70, 0.84, 0.95) * (0.8 + 0.35 * step(0.62, grain)), uIced * 0.42); diffuseColor.rgb = mix(diffuseColor.rgb, snowC, lie * up);
        if (uHail > 0.0) { float ice = step(1.0 - uHail * 0.5, h13(floor(vW * vec3(9.0, 4.0, 9.0) - vWN * 0.02) + 7.7)) * smoothstep(110.0, 40.0, length(cameraPosition - vW)) + uHail * 0.3 * smoothstep(40.0, 110.0, length(cameraPosition - vW)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.97, 1.0), ice * up); }`,
        )
        .replace(
          '#include <normal_fragment_begin>',
          kind === 'TUFT'
            ? 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'
            : '#include <normal_fragment_begin>',
        )
        .replace(
          '#include <opaque_fragment>',
          `
        if (uNight > 0.0) outgoingLight = mix(outgoingLight, dot(outgoingLight, vec3(0.3, 0.55, 0.15)) * vec3(0.86, 1.10, 1.58), uNight * 0.45); // eyes see little colour by moonlight
        if (uLamp.w > 0.0) { vec3 to = uLamp.xyz - vW; float far = length(to), q = clamp(1.0 - pow(far / 26.0, 4.0), 0.0, 1.0);
          outgoingLight += diffuseColor.rgb * uLampCol * uLamp.w * 0.31831 * max(dot(vWN, to / far), 0.0) * q * q / max(pow(far, 1.6), 0.01); }
        float cl = texture2D(uNoise, vW.xz * 0.0052 + uCloudOff).b;
        float shade = 1.0 - 0.42 * smoothstep(0.72 - uCover * 0.5, 0.86 - uCover * 0.45, cl) * (1.0 - uNight);
        outgoingLight *= shade;
        ${kind === 'GROUND' ? 'outgoingLight += diffuseColor.rgb * uLampCol * sit.g * uNight * 1.05;' : ''}
        vec3 vd = normalize(cameraPosition - vW);
        if (gloss * up > 0.0) { float fr = 1.0 - max(dot(vd, vWN), 0.0); fr *= fr; outgoingLight += uSky * gloss * up * (0.06 + 0.7 * fr * fr); }
        if (uFlash > 0.0) outgoingLight += diffuseColor.rgb * vec3(0.72, 0.82, 1.0) * uFlash * (0.55 + 0.6 * up);
        float toSun = max(dot(-vd, uSun), 0.0);
        ${
          kind === 'TREE' || kind === 'TUFT' || kind === 'CROP'
            ? `outgoingLight += diffuseColor.rgb * uSunCol * ${kind === 'TREE' ? 'vMask * ' : ''}shade * toSun * toSun * toSun * 0.3; // light comes through leaves`
            : 'if (uNight > 0.0) outgoingLight += vGlow * vec3(1.0, 0.55, 0.2) * uNight * (1.7 + 0.25 * sin(uTime * 7.0 + vW.x));'
        }
        #include <opaque_fragment>`,
        )
        .replace(
          '#include <fog_fragment>',
          `#ifdef USE_FOG
          // haze glows towards a low sun
          float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
          vec3 haze = fogColor;
          if (uLow > 0.0) { float s2 = toSun * toSun; haze += vec3(0.30, 0.13, -0.02) * uLow * s2 * s2; }
          gl_FragColor.rgb = mix(gl_FragColor.rgb, haze, fogFactor);
        #endif`,
        );
    };
    mat.customProgramCacheKey = () => 'hw-' + kind;
    return mat;
  }

  makeWaterMaterial() {
    this.matWater = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: this.U,
      vertexShader: `attribute vec4 aW; attribute float aFoam; varying vec4 vWt; varying float vFoam; varying vec3 vW; varying vec3 vN; uniform float uTime;
        void main(){ vWt = aW; vFoam = aFoam; vec4 wp = modelMatrix * vec4(position, 1.0); vN = normal;
          float sp = length(aW.zw); wp.y += normal.y * sin(wp.x * 1.3 + wp.z * 1.7 - uTime * 3.0) * 0.012 * min(sp, 2.5) * smoothstep(0.1, 0.5, aW.x);
          vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
      fragmentShader: `varying vec4 vWt; varying float vFoam; varying vec3 vW; varying vec3 vN;
        uniform float uTime, uRain, uFlash, uNight, uIce, uFogD, uCover, uGust; uniform vec2 uWind, uCloudOff; uniform vec3 uSky, uSun, uSunCol, uAmb, uFogCol; uniform sampler2D uNoise;
        vec2 h22(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
        void main(){
          if (abs(vN.y) < 0.5 && dot(vN, cameraPosition - vW) < 0.0) discard; // a fall is only seen from in front
          float d = vWt.x, turb = vWt.y; vec2 fl = vWt.zw; float sp = length(fl);
          // flow-mapped ripples: two samples carried downstream, cross-faded so they never stretch
          float t = uTime * 0.55; float p0 = fract(t), p1 = fract(t + 0.5); float w = abs(1.0 - 2.0 * p0);
          vec2 uv = vW.xz * 0.115; vec2 adv = fl * 0.17;
          vec4 a = texture2D(uNoise, uv - adv * p0), b = texture2D(uNoise, uv - adv * p1 + 0.37);
          vec4 fine = mix(texture2D(uNoise, uv * 3.1 - adv * 2.4 * p0), texture2D(uNoise, uv * 3.1 - adv * 2.4 * p1 + 0.61), w);
          vec4 m = mix(a, b, w); vec2 slope = (m.rg - 0.5) * (0.5 + sp * 0.75) + (fine.rg - 0.5) * (0.35 + sp * 0.35);
          slope += (texture2D(uNoise, vW.xz * 0.3 - uWind * uTime * 0.12).rg - 0.5) * (0.25 + uGust * 1.4);
          float ripple = 0.0;
          if (uRain > 0.02) for (int k = 0; k < 2; k++) {
            vec2 q = vW.xz * (1.5 + float(k) * 0.7) + float(k) * 5.3, c = floor(q), f = fract(q) - 0.5; vec2 h = h22(c + float(k) * 19.0);
            float ph = fract(uTime * 1.5 + h.x * 7.0); float gate = step(h.y, uRain * 1.1); vec2 o = f - (h - 0.5) * 0.4; float r = length(o);
            float ring = smoothstep(0.09, 0.0, abs(r - ph * 0.45)) * (1.0 - ph) * gate; slope += normalize(o + 1e-4) * ring * 0.9; ripple += ring;
          }
          vec3 n = normalize(vec3(-slope.x, 1.6, -slope.y)); if (abs(vN.y) < 0.5) n = normalize(vN + vec3(slope.x, 0.25, slope.y));
          vec3 v = normalize(cameraPosition - vW); float fres = 0.03 + 0.97 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
          vec3 clear = mix(vec3(0.13, 0.40, 0.37), vec3(0.015, 0.13, 0.20), smoothstep(0.1, 1.35, d));
          vec3 muddy = mix(vec3(0.34, 0.235, 0.13), vec3(0.20, 0.13, 0.07), smoothstep(0.1, 1.6, d));
          float mud = smoothstep(0.02, 0.55, turb); vec3 body = mix(clear, muddy, mud) * (0.74 + 0.28 * m.b);
          float shade = 1.0 - 0.35 * smoothstep(0.72 - uCover * 0.5, 0.86 - uCover * 0.45, texture2D(uNoise, vW.xz * 0.0052 + uCloudOff).b);
          vec3 light = uAmb * 0.72 + uSunCol * max(dot(n, uSun), 0.0) * shade * 0.5;
          vec3 col = body * light; col = mix(col, uSky * (0.75 + 0.25 * n.y), fres * (1.0 - mud * 0.35));
          col += uSunCol * pow(max(dot(reflect(-uSun, n), v), 0.0), 90.0) * 0.9 * shade;
          float foam = clamp(vFoam + smoothstep(2.3, 4.3, sp) * 0.42, 0.0, 1.0);
          float fm = smoothstep(1.02 - foam * 0.75, 1.12 - foam * 0.6, m.b * 0.75 + fine.b * 0.62);
          fm = max(fm, smoothstep(0.16, 0.02, d) * smoothstep(0.5, 0.62, fine.b) * smoothstep(0.2, 1.0, sp) * 0.6);
          col = mix(col, mix(vec3(0.93, 0.97, 1.0), vec3(0.80, 0.70, 0.55), mud) * (uAmb * 0.9 + uSunCol * 0.45), fm * 0.88);
          col += ripple * 0.10 * (uAmb + uSunCol * 0.4);
          // long glints drawn out by the current, and water lapping at the edge
          float run = smoothstep(0.25, 1.1, sp) * step(0.5, abs(vN.y)); float strand = texture2D(uNoise, vec2(vW.x * 0.22 + m.r * 0.25, vW.z * 0.035 - uTime * 0.03)).g * 0.6 + texture2D(uNoise, vec2(vW.x * 0.5 + m.g * 0.2, vW.z * 0.06 - uTime * 0.055)).b * 0.4;
          col += (uAmb * 0.5 + uSunCol * 0.25) * smoothstep(0.56, 0.72, strand) * run * 0.13 * (1.0 - mud * 0.5); col *= 1.0 - 0.18 * smoothstep(0.46, 0.34, strand) * run;
          float lap = smoothstep(0.30, 0.10, d + 0.07 * sin(uTime * 1.4 + m.b * 14.0)) * smoothstep(0.03, 0.09, d) * step(0.5, abs(vN.y)); col = mix(col, vec3(0.90, 0.96, 0.96) * (uAmb * 0.9 + uSunCol * 0.4), lap * (0.22 + 0.4 * smoothstep(0.45, 0.6, fine.b)) * (1.0 - mud * 0.6));
          float still = uIce * (1.0 - smoothstep(0.5, 1.3, sp)); col = mix(col, vec3(0.72, 0.84, 0.92) * light * (0.85 + 0.25 * step(0.55, m.b)), still * 0.85);
          col += vec3(0.7, 0.82, 1.0) * uFlash * (0.25 + fres);
          float alpha = clamp(0.42 + d * 0.95 + mud * 0.32, 0.0, 0.965); alpha = max(alpha, fres); alpha = max(alpha, max(fm, still) * 0.95);
          alpha *= smoothstep(0.0, 0.075, d); if (abs(vN.y) < 0.5) alpha = max(alpha, 0.72);
          float dist = length(cameraPosition - vW); float fog = 1.0 - exp(-uFogD * uFogD * dist * dist);
          gl_FragColor = vec4(mix(col, uFogCol, fog), alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
  }

  // ---------------------------------------------------------------- load a game
  /** Room for a village of another size: pictures of its ground, and lists as long as it has squares. */
  fit() {
    this.U.uSpan.value = N;
    this.ground.fit();
    this.wcor = this.wvel = this.wlo = this.whi = null;
    if (this.dataTex.image.width === N) return;
    this.data = new Uint8Array(N * N * 4);
    this.hgt = new Float32Array(N * N * 4);
    for (const [t, data] of [
      [this.dataTex, this.data],
      [this.hgtTex, this.hgt],
    ]) {
      t.dispose();
      t.image = { data, width: N, height: N };
    }
  }
  attach(game, realm) {
    game.measure();
    this.fit();
    this.plots(null);
    if (this.root) {
      this.scene.remove(this.root);
      this.root.traverse(o => {
        if (o.geometry) o.geometry.dispose();
      });
    }
    this.g = game;
    this.globe = realm ? realm.globe : new Globe(game.seed);
    this.cell = realm ? realm.home.cell : [0, 0];
    this.soils = null;
    this.damp = game.weather.now
      ? clamp(Math.max(game.weather.now.rain > 0.03 ? 0.7 : 0, smooth(0.16, 0.02, game.weather.dryness ?? 1) * 0.6))
      : 0;
    this.rem = null;
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.marks = new Marks(this.root);
    this.shafts = this.fixtures = this.tracks = this.shore = null;
    this.chunks = [];
    this.bmesh = new Map();
    for (let cz = 0; cz < N / CH; cz++)
      for (let cx = 0; cx < N / CH; cx++) {
        if (game.terrain.kind[idx(cx * CH, cz * CH)] === KIND.OFF) {
          this.chunks.push(null); // not the village's land: outland.js draws it
          continue;
        }
        const m = new THREE.Mesh(this.chunkGeo(cx, cz), this.matGround);
        m.receiveShadow = true;
        m.castShadow = true;
        m.renderOrder = 2;
        this.root.add(m);
        this.chunks.push(m); // ground last: what stands on it hides much of it
      }
    this.buildWater();
    this.buildTrees();
    this.buildGrass();
    this.buildPeople();
    this.buildCrops();
    this.dirty = new Set();
    this.shadowDirty = true;
    const h = game.terrain.home;
    Object.assign(this.rig, { x: h.x + 3, z: h.z, tx: h.x + 3, tz: h.z, y: game.ground(h.x, h.z) });
    this.updateData();
    game.treesDirty = true;
    this.out = realm ? new Outland(this, realm) : null;
    game.on((t, d) => {
      if (t === 'balloon') this.fixtures?.launch(d.b);
      if (t === 'built' || t === 'changed' || t === 'damaged') this.syncBuilding(d.b);
      if (t === 'removed') {
        const m = this.bmesh.get(d.b.id);
        if (m) {
          this.root.remove(m);
          m.geometry.dispose();
          m.children[0]?.geometry.dispose();
          this.bmesh.delete(d.b.id);
        }
        this.shadowDirty = true;
        this.grassDirty = true;
      }
      if (t === 'built') {
        this.grassDirty = true;
      }
      if (t === 'learned') this.shadowDirty = true;
    });
    for (const b of game.buildings) this.syncBuilding(b);
  }

  tint(kind, i, x, z) {
    const g = this.g,
      s = 0.94 + hash2(x, z, 77) * 0.12;
    if (g.water.levee[i] > 0 && !g.road[i]) return g.known.stone ? [[0.46, 0.45, 0.43], 0] : [[0.44, 0.31, 0.19], 0];
    if (g.road[i] === 2) {
      const q = 0.36 + hash2(x, z, 31) * 0.13;
      return [[q, q * 0.985, q * 0.95], 0];
    }
    if (g.road[i] === 3) {
      const q = 0.9 + hash2(x, z, 5) * 0.2;
      return [[0.43 * q, 0.37 * q, 0.2 * q], 0];
    }
    if (g.road[i]) return [[0.56 * s, 0.44 * s, 0.29 * s], 0]; // trodden hard and pale, unlike bare ground
    if (g.terrain.bed[i] < g.terrain.base[i] - 0.1) return [[0.22, 0.155, 0.1], 0];
    const c = this.soil(i, x, z, kind);
    if (kind === KIND.SAND && g.terrain.lip[i] === 1) for (let k = 0; k < 3; k++) c[0][k] *= 0.78;
    return c; // the edge stays wet
  }
  /** Colour of the bare square, as the whole world is coloured (globe.js), kept so that digging need not ask twice. */
  soil(i, x, z, kind) {
    const S = (this.soils ||= { c: new Float32Array(N * N * 4), k: new Uint8Array(N * N) });
    if (S.k[i] !== kind + 1) {
      const G = this.globe,
        [cx, cz] = this.cell,
        P = this.g.terrain.pad || 0,
        X = x + 0.5 + cx * LAND - P,
        Z = z + 0.5 + cz * LAND - P,
        o = G.at(X, Z);
      o.h = this.g.terrain.base[i];
      S.c.set(G.paint(o, X, Z, kind), i * 4);
      S.k[i] = kind + 1;
    }
    return [[S.c[i * 4], S.c[i * 4 + 1], S.c[i * 4 + 2]], S.c[i * 4 + 3]];
  }

  chunkGeo(cx, cz) {
    const T = this.g.terrain,
      pos = [],
      nor = [],
      colr = [],
      mask = [],
      ind = [];
    let H = T.bed;
    for (const b of this.g.buildings)
      if (b.up && (b.kind === 'dam' || b.kind === 'seawall')) {
        if (H === T.bed) H = H.slice();
        for (let z = b.z; z < b.z + b.d; z++) for (let x = b.x; x < b.x + b.w; x++) H[z * N + x] = T.base[z * N + x];
      } else if (b.kind === 'sluice' && b.shut) {
        if (H === T.bed) H = H.slice();
        H[b.z * N + b.x] = b.low;
      } // under a shut gate the ditch is still a ditch: the leaf is what stops the water
    const at = (x, z) => (x < 0 || z < 0 || x >= N || z >= N || T.kind[z * N + x] === KIND.OFF ? -99 : H[z * N + x]);
    const quad = (p, n, c, m, ao) => {
      const o = pos.length / 3;
      for (let k = 0; k < 4; k++) {
        pos.push(p[k * 3], p[k * 3 + 1], p[k * 3 + 2]);
        nor.push(n[0], n[1], n[2]);
        const a = ao[k];
        colr.push(c[k][0] * a, c[k][1] * a, c[k][2] * a);
        mask.push(m);
      }
      if (ao[0] + ao[2] > ao[1] + ao[3]) ind.push(o, o + 1, o + 2, o, o + 2, o + 3);
      else ind.push(o + 1, o + 2, o + 3, o + 1, o + 3, o);
    };
    const dirt = [0.37, 0.265, 0.17],
      deep = [0.25, 0.21, 0.175],
      rock = [0.36, 0.355, 0.35];
    for (let z = cz * CH; z < (cz + 1) * CH; z++)
      for (let x = cx * CH; x < (cx + 1) * CH; x++) {
        const i = z * N + x,
          h = H[i],
          [c, m] = this.tint(T.kind[i], i, x, z);
        const occ = (a, b, d) => 1 - 0.13 * ((a > h + 0.2 ? 1 : 0) + (b > h + 0.2 ? 1 : 0) + (d > h + 0.2 ? 1 : 0));
        const l = at(x - 1, z),
          r = at(x + 1, z),
          u = at(x, z - 1),
          d = at(x, z + 1);
        const a00 = occ(l, u, at(x - 1, z - 1)),
          a10 = occ(r, u, at(x + 1, z - 1)),
          a11 = occ(r, d, at(x + 1, z + 1)),
          a01 = occ(l, d, at(x - 1, z + 1));
        quad([x, h, z + 1, x + 1, h, z + 1, x + 1, h, z, x, h, z], [0, 1, 0], [c, c, c, c], m, [a01, a11, a10, a00]);
        const mine = laidAt(this.g, i),
          rim = (k, a, b, e, f) =>
            quad([a, h + 0.03, f, e, h + 0.03, f, e, h + 0.03, b, a, h + 0.03, b], [0, 1, 0], [k, k, k, k], 0, [1, 1, 1, 1]);
        [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ].forEach(([dx, dz], s) => {
          // edges: verges, kerbs, and the earth thrown up beside a ditch
          if (x + dx < 0 || z + dz < 0 || x + dx >= N || z + dz >= N) return;
          const o = laidAt(this.g, i + dx + dz * N);
          if (o === mine || this.g.occ[i + dx + dz * N]) return;
          const k =
            mine === 'pave'
              ? [0.62, 0.61, 0.58]
              : mine === 'path'
                ? [0.3, 0.215, 0.13]
                : mine === 'levee'
                  ? [0.27, 0.185, 0.11]
                  : !mine && o === 'ditch'
                    ? [0.36, 0.25, 0.15]
                    : null;
          if (!k) return;
          const t = mine ? 0.13 : 0.24;
          rim(k, s === 1 ? x + 1 - t : x, s === 3 ? z + 1 - t : z, s === 0 ? x + t : x + 1, s === 2 ? z + t : z + 1);
        });
        const side = T.kind[i] === KIND.ROCK ? rock : m ? dirt : [c[0] * 0.8, c[1] * 0.8, c[2] * 0.8];
        const wall = (nh, p, n, sh) => {
          if (nh >= h - 0.01) return;
          const lo = nh < -50 ? -7 : nh,
            bot = h - lo > 2 ? deep : side;
          const pts = p(h, lo);
          quad(pts, n, [bot, bot, side, side], 0, [sh * 0.78, sh * 0.78, sh, sh]);
        };
        wall(r, (a, b) => [x + 1, b, z + 1, x + 1, b, z, x + 1, a, z, x + 1, a, z + 1], [1, 0, 0], 1);
        wall(l, (a, b) => [x, b, z, x, b, z + 1, x, a, z + 1, x, a, z], [-1, 0, 0], 1);
        wall(d, (a, b) => [x, b, z + 1, x + 1, b, z + 1, x + 1, a, z + 1, x, a, z + 1], [0, 0, 1], 1);
        wall(u, (a, b) => [x + 1, b, z, x, b, z, x, a, z, x + 1, a, z], [0, 0, -1], 1);
      }
    return this.geo(pos, nor, colr, mask, ind);
  }
  geo(pos, nor, colr, mask, ind) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
    g.setAttribute('mask', new THREE.Float32BufferAttribute(mask, 1));
    g.setIndex(ind);
    return g;
  }

  // ---------------------------------------------------------------- water surface
  buildWater() {
    const cap = (this.wcap = N * N * 4 + 26000);
    const g = new THREE.BufferGeometry(),
      dyn = (n, k) => {
        const a = new THREE.BufferAttribute(new Float32Array(n * k), k);
        a.setUsage(THREE.DynamicDrawUsage);
        return a;
      };
    g.setAttribute('position', dyn(cap, 3));
    g.setAttribute('normal', dyn(cap, 3));
    g.setAttribute('aW', dyn(cap, 4));
    g.setAttribute('aFoam', dyn(cap, 1));
    const ix = new Uint32Array((cap / 4) * 6);
    for (let k = 0, o = 0; k < ix.length; k += 6, o += 4) ix.set([o, o + 1, o + 2, o, o + 2, o + 3], k);
    g.setIndex(new THREE.BufferAttribute(ix, 1));
    this.water = new THREE.Mesh(g, this.matWater);
    this.water.frustumCulled = false;
    this.water.renderOrder = 2;
    this.root.add(this.water);
    this.surf = new Float32Array(N * N);
  }

  updateWater() {
    const W = this.g.water,
      H = W.h,
      B = W.bed,
      S = this.surf,
      g = this.water.geometry,
      C = (this.wcor ||= new Float32Array(N * N * 4 * 6)),
      V2 = (this.wvel ||= new Float32Array(N * N * 2));
    const P = g.attributes.position.array,
      Nn = g.attributes.normal.array,
      A = g.attributes.aW.array,
      F = g.attributes.aFoam.array;
    const MIN = 0.035,
      v = { x: 0, z: 0 };
    let n = 0;
    const lo = (this.wlo ||= new Int16Array(N).fill(0)),
      hi = (this.whi ||= new Int16Array(N).fill(N - 1));
    let z0 = N,
      z1 = -1; // only the wet stretch of each row
    for (let z = 0; z < N; z++) {
      for (let i = z * N + lo[z], e = z * N + hi[z]; i <= e; i++) S[i] = -99;
      let l = N,
        r = -1;
      for (let x = W.lo[z], e = W.hi[z]; x <= e; x++) {
        const i = z * N + x;
        if (H[i] > MIN) {
          S[i] = B[i] + H[i];
          W.velocity(i, v);
          V2[i * 2] = v.x;
          V2[i * 2 + 1] = v.z;
          if (x < l) l = x;
          r = x;
        }
      }
      lo[z] = l;
      hi[z] = r;
      if (r >= 0) {
        if (z < z0) z0 = z;
        z1 = z;
      }
    }
    const OFF = [
        [0, 1],
        [1, 1],
        [1, 0],
        [0, 0],
      ],
      near = [0, 0, 0, 0],
      kOf = [0, 0, 0, 0];
    // Every corner is worked out once and handed to all the cells that meet there, so the sheet has no
    // cracks. Cells at a similar level share it, which makes a rapid one slope; a real drop splits it.
    for (let cz = z0; cz <= z1 + 1; cz++)
      for (
        let cx = Math.min(cz < N ? lo[cz] : N, cz ? lo[cz - 1] : N),
          ce = Math.max(cz < N ? hi[cz] : -1, cz ? hi[cz - 1] : -1) + 1;
        cx <= ce;
        cx++
      ) {
        const c0 = cz * N + cx;
        if (cx > 0 && cz > 0 && cx < N && cz < N && S[c0] < -50 && S[c0 - 1] < -50 && S[c0 - N] < -50 && S[c0 - N - 1] < -50)
          continue; // nearly all of the valley is dry
        let m = 0,
          dry = 1e9,
          dry2 = 1e9;
        for (let b = -1; b <= 0; b++)
          for (let a = -1; a <= 0; a++) {
            const qx = cx + a,
              qz = cz + b;
            if (qx < 0 || qz < 0 || qx >= N || qz >= N) continue;
            const j = qz * N + qx;
            if (S[j] < -50) {
              if (B[j] < dry) {
                dry2 = dry;
                dry = B[j];
              } else if (B[j] < dry2) dry2 = B[j];
              continue;
            }
            let k = m++;
            while (k > 0 && S[near[k - 1]] > S[j]) {
              near[k] = near[k - 1];
              kOf[k] = kOf[k - 1];
              k--;
            }
            near[k] = j;
            kOf[k] = a ? (b ? 1 : 2) : b ? 0 : 3;
          }
        for (let p = 0; p < m;) {
          let e = p + 1;
          while (e < m && S[near[e]] - S[near[e - 1]] < FALL && S[near[e]] - S[near[p]] < FALL * 1.3) e++;
          let y = 0,
            d = 0,
            tb = 0,
            vx = 0,
            vz = 0;
          const c = e - p;
          for (let q = p; q < e; q++) {
            const j = near[q];
            y += S[j];
            d += H[j];
            tb += Math.min(1, W.sed[j] / Math.max(H[j], 0.05));
            vx += V2[j * 2];
            vz += V2[j * 2 + 1];
          }
          y /= c;
          let dm = c;
          if (dry < y + 0.12 && dry > y - 0.3) dm++;
          if (dry2 < y + 0.12 && dry2 > y - 0.3) dm++;
          d /= dm;
          tb /= c;
          vx /= c;
          vz /= c;
          const steep = clamp((S[near[e - 1]] - S[near[p]] - 0.22) * 1.1) * clamp(Math.hypot(vx, vz) * 0.8),
            foam = Math.max(steep * 0.6, clamp(((Math.hypot(vx, vz) - 1.6) * 0.15) / (0.35 + d)));
          for (let q = p; q < e; q++) {
            const o = (near[q] * 4 + kOf[q]) * 6;
            C[o] = Math.max(y, B[near[q]] + 0.03);
            C[o + 1] = d;
            C[o + 2] = tb;
            C[o + 3] = vx;
            C[o + 4] = vz;
            C[o + 5] = foam;
          }
          p = e;
        }
      }
    const put = (o, x, y, z, nx, ny, nz, d, vz, foam) => {
      const p = n * 3,
        q = n * 4;
      P[p] = x;
      P[p + 1] = y;
      P[p + 2] = z;
      Nn[p] = nx;
      Nn[p + 1] = ny;
      Nn[p + 2] = nz;
      A[q] = d;
      A[q + 1] = C[o + 2];
      A[q + 2] = C[o + 3];
      A[q + 3] = vz;
      F[n] = foam;
      n++;
    };
    for (let z = Math.max(0, z0); z <= z1 && n < this.wcap - 24; z++)
      for (let x = lo[z]; x <= hi[z]; x++) {
        const i = z * N + x,
          s = S[i];
        if (s < -50) continue;
        for (let k = 0; k < 4; k++) {
          const o = (i * 4 + k) * 6;
          put(o, x + OFF[k][0], C[o], z + OFF[k][1], 0, 1, 0, C[o + 1], C[o + 4], C[o + 5]);
        }
        // where the sheet is split, water hangs from the upper corner exactly to the lower one
        for (let e = 0; e < 4; e++) {
          const dx = [1, -1, 0, 0][e],
            dz = [0, 0, 1, -1][e],
            a = x + dx,
            b = z + dz;
          if (a < 0 || b < 0 || a >= N || b >= N) continue;
          const j = b * N + a,
            wet = S[j] > -50;
          if (wet ? S[j] >= s : s - B[j] < 0.1) continue;
          const [k0, k1] = EDGE[e],
            o0 = (i * 4 + k0) * 6,
            o1 = (i * 4 + k1) * 6,
            l0 = wet ? C[(j * 4 + TWIN[e][0]) * 6] : B[j],
            l1 = wet ? C[(j * 4 + TWIN[e][1]) * 6] : B[j],
            drop = Math.max(C[o0] - l0, C[o1] - l1);
          if (drop < 0.004) continue;
          const flat = drop < 0.3,
            nx = flat ? 0 : dx,
            ny = flat ? 1 : 0,
            nz = flat ? 0 : dz,
            sp = Math.hypot(C[o0 + 3], C[o0 + 4]),
            fo = clamp((drop - 0.2) * 1.4) * clamp(sp * 0.7 + 0.15);
          for (const [o, k, y] of [
            [o0, k0, Math.min(l0, C[o0])],
            [o1, k1, Math.min(l1, C[o1])],
            [o1, k1, C[o1]],
            [o0, k0, C[o0]],
          ])
            put(
              o,
              x + OFF[k][0],
              y,
              z + OFF[k][1],
              nx,
              ny,
              nz,
              flat ? C[o + 1] : 0.35,
              C[o + 4] + (flat ? 0 : 1),
              flat ? C[o + 5] : fo,
            );
        }
      }
    for (const k of ['position', 'normal', 'aW', 'aFoam']) {
      const a = g.attributes[k];
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = true;
    }
    g.setDrawRange(0, (n / 4) * 6);
  }

  /** Per-cell soil, mud and overlay for the ground shader; heights for rain and hail. */
  updateData() {
    const g = this.g,
      W = g.water,
      T = g.terrain,
      d = this.data,
      h = this.hgt;
    const ov = this.overlay;
    for (let i = 0; i < N * N; i++) {
      const k = i * 4;
      d[k] = W.soil[i] * 255;
      d[k + 1] = W.silt[i] * 255;
      d[k + 2] = W.h[i] > 0.02 ? Math.min(255, W.h[i] * 255) : 0;
      d[k + 3] = ov ? clamp(ov[i]) * 255 : 0;
      const o = g.occ[i];
      let top = T.kind[i] === KIND.OFF ? T.base[i] : T.bed[i];
      if (o) {
        const b = g.bmap && g.bmap.get(o);
        if (b && b.prog >= 1 && b.kind !== 'field')
          top =
            b.kind === 'bridge' || b.kind === 'dam'
              ? b.y
              : b.kind === 'seawall'
                ? T.bed[i]
                : b.y + (b.stilts ? 1.1 : 0) + 2 + Math.min(14, b.lv || 0) * 1.1;
      }
      h[k] = top;
      h[k + 1] = W.h[i] > 0.05 ? T.bed[i] + W.h[i] : -99;
    }
    this.dataTex.needsUpdate = true;
    this.hgtTex.needsUpdate = true;
  }

  // ---------------------------------------------------------------- things
  /** The posts of a moored house stay where they are while it rides up and down them. */
  moor(b, m, lift) {
    let q = m.children[0];
    if (!q) {
      const P = [];
      for (const x of [-1.42, 1.26]) for (const z of [-1.42, 1.26]) P.push([x, -0.6, z, 0.16, 3.5, 0.16, '#7a5233']);
      q = new THREE.Mesh(mesh(P, b.id), this.matModel);
      q.castShadow = true;
      m.add(q);
    }
    q.position.y = -lift;
  }
  syncBuilding(b) {
    let m = this.bmesh.get(b.id);
    if (!this.g.buildings.includes(b)) return;
    if (!m) {
      m = new THREE.Mesh(undefined, this.matModel);
      m.castShadow = m.receiveShadow = true;
      this.root.add(m);
      this.bmesh.set(b.id, m);
    } else m.geometry.dispose();
    m.geometry = building(b);
    m.position.set(b.x + b.w / 2, b.y, b.z + b.d / 2);
    m.rotation.y = b.kind === 'bridge' || b.kind === 'dam' ? 0 : (b.rot * Math.PI) / 2;
    // undermined footings: the whole frame leans and sinks at one corner
    const lean =
      b.kind === 'field' || b.kind === 'link' || b.kind === 'bridge' || b.kind === 'dam' ? 0 : (1 - (b.base ?? 1)) * 0.2;
    m.rotation.z = lean * (b.id % 2 ? 1 : -1);
    m.rotation.x = lean * 0.6 * (b.id % 3 ? 1 : -1);
    m.position.y = b.y - lean * 1.6;
    if (TURNS.has(b.kind) && b.prog >= 1) {
      let q = m.children[0];
      if (!q) {
        q = new THREE.Mesh(undefined, this.matModel);
        q.castShadow = true;
        if (b.kind === 'mill') q.position.set(0, MILL_Y, 1.36);
        else if (b.kind === 'windpump') {
          q.position.set(0, PUMP_Y, 0.68);
          q.scale.setScalar(0.5);
        }
        m.add(q);
      } else q.geometry.dispose();
      if (WHEELS.includes(b.kind)) q.position.set(...wheelAt(b));
      q.geometry = rotor(b);
      m.userData.furl = !!b.furl;
    }
    m.userData.step = Math.floor(b.prog * 6);
    m.userData.water = Math.round((b.water || 0) * 6);
    m.userData.look = lookOf(b);
    this.shadowDirty = true;
  }

  buildTrees() {
    const W = this.g.terrain.woods;
    this.treeGeos = W.map(k => forest()[k]);
    this.treeLow = W.map(k => forest(true)[k]);
    this.groves = new Map(); // one batch per kind and quarter of the map, so whole groves off screen are skipped
  }
  updateTrees() {
    const M = new THREE.Matrix4(),
      Q = new THREE.Quaternion(),
      S = V(),
      P = V(),
      ax = V(),
      c = new THREE.Color(),
      g = this.g,
      GW = 32,
      pad = this.g.terrain.pad || 0,
      bins = new Map();
    this.updateRemains();
    for (const t of g.trees)
      if (t.alive && !t.dead) {
        const k = t.type + cousin(t.x - pad, t.z - pad, t.type),
          id = ((t.z / GW) | 0) * 64 + ((t.x / GW) | 0) * 4 + k;
        let L = bins.get(id);
        if (!L) bins.set(id, (L = []));
        L.push(t);
      }
    for (const [id, m] of this.groves) if (!bins.has(id)) m.count = 0;
    for (const [id, L] of bins) {
      let m = this.groves.get(id),
        n = 0;
      if (!m || m.instanceMatrix.count < L.length) {
        if (m) {
          this.root.remove(m);
          m.dispose();
        }
        m = new THREE.InstancedMesh(this.treeGeos[id % 4], this.matTree, L.length + 24);
        m.castShadow = m.receiveShadow = true;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        const gx = ((id >> 2) % 16) * GW + GW / 2,
          gz = (id >> 6) * GW + GW / 2;
        let lo = 1e9,
          hi = -1e9;
        for (const t of L) {
          const y = g.terrain.bed[idx(t.x, t.z)];
          lo = Math.min(lo, y);
          hi = Math.max(hi, y);
        }
        m.boundingSphere = new THREE.Sphere(V(gx, (lo + hi) / 2 + 2, gz), Math.hypot(GW * 0.75, (hi - lo) / 2 + 4) + 3);
        this.root.add(m);
        this.groves.set(id, m);
      }
      const k = (id % 4) & 1;
      for (const t of L) {
        const r = hash2(t.x, t.z, 3),
          y = g.terrain.bed[idx(t.x, t.z)];
        if (t.fall) {
          ax.set(Math.sin(t.dir), 0, -Math.cos(t.dir));
          Q.setFromAxisAngle(ax, -t.fall * t.fall * 1.5);
        } else Q.setFromAxisAngle(ax.set(0, 1, 0), Math.floor(r * 4) * 1.5708);
        const s = t.size * 1.18;
        S.set(s, s * (0.95 + r * 0.25), s);
        P.set(t.x + 0.5, y, t.z + 0.5);
        M.compose(P, Q, S);
        m.setMatrixAt(n, M);
        leafTone(c, g.terrain.woods[id % 4], t.x, t.z, this.U.uAutumn.value);
        const d = clamp(((t.dry || 0) - 0.15) / 0.6),
          q = t.char || 0;
        if (d > 0) c.setRGB(lerp(c.r, k ? 1.5 : 2.0, d), lerp(c.g, k ? 0.48 : 0.66, d), lerp(c.b, 0.5, d));
        if (q > 0.05) c.multiplyScalar(1 - 0.78 * Math.min(1, q * 1.2));
        c.r += Math.floor(clamp(thinned(t)) * 7.99) * 8;
        m.setColorAt(n++, c);
      }
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor.needsUpdate = true;
    }
    this.shadowDirty = true;
  }

  /** Dead trees, stumps, and the bands on the trees being saved. */
  updateRemains() {
    const g = this.g,
      R = (this.rem ||= remains().map(q => {
        const m = new THREE.InstancedMesh(q, this.matTree, 1200);
        m.castShadow = m.receiveShadow = true;
        m.frustumCulled = false;
        m.count = 0;
        this.root.add(m);
        return m;
      })),
      M = new THREE.Matrix4(),
      Q = new THREE.Quaternion(),
      S = V(),
      P = V(),
      ax = V(),
      c = new THREE.Color(),
      n = [0, 0, 0];
    const put = (k, x, z, s, h) => {
      S.set(s, h, s);
      P.set(x + 0.5, g.terrain.bed[idx(x, z)], z + 0.5);
      M.compose(P, Q, S);
      R[k].setMatrixAt(n[k], M);
      R[k].setColorAt(n[k]++, c);
    };
    for (const t of g.trees)
      if (t.alive && (t.dead || t.keep) && n[0] < 1200 && n[2] < 1200) {
        const r = hash2(t.x, t.z, 3);
        if (t.fall) {
          ax.set(Math.sin(t.dir), 0, -Math.cos(t.dir));
          Q.setFromAxisAngle(ax, -t.fall * t.fall * 1.5);
        } else Q.setFromAxisAngle(ax.set(0, 1, 0), Math.floor(r * 4) * 1.5708);
        if (t.dead) {
          const f = 1 - 0.8 * (t.char || 0);
          c.setRGB(f, f * 0.97, f * (0.9 + 0.1 * r));
          put(0, t.x, t.z, t.size * 1.1, t.size * (0.85 + r * 0.4));
        } else {
          c.setRGB(1, 1, 1);
          put(2, t.x, t.z, 0.7 + 0.3 * t.size, 0.4 + 0.6 * t.size);
        }
      }
    Q.identity();
    for (const s of g.stumps || []) {
      const r = hash2(s.i % N, (s.i / N) | 0, 3);
      c.setRGB(0.85 + r * 0.3, 0.85 + r * 0.25, 0.85 + r * 0.2);
      put(1, s.i % N, (s.i / N) | 0, 0.85 + r * 0.35, 0.8 + r * 0.6);
    }
    R.forEach((m, k) => {
      m.count = n[k];
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    });
  }

  buildGrass() {
    const P = [],
      Nn = [],
      C = [];
    for (let k = 0; k < 4; k++) {
      const a = k * 1.7,
        x = Math.cos(a) * 0.12,
        z = Math.sin(a) * 0.12,
        w = 0.05,
        h = 0.24 + (k % 2) * 0.12;
      P.push(x - w * Math.sin(a), 0, z + w * Math.cos(a), x + w * Math.sin(a), 0, z - w * Math.cos(a), x * 1.7, h, z * 1.7);
      for (let q = 0; q < 3; q++) {
        Nn.push(0, 1, 0);
        const s = q === 2 ? 1.15 : 0.7;
        C.push(s, s, s);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    const room = 1 + (this.g.land?.open.length || 0) / 16; // as thick on new land as on old
    this.most = Math.round(5200 * room);
    this.tufts = new THREE.InstancedMesh(g, this.matGrass, this.most);
    this.tufts.receiveShadow = true;
    this.tufts.frustumCulled = false;
    this.root.add(this.tufts);
    const fl = mesh(
      [
        [-0.02, 0, -0.02, 0.04, 0.26, 0.04, '#7fae45'],
        [-0.07, 0.24, -0.07, 0.14, 0.1, 0.14, '#ffffff'],
      ],
      1,
      0,
    );
    this.flowers = tinted(new THREE.InstancedMesh(fl, this.matCrop, 420));
    this.flowers.frustumCulled = false;
    this.root.add(this.flowers);
    this.bits = {};
    this.grassDirty = true;
    this.buildBanks();
  }
  /** Reeds and river stones along the water's edge. */
  buildBanks() {
    const g = this.g,
      T = g.terrain,
      M = new THREE.Matrix4(),
      Q = new THREE.Quaternion(),
      e = new THREE.Euler(),
      c = new THREE.Color(),
      reeds = [],
      rocks = [];
    for (let i = 0; i < N * N; i++) {
      const x = i % N,
        z = (i / N) | 0,
        q = hash2(x, z, 51),
        l = T.lip[i];
      if (T.kind[i] === KIND.OFF) continue;
      if (l === 1 && T.base[i] - T.plain(z) < 0.6 && T.kind[i] !== KIND.DIRT && noise2(x * 0.17, z * 0.17, 52) > 0.5)
        for (let k = 0; k < 4; k++)
          reeds.push([x + hash2(k, i, 1), T.base[i], z + hash2(k, i, 2), 1.5 + hash2(k, i, 3) * 1.6, k + q * 6]);
      if (l === 0 && q > 0.93 && T.lip[i + 1] + (T.lip[i - 1] || 0) + (T.lip[i + N] || 0) + (T.lip[i - N] || 0) > 0)
        rocks.push([x + 0.5, T.base[i], z + 0.5, 0.5 + hash2(x, z, 53) * 0.55, q * 90]);
      else if (l === 1 && q > 0.95 && T.kind[i] !== KIND.DIRT)
        rocks.push([x + 0.5, T.base[i], z + 0.5, 0.3 + hash2(x, z, 53) * 0.35, q * 90]);
    }
    this.reeds = new THREE.InstancedMesh(this.tufts.geometry, this.matGrass, Math.max(1, reeds.length));
    this.rocks = new THREE.InstancedMesh(
      mesh(
        [
          [-0.5, -0.4, -0.42, 1, 0.75, 0.84, '#8b8c88'],
          [-0.34, 0.3, -0.3, 0.7, 0.26, 0.62, '#9b9c97'],
          [0.3, -0.4, 0.1, 0.42, 0.5, 0.5, '#7c7e7b'],
        ],
        1,
        0,
      ),
      this.matModel,
      Math.max(1, rocks.length),
    );
    reeds.forEach(([x, y, z, s, a], k) => {
      M.compose(V(x, y - 0.05, z), Q.setFromEuler(e.set(0, a, 0)), V(0.9, s, 0.9));
      this.reeds.setMatrixAt(k, M);
      this.reeds.setColorAt(k, c.setRGB(0.72 + (k % 5) * 0.05, 0.86, 0.6));
    });
    rocks.forEach(([x, y, z, s, a], k) => {
      M.compose(V(x, y, z), Q.setFromEuler(e.set(0, a, 0)), V(s, s * 0.9, s));
      this.rocks.setMatrixAt(k, M);
    });
    this.reeds.count = reeds.length;
    this.rocks.count = rocks.length;
    this.reeds.receiveShadow = this.rocks.receiveShadow = this.rocks.castShadow = true;
    this.reeds.frustumCulled = this.rocks.frustumCulled = false;
    this.root.add(this.reeds, this.rocks);
  }
  updateGrass() {
    const all = Math.round((17000 * N * N) / (CORE * CORE));
    if (SPOTS?.length !== all * 6) {
      // where a tuft may stand, how large, which way round, how bright, and whether it is a flower
      SPOTS = new Float32Array(all * 6);
      for (let k = 0; k < all; k++) {
        const o = k * 6,
          x = (SPOTS[o] = hash2(k, 1, 3) * N),
          z = (SPOTS[o + 1] = hash2(k, 2, 3) * N),
          s = noise2(x * 0.16, z * 0.16, 8) < 0.38 ? 0 : 0.8 + hash2(k, 3, 3) * 0.9;
        SPOTS[o + 2] = s;
        SPOTS[o + 3] = Math.cos(k) * s;
        SPOTS[o + 4] = Math.sin(k) * s;
        SPOTS[o + 5] = hash2(k, 4, 3) > 0.94 ? 0 : 0.85 + hash2(k, 5, 3) * 0.35;
      }
    }
    const g = this.g,
      T = g.terrain,
      W = g.water,
      M = new THREE.Matrix4();
    let n = 0,
      f = 0;
    if (!this.tufts.instanceColor) this.tufts.setColorAt(0, hue('#ffffff'));
    const A = this.tufts.instanceMatrix.array,
      C = this.tufts.instanceColor.array;
    for (let k = 0; k < all && n < this.most; k++) {
      const o = k * 6,
        s = SPOTS[o + 2];
      if (!s) continue;
      const x = SPOTS[o],
        z = SPOTS[o + 1],
        i = idx(x | 0, z | 0);
      if (T.kind[i] !== KIND.GRASS || T.lip[i] < 1 || g.occ[i] || g.road[i] || W.levee[i] > 0 || T.bed[i] < T.base[i]) continue;
      const v = SPOTS[o + 5];
      if (!v && f < 420) {
        M.makeScale(1, 1, 1);
        M.setPosition(x, T.bed[i], z);
        this.flowers.setMatrixAt(f, M);
        this.flowers.setColorAt(f++, hue(['#ffe27a', '#f4f1ff', '#e98aa0', '#9fb4ff'][k % 4]));
        continue;
      }
      const [p, m] = this.soil(i, x | 0, z | 0, T.kind[i]),
        b = v || 1;
      if (!m) continue;
      const a = n * 16,
        c = SPOTS[o + 3],
        r = SPOTS[o + 4];
      A[a] = c;
      A[a + 1] = 0;
      A[a + 2] = -r;
      A[a + 3] = 0;
      A[a + 4] = 0;
      A[a + 5] = s;
      A[a + 6] = 0;
      A[a + 7] = 0;
      A[a + 8] = r;
      A[a + 9] = 0;
      A[a + 10] = c;
      A[a + 11] = 0;
      A[a + 12] = x;
      A[a + 13] = T.bed[i];
      A[a + 14] = z;
      A[a + 15] = 1;
      C[n * 3] = p[0] * b;
      C[n * 3 + 1] = p[1] * b;
      C[n * 3 + 2] = p[2] * b;
      n++;
    }
    this.tuftsAll = n;
    this.tufts.count = Math.min(n, this.most * [1, 0.62, 0.27][this.lite || 0]) | 0;
    this.flowers.count = f;
    this.tufts.instanceMatrix.needsUpdate = this.flowers.instanceMatrix.needsUpdate = this.tufts.instanceColor.needsUpdate = true;
    if (this.flowers.instanceColor) this.flowers.instanceColor.needsUpdate = true;
  }
  /** Bushes, boulders and whatever else grows wild here. */
  updateWild() {
    const g = this.g,
      T = g.terrain,
      M = new THREE.Matrix4(),
      c = new THREE.Color();
    const by = {};
    for (let i = 0; i < N * N; i++) {
      const x = i % N,
        z = (i / N) | 0;
      if (
        T.free[i] < 0.35 ||
        g.occ[i] ||
        g.road[i] ||
        T.kind[i] === KIND.DIRT ||
        T.kind[i] === KIND.ROCK ||
        T.kind[i] === KIND.OFF ||
        T.lip[i] < 4 ||
        g.treeAt.has(i) ||
        g.water.levee[i] > 0 ||
        T.bed[i] < T.base[i]
      )
        continue;
      const k = T.thing(x, z, T.free[i]);
      if (k && !TALL.has(k)) (by[k] ||= []).push(i);
    }
    for (const k of Object.keys({ ...by, ...this.bits })) {
      // what grows wild here, wherever nothing else stands
      const L = by[k] || [];
      let m = this.bits[k];
      if (!m || m.instanceMatrix.count < L.length) {
        if (m) {
          this.root.remove(m);
          m.dispose();
        }
        m = this.bits[k] = new THREE.InstancedMesh(things()[k], this.matModel, L.length + 40);
        m.receiveShadow = true;
        m.frustumCulled = false;
        this.root.add(m);
      }
      L.forEach((i, j) => {
        const x = i % N,
          z = (i / N) | 0,
          r = hash2(x, z, 41),
          s = 0.95 + r * 0.5;
        M.makeRotationY(Math.floor(r * 97) * 1.5708);
        M.scale(V(s, s * 1.05, s));
        M.setPosition(x + 0.5, T.bed[i], z + 0.5);
        m.setMatrixAt(j, M);
        m.setColorAt(j, c.setScalar(0.88 + r * 0.24));
      });
      m.count = L.length;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  buildCrops() {
    const g = part([
      [-0.03, 0, -0.03, 0.06, 0.62, 0.06, '#ffffff'],
      [-0.07, 0.5, -0.07, 0.14, 0.26, 0.14, '#ffffff'],
      [-0.12, 0.2, -0.02, 0.24, 0.05, 0.05, '#ffffff'],
    ]);
    this.crops = tinted(new THREE.InstancedMesh(g, this.matCrop, 64 * 26));
    this.crops.castShadow = false;
    this.crops.receiveShadow = true;
    this.crops.frustumCulled = false;
    this.crops.count = 0;
    this.root.add(this.crops);
  }
  updateCrops() {
    const need = 64 * this.g.buildings.reduce((n, b) => n + (b.kind === 'field'), 0);
    this.crops = this.roomFor(this.crops, need);
    const M = new THREE.Matrix4(),
      Q = new THREE.Quaternion(),
      e = new THREE.Euler(),
      c = new THREE.Color(),
      a = new THREE.Color('#79b04a'),
      r = new THREE.Color('#e3b341'),
      d = new THREE.Color('#7a5a38');
    let n = 0;
    for (const b of this.g.buildings)
      if (b.kind === 'field' && b.prog >= 1) {
        if (b.grow < 0.03 && !b.rest) continue;
        for (let k = 0; k < 64; k++) {
          const q = hash2(k, b.id, 6),
            x = b.x + 0.28 + (k % 8) * 0.49,
            z = b.z + 0.28 + (k >> 3) * 0.48,
            hurt = q > b.health,
            fallow = b.rest;
          const s = fallow ? 0.16 + q * 0.12 : (0.18 + 0.95 * b.grow) * (0.85 + q * 0.3);
          e.set(hurt ? 1.25 : 0, q * 6, hurt ? (q - 0.5) * 2 : 0);
          Q.setFromEuler(e);
          M.compose(V(x, b.y + 0.1, z), Q, V(0.7 + b.grow * 0.5, s, 0.7 + b.grow * 0.5));
          this.crops.setMatrixAt(n, M);
          c.copy(a).lerp(r, smooth(0.62, 0.97, b.grow));
          if (hurt) c.lerp(d, 0.75);
          if (fallow) c.set(q > 0.8 ? '#c98aa6' : q > 0.7 ? '#f0ead8' : '#5f9a3f');
          this.crops.setColorAt(n++, c);
        }
      }
    this.crops.count = n;
    this.crops.instanceMatrix.needsUpdate = true;
    if (this.crops.instanceColor) this.crops.instanceColor.needsUpdate = true;
  }

  buildPeople() {
    const mk = (g, cast = true) => {
      const m = tinted(new THREE.InstancedMesh(g, this.matModel, 90));
      m.castShadow = cast;
      m.frustumCulled = false;
      m.count = 0;
      this.root.add(m);
      return m;
    };
    this.pp = {
      pail: mk(
        part([
          [-0.09, -0.58, -0.09, 0.18, 0.18, 0.18, '#8a6238'],
          [-0.1, -0.53, -0.1, 0.2, 0.03, 0.2, '#5b5148'],
          [-0.1, -0.4, -0.015, 0.02, 0.14, 0.03, '#5b5148'],
          [0.08, -0.4, -0.015, 0.02, 0.14, 0.03, '#5b5148'],
          [-0.1, -0.27, -0.015, 0.2, 0.02, 0.03, '#5b5148'],
        ]),
      ),
      full: mk(part([[-0.075, -0.41, -0.075, 0.15, 0.025, 0.15, '#6cc3f0']]), false),
      body: mk(
        part([
          [-0.17, 0.3, -0.11, 0.34, 0.38, 0.22, '#ffffff'],
          [-0.19, 0.24, -0.13, 0.38, 0.16, 0.26, '#eeeeee'],
          [-0.185, 0.4, -0.125, 0.37, 0.055, 0.25, '#7a5a3c'],
          [-0.035, 0.395, 0.12, 0.07, 0.065, 0.02, '#e0b860'],
          [-0.07, 0.6, 0.105, 0.14, 0.08, 0.02, '#d8d8d8'],
        ]),
      ),
      head: mk(
        part([
          [-0.13, 0.69, -0.13, 0.26, 0.26, 0.26, '#ffffff'],
          [-0.08, 0.8, 0.12, 0.04, 0.05, 0.02, '#222222'],
          [0.04, 0.8, 0.12, 0.04, 0.05, 0.02, '#222222'],
          [-0.025, 0.75, 0.13, 0.05, 0.05, 0.03, '#e6d2c4'],
          [-0.15, 0.79, -0.03, 0.03, 0.07, 0.07, '#f0e2d8'],
          [0.12, 0.79, -0.03, 0.03, 0.07, 0.07, '#f0e2d8'],
        ]),
      ),
      hair: mk(
        part([
          [-0.15, 0.86, -0.16, 0.3, 0.13, 0.3, '#ffffff'],
          [-0.15, 0.7, -0.16, 0.3, 0.2, 0.08, '#ffffff'],
        ]),
        false,
      ),
      long: mk(
        part([
          [-0.15, 0.87, -0.16, 0.3, 0.12, 0.31, '#ffffff'],
          [-0.155, 0.56, -0.17, 0.31, 0.34, 0.09, '#f0f0f0'],
          [-0.16, 0.66, -0.09, 0.04, 0.22, 0.12, '#f4f4f4'],
          [0.12, 0.66, -0.09, 0.04, 0.22, 0.12, '#f4f4f4'],
        ]),
        false,
      ),
      beard: mk(
        part([
          [-0.1, 0.65, 0.1, 0.2, 0.1, 0.05, '#ffffff'],
          [-0.13, 0.7, 0.05, 0.03, 0.14, 0.09, '#f0f0f0'],
          [0.1, 0.7, 0.05, 0.03, 0.14, 0.09, '#f0f0f0'],
        ]),
        false,
      ),
      leg: mk(
        part([
          [-0.065, -0.19, -0.07, 0.13, 0.19, 0.14, '#ffffff'],
          [-0.072, -0.3, -0.075, 0.145, 0.12, 0.19, '#6a4a34'],
        ]),
      ),
      arm: mk(
        part([
          [-0.055, -0.2, -0.065, 0.11, 0.24, 0.13, '#ffffff'],
          [-0.06, -0.21, -0.07, 0.12, 0.03, 0.14, '#cfcfcf'],
        ]),
      ),
      fist: mk(part([[-0.045, -0.32, -0.055, 0.09, 0.12, 0.11, '#ffffff']]), false),
      straw: mk(
        part([
          [-0.27, 0.93, -0.27, 0.54, 0.04, 0.54, '#d9b868'],
          [-0.15, 0.96, -0.15, 0.3, 0.12, 0.3, '#e2c57c'],
          [-0.155, 0.965, -0.155, 0.31, 0.04, 0.31, '#9c4a36'],
        ]),
      ),
      cloak: mk(
        part([
          [-0.21, 0.2, -0.17, 0.42, 0.5, 0.12, '#ffffff'],
          [-0.23, 0.36, -0.12, 0.06, 0.32, 0.22, '#eeeeee'],
          [0.17, 0.36, -0.12, 0.06, 0.32, 0.22, '#eeeeee'],
          [-0.17, 0.68, -0.18, 0.34, 0.33, 0.12, '#f4f4f4'],
          [-0.17, 0.95, -0.08, 0.34, 0.06, 0.2, '#ffffff'],
          [-0.175, 0.72, -0.08, 0.04, 0.24, 0.16, '#eeeeee'],
          [0.135, 0.72, -0.08, 0.04, 0.24, 0.16, '#eeeeee'],
        ]),
      ),
      // each trade has its own: a thin blade to hoe with, a wedge to fell with, a long point to break rock, a short block to build with
      hoe: mk(
        part([
          [-0.022, -0.66, -0.022, 0.044, 0.86, 0.044, '#a97c50'],
          [-0.09, -0.69, -0.02, 0.18, 0.035, 0.05, '#59626a'],
          [-0.09, -0.7, 0.02, 0.18, 0.03, 0.14, '#7d878e'],
        ]),
      ),
      chop: mk(
        part([
          [-0.024, -0.62, -0.024, 0.048, 0.74, 0.048, '#8d6240'],
          [-0.03, -0.62, 0.02, 0.06, 0.16, 0.1, '#59626a'],
          [-0.018, -0.65, 0.12, 0.036, 0.22, 0.06, '#c3cace'],
        ]),
      ),
      pick: mk(
        part([
          [-0.024, -0.62, -0.024, 0.048, 0.74, 0.048, '#8d6240'],
          [-0.03, -0.63, -0.1, 0.06, 0.07, 0.2, '#59626a'],
          [-0.022, -0.61, 0.1, 0.044, 0.05, 0.13, '#8d979d'],
          [-0.022, -0.61, -0.23, 0.044, 0.05, 0.13, '#8d979d'],
        ]),
      ),
      hammer: mk(
        part([
          [-0.022, -0.34, -0.022, 0.044, 0.42, 0.044, '#a97c50'],
          [-0.05, -0.42, -0.09, 0.1, 0.1, 0.18, '#7a5a3c'],
        ]),
      ),
      spear: mk(
        part([
          [-0.025, -0.55, -0.025, 0.05, 1.55, 0.05, '#8d6240'],
          [-0.05, 1.0, -0.03, 0.1, 0.24, 0.06, '#c4ccd0'],
        ]),
      ),
      helm: mk(
        part([
          [-0.17, 0.88, -0.17, 0.34, 0.16, 0.34, '#ffffff'],
          [-0.04, 1.02, -0.18, 0.08, 0.08, 0.36, '#ffffff'],
        ]),
      ),
      shield: mk(
        part([
          [-0.05, -0.24, -0.2, 0.07, 0.48, 0.4, '#ffffff'],
          [-0.09, -0.07, -0.07, 0.06, 0.14, 0.14, '#9aa0a3'],
        ]),
      ),
      hand: mk(part([[-0.2, 0.05, -0.2, 0.4, 0.34, 0.4, '#a87d4f']])),
    };
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.6, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.8, depthWrite: false }),
    );
    this.ring.visible = false;
    this.root.add(this.ring);
  }
  /** Instanced meshes grow with the town, so nothing caps how many are drawn. */
  roomFor(m, n) {
    if (n <= m.instanceMatrix.count) return m;
    const b = new THREE.InstancedMesh(m.geometry, m.material, Math.ceil(n * 1.6));
    b.castShadow = m.castShadow;
    b.receiveShadow = m.receiveShadow;
    b.frustumCulled = false;
    if (m.instanceColor) tinted(b);
    b.count = 0;
    this.root.remove(m);
    m.dispose();
    this.root.add(b);
    return b;
  }
  /** Snowmen, as tall as the children have got, or as low as the thaw has left them. */
  updateSnowmen() {
    const L = this.g.snowmen || [];
    if (!L.length) {
      if (this.men) this.men.count = 0;
      return;
    }
    if (!this.men) {
      this.men = new THREE.InstancedMesh(snowman(), this.matModel, 12);
      this.men.castShadow = this.men.receiveShadow = true;
      this.men.frustumCulled = false;
      this.root.add(this.men);
    }
    const O = (this.manO ||= new THREE.Object3D());
    this.men.count = Math.min(12, L.length);
    for (let k = 0; k < this.men.count; k++) {
      const m = L[k],
        s = 0.35 + 0.65 * m.k;
      O.position.set(m.x, this.g.ground(m.x, m.z), m.z);
      O.rotation.set(0, m.face, 0);
      O.scale.set(m.old ? 0.75 + 0.25 * m.k : s, s, m.old ? 0.75 + 0.25 * m.k : s);
      O.updateMatrix();
      this.men.setMatrixAt(k, O.matrix);
    }
    this.men.instanceMatrix.needsUpdate = true;
  }
  /** Flocks graze about their paddocks, and crowd the shed when the herder brings them in. */
  updateHerds(time) {
    const need = {};
    for (const b of this.g.buildings)
      if (b.kind === 'fold' && b.prog >= 1 && b.herd) need[b.beast || 'sheep'] = (need[b.beast || 'sheep'] || 0) + b.herd;
    this.herdM ||= {};
    const O = (this.herdO ||= new THREE.Object3D()),
      at = {};
    for (const k in need) {
      let m = this.herdM[k];
      if (!m) {
        m = this.herdM[k] = new THREE.InstancedMesh(beast(k), this.matModel, 24);
        m.castShadow = true;
        m.frustumCulled = false;
        m.count = 0;
        this.root.add(m);
      }
      this.herdM[k] = this.roomFor(m, need[k]);
      at[k] = 0;
    }
    for (const b of this.g.buildings)
      if (b.kind === 'fold' && b.prog >= 1 && b.herd) {
        const k = b.beast || 'sheep',
          m = this.herdM[k],
          big = k === 'cattle',
          a = (b.rot * Math.PI) / 2,
          C = Math.cos(a),
          S = Math.sin(a),
          cx = b.x + b.w / 2,
          cz = b.z + b.d / 2;
        b._pen = (b._pen ?? 0) + ((b.penned ? 1 : 0) - (b._pen ?? 0)) * 0.03;
        for (let i = 0; i < b.herd; i++) {
          const h = hash2(i, b.id, 9),
            leg = Math.floor(time * 0.09 + h * 7),
            u = clamp((time * 0.09 + h * 7 - leg) * 2.6),
            spot = n => [-2 + hash2(i, n, b.id) * 4, -0.35 + hash2(i, n + 50, b.id) * 2],
            p = spot(leg),
            q = spot(leg + 1),
            e = u * u * (3 - 2 * u);
          const sx = -1.95 + (i % (big ? 3 : 5)) * (big ? 0.72 : 0.42),
            sz = -1.45 + ((i / (big ? 3 : 5)) | 0) * 0.42;
          let x = p[0] + (q[0] - p[0]) * e,
            z = p[1] + (q[1] - p[1]) * e;
          x += (sx - x) * b._pen;
          z += (sz - z) * b._pen;
          const walk = u < 1 && b._pen < 0.5;
          O.position.set(
            cx + x * C + z * S,
            b.y + 0.04 + (walk ? Math.abs(Math.sin(time * 7 + i)) * 0.05 : 0),
            cz - x * S + z * C,
          );
          O.rotation.set(
            !walk && b._pen < 0.5 && h > 0.35 ? 0.16 + Math.sin(time * 1.4 + i) * 0.05 : 0,
            a + (b._pen > 0.5 ? h * 0.6 - 0.3 : Math.atan2(q[0] - p[0], q[1] - p[1])),
            0,
          );
          O.scale.setScalar(
            (big ? 0.92 : 0.86) *
              (i > b.herd - 1 - Math.round((b.young || 0) + (this.g.season < 2 ? b.herd * 0.25 : 0)) ? 0.66 : 1),
          );
          O.updateMatrix();
          m.setMatrixAt(at[k]++, O.matrix);
        }
      }
    for (const k in this.herdM) {
      const m = this.herdM[k];
      m.count = at[k] || 0;
      m.instanceMatrix.needsUpdate = true;
    }
  }
  updatePeople(time) {
    const units = this.g.raid?.units || [],
      all =
        units.length || this.g.guests?.length || this.g.movers?.who
          ? [...this.g.people, ...units, ...(this.g.guests || []), ...(this.g.movers?.who || [])]
          : this.g.people,
      guard = new Set();
    for (const b of this.g.buildings) if (b.kind === 'guard' || b.kind === 'tower' || b.kind === 'ballista') guard.add(b.id);
    const babe = this.g.t - 1.6 / PACE;
    let arm = Math.floor(this.g.arms || 0),
      sp = 0,
      hm = 0,
      sh = 0;
    for (const k in this.pp)
      this.pp[k] = this.roomFor(this.pp[k], all.length * (k === 'leg' || k === 'arm' || k === 'fist' ? 2 : 1));
    const p = this.pp,
      O = new THREE.Object3D(),
      L = new THREE.Object3D(),
      M = new THREE.Matrix4(),
      g = this.g;
    let n = 0,
      pack = 0;
    const held = { hoe: 0, chop: 0, pick: 0, hammer: 0 };
    const tunic = ['#b8432f', '#2f7f7c', '#c9a455', '#6b7f3a', '#8a5a8c', '#d8c4a0', '#3f6a94', '#b5703a'],
      skin = ['#8a5636', '#a86f48', '#c78f63', '#6e4228'],
      cloth = ['#6b5a48', '#4d4a44', '#7d6a50', '#55483c'],
      cape = ['#8f9a5c', '#b08a52', '#7f97a8', '#b5674a'],
      num = { pail: 0, full: 0, hair: 0, long: 0, beard: 0, straw: 0, cloak: 0 },
      wx = g.weather.now,
      foul = wx.rain > 0.12 || wx.snow > 0.1 || wx.temp < -1,
      hot = wx.temp > 23 && wx.cloud < 0.6 && !g.isNight,
      hair = ['#2a1c14', '#4a2f1c', '#7a4a22', '#1a1512', '#8a8078'];
    const eye = (this.eye ||= new THREE.Frustum()),
      ball = (this.ball ||= new THREE.Sphere(V(0, 0, 0), 5));
    eye.setFromProjectionMatrix(M.multiplyMatrices(this.cam.projectionMatrix, this.cam.matrixWorldInverse));
    for (const q of all) {
      const post = q.side ? q.side : q.job && guard.has(q.job) ? 'guard' : '',
        mail = post === 'guard' && this.g.bmap?.get(q.job)?.kind === 'guard' && arm-- > 0;
      if (q.inside || q.aboard || q.away || q.delay > 0 || q.born > babe) continue;
      ball.center.set(q.x, q.y + 1, q.z);
      if (!eye.intersectsSphere(ball)) continue; // out of sight, shadow and all
      const wk = q.moving && !q.swept ? Math.sin(time * 11 + q.id) : 0,
        jab = !q.moving && q.at === 'fight',
        busy = !q.moving && !jab && q.tool in held && ['work', 'build', 'dig', 'forage'].includes(q.at);
      O.position.set(q.x, q.y + Math.abs(wk) * 0.05, q.z);
      O.rotation.set(0, q.face, 0);
      // hoeing is slow and low with both hands; an axe or pick comes right down from overhead; a hammer taps
      const hoe = q.tool === 'hoe',
        beat = !busy ? 0 : Math.sin(time * (hoe ? 2.6 : q.tool === 'hammer' ? 8.5 : 4.6) + q.id),
        stroke = hoe ? -0.72 + beat * 0.34 : q.tool === 'hammer' ? -1.25 + beat * 0.36 : -1.45 + beat * 1.05;
      const lean =
        g.weather.gust > 45 && q.moving ? 0.22 : busy ? (hoe ? 0.24 + 0.09 * beat : 0.1 + 0.09 * Math.max(0, beat)) : 0;
      O.rotation.order = 'YXZ';
      O.rotation.x = q.swept ? 0.9 : lean;
      const age = q.side || q.born === undefined ? 30 : ageOf(q, g.t),
        size = age < GROWN ? 0.5 + (0.5 * age) / GROWN : age > OLD ? 0.95 : 1;
      O.scale.setScalar(1.12 * size);
      O.updateMatrix();
      p.body.setMatrixAt(n, O.matrix);
      p.body.setColorAt(n, hue(q.side === 'foe' ? '#3a3230' : q.side === 'ally' ? q.hue : tunic[q.tint]));
      p.head.setMatrixAt(n, O.matrix);
      p.head.setColorAt(n, hue(skin[q.skin]));
      {
        const mane = age > 54 + (q.id % 14) ? '#cfcac0' : hair[q.id % 5],
          wet = foul && !mail && !q.side && !q.swept,
          m = q.id % 5 < 2 ? 'long' : 'hair';
        if (wet) {
          p.cloak.setMatrixAt(num.cloak, O.matrix);
          p.cloak.setColorAt(num.cloak++, hue(cape[q.id % 4]));
        } else {
          p[m].setMatrixAt(num[m], O.matrix);
          p[m].setColorAt(num[m]++, hue(mane));
          if (hot && !post && age > 5 && q.id % 3) p.straw.setMatrixAt(num.straw++, O.matrix);
        }
        if (age > 19 && q.id % 7 > 4) {
          p.beard.setMatrixAt(num.beard, O.matrix);
          p.beard.setColorAt(num.beard++, hue(mane));
        }
      }
      for (const s of [0, 1]) {
        L.position.set(s ? 0.09 : -0.09, 0.3, 0);
        L.rotation.set(wk * (s ? 0.8 : -0.8), 0, 0);
        L.updateMatrix();
        M.multiplyMatrices(O.matrix, L.matrix);
        p.leg.setMatrixAt(n * 2 + s, M);
        p.leg.setColorAt(n * 2 + s, hue(cloth[q.id % 4]));
        const swing =
          jab && s
            ? -1.5 + Math.sin(time * 9 + q.id) * 0.35
            : q.swept
              ? -2.6 + Math.sin(time * 9 + s * 3) * 0.6
              : busy && (s || q.tool !== 'hammer')
                ? stroke + (s ? 0 : 0.14)
                : q.goal?.act === 'pour' && s
                  ? q.at === 'pour'
                    ? -1.3
                    : -0.15
                  : q.at === 'fill' && s
                    ? -0.7
                    : wk * (s ? -0.7 : 0.7) - (q.trip ? 0.2 : 0);
        L.position.set(s ? 0.225 : -0.225, 0.66, 0);
        L.rotation.set(swing, 0, 0);
        L.updateMatrix();
        M.multiplyMatrices(O.matrix, L.matrix);
        p.arm.setMatrixAt(n * 2 + s, M);
        p.arm.setColorAt(n * 2 + s, hue(q.side === 'foe' ? '#4a3a34' : q.side === 'ally' ? q.hue : tunic[q.tint]));
        p.fist.setMatrixAt(n * 2 + s, M);
        p.fist.setColorAt(n * 2 + s, hue(skin[q.skin]));
        if (s && q.goal && (q.goal.act === 'fill' || q.goal.act === 'pour') && !q.swept) {
          p.pail.setMatrixAt(num.pail++, M);
          if (q.pail) p.full.setMatrixAt(num.full++, M);
        }
        if (busy && s) {
          L.position.set(q.tool === 'hammer' ? 0.225 : 0.1, 0.66 - 0.28 * Math.cos(swing), -0.28 * Math.sin(swing));
          L.rotation.set(swing - (hoe ? 0.12 : 0.5), 0, 0);
          L.updateMatrix();
          M.multiplyMatrices(O.matrix, L.matrix);
          p[q.tool].setMatrixAt(held[q.tool]++, M);
        }
      }
      if (post) {
        const j = jab ? 0.22 * Math.max(0, Math.sin(time * 9 + q.id)) : 0;
        L.position.set(0.3, jab ? 0.62 : 0.55, 0.14 + j);
        L.rotation.set(jab ? 1.35 : 0.08, 0, 0);
        L.updateMatrix();
        M.multiplyMatrices(O.matrix, L.matrix);
        p.spear.setMatrixAt(sp++, M);
        if (post !== 'guard' || mail) {
          p.helm.setMatrixAt(hm, O.matrix);
          p.helm.setColorAt(hm++, hue(q.side === 'foe' ? '#8f2a1c' : '#a7b0b5'));
          L.position.set(-0.31, 0.5, 0.08);
          L.rotation.set(0, 0, 0);
          L.updateMatrix();
          M.multiplyMatrices(O.matrix, L.matrix);
          p.shield.setMatrixAt(sh, M);
          p.shield.setColorAt(sh++, hue(q.side === 'foe' ? '#5b4636' : q.side === 'ally' ? q.hue : '#b8432f'));
        }
      }
      if ((q.trip && !post) || q.load) {
        L.position.set(0, 0.32, -0.3);
        L.rotation.set(0, 0, 0);
        L.updateMatrix();
        M.multiplyMatrices(O.matrix, L.matrix);
        p.hand.setMatrixAt(pack++, M);
      }
      n++;
    }
    for (const k in p) {
      const m = p[k];
      m.count =
        k in held
          ? held[k]
          : k === 'spear'
            ? sp
            : k === 'helm'
              ? hm
              : k === 'shield'
                ? sh
                : k === 'hand'
                  ? pack
                  : k === 'leg' || k === 'arm' || k === 'fist'
                    ? n * 2
                    : k in num
                      ? num[k]
                      : n;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  // ---------------------------------------------------------------- light and air
  updateLight(dt) {
    const g = this.g,
      now = g.weather.now,
      U = this.U,
      day = g.dayFrac;
    const seasonLen = halfDay(g.t, g.weather.lat); // half the daylight span: long summer days far north, even ones at the equator
    const a = ((day - 0.53) / seasonLen) * (Math.PI / 2),
      el = Math.cos(clamp(a, -2.4, 2.4)); // noon = 1, horizon = 0
    const night = (this.night = 1 - smooth(-0.14, 0.13, el)),
      low = smooth(0.6, 0.14, el) * (1 - night);
    const gloom = (this.gloom = clamp(smooth(0.35, 1, now.cloud) * 0.55 + now.rain * 0.32 + now.hail * 0.06 + now.snow * 0.1));
    const C = h => hue(h).clone(),
      k = Math.min(1, dt * 2.5);
    const sunC = C('#fff1d8')
        .lerp(C('#ff9a55'), low * 0.85)
        .lerp(C('#7f9fd8'), night),
      sunI = lerp(lerp(3.1, 2.7, low), 1.25, night) * (1 - gloom * lerp(0.74, 0.6, night));
    const zen = C('#4c8fc9').lerp(C('#5a6fa8'), low).lerp(C('#13213f'), night),
      hor = C('#bfd9e6')
        .lerp(C('#f2b98a'), low * 0.9)
        .lerp(C('#31466b'), night);
    const grey = C('#76838a').lerp(C('#1f2c40'), night * 0.93),
      dark = C('#3c474d').lerp(C('#162031'), night * 0.9);
    zen.lerp(
      C('#5d6a72')
        .lerp(C('#1a2538'), night * 0.93)
        .lerp(dark, gloom),
      clamp(gloom * 1.5),
    );
    hor.lerp(grey, clamp(gloom * 1.35));
    if (now.storm && ['hail', 'thunder', 'twister', 'squall'].includes(now.storm.type)) {
      zen.lerp(C('#33443f').multiplyScalar(1 - night * 0.6), 0.45 * Math.min(1, now.stormK * 1.6));
      hor.lerp(C('#8f9a86').multiplyScalar(1 - night * 0.62), 0.35 * Math.min(1, now.stormK * 1.5));
    }
    if (!this.air)
      this.air = { zen: zen.clone(), hor: hor.clone(), sun: sunC.clone(), i: sunI, amb: 1, gust: 0.1, wet: 0, fog: 0.005 };
    const S = this.air;
    S.zen.lerp(zen, k);
    S.hor.lerp(hor, k);
    S.sun.lerp(sunC, k);
    S.i = lerp(S.i, sunI, k);
    S.amb = lerp(S.amb, lerp(lerp(1.45, 1.1, low), 1.5, night) * (1 - gloom * 0.12), k);
    const az = -a * 0.75 + 0.5;
    let sx = Math.sin(az) * 0.85,
      sz = 0.55,
      sy = Math.max(0.24, el);
    if (night > 0.5) {
      sx = 0.4;
      sy = 0.8;
      sz = 0.45;
    }
    this.sunDir = V(sx, sy, sz).normalize();
    this.sun.color.copy(S.sun);
    this.sun.intensity = S.i;
    this.hemi.intensity = S.amb;
    this.hemi.color.copy(S.zen).lerp(C('#ffffff'), 0.62 - night * 0.34);
    if (night > 0) this.hemi.color.lerp(C('#6f8fd0'), night * 0.6);
    this.hemi.groundColor.set('#7a6a52').lerp(C('#2a3550'), night);
    const flash = this.flash || 0;
    if (this.damp !== undefined) {
      S.wet = this.damp;
      this.damp = undefined;
    } // the ground is as wet as it was left
    S.wet = clamp(S.wet + (now.rain > 0.03 ? dt * 0.2 * (0.4 + now.rain) : -dt * 0.035));
    const fogT =
      0.0046 +
      now.rain * 0.0062 +
      now.snow * 0.013 +
      now.fog * 0.021 +
      now.dust * 0.03 +
      now.glaze * 0.004 +
      now.hail * 0.0006 +
      night * 0.001;
    S.fog = lerp(S.fog, fogT, dt * 0.8);
    S.dust = lerp(S.dust || 0, now.dust, Math.min(1, dt));
    if (S.dust > 0.01) {
      const dc = C('#b9854c').multiplyScalar(1 - night * 0.8);
      S.hor.lerp(dc, S.dust * 0.8 * k);
      S.zen.lerp(dc, S.dust * 0.6 * k);
    }
    const fc = S.hor.clone().multiplyScalar(0.94);
    fc.lerp(C('#b9854c').multiplyScalar(1 - night * 0.8), (S.dust || 0) * 0.75);
    if (flash) fc.lerp(C('#c9d8ff'), flash * 0.35);
    S.haze = lerp(S.haze || 0, clamp((g.haze || 0) - 0.12), Math.min(1, dt * 0.8));
    fc.lerp(C('#6e665a').multiplyScalar(1 - 0.75 * night), S.haze * 0.85);
    const fogD = (S.fog + S.haze * 0.0135) * (this.sheets ? 0.12 : 1);
    this.scene.fog.color.copy(fc);
    this.scene.fog.density = fogD;
    this.scene.background = null;
    const t = (g.t + g.weather.flip) % YEAR,
      green = C('#83a94c'),
      sum = C('#7f9d45'),
      aut = C('#a99850'),
      win = C('#8b8a60');
    const gr =
      t < 6
        ? win.lerp(green, smooth(0, 3, t))
        : t < 12
          ? green.lerp(sum, smooth(7, 10, t))
          : t < 18
            ? sum.lerp(aut, smooth(12.5, 17, t))
            : aut.lerp(win, smooth(18, 20, t));
    if (now.temp > 26) gr.lerp(C('#c4ad55'), 0.25);
    gr.lerp(C(['#7fae45', '#93a471', '#84b248', '#c6b06a', '#5c9440'][g.terrain.site]), g.terrain.site ? 0.45 : 0);
    gr.lerp(C('#c9ad62'), 0.22 * g.weather.arid + 0.5 * smooth(0.4, 1, g.weather.dryness));
    U.uGrass.value.lerp(gr, dt > 0 ? Math.min(1, dt) : 1);
    U.uLeaf.value.set('#6b9a40').lerp(C('#5f8f38'), smooth(4, 9, t));
    const mild = smooth(18, 34, Math.abs(g.weather.lat));
    U.uAutumn.value = mild * smooth(13, 16.5, t) * (1 - smooth(22.5, 24, t));
    U.uBare.value =
      mild * (0.62 * smooth(16.5, 18.6, t) * (1 - smooth(22.6, 24, t)) + 0.62 * (1 - smooth(-1, 1.6, t)) * (t < 2 ? 1 : 0));
    const spin = g.weather.gust / 100;
    S.gust = lerp(S.gust, spin, Math.min(1, dt * 1.6));
    U.uGust.value = S.gust;
    U.uWind.value.set(Math.cos(now.dir), Math.sin(now.dir));
    U.uCloudOff.value.x -= Math.cos(now.dir) * dt * 0.00055 * (6 + now.wind);
    U.uCloudOff.value.y -= Math.sin(now.dir) * dt * 0.00055 * (6 + now.wind);
    U.uSnow.value = Math.max(g.snow || 0, Math.min(0.3, (g.ice || 0) * 0.3), (S.rime || 0) * 0.22); // white frost lies like the thinnest snow
    S.rime = lerp(S.rime || 0, now.rime || 0, Math.min(1, dt));
    U.uIced.value = Math.max(clamp(g.ice || 0), S.rime * 0.7);
    U.uHail.value = g.hailLie || 0;
    U.uWet.value = S.wet;
    U.uFlash.value = flash;
    U.uNight.value = night;
    U.uCover.value = now.cloud;
    S.low = lerp(S.low ?? low, low * (1 - gloom * 0.85), k);
    U.uLow.value = S.low < 0.004 ? 0 : S.low;
    U.uSky.value.copy(S.zen).lerp(S.hor, 0.55);
    U.uSun.value.copy(this.sunDir);
    U.uSunCol.value.copy(S.sun).multiplyScalar(S.i * 0.42);
    U.uAmb.value.copy(this.hemi.color).multiplyScalar(S.amb * 0.62);
    U.uRain.value = now.rain;
    U.uIce.value = lerp(U.uIce.value, smooth(-3, -9, now.temp), Math.min(1, dt * 0.3));
    U.uFogCol.value.copy(fc);
    U.uFogD.value = fogD;
    U.uCamDist.value = this.rig.dist;
    const h = g.center(g.hearth);
    this.lamp.position.set(h.x, g.hearth.y + 1.3, h.z + 0.4);
    this.lamp.intensity = night * (14 + Math.sin(g.real * 9) * 1.6 + Math.sin(g.real * 23) * 0.9) * (now.rain > 0.6 ? 0.5 : 1);
    U.uLamp.value.set(this.lamp.position.x, this.lamp.position.y, this.lamp.position.z, this.lamp.intensity);
  }

  updateCamera(dt) {
    const r = this.rig,
      k = 1 - Math.exp(-dt * 9);
    if (this.out) {
      if (this.out.hold(r)) this.held = true;
    } else {
      r.tx = clamp(r.tx, 4, N - 4);
      r.tz = clamp(r.tz, 4, N - 4);
    }
    r.tdist = clamp(r.tdist, 11, this.sheets ? 330 : 92); // from high up while choosing land
    r.tpitch = clamp(r.tpitch, 0.12, 1.25);
    r.x += (r.tx - r.x) * k;
    r.z += (r.tz - r.z) * k;
    r.dist += (r.tdist - r.dist) * k;
    r.yaw += (r.tyaw - r.yaw) * k;
    r.pitch += (r.tpitch - r.pitch) * k;
    r.lift += (r.tlift - r.lift) * k;
    const gy = this.within(r.x, r.z) || !this.out ? this.g.ground(r.x, r.z) : this.out.top(r.x, r.z);
    r.y += (gy + 0.8 - r.y) * (1 - Math.exp(-dt * 3));
    const cp = Math.cos(r.pitch),
      c = this.cam;
    c.position.set(
      r.x + Math.sin(r.yaw) * cp * r.dist,
      r.y + r.lift * 0.55 + Math.sin(r.pitch) * r.dist,
      r.z + Math.cos(r.yaw) * cp * r.dist,
    );
    const X = c.position.x,
      Z = c.position.z;
    const floor =
      (this.within(X, Z)
        ? Math.max(this.g.ground(X, Z), this.g.ground(X, Z) + this.g.depth(X, Z))
        : this.out
          ? this.out.top(X, Z)
          : this.g.terrain.height(X, Z)) + 1.6;
    if (c.position.y < floor) c.position.y = floor;
    const sh = this.shake || 0;
    if (sh > 0) {
      c.position.x += (Math.random() - 0.5) * sh;
      c.position.y += (Math.random() - 0.5) * sh;
      this.shake = Math.max(0, sh - dt * 0.9);
    }
    c.lookAt(r.x, r.y + r.lift, r.z);
    // shadows follow the view, snapped so they do not crawl
    const s = clamp(r.dist * 1.05, 22, 62),
      cam = this.sun.shadow.camera;
    if (Math.abs((cam.right || 0) - s) > 3) {
      cam.left = cam.bottom = -s;
      cam.right = cam.top = s;
      cam.near = 1;
      cam.far = 190;
      cam.updateProjectionMatrix();
      this.shadowDirty = true;
    }
    const q = 2,
      tx = Math.round(r.x / q) * q,
      tz = Math.round(r.z / q) * q,
      d = this.sunDir || V(0.4, 0.8, 0.3);
    this.sun.target.position.set(tx, r.y, tz);
    this.sun.position.set(tx + d.x * 90, r.y + d.y * 90, tz + d.z * 90);
  }

  resize(w, h) {
    this.w = w;
    this.h = h;
    this.r.setPixelRatio(this.pr);
    this.r.setSize(w, h, false);
    this.cam.aspect = w / h;
    this.cam.fov = w < h ? 56 : 42;
    this.cam.updateProjectionMatrix();
  }

  /** Where on the ground does a screen point land? */
  pick(px, py) {
    const o = this.cam.position,
      d = V((px / this.w) * 2 - 1, -(py / this.h) * 2 + 1, 0.5)
        .unproject(this.cam)
        .sub(o)
        .normalize();
    if (d.y > -0.01) return null;
    for (let t = 2, step = 0.25; t < 260; t += step) {
      const x = o.x + d.x * t,
        z = o.z + d.z * t,
        y = o.y + d.y * t;
      if (!this.within(x, z)) continue;
      const i = idx(x | 0, z | 0);
      if (y <= Math.max(this.g.terrain.bed[i], this.g.terrain.bed[i] + this.g.water.h[i])) return { x, z, y };
    }
    return null;
  }
  /** Lay a sheet over each parcel of land that could be unlocked. `list`: { plots, near }, `on` is the one chosen; null takes them away. */
  plots(list, on) {
    if (this.sheets) {
      this.scene.remove(this.sheets);
      this.sheets.traverse(o => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
    }
    this.sheets = null;
    if (!list || !this.out) return;
    const S = (this.sheets = new THREE.Group()),
      O = this.g.terrain.pad ? 0 : PLOT, // plots are counted on the wide map, even before there is one
      STEP = 4,
      y = (x, z) => this.out.top(x, z) + 0.5;
    for (const q of list) {
      const P = [],
        E = [],
        has = (a, b) => q.plots.includes(b * SIDE + a);
      for (const p of q.plots) {
        const a = p % SIDE,
          b = (p / SIDE) | 0,
          x0 = a * PLOT - O,
          z0 = b * PLOT - O;
        for (let j = 0; j < PLOT; j += STEP)
          for (let i = 0; i < PLOT; i += STEP) {
            const [x, z] = [x0 + i, z0 + j],
              c = [
                [x, z],
                [x, z + STEP],
                [x + STEP, z + STEP],
                [x + STEP, z],
              ].map(([u, v]) => [u, y(u, v), v]);
            P.push(...c[0], ...c[1], ...c[2], ...c[0], ...c[2], ...c[3]);
          }
        // a border on the sides where the parcel ends
        for (const [da, db] of [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ]) {
          if (has(a + da, b + db)) continue;
          for (let i = 0; i < PLOT; i += STEP) {
            const w = 1.6,
              pt = (k, e) =>
                da ? [x0 + (da > 0 ? PLOT - e * w : e * w), 0, z0 + k] : [x0 + k, 0, z0 + (db > 0 ? PLOT - e * w : e * w)],
              c = [pt(i, 0), pt(i + STEP, 0), pt(i + STEP, 1), pt(i, 1)].map(([u, , v]) => [u, y(u, v) + 0.1, v]);
            E.push(...c[0], ...c[1], ...c[2], ...c[0], ...c[2], ...c[3]);
          }
        }
      }
      const pick = q.plots[0] === on;
      for (const [L, a] of [
        [P, pick ? 0.42 : q.near ? 0.2 : 0.08],
        [E, pick ? 1 : q.near ? 0.85 : 0.3],
      ]) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(L, 3));
        const m = new THREE.Mesh(
          g,
          new THREE.MeshBasicMaterial({
            color: pick ? '#ffd76a' : q.near ? '#8ff0b8' : '#dfe6ea',
            transparent: true,
            opacity: a,
            depthTest: false,
            depthWrite: false,
            side: THREE.DoubleSide,
            fog: false,
          }),
        );
        m.renderOrder = 20;
        S.add(m);
      }
    }
    this.scene.add(S);
  }
  within(x, z) {
    return x >= 0 && z >= 0 && x < N && z < N && this.g.terrain.kind[(z | 0) * N + (x | 0)] !== KIND.OFF;
  }
  /** Where a screen point lands beyond the valley being played: the land it belongs to, known or not. */
  pickFar(px, py) {
    if (!this.out) return null;
    const o = this.cam.position,
      d = V((px / this.w) * 2 - 1, -(py / this.h) * 2 + 1, 0.5)
        .unproject(this.cam)
        .sub(o)
        .normalize();
    if (d.y > -0.01) return null;
    for (let t = 2; t < 420; t += 0.8 + t * 0.008) {
      const x = o.x + d.x * t,
        z = o.z + d.z * t;
      if (this.within(x, z)) continue;
      if (o.y + d.y * t <= this.out.top(x, z))
        return { x, z, cell: this.out.globe.cell(x + this.out.off[0], z + this.out.off[1]) };
    }
    return null;
  }
  screen(x, y, z) {
    const v = V(x, y, z).project(this.cam);
    return { x: ((v.x + 1) / 2) * this.w, y: ((1 - v.y) / 2) * this.h, ok: v.z < 1 };
  }

  ghost(kind, f, rot, ok) {
    if (this.gh) {
      this.root.remove(this.gh);
      this.gh.children[0].geometry.dispose();
      this.gh = null;
    }
    if (!kind) return;
    const G = new THREE.Group(),
      m = new THREE.Mesh(
        building({
          ...(kind === 'dam' && f.land ? { x: f.x, land: f.land, g0: f.g0, g1: f.g1, crest: f.crest } : {}),
          kind,
          race: WHEELS.includes(kind) ? this.g.race(f, rot) : undefined,
          big: 1.5,
          look: f.look,
          w: f.w,
          d: f.d,
          rot,
          row: ok ? this.g.rowAt(kind, f, rot) : null,
          prog: 1,
          hp: 1,
          id: 3,
          health: 1,
          sails: true,
        }),
        ok ? this.ghostOk : this.ghostNo,
      );
    m.rotation.y = kind === 'bridge' || kind === 'dam' ? 0 : (rot * Math.PI) / 2;
    G.add(m);
    if (faces(kind)) {
      // an arrow on the ground shows which side the door is on
      const a = (this.arrow ||= new THREE.ShapeGeometry(
          new THREE.Shape(
            [
              [-0.26, 0],
              [-0.26, 0.6],
              [-0.7, 0.6],
              [0, 1.4],
              [0.7, 0.6],
              [0.26, 0.6],
              [0.26, 0],
            ].map(p => new THREE.Vector2(...p)),
          ),
        ).rotateX(Math.PI / 2)),
        q = new THREE.Mesh(
          a,
          new THREE.MeshBasicMaterial({ color: '#ffd45e', side: THREE.DoubleSide, depthTest: false, transparent: true }),
        );
      q.position.set(0, 0.3, (rot % 2 ? f.w : f.d) / 2 + 0.15);
      q.renderOrder = 9;
      m.add(q);
    }
    const pad = new THREE.Mesh(
      new THREE.PlaneGeometry(f.w, f.d).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: ok ? '#bff7dc' : '#ff5a3c', transparent: true, opacity: 0.4, depthWrite: false }),
    );
    pad.position.y = 0.06;
    G.add(pad);
    let y = f.y;
    if (y === undefined) {
      y = -99;
      for (let z = f.z; z < f.z + f.d; z++) for (let x = f.x; x < f.x + f.w; x++) y = Math.max(y, this.g.ground(x, z));
    }
    if (kind === 'dam') y = f.crest ?? this.g.ground(f.x + (f.w >> 1), f.z) + 4;
    if (kind === 'bridge') y = Math.max(this.g.ground(f.x, f.z), this.g.ground(f.x + f.w - 1, f.z)) + 0.25;
    G.position.set(f.x + f.w / 2, y + 0.02, f.z + f.d / 2);
    this.gh = G;
    this.root.add(G);
  }

  /** Light up the ground under some buildings: [building, colour] each. */
  light(list) {
    if (this.lit) {
      this.root.remove(this.lit);
      for (const m of this.lit.children) {
        m.geometry.dispose();
        m.material.dispose();
      }
      this.lit = null;
    }
    if (!list.length) return;
    this.lit = new THREE.Group();
    for (const [b, color] of list) {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(b.w + 0.7, b.d + 0.7).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, depthWrite: false, depthTest: false }),
      );
      m.position.set(b.x + b.w / 2, b.y + 0.12, b.z + b.d / 2);
      m.renderOrder = 8;
      this.lit.add(m);
    }
    this.root.add(this.lit);
  }

  /** Small portraits of every building, for the build sheet. */
  portraits(kinds) {
    const out = {},
      s = new THREE.Scene(),
      c = new THREE.PerspectiveCamera(30, 1, 0.1, 60),
      S = 168,
      r = this.r;
    s.add(new THREE.HemisphereLight('#ffffff', '#8a7358', 1.9));
    const l = new THREE.DirectionalLight('#fff0d8', 2.6);
    l.position.set(3, 5, 4);
    s.add(l);
    r.setPixelRatio(1);
    r.setSize(S, S, false);
    r.setClearColor(0, 0);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    for (const k of kinds) {
      const d = BUILD[k],
        g = building({
          kind: k,
          w: k === 'bridge' ? 9 : k === 'dam' ? 13 : d.w,
          d: d.d,
          rot: 0,
          prog: 1,
          hp: 1,
          id: 3,
          health: 1,
          sails: true,
        }),
        m = new THREE.Mesh(g, mat);
      s.add(m);
      g.computeBoundingSphere();
      const b = g.boundingSphere,
        q = b.radius * (k === 'bridge' || k === 'dam' ? 2.7 : 3.7);
      c.position.set(b.center.x + q * 0.58, b.center.y + q * 0.52, b.center.z + q * 0.72);
      c.lookAt(b.center);
      r.toneMappingExposure = 1;
      r.render(s, c);
      out[k] = r.domElement.toDataURL('image/png');
      s.remove(m);
      g.dispose();
    }
    r.toneMappingExposure = 1.05;
    r.setClearColor(0x9fb4bd, 1);
    if (this.w) this.resize(this.w, this.h);
    return out;
  }

  /** Draw one frame. dt is real seconds, gdt is game seconds. */
  update(dt, gdt, time) {
    const g = this.g;
    this.frame++;
    if (g.terrainDirty.size) {
      const cs = new Set();
      for (const i of g.terrainDirty) {
        const x = i % N,
          z = (i / N) | 0;
        for (const [a, b] of [
          [x, z],
          [x - 1, z],
          [x + 1, z],
          [x, z - 1],
          [x, z + 1],
        ])
          if (a >= 0 && b >= 0 && a < N && b < N) cs.add(((b / CH) | 0) * (N / CH) + ((a / CH) | 0));
      }
      for (const i of g.terrainDirty) if (g.terrain.lip[i] <= 1) this.banksDirty = true;
      g.terrainDirty.clear();
      for (const c of cs) {
        if (!this.chunks[c]) continue;
        this.chunks[c].geometry.dispose();
        this.chunks[c].geometry = this.chunkGeo(c % (N / CH), (c / (N / CH)) | 0);
      }
      this.shadowDirty = this.grassDirty = true;
    }
    if (g.treesDirty && this.frame % 2 === 0) {
      g.treesDirty = false;
      this.updateTrees();
    }
    if (this.grassDirty && this.frame % 20 === 0) {
      this.grassDirty = false;
      this.wildDirty = this.frame > 20;
      this.updateGrass();
      if (!this.wildDirty) this.updateWild();
      if (this.banksDirty) {
        this.banksDirty = false;
        this.root.remove(this.reeds, this.rocks);
        this.reeds.dispose();
        this.rocks.geometry.dispose();
        this.rocks.dispose();
        this.buildBanks();
      }
    }
    if (this.wildDirty && this.frame % 20 === 7) {
      this.wildDirty = false;
      this.updateWild();
    }
    if (Math.floor(g.t * 6) !== this.treeTick) {
      this.treeTick = Math.floor(g.t * 6);
      g.treesDirty = true;
    }
    if (this.frame % (this.lite > 0 || this.water.geometry.drawRange.count > 36000 ? 3 : 2) === 0) this.updateWater(); // a wide flood is a lot of water to shape
    if (this.frame % 8 === 0) this.updateData();
    if (this.frame % 40 === 5) this.ground.update(g);
    if (this.frame % 15 === 0) this.updateCrops();
    if (this.frame % 10 === 0)
      for (const b of g.buildings)
        if (b.prog < 1) {
          const m = this.bmesh.get(b.id);
          if (m && m.userData.step !== Math.floor(b.prog * 6)) this.syncBuilding(b);
        }
    for (const b of g.buildings) {
      if (!MOVES.has(b.kind)) continue;
      const m = this.bmesh.get(b.id);
      if (!m || b.prog < 1) continue;
      if (b.kind === 'raft') {
        const v = b.lift || 0,
          k = Math.min(1, v * 3);
        m.position.y = b.y - (1 - (b.base ?? 1)) * 0.32 + v + Math.sin(g.real * 1.3 + b.id) * 0.05 * k;
        m.rotation.z = Math.sin(g.real * 0.9 + b.id) * 0.018 * k;
        this.moor(b, m, v);
        continue;
      }
      if (
        [
          'orchard',
          'icehouse',
          'lighthouse',
          'harbour',
          'memorial',
          'dryer',
          'cell',
          'watertower',
          'radio',
          'earthpit',
          'gauge',
        ].includes(b.kind)
      ) {
        if (m.userData.look !== lookOf(b)) this.syncBuilding(b);
        continue;
      }
      if (WHEELS.includes(b.kind)) {
        if (m.children[0])
          m.children[0].rotation.x += ((b.kind === 'sawmill' && b.drive ? 0.4 : 1) * (b.power || 0) * gdt * 1.7) / (b.big || 1);
        continue;
      }
      if (b.kind !== 'mill' && b.kind !== 'windpump') {
        if (m.userData.water !== Math.round((b.water || 0) * 6)) this.syncBuilding(b);
        continue;
      }
      if (m.userData.furl !== !!b.furl) this.syncBuilding(b);
      const q = m.children[0];
      if (!q) continue;
      m.userData.spin = lerp(
        m.userData.spin || 0,
        b.furl || b.roof < 0.12 ? 0 : clamp(g.millWind(b) / 26, 0, 4),
        Math.min(1, gdt * 0.8),
      );
      q.rotation.z -= m.userData.spin * gdt * 1.6;
    }
    if ((this.shafts ||= new Shafts(this.root, this.matModel)).update(g, gdt)) this.shadowDirty = true;
    if ((this.fixtures ||= new Fixtures(this.root, this.matModel)).update(g, this.night || 0, gdt)) this.shadowDirty = true;
    if ((this.tracks ||= new Tracks(this.root, this.matModel)).update(g, this.out, gdt)) this.shadowDirty = true;
    (this.shore ||= new Shore(this.root, this.matModel)).update(g, this.out, this.night || 0);
    this.updatePeople(g.real);
    this.updateHerds(g.real);
    this.updateSnowmen();
    this.updateLight(dt);
    this.updateCamera(dt);
    this.out?.update(gdt);
    this.U.uTime.value = time;
    if (this.shadowDirty || this.frame % (this.lite > 0 ? 8 : 4) === 0) {
      this.r.shadowMap.needsUpdate = true;
      this.shadowDirty = false;
    }
  }
  /** Groves far from the eye are drawn with simpler trees. */
  thin() {
    const c = this.cam.position;
    for (const [id, m] of this.groves) {
      const s = m.boundingSphere,
        d = Math.hypot(c.x - s.center.x, c.y - s.center.y, c.z - s.center.z) - 22,
        g = (d > (m.geometry === this.treeLow[id % 4] ? 26 : 30) ? this.treeLow : this.treeGeos)[id % 4];
      if (m.geometry !== g) m.geometry = g;
    }
  }
  draw() {
    this.thin();
    this.r.render(this.scene, this.cam);
  }

  /** Trade sharpness for smoothness on slower phones. */
  adapt(ms) {
    if (ms > 26) {
      this.slow++;
      this.fast = 0;
    } else {
      this.slow = Math.max(0, this.slow - 1);
      if (ms < 18.5) this.fast++;
      else this.fast = 0;
    }
    const step = (pr, lite) => {
        this.slow = this.fast = 0;
        if (lite !== this.lite) {
          this.lite = lite;
          this.tufts.count = Math.min(this.tuftsAll || 0, [5200, 3200, 1400][lite]);
        }
        if (pr !== this.pr) {
          this.pr = pr;
          this.resize(this.w, this.h);
        }
      },
      lite = (this.lite ||= 0);
    if (this.slow > 45) {
      // the grass, and how often shadows are redrawn, go before sharpness does
      if (this.frame - (this.rose ?? -9999) < 1200) this.wary = (this.wary || 1) * 3;
      if (!lite) step(this.pr, 1);
      else if (this.pr > 1) step(Math.max(1, this.pr - 0.25), lite);
      else if (lite < 2) step(this.pr, 2);
      else if (this.pr > 0.8) step(0.8, 2);
      else this.slow = 0;
    } else if (this.fast > 700 * (this.wary || 1)) {
      const top = Math.min(this.maxPR, 1.75);
      if (this.pr < top) step(Math.min(top, this.pr + 0.25), lite);
      else if (lite) step(this.pr, lite - 1);
      else {
        this.fast = 0;
        return;
      }
      this.rose = this.frame;
    }
  }
}
