import * as THREE from 'three';
import { getCloudNoise } from './textures';
import { COLORMAP_GLSL, COVER_GLSL, EQUIRECT_GLSL, LOGDEPTH_F, LOGDEPTH_PARS_F, LOGDEPTH_PARS_V, LOGDEPTH_V, NOISE_GLSL, SCATTER_GLSL } from './glsl';

const v3 = (r = 0, g = 0, b = 0) => new THREE.Vector3(r, g, b);
const sunUniforms = () => ({
  uNumSuns: { value: 0 },
  uSunDir: { value: [v3(1, 0, 0), v3(1, 0, 0)] },
  uSunRadiance: { value: [v3(), v3()] },
});
const atmoUniforms = () => ({
  uBetaR: { value: v3(5.8e-6, 13.5e-6, 33.1e-6) },
  uBetaM: { value: v3(2e-6, 2e-6, 2e-6) },
  uMieAlbedo: { value: v3(0.9, 0.9, 0.9) },
  uHr: { value: 8000 },
  uHm: { value: 1200 },
  uMieG: { value: 0.76 },
  uAtmR: { value: 6.471e6 },
  uGroundR: { value: 6.371e6 },
  uPlanetCenter: { value: v3() },
});

/** Eclipse shadows: up to three bodies between a surface and its main star. */
const occUniforms = () => ({
  uOccN: { value: 0 },
  uOcc: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
  uOccAtm: { value: [0, 0, 0] },
  uSunAng: { value: 0.0047 },
});
const OCC_GLSL = /* glsl */ `
uniform int uOccN; uniform vec4 uOcc[3]; uniform float uOccAtm[3]; uniform float uSunAng;
// Fraction of the main star's light reaching p (penumbra from overlapping disks); an occluder
// with an atmosphere lets a little reddened light through (the copper colour of a lunar eclipse).
vec3 eclipse(vec3 p, vec3 L){
  vec3 vis = vec3(1.0);
  for (int i = 0; i < 3; i++) {
    if (i >= uOccN) break;
    vec3 c = uOcc[i].xyz - p;
    float dist = length(c);
    if (dot(c, L) <= 0.0) continue;
    float occ = asin(clamp(uOcc[i].w / dist, 0.0, 1.0));
    float sep = acos(clamp(dot(c / dist, L), -1.0, 1.0));
    float s = max(uSunAng, 1e-5);
    float cover = (1.0 - smoothstep(abs(occ - s), occ + s + 1e-6, sep)) * min(1.0, (occ * occ) / (s * s));
    vis *= vec3(1.0 - cover) + cover * uOccAtm[i] * vec3(0.06, 0.018, 0.007);
  }
  return vis;
}
`;

/** Shared GLSL used by planet surfaces: lighting helpers and blackbody glow. */
const SHADE_GLSL = /* glsl */ `
vec3 glowColor(float T){
  float t = clamp((T - 700.0) / 2300.0, 0.0, 1.0);
  vec3 c = mix(vec3(1.0, 0.12, 0.02), vec3(1.0, 0.5, 0.12), smoothstep(0.0, 0.45, t));
  return mix(c, vec3(1.0, 0.85, 0.65), smoothstep(0.45, 1.0, t));
}
float glowIntensity(float T){ return 5.67e-8 * pow(max(T, 0.0), 4.0) / 1361.0 * 0.6; }
// View-path transmittance through the atmosphere from the camera (origin) to point p.
vec3 viewTransmittance(vec3 pc, vec3 p){
  vec3 ro = -pc;
  vec3 rd = normalize(p);
  float tMax = length(p);
  vec2 ta = raySphere(ro, rd, uAtmR);
  float t0 = max(ta.x, 0.0);
  float t1 = min(ta.y, tMax);
  if (t1 <= t0) return vec3(1.0);
  float ds = (t1 - t0) / 8.0;
  vec2 od = vec2(0.0);
  for (int i = 0; i < 8; i++) {
    vec3 q = ro + rd * (t0 + (float(i) + 0.5) * ds);
    float h = max(length(q) - uGroundR, 0.0);
    od += vec2(exp(-h / uHr), exp(-h / uHm)) * ds;
  }
  return exp(-(uBetaR * od.x + uBetaM * od.y));
}
`;

export function makeTerrainMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uElevTex: { value: null },
      uClimA: { value: null },
      uClimB: { value: null },
      uClimC: { value: null },
      uBloomCol: { value: v3(0.03, 0.12, 0.09) },
      uCrustCol: { value: v3(0.11, 0.09, 0.06) },
      uLayerTex: { value: null },
      uLayer: { value: 0 },
      uLayerRange: { value: new THREE.Vector2(0, 1) },
      uPalette: { value: 0 },
      uSeaLevel: { value: 0 },
      uHasOcean: { value: 0 },
      uWetWorld: { value: 0 },
      uLiquidDeep: { value: v3(0.006, 0.022, 0.06) },
      uLiquidShallow: { value: v3(0.03, 0.12, 0.16) },
      uRockA: { value: v3(0.3, 0.27, 0.24) },
      uRockB: { value: v3(0.5, 0.45, 0.4) },
      uSand: { value: v3(0.62, 0.52, 0.36) },
      uPlant: { value: v3(0.05, 0.14, 0.03) },
      uPlantDry: { value: v3(0.35, 0.33, 0.12) },
      uSnow: { value: v3(0.9, 0.92, 0.95) },
      uFrost: { value: v3(0.85, 0.82, 0.78) },
      uSeaIceCol: { value: v3(0.75, 0.82, 0.9) },
      uLightsColor: { value: v3(1.0, 0.72, 0.38) },
      uLightsScale: { value: 0 },
      uAmbient: { value: v3(0, 0, 0) },
      uExposure: { value: 1 },
      uTime: { value: 0 },
      uHasAtm: { value: 0 },
      ...sunUniforms(),
      ...atmoUniforms(),
      ...occUniforms(),
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTH_PARS_V}
      attribute vec3 bdir; attribute float detail;
      varying vec3 vBdir; varying float vDetail; varying vec3 vWorld; varying vec3 vNrm;
      void main(){
        vBdir = bdir; vDetail = detail;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        vNrm = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
        ${LOGDEPTH_V}
      }`,
    fragmentShader: /* glsl */ `
      ${LOGDEPTH_PARS_F}
      ${EQUIRECT_GLSL}
      ${NOISE_GLSL}
      ${SCATTER_GLSL}
      ${COLORMAP_GLSL}
      uniform vec3 uPlanetCenter;
      ${SHADE_GLSL}
      ${OCC_GLSL}
      uniform sampler2D uElevTex, uClimA, uClimB, uClimC, uLayerTex;
      uniform vec3 uBloomCol, uCrustCol;
      uniform int uLayer, uPalette;
      uniform vec2 uLayerRange;
      uniform float uSeaLevel, uHasOcean, uWetWorld, uLightsScale, uExposure, uTime, uHasAtm;
      uniform vec3 uLiquidDeep, uLiquidShallow, uRockA, uRockB, uSand, uPlant, uPlantDry, uSnow, uFrost, uSeaIceCol, uLightsColor, uAmbient;
      varying vec3 vBdir; varying float vDetail; varying vec3 vWorld; varying vec3 vNrm;
      // Pixel footprint on the unit sphere, for fading procedural detail before it aliases.
      float gFp;
      float aa(float k){ return 1.0 - smoothstep(0.12, 0.45, k * gFp); }
      float nz(vec3 p, float k){ return mix(0.5, snoise(p * k) * 0.5 + 0.5, aa(k)); }
      void main(){
        vec3 d = normalize(vBdir);
        gFp = max(length(fwidth(d)), 1e-9);
        vec2 em = sampleEq(uElevTex, d).rg;
        float elev = em.r + vDetail;
        float matv = em.g;
        vec4 A = sampleEq(uClimA, d);
        vec4 B = sampleEq(uClimB, d);
        float Ts = A.r, snow = A.g, seaIce = A.b, veg = A.a;
        float cloud = B.r, precip = B.g, lights = B.b, frost = B.a;
        vec4 Cc = sampleEq(uClimC, d);
        float iceH = Cc.r, plank = Cc.g, algae = Cc.b, crust = Cc.a;
        float n1 = nz(d, 180.0);
        float n2 = nz(d + 3.0, 900.0);
        // Close-up ground texture (km to tens of metres), faded in only where resolved.
        float micro = (nz(d + 7.0, 6000.0) - 0.5) * 0.5 + (nz(d + 11.0, 40000.0) - 0.5) * 0.35 + (nz(d + 13.0, 250000.0) - 0.5) * 0.25;
        vec3 V = normalize(vWorld);
        vec3 N = normalize(vNrm);
        vec3 G = normalize(vWorld - uPlanetCenter); // geometric up
        bool ocean = uHasOcean > 0.5 && elev < uSeaLevel;
        vec3 albedo;
        float spec = 0.0;
        float rough = 0.08;
        float foam = 0.0;
        if (ocean) {
          float depth = uSeaLevel - elev;
          albedo = mix(uLiquidShallow, uLiquidDeep, smoothstep(5.0, 2500.0, depth));
          // Shallow shelves: the sandy bottom shows through a few metres of clear water.
          albedo = mix(uSand * 0.55 * uWetWorld + albedo * (1.0 - uWetWorld), albedo, smoothstep(0.5, 18.0, depth));
          // Plankton blooms: swirls drawn out by eddies along coasts and in cold, upwelling seas.
          if (plank > 0.03) {
            vec3 wq = d + 0.004 * vec3(snoise(d * 160.0), snoise(d * 160.0 + 7.0), snoise(d * 160.0 + 13.0));
            float sw = nz(wq, 420.0) * 0.65 + nz(wq + 5.0, 1300.0) * 0.35;
            float bloom = clamp(plank * (0.2 + 1.3 * smoothstep(0.45, 0.85, sw)), 0.0, 1.0);
            albedo = mix(albedo, uBloomCol, bloom * 0.6);
          }
          float iceCov = smoothstep(0.03, 0.6, seaIce + (n1 - 0.5) * 0.25);
          albedo = mix(albedo, uSeaIceCol * (0.85 + 0.15 * n2 + micro * 0.3), iceCov);
          spec = 1.0 - iceCov;
          // Wind waves in body-fixed coordinates: swell (~200 m), wind waves (~50 m) and chop
          // (~20 m), each moving its own way and fading out before it aliases. What is not
          // resolved widens the sun glint instead.
          float w1 = aa(30000.0), w2 = aa(120000.0), w3 = aa(300000.0);
          vec3 wn = vec3(snoise(d * 30000.0 + uTime * 0.02), snoise(d * 30000.0 + 7.0 - uTime * 0.017), 0.0) * w1
                  + vec3(snoise(d * 120000.0 + 3.0 + uTime * 0.05), snoise(d * 120000.0 + 9.0 + uTime * 0.043), 0.0) * 0.6 * w2
                  + vec3(snoise(d * 300000.0 + 5.0 - uTime * 0.09), snoise(d * 300000.0 + 11.0 + uTime * 0.08), 0.0) * 0.35 * w3;
          vec3 te = normalize(cross(vec3(0.0, 0.0, 1.0), G) + 1e-6);
          vec3 tn = cross(G, te);
          N = normalize(G + (te * wn.x + tn * wn.y) * 0.07 * spec);
          rough = mix(0.24, 0.06, max(w1, w2));
          // Surf: breaking waves in the last few metres before the shore (close up only).
          float surf = smoothstep(0.55, 0.8, snoise(d * 300000.0 + vec3(0.0, uTime * 0.15, 0.0)) * 0.5 + 0.5 + (1.0 - smoothstep(0.0, 3.0, depth)) * 0.6);
          foam = surf * (1.0 - smoothstep(0.0, 6.0, depth)) * w2 * uWetWorld * spec;
        } else {
          vec3 rock = mix(uRockA, uRockB, clamp(matv + (n1 - 0.5) * 0.35, 0.0, 1.0));
          rock *= 0.85 + 0.3 * n2 + micro;
          float pmm = precip;
          float arid = uWetWorld * (1.0 - smoothstep(0.35, 2.2, pmm));
          vec3 ground = mix(rock, uSand * (0.85 + 0.3 * n1 + micro * 0.6), arid * 0.85);
          vec3 plant = mix(uPlantDry, uPlant, smoothstep(0.6, 3.0, pmm)) * (1.0 + micro * 0.8);
          float vegCov = clamp(veg * (0.75 + 0.5 * n1) + micro * 0.4 * veg, 0.0, 1.0);
          // Seasons (Ts here is the monthly mean): deciduous leaves turn in autumn and fall in
          // winter, leaving evergreens; tropical forests stay green all year.
          vec3 autumn = vec3(0.3, 0.13, 0.03) * (0.7 + 0.6 * n2);
          plant = mix(mix(autumn, plant, smoothstep(276.0, 286.0, Ts)), plant, 0.35 + 0.25 * n1);
          vegCov *= mix(0.45, 1.0, smoothstep(268.0, 279.0, Ts));
          // Steep slopes and cliffs shed soil: bare rock instead of plants.
          float slope = 1.0 - dot(N, G);
          vegCov *= 1.0 - smoothstep(0.1, 0.28, slope);
          // Beaches: a band of sand just above the shoreline on gentle coasts.
          if (uHasOcean > 0.5) ground = mix(ground, uSand * (0.95 + 0.25 * n1 + micro * 0.4), uWetWorld * (1.0 - smoothstep(1.5, 7.0, elev - uSeaLevel)) * (1.0 - smoothstep(0.05, 0.15, slope)));
          if (uHasOcean > 0.5) vegCov *= smoothstep(2.0, 8.0, elev - uSeaLevel);
          // Microbial mats and soil crusts: dark (or, before oxygenic life, purple) films on
          // wet ground where plants don't (yet) grow.
          if (crust > 0.02) albedo = mix(ground, uCrustCol * (0.8 + 0.4 * n2 + micro), clamp(crust * (0.5 + 0.6 * n1), 0.0, 1.0) * 0.55);
          else albedo = ground;
          albedo = mix(albedo, plant, vegCov);
          // Snow: thicker on flatter ground, patchy at the edges.
          float sheet = smoothstep(30.0, 300.0, iceH);
          float sc = max(smoothstep(4.0, 80.0, snow * (0.6 + 0.8 * n1 + micro)) * (1.0 - smoothstep(0.25, 0.6, slope) * 0.6), sheet);
          vec3 snowCol = uSnow * (1.0 + micro * 0.15);
          if (sheet > 0.0) {
            // Ice sheets: wind-packed snow over glacier ice. Toward the margins the ice thins
            // and speeds up: crevasse fields, and bare blue ice where summers melt the snow off.
            float margin = 1.0 - smoothstep(150.0, 1000.0, iceH);
            float blue = clamp(smoothstep(266.0, 274.0, Ts) * 0.7 + margin * 0.25 * n2, 0.0, 1.0);
            float crev = margin * smoothstep(0.82, 0.97, 1.0 - abs(snoise(d * 2600.0 + vec3(n1 * 3.0, 0.0, n2 * 3.0)))) * aa(2600.0);
            vec3 iceCol = mix(snowCol, uSnow * vec3(0.62, 0.8, 0.98), blue) * (1.0 - 0.45 * crev);
            // Sastrugi: wind-carved ripples on the high plateau, only when resolved.
            iceCol *= 1.0 + (nz(d * vec3(1.0, 1.0, 3.0), 60000.0) - 0.5) * 0.06;
            snowCol = mix(snowCol, iceCol, sheet);
          }
          // Snow algae: pink-red "watermelon snow" in patches on melting snow.
          if (algae > 0.02) snowCol *= mix(vec3(1.0), vec3(1.0, 0.7, 0.72), clamp(algae * smoothstep(0.4, 0.75, n2 + micro), 0.0, 1.0) * 0.5);
          albedo = mix(albedo, snowCol, sc);
          albedo = mix(albedo, uFrost, smoothstep(1.0, 30.0, frost * (0.5 + n2)));
          // Lake/shore wetness darkening near sea level.
          if (uHasOcean > 0.5) albedo *= 1.0 - 0.25 * smoothstep(40.0, 0.0, elev - uSeaLevel);
          albedo = max(albedo, vec3(0.0));
        }
        // Data overlays.
        if (uLayer > 0) {
          float val = sampleEq(uLayerTex, d).r;
          float x = (val - uLayerRange.x) / (uLayerRange.y - uLayerRange.x);
          vec3 c = uPalette == 1 ? blueRed(x) : uPalette == 2 ? rain(x) : uPalette == 3 ? biomeColor(val) : turbo(x);
          albedo = c * 0.85;
          spec = 0.0;
        }
        // Lighting from up to two stars, plus blue skylight where there is air.
        float tauZ = uBetaR.b * uHr + uBetaM.r * uHm;
        vec3 skyTint = mix(vec3(0.45, 0.62, 1.0), uMieAlbedo, clamp(uBetaM.r * uHm / max(tauZ, 1e-9), 0.0, 1.0));
        float skyAmt = uHasAtm * 0.35 * (1.0 - exp(-tauZ));
        vec3 col = vec3(0.0);
        float dayness = 0.0;
        // Water mirrors the sky: Fresnel reflection (2% looking down, ~100% at grazing angles);
        // the rest of the light enters the water, which is what the albedo describes.
        vec3 Rr = reflect(V, N);
        float Fw = spec > 0.0 ? (0.02 + 0.98 * pow(1.0 - max(dot(-V, N), 0.0), 5.0)) * spec : 0.0;
        float upR = max(dot(Rr, G), 0.0);
        for (int s = 0; s < 2; s++) {
          if (s >= uNumSuns) break;
          vec3 L = uSunDir[s];
          float ndl = max(dot(N, L), 0.0);
          float cosG = dot(G, L);
          float horizon = smoothstep(-0.03, 0.05, cosG);
          float shadow = 1.0 - 0.45 * cloud * float(uHasAtm > 0.5);
          vec3 rad = uSunRadiance[s];
          if (s == 0) rad *= eclipse(vWorld, L);
          if (uHasAtm > 0.5) {
            // Sunlight reddened by the atmosphere on its way down.
            vec2 od = lightDepth(vWorld - uPlanetCenter, L);
            rad *= sunTrans(od);
          }
          col += albedo * rad * ndl * horizon * shadow * (1.0 - Fw);
          // Skylight: hemispherical, keeps shadowed slopes from going pitch black by day.
          col += albedo * uSunRadiance[s] * skyTint * skyAmt * skyLight(cosG) * (0.6 + 0.4 * dot(N, G)) * (1.0 - Fw);
          dayness = max(dayness, horizon);
          if (spec > 0.0) {
            // Sky radiance along the reflected ray: blue, brightening toward the horizon; grey
            // under cloud; twilight-dim after sunset; black without air.
            vec3 skyR = uSunRadiance[s] * skyTint * skyAmt * 1.5 * skyLight(cosG) * mix(3.0, 1.0, pow(upR, 0.35));
            skyR = mix(skyR, uSunRadiance[s] * 0.45 * skyLight(cosG) * (0.3 + 0.7 * max(cosG, 0.0)), cloud * 0.85);
            col += skyR * Fw * uHasAtm;
            vec3 H = normalize(L - V);
            float nh = max(dot(N, H), 0.0);
            float a2 = rough * rough;
            float dd = nh * nh * (a2 - 1.0) + 1.0;
            float D = a2 / (PI * dd * dd);
            float F = 0.02 + 0.98 * pow(1.0 - max(dot(-V, H), 0.0), 5.0);
            col += rad * D * F * 0.25 * spec * horizon * shadow * ndl;
          }
        }
        col += albedo * uAmbient;
        // Surf is white water lit like the shore.
        if (foam > 0.0) {
          vec3 fl = vec3(0.0);
          for (int s = 0; s < 2; s++) {
            if (s >= uNumSuns) break;
            float cg = dot(G, uSunDir[s]);
            fl += uSunRadiance[s] * (max(cg, 0.0) * smoothstep(-0.03, 0.05, cg) + 0.3 * skyLight(cg) * uHasAtm);
          }
          col = mix(col, vec3(0.85) * fl, foam);
        }
        // Molten rock and city lights glow on their own.
        if (Ts > 750.0) col += glowColor(Ts) * glowIntensity(Ts) * smoothstep(750.0, 1100.0, Ts) * uExposure;
        // Land for city lights: a soft shoreline at least a pixel wide. A hard land/sea test on
        // the bumpy fine-detail elevation flips from pixel to pixel along distant low coasts,
        // which turned the lights there into speckle.
        float fwE = fwidth(elev);
        float landL = uHasOcean > 0.5 ? smoothstep(uSeaLevel - 2.0 - fwE, uSeaLevel + 8.0 + fwE, em.r + vDetail * (1.0 - smoothstep(2.0, 20.0, fwE))) : 1.0;
        if (lights > 0.0 && uLayer == 0 && landL > 0.0) {
          // 'lights' is the fraction of land that is lit urban area. The light is gathered into
          // clusters by thresholding multi-scale noise (regions ~100 km, cities ~20 km, towns,
          // streets) so that exactly that fraction is lit. Octaves finer than a pixel drop out
          // and the threshold adapts to the remaining spread; with nothing resolved the mean
          // brightness shows, so the total light never depends on distance.
          float f = clamp(lights, 1e-5, 0.6);
          float w1 = 0.45 * aa(60.0), w2 = 0.3 * aa(300.0), w3 = 0.17 * aa(1500.0), w4 = 0.08 * aa(8000.0);
          float n4 = snoise(d * 8000.0 + 6.0);
          float p = w1 * snoise(d * 60.0) + w2 * snoise(d * 300.0 + 2.0) + w3 * snoise(d * 1500.0 + 4.0) + w4 * n4;
          float sd = 0.33 * sqrt(w1 * w1 + w2 * w2 + w3 * w3 + w4 * w4);
          // Upper-tail normal quantile (Abramowitz & Stegun 26.2.23): P(p > z·sd) = f.
          float tq = sqrt(-2.0 * log(f));
          float z = tq - (2.515517 + 0.802853 * tq + 0.010328 * tq * tq) / (1.0 + 1.432788 * tq + 0.189269 * tq * tq + 0.001308 * tq * tq * tq);
          float thr = z * sd;
          // Edges at least a pixel wide (the pattern's change per pixel), and where the pattern
          // changes faster than the pixels can follow (far away, grazing angles) its mean
          // coverage instead of aliased speckle.
          float fw = fwidth(p);
          float ew = max(0.12 * sd, fw);
          float mask = smoothstep(thr - ew, thr + ew, p) * mix(1.0, 0.55 + 0.9 * (n4 * 0.5 + 0.5), w4 / 0.08);
          float lit = mix(f, mask, smoothstep(0.02, 0.1, sd) * (1.0 - smoothstep(0.3 * sd, 1.2 * sd, fw)));
          col += uLightsColor * lit * uLightsScale * (1.0 - dayness) * landL;
        }
        if (uHasAtm > 0.5) {
          // Aerial perspective: light lost on the way to the camera, plus light scattered into the view.
          vec3 trans;
          vec3 ins = atmosphere(-uPlanetCenter, V, length(vWorld), trans);
          col = col * trans + ins;
        }
        gl_FragColor = vec4(col, 1.0);
        ${LOGDEPTH_F}
      }`,
  });
}

/** Thin cloud shell seen from space: coverage from the climate model, detail from noise. */
export function makeCloudShellMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uClimB: { value: null },
      uWind: { value: null },
      uTime: { value: 0 },
      uStorms: { value: new Array(12).fill(0).map(() => new THREE.Vector4(0, 0, 0, 0)) },
      uStormInfo: { value: new Array(12).fill(0).map(() => new THREE.Vector4(0, 0, 0, 0)) },
      uNumStorms: { value: 0 },
      uCloudColor: { value: v3(1, 1, 1) },
      uOpacity: { value: 1 },
      uAmbient: { value: v3() },
      uFlowScale: { value: 1 },
      ...sunUniforms(),
      ...atmoUniforms(),
      ...occUniforms(),
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTH_PARS_V}
      varying vec3 vDir; varying vec3 vWorld; varying vec3 vNrm;
      void main(){
        vDir = normalize(position);
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz; vNrm = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
        ${LOGDEPTH_V}
      }`,
    fragmentShader: /* glsl */ `
      ${LOGDEPTH_PARS_F}
      ${EQUIRECT_GLSL}
      ${NOISE_GLSL}
      ${SCATTER_GLSL}
      ${COVER_GLSL}
      ${OCC_GLSL}
      uniform vec3 uPlanetCenter;
      uniform sampler2D uClimB, uWind;
      uniform float uTime, uOpacity, uFlowScale;
      uniform vec4 uStorms[12];    // xyz = centre dir (body), w = angular radius
      uniform vec4 uStormInfo[12]; // x = intensity, y = spin, z = kind (0 trop, 1 extra, 2 dust)
      uniform int uNumStorms;
      uniform vec3 uCloudColor, uAmbient;
      varying vec3 vDir; varying vec3 vWorld; varying vec3 vNrm;
      float cloudDensity(vec3 d){
        float cov = sampleEq(uClimB, d).r;
        vec2 wind = sampleEq(uWind, d).rg;
        // Flow-map advection: two phases cross-faded so the noise never shears to pieces.
        vec3 east = normalize(vec3(-d.y, d.x, 0.0) + 1e-6);
        vec3 north = cross(d, east);
        vec3 flow = (east * wind.x + north * wind.y) * 2e-4 * uFlowScale;
        float ph0 = fract(uTime * 0.05), ph1 = fract(uTime * 0.05 + 0.5);
        float w0 = 1.0 - abs(2.0 * ph0 - 1.0);
        // Domain warping turns isotropic noise into fronts, streets and swirls.
        vec3 p = d * 5.0;
        p += vec3(fbm3(p * 0.7 + 11.0, 3), fbm3(p * 0.7 + 23.0, 3), fbm3(p * 0.7 + 37.0, 3)) * 0.9;
        float n0 = fbm3(p + flow * ph0 * 40.0, 6);
        float n1 = fbm3(p + flow * ph1 * 40.0 + 13.7, 6);
        float n = mix(n1, n0, w0) * 0.5 + 0.5;
        // fbm noise here is ~normal with mean 0.5 and s.d. ≈ 0.09: threshold it so the drawn
        // cover equals the model's cloud fraction, with soft, thicker-in-the-middle clouds.
        float thr = coverThreshold(cov, 0.5, 0.09);
        float dens = smoothstep(thr - 0.03, thr + 0.08, n) * (0.75 + 0.25 * smoothstep(thr, thr + 0.2, n));
        // Storm systems: spiral bands around a clear eye.
        for (int i = 0; i < 12; i++) {
          if (i >= uNumStorms) break;
          vec3 c = uStorms[i].xyz;
          float R = uStorms[i].w;
          float ang = acos(clamp(dot(d, c), -1.0, 1.0));
          if (ang > R * 2.2) continue;
          vec3 e1 = normalize(cross(vec3(0.0, 0.0, 1.0), c) + 1e-5);
          vec3 e2 = cross(c, e1);
          float th = atan(dot(d, e2), dot(d, e1));
          float r = ang / R;
          float spin = uStormInfo[i].y;
          float inten = uStormInfo[i].x;
          float arms = sin(th * 2.0 * spin + log(r + 0.05) * 5.0 - uTime * 0.6 * spin) * 0.5 + 0.5;
          float body = exp(-r * r * 1.6) * (0.55 + 0.45 * arms);
          float eye = uStormInfo[i].z < 0.5 ? smoothstep(0.05, 0.12, r) : 1.0;
          dens = max(dens, clamp(body * inten * 1.4, 0.0, 1.0) * eye);
          if (uStormInfo[i].z < 0.5) dens *= eye;
        }
        return dens;
      }
      void main(){
        vec3 d = normalize(vDir);
        float dens = cloudDensity(d);
        if (dens < 0.01) discard;
        vec3 N = normalize(vNrm);
        vec3 V = normalize(vWorld);
        vec3 col = vec3(0.0);
        for (int s = 0; s < 2; s++) {
          if (s >= uNumSuns) break;
          vec3 L = uSunDir[s];
          float ndl = dot(N, L);
          float lit = smoothstep(-0.12, 0.25, ndl);
          vec2 od = lightDepth(vWorld - uPlanetCenter, L);
          vec3 rad = uSunRadiance[s] * sunTrans(od);
          if (s == 0) rad *= eclipse(vWorld, L);
          float silver = pow(max(dot(-V, L), 0.0), 8.0) * 0.6;
          col += uCloudColor * rad * lit * (0.75 + 0.25 * dens + silver);
        }
        col += uCloudColor * uAmbient;
        gl_FragColor = vec4(col * dens * uOpacity, dens * uOpacity);
        ${LOGDEPTH_F}
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
}

/** Physically based sky/limb glow: additive single scattering on a shell around the planet. */
export function makeAtmosphereMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...sunUniforms(), ...atmoUniforms(), uIntensity: { value: 1 } },
    vertexShader: /* glsl */ `
      ${LOGDEPTH_PARS_V}
      varying vec3 vWorld;
      void main(){
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
        ${LOGDEPTH_V}
      }`,
    fragmentShader: /* glsl */ `
      ${LOGDEPTH_PARS_F}
      const float PI = 3.14159265358979;
      ${SCATTER_GLSL}
      uniform vec3 uPlanetCenter;
      uniform float uIntensity;
      varying vec3 vWorld;
      void main(){
        vec3 rd = normalize(vWorld);
        vec3 ro = -uPlanetCenter;
        vec2 tg = raySphere(ro, rd, uGroundR);
        float tMax = tg.x > 0.0 ? tg.x : 1e30;
        vec3 trans;
        vec3 col = atmosphere(ro, rd, tMax, trans) * uIntensity;
        gl_FragColor = vec4(col, 1.0);
        ${LOGDEPTH_F}
      }`,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/**
 * Volumetric clouds, ray-marched through a spherical shell. Used close to rocky planets
 * (coverage from the climate model) and inside gas giants (stacked cloud decks).
 */
export function makeVolumeCloudMaterial(noise3d: THREE.Data3DTexture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uNoise: { value: noise3d },
      uShape: { value: getCloudNoise().shape },
      uDetail: { value: getCloudNoise().detail },
      uShapeStats: { value: new THREE.Vector2(getCloudNoise().mu, getCloudNoise().sd) },
      uClimB: { value: null },
      uBands: { value: null },
      uGiant: { value: 0 },
      uBodyRot: { value: new THREE.Matrix3() },
      uShellIn: { value: 6.372e6 },
      uSteps: { value: 44 },
      uShellOut: { value: 6.382e6 },
      uScale: { value: 1 / 4000 },
      uDensity: { value: 0.02 },
      uTime: { value: 0 },
      uCloudColor: { value: v3(1, 1, 1) },
      uDeepColor: { value: v3(0.2, 0.15, 0.1) },
      uAmbient: { value: v3() },
      uOpacity: { value: 1 },
      ...sunUniforms(),
      ...atmoUniforms(),
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTH_PARS_V}
      varying vec3 vWorld;
      void main(){
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
        ${LOGDEPTH_V}
      }`,
    fragmentShader: /* glsl */ `
      precision highp sampler3D;
      ${LOGDEPTH_PARS_F}
      ${EQUIRECT_GLSL}
      ${SCATTER_GLSL}
      ${COVER_GLSL}
      uniform vec3 uPlanetCenter;
      uniform sampler3D uNoise, uShape, uDetail;
      uniform vec2 uShapeStats;
      uniform sampler2D uClimB, uBands;
      uniform int uGiant;
      uniform mat3 uBodyRot; // render → body frame
      uniform float uShellIn, uShellOut, uScale, uDensity, uTime, uOpacity;
      uniform int uSteps;
      uniform vec3 uCloudColor, uDeepColor, uAmbient;
      varying vec3 vWorld;
      bool uDetailOn = true;
      // 0 = resolve individual clouds; 1 = the step is far longer than a cloud, so use the
      // layer's mean density (a pre-filtered field: smooth transparency instead of noise).
      float gSoft = 0.0;
      float remap(float v, float a, float b, float c, float d){ return c + (clamp(v, a, b) - a) / max(b - a, 1e-5) * (d - c); }
      // Terrestrial clouds: billowy Perlin–Worley shapes, eroded by finer Worley detail, shaped
      // by height (flat bases, rounded tops). Wet, convective regions grow tall cumulus towers;
      // drier ones get low, flat stratocumulus. Coverage follows the climate model.
      float cloudDensity(vec3 pc, float r, float h, vec3 db, bool detail){
        vec2 cb = sampleEqLod0(uClimB, db).rg;
        float cov = cb.r;
        if (cov < 0.01) return 0.0;
        float conv = smoothstep(1.5, 8.0, cb.g);
        // Height profile: cumulus (tall, rounded top) vs stratocumulus (thin layer).
        float topCu = mix(0.45, 0.98, conv * smoothstep(0.2, 0.7, cov));
        float gCu = smoothstep(0.0, 0.07, h) * (1.0 - smoothstep(topCu * 0.55, topCu, h));
        float gSt = smoothstep(0.0, 0.04, h) * (1.0 - smoothstep(0.18, 0.3, h));
        float grad = mix(gSt, gCu, 0.25 + 0.75 * conv);
        if (grad <= 0.0) return 0.0;
        vec3 q = pc * uScale * 0.55 + vec3(uTime * 0.0012, 0.0, uTime * 0.0007);
        vec4 sn = texture(uShape, q);
        float wf = dot(sn.gba, vec3(0.625, 0.25, 0.125));
        float base = remap(sn.r, wf - 1.0, 1.0, 0.0, 1.0);
        // Coverage threshold from the measured distribution of the base shape.
        float thr = coverThreshold(cov, uShapeStats.x, uShapeStats.y);
        // Rounder towers: the threshold rises with height inside each cloud.
        float d = remap(base * mix(1.0, grad, 0.6), thr + 0.1 * h, 1.0, 0.0, 1.0) * grad;
        if (gSoft > 0.0) d = mix(max(d, 0.0), cov * 0.35 * grad, gSoft);
        if (d <= 0.0 || !detail) return d;
        // Erode the edges with fine wispy detail (billows at the base, wisps at the top).
        vec3 dn = texture(uDetail, q * 5.3 + vec3(0.0, uTime * 0.004, 0.0)).rgb;
        float df = dot(dn, vec3(0.625, 0.25, 0.125));
        df = mix(df, 1.0 - df, smoothstep(0.1, 0.6, h));
        return remap(d, df * 0.32, 1.0, 0.0, 1.0);
      }
      float density(vec3 pc){
        float r = length(pc);
        float h = (r - uShellIn) / (uShellOut - uShellIn);
        if (h < 0.0 || h > 1.0) return 0.0;
        vec3 db = uBodyRot * (pc / r);
        if (uGiant == 1) {
          // (Only giants use this noise: fetching it for rocky worlds cost three wasted texture
          // reads per sample.)
          vec3 q = pc * uScale + vec3(uTime * 0.002, 0.0, uTime * 0.001);
          float n = texture(uNoise, q).r * 0.62 + texture(uNoise, q * 3.1).r * 0.28 + texture(uNoise, q * 9.7).r * 0.1;
          // Three decks — ammonia ice (~0.6 bar), ammonium hydrosulfide (~2 bar) and water
          // (~6 bar). The upper deck is broken, with convective towers punching up through it;
          // zones (bright bands) are cloudier than belts.
          float band = textureLod(uBands, vec2(0.5, 0.5 - asin(clamp(db.z, -1.0, 1.0)) / PI), 0.0).a;
          float tower = smoothstep(0.5, 0.75, texture(uNoise, q * 0.3 + 3.7).r);
          float top = 0.83 + 0.07 * tower;
          float deck = 0.0;
          deck += smoothstep(0.06 + 0.1 * tower, 0.0, abs(h - top));
          deck += smoothstep(0.09, 0.0, abs(h - 0.55)) * 0.85;
          deck += smoothstep(0.12, 0.0, abs(h - 0.29));
          float cov = clamp(0.4 + 0.35 * band + 0.25 * tower, 0.0, 0.97);
          float thr = coverThreshold(cov, 0.316, 0.113);
          return deck * smoothstep(thr - 0.03, thr + 0.05, n);
        }
        return cloudDensity(pc, r, h, db, uDetailOn);
      }
      void main(){
        vec3 rd = normalize(vWorld);
        vec3 ro = -uPlanetCenter;
        float rc = length(ro);
        vec2 to = raySphere(ro, rd, uShellOut);
        if (to.y < 0.0 || to.x > to.y) discard;
        float t0 = max(to.x, 0.0);
        float t1 = to.y;
        vec2 ti = raySphere(ro, rd, uShellIn);
        bool floorHit = false;
        if (rc < uShellIn) {
          // Below the cloud base: the clouds start where the ray leaves the inner sphere.
          if (ti.y < 0.0) discard;
          t0 = max(t0, ti.y);
        } else if (ti.x > 0.0 && ti.x < t1) {
          // Looking down into the layer: stop at the cloud base / deep interior.
          t1 = ti.x;
          floorHit = true;
        }
        // The solid planet (rocky worlds) hides everything behind it.
        if (uGiant == 0) {
          vec2 tg = raySphere(ro, rd, uGroundR);
          if (tg.x > 0.0) t1 = min(t1, tg.x);
        }
        t1 = min(t1, t0 + (uShellOut - uShellIn) * 16.0);
        if (t1 <= t0) discard;
        // More steps when the camera is in or under the layer (long grazing paths band otherwise).
        const int MAX_STEPS = 96;
        float L = t1 - t0;
        // Long grazing paths through the layer (toward the horizon) get more steps, up to 96,
        // instead of banding. The per-pixel jitter stays small: a wide one shows as grain, which a
        // dark-adapted eye and bloom turn into speckle at night (a structured dither pattern
        // showed up as swirls).
        int STEPS = int(clamp(float(uSteps) * L / ((uShellOut - uShellIn) * 3.0), float(uSteps), float(MAX_STEPS)));
        float jitter = 0.5 + 0.35 * (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5);
        // Atmospheric reddening of sunlight, evaluated once near the start of the path.
        vec3 sunRad[2];
        for (int s = 0; s < 2; s++) {
          if (s >= uNumSuns) { sunRad[s] = vec3(0.0); continue; }
          vec2 odA = lightDepth(ro + rd * (t0 + 0.25 * L), uSunDir[s]);
          sunRad[s] = uSunRadiance[s] * sunTrans(odA);
        }
        vec3 acc = vec3(0.0);
        float T = 1.0;
        float tFirst = -1.0;
        float ls = (uShellOut - uShellIn) * 0.1;
        for (int i = 0; i < MAX_STEPS; i++) {
          if (i >= STEPS) break;
          // Quadratic step distribution: fine detail close to the camera, coarse far away.
          float a0 = float(i) / float(STEPS), a1 = float(i + 1) / float(STEPS);
          float am = (float(i) + jitter) / float(STEPS);
          float ds = (a1 * a1 - a0 * a0) * L;
          vec3 p = ro + rd * (t0 + am * am * L);
          // Fine erosion detail only where the steps can resolve it: far along grazing paths it
          // would be hit or missed at random from pixel to pixel, a noisy transparency that bright
          // lights behind the clouds (cities at night) turn into speckle.
          // Measured against the size of the clouds themselves (~1/8 of the shape-noise period;
          // the detail noise is 5.3× finer).
          float cloudSize = 1.0 / (uScale * 0.55 * 8.0);
          uDetailOn = ds < cloudSize * 0.4;
          gSoft = smoothstep(0.35, 1.5, ds / cloudSize);
          float dn = density(p);
          if (dn > 0.001) {
            float ext = dn * uDensity;
            vec3 Lsum = vec3(0.0);
            float hh = clamp((length(p) - uShellIn) / (uShellOut - uShellIn), 0.0, 1.0);
            for (int s = 0; s < 2; s++) {
              if (s >= uNumSuns) break;
              vec3 Ld = uSunDir[s];
              // Light march toward the star with growing steps (no erosion detail: cheaper).
              float od = 0.0;
              float st = ls * 0.5;
              uDetailOn = false;
              // Far away (pre-filtered clouds) two light samples are enough.
              int nl = gSoft > 0.5 ? 2 : 4;
              for (int k = 0; k < 4; k++) {
                if (k >= nl) { od *= 1.6; break; }
                od += density(p + Ld * st * (float(k) + 0.5) * float(k + 1)) * uDensity * st * float(k + 1);
              }
              uDetailOn = true;
              float mu = dot(rd, Ld);
              // Dual-lobe phase: a bright forward lobe (silver linings) plus some back-scatter.
              float phase = (uGiant == 1) ? 0.6 * phaseM(mu, 0.6) * 4.0 * PI + 0.4 : (0.7 * phaseM(mu, 0.8) + 0.3 * phaseM(mu, -0.25)) * 4.0 * PI * 0.8 + 0.25;
              // Beer + powder-like multiple-scattering term; planet shadow via the light path.
              float lit = smoothstep(-0.08, 0.06, dot(normalize(p), Ld));
              // Beer + multiple-scattering tail: light diffuses through thick cloud (grey bases).
              Lsum += sunRad[s] * lit * max(exp(-od) + 0.3 * exp(-od * 0.25), 0.55 / (1.0 + 0.3 * od)) * phase;
            }
            // Giants: deeper decks are darker. Rocky: "powder" darkening of dense cloud cores
            // (light scatters out of thin edges, into the eye from the sun side) and blue
            // skylight from above, so undersides and inner folds are darker.
            float depthDark = uGiant == 1 ? mix(0.12, 1.0, smoothstep(0.0, 0.85, hh)) : (1.0 - 0.45 * exp(-dn * 6.0)) ;
            if (uGiant == 0) {
              vec3 sky = vec3(0.0);
              for (int s = 0; s < 2; s++) { if (s >= uNumSuns) break; float sE = dot(normalize(p), uSunDir[s]); sky += sunRad[s] * max(sE + 0.15, 0.0) + uSunRadiance[s] * 0.15 * twilight(min(sE, 0.0)) * smoothstep(0.02, -0.01, sE); }
              Lsum += sky * vec3(0.32, 0.4, 0.55) * mix(0.35, 1.0, hh);
            }
            vec3 cc = uCloudColor;
            if (uGiant == 1) {
              vec3 db = uBodyRot * normalize(p);
              cc = textureLod(uBands, vec2(0.5, 0.5 - asin(clamp(db.z, -1.0, 1.0)) / PI), 0.0).rgb * 1.08;
            }
            vec3 c = (Lsum + uAmbient) * cc * depthDark;
            float a = 1.0 - exp(-ext * ds);
            if (tFirst < 0.0 && a > 0.02) tFirst = t0 + am * am * L;
            acc += T * a * c;
            T *= 1.0 - a;
            if (T < 0.02) break;
          }
        }
        if (uGiant == 1 && floorHit && T > 0.0) {
          // The deep, dimly lit interior below the lowest deck.
          vec3 Lsum = vec3(0.0);
          for (int s = 0; s < 2; s++) {
            if (s >= uNumSuns) break;
            Lsum += sunRad[s] * max(dot(normalize(ro + rd * t1), uSunDir[s]), 0.0);
          }
          acc += T * (Lsum + uAmbient) * uDeepColor * 0.15;
          T = 0.0;
        }
        float alpha = (1.0 - T) * uOpacity;
        if (alpha < 0.002) discard;
        if (uGiant == 0 && tFirst > 0.0) {
          // Distant clouds fade into the sky: light lost and gained on the way to the eye.
          vec3 trA;
          vec3 ins = atmosphere(ro, rd, tFirst, trA);
          acc = acc * trA + ins * (1.0 - T);
        }
        gl_FragColor = vec4(acc * uOpacity, alpha);
        ${LOGDEPTH_F}
      }`,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
}

/**
 * Aurorae: emission from a layer ~90–320 km up, in curtains along ovals around the magnetic
 * poles on the night side. Green (557.7 nm oxygen) low down, red high up; hydrogen-rich giants
 * glow pink-violet. Intensity follows stellar activity and flares.
 */
export function makeAuroraMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uPlanetCenter: { value: v3() },
      uR: { value: 6.371e6 },
      uInner: { value: 6.461e6 },
      uOuter: { value: 6.691e6 },
      uBodyRot: { value: new THREE.Matrix3() },
      uMagAxis: { value: v3(0, 0, 1) },
      uSunDir0: { value: v3(1, 0, 0) },
      uIntensity: { value: 1 },
      uOvalLat: { value: 1.17 },
      uTime: { value: 0 },
      uColLow: { value: v3(0.25, 1.0, 0.45) },
      uColHigh: { value: v3(1.0, 0.25, 0.3) },
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTH_PARS_V}
      varying vec3 vWorld;
      void main(){
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
        ${LOGDEPTH_V}
      }`,
    fragmentShader: /* glsl */ `
      ${LOGDEPTH_PARS_F}
      ${NOISE_GLSL}
      uniform vec3 uPlanetCenter, uMagAxis, uSunDir0, uColLow, uColHigh;
      uniform float uR, uInner, uOuter, uIntensity, uOvalLat, uTime;
      uniform mat3 uBodyRot;
      varying vec3 vWorld;
      vec2 rs(vec3 ro, vec3 rd, float r){
        float b = dot(ro, rd); float c = dot(ro, ro) - r * r; float h = b * b - c;
        if (h < 0.0) return vec2(1e30, -1e30);
        h = sqrt(h); return vec2(-b - h, -b + h);
      }
      void main(){
        vec3 rd = normalize(vWorld);
        vec3 ro = -uPlanetCenter;
        float rc = length(ro);
        vec2 to = rs(ro, rd, uOuter);
        if (to.y < 0.0 || to.x > to.y) discard;
        float t0 = max(to.x, 0.0), t1 = to.y;
        vec2 ti = rs(ro, rd, uInner);
        if (rc < uInner) { if (ti.y < 0.0) discard; t0 = max(t0, ti.y); }
        else if (ti.x > 0.0) t1 = min(t1, ti.x);
        vec2 tg = rs(ro, rd, uR);
        if (tg.x > 0.0) t1 = min(t1, tg.x);
        if (t1 <= t0) discard;
        const int STEPS = 24;
        float ds = (t1 - t0) / float(STEPS);
        float thick = uOuter - uInner;
        vec3 acc = vec3(0.0);
        for (int i = 0; i < STEPS; i++) {
          vec3 p = ro + rd * (t0 + (float(i) + 0.5) * ds);
          float r = length(p);
          float h = clamp((r - uInner) / thick, 0.0, 1.0);
          vec3 db = uBodyRot * (p / r);
          float mlat = asin(clamp(dot(db, uMagAxis), -1.0, 1.0));
          vec3 e1 = normalize(cross(uMagAxis, vec3(0.31, 0.42, 0.85)));
          vec3 e2 = cross(uMagAxis, e1);
          float mlon = atan(dot(db, e2), dot(db, e1));
          // Oval band, wiggling curtains with fine vertical rays.
          float wig = snoise(vec3(mlon * 3.0, uTime * 0.05, 1.7)) * 0.04;
          float band = exp(-pow((abs(mlat) - uOvalLat - wig) / 0.035, 2.0));
          float curtain = pow(snoise(vec3(mlon * 9.0, uTime * 0.15, 3.1)) * 0.5 + 0.5, 2.0);
          float rays = 0.6 + 0.4 * snoise(vec3(mlon * 140.0, uTime * 0.6, 0.0));
          float night = smoothstep(0.15, -0.2, dot(p / r, uSunDir0));
          float prof = exp(-h * 3.0) * (1.0 - smoothstep(0.9, 1.0, h));
          vec3 col = mix(uColLow, uColHigh, smoothstep(0.25, 0.7, h));
          acc += col * band * curtain * rays * night * prof * ds / thick;
        }
        if (max(acc.r, max(acc.g, acc.b)) < 1e-5) discard;
        gl_FragColor = vec4(acc * uIntensity, 1.0);
        ${LOGDEPTH_F}
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/** Banded gas-giant cloud tops (seen from outside). */
export function makeGiantMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uBands: { value: null },
      uThermal: { value: null },
      uTime: { value: 0 },
      uVort: { value: new Array(8).fill(0).map(() => new THREE.Vector4()) },
      uVortCol: { value: new Array(8).fill(0).map(() => new THREE.Vector4()) },
      uNumVort: { value: 0 },
      uTurb: { value: 1 },
      uGlow: { value: 0 },
      uRingIn: { value: 0 },
      uRingOut: { value: 0 },
      uRingTex: { value: null },
      uRingNormal: { value: v3(0, 1, 0) },
      uAmbient: { value: v3() },
      uExposure: { value: 1 },
      uLayer: { value: 0 },
      ...sunUniforms(),
      ...atmoUniforms(),
      ...occUniforms(),
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTH_PARS_V}
      varying vec3 vDir; varying vec3 vWorld; varying vec3 vNrm;
      void main(){
        vDir = normalize(position);
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz; vNrm = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
        ${LOGDEPTH_V}
      }`,
    fragmentShader: /* glsl */ `
      ${LOGDEPTH_PARS_F}
      ${EQUIRECT_GLSL}
      ${NOISE_GLSL}
      ${SCATTER_GLSL}
      ${COLORMAP_GLSL}
      uniform vec3 uPlanetCenter;
      ${SHADE_GLSL}
      ${OCC_GLSL}
      uniform sampler2D uBands, uThermal, uRingTex;
      uniform float uTime, uTurb, uGlow, uRingIn, uRingOut, uExposure;
      uniform int uLayer;
      uniform vec4 uVort[8]; // xyz dir (body), w size (rad)
      uniform vec4 uVortCol[8]; // rgb, a = sense
      uniform int uNumVort;
      uniform vec3 uRingNormal, uAmbient;
      varying vec3 vDir; varying vec3 vWorld; varying vec3 vNrm;
      void main(){
        vec3 d = normalize(vDir);
        float lat = asin(clamp(d.z, -1.0, 1.0));
        float lon = atan(d.y, d.x);
        // Turbulent band boundaries: warp latitude with flow-sheared noise.
        float ph = fract(uTime * 0.02);
        vec3 q = vec3(cos(lon) * 2.0, sin(lon) * 2.0, lat * 14.0);
        float w1 = fbm3(q * vec3(1.0, 1.0, 0.7) + vec3(0.0, 0.0, ph), 5);
        float w2 = fbm3(q * vec3(3.0, 3.0, 2.0) + vec3(5.0, 1.0, -ph), 4);
        float latW = lat + (w1 * 0.035 + w2 * 0.012) * uTurb;
        // Vortices: swirl the sampling direction and paint ovals.
        vec3 vortCol = vec3(0.0);
        float vortA = 0.0;
        for (int i = 0; i < 8; i++) {
          if (i >= uNumVort) break;
          vec3 c = uVort[i].xyz;
          float R = uVort[i].w;
          float ang = acos(clamp(dot(d, c), -1.0, 1.0));
          if (ang > R * 2.5) continue;
          vec3 e1 = normalize(cross(vec3(0.0, 0.0, 1.0), c) + 1e-5);
          vec3 e2 = cross(c, e1);
          vec2 pl = vec2(dot(d, e1), dot(d, e2)) / R;
          pl.x *= 0.62;
          float r = length(pl);
          float sw = (1.0 - smoothstep(0.0, 1.6, r)) * 2.2 * uVortCol[i].a;
          latW += sin(sw + atan(pl.y, pl.x)) * 0.01 * exp(-r * r);
          float a = (1.0 - smoothstep(0.75, 1.05, r)) * (0.75 + 0.25 * snoise(vec3(pl * 6.0, uTime * 0.1)));
          vortCol += uVortCol[i].rgb * a;
          vortA = max(vortA, a);
        }
        vec2 uv = vec2(0.5, 0.5 - latW / PI);
        vec4 band = texture2D(uBands, uv);
        vec3 albedo = band.rgb * (0.9 + 0.2 * w2);
        albedo = mix(albedo, vortCol / max(vortA, 1e-3), vortA);
        if (uLayer > 0) {
          float T = sampleEq(uThermal, d).r;
          albedo = turbo((T - 50.0) / 1500.0) * 0.8;
        }
        vec3 N = normalize(vNrm);
        vec3 V = normalize(vWorld);
        vec3 col = vec3(0.0);
        for (int s = 0; s < 2; s++) {
          if (s >= uNumSuns) break;
          vec3 L = uSunDir[s];
          float ndl = max(dot(N, L), 0.0);
          // Ring shadow.
          float shadow = 1.0;
          if (uRingOut > 0.0) {
            vec3 pc = vWorld - uPlanetCenter;
            float denom = dot(L, uRingNormal);
            if (abs(denom) > 1e-4) {
              float t = -dot(pc, uRingNormal) / denom;
              if (t > 0.0) {
                float rr = length(pc + L * t);
                if (rr > uRingIn && rr < uRingOut) shadow = 1.0 - 0.85 * texture2D(uRingTex, vec2((rr - uRingIn) / (uRingOut - uRingIn), 0.5)).a;
              }
            }
          }
          // Limb darkening from the hazy upper atmosphere.
          float mu = max(dot(N, -V), 0.0);
          vec3 ecl = s == 0 ? eclipse(vWorld, L) : vec3(1.0);
          col += albedo * uSunRadiance[s] * ecl * ndl * shadow * (0.55 + 0.45 * pow(mu, 0.35));
        }
        col += albedo * uAmbient;
        // Thermal glow of hot giants and brown dwarfs.
        if (uGlow > 0.0) {
          float T = sampleEq(uThermal, d).r;
          float mu = max(dot(N, -V), 0.0);
          col += glowColor(T) * 5.67e-8 * pow(T, 4.0) / 1361.0 * (0.6 + 0.4 * mu) * uExposure * uGlow;
        }
        gl_FragColor = vec4(col, 1.0);
        ${LOGDEPTH_F}
      }`,
  });
}

/** Saturn-like rings: radial density texture, lit both sides, planet shadow. */
export function makeRingMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uRingTex: { value: null },
      uInner: { value: 1 },
      uOuter: { value: 2 },
      uPlanetR: { value: 1 },
      uAmbient: { value: v3() },
      ...sunUniforms(),
      uPlanetCenter: { value: v3() },
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTH_PARS_V}
      varying vec3 vWorld; varying vec2 vLocal;
      void main(){
        vLocal = position.xy;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
        ${LOGDEPTH_V}
      }`,
    fragmentShader: /* glsl */ `
      ${LOGDEPTH_PARS_F}
      uniform sampler2D uRingTex;
      uniform float uInner, uOuter, uPlanetR;
      uniform vec3 uPlanetCenter, uAmbient;
      uniform int uNumSuns;
      uniform vec3 uSunDir[2];
      uniform vec3 uSunRadiance[2];
      varying vec3 vWorld; varying vec2 vLocal;
      void main(){
        float r = length(vLocal);
        float x = (r - uInner) / (uOuter - uInner);
        if (x < 0.0 || x > 1.0) discard;
        vec4 t = texture2D(uRingTex, vec2(x, 0.5));
        if (t.a < 0.01) discard;
        vec3 col = vec3(0.0);
        vec3 V = normalize(vWorld);
        for (int s = 0; s < 2; s++) {
          if (s >= uNumSuns) break;
          vec3 L = uSunDir[s];
          // Planet shadow on the rings.
          vec3 pc = vWorld - uPlanetCenter;
          float b = dot(pc, L);
          float c = dot(pc, pc) - uPlanetR * uPlanetR;
          float shadow = (b < 0.0 && b * b - c > 0.0) ? 0.04 : 1.0;
          float fwd = pow(max(dot(V, L), 0.0), 6.0);
          col += t.rgb * uSunRadiance[s] * shadow * (0.55 + 1.2 * fwd * (1.0 - t.a));
        }
        col += t.rgb * uAmbient;
        gl_FragColor = vec4(col * t.a, t.a);
        ${LOGDEPTH_F}
      }`,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
}

/** Star photosphere: granulation, limb darkening, spots; radiance is physical × exposure. */
export function makeStarMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: v3(1, 1, 1) },
      uRadiance: { value: 1 },
      uTime: { value: 0 },
      uCellScale: { value: 30 },
      uSpots: { value: 0.3 },
    },
    vertexShader: /* glsl */ `
      ${LOGDEPTH_PARS_V}
      varying vec3 vDir; varying vec3 vWorld; varying vec3 vNrm;
      void main(){
        vDir = normalize(position);
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz; vNrm = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
        ${LOGDEPTH_V}
      }`,
    fragmentShader: /* glsl */ `
      ${LOGDEPTH_PARS_F}
      ${NOISE_GLSL}
      uniform vec3 uColor; uniform float uRadiance, uTime, uCellScale, uSpots;
      varying vec3 vDir; varying vec3 vWorld; varying vec3 vNrm;
      void main(){
        vec3 d = normalize(vDir);
        float mu = max(dot(normalize(vNrm), -normalize(vWorld)), 0.0);
        float limb = 1.0 - 0.6 * (1.0 - mu) - 0.15 * (1.0 - mu) * (1.0 - mu);
        float g = fbm3(d * uCellScale + vec3(0.0, 0.0, uTime * 0.05), 4) * 0.5 + 0.5;
        float gran = 0.82 + 0.3 * g;
        float sp = fbm3(d * 9.0 + uTime * 0.003, 4) * 0.5 + 0.5;
        float band = 1.0 - smoothstep(0.25, 0.6, abs(d.z)); // spots prefer low latitudes
        float spot = (smoothstep(0.66, 0.7, sp) * 0.55 + smoothstep(0.71, 0.74, sp) * 0.45) * uSpots * band;
        float fac = 0.88 + 0.12 * (fbm3(d * 6.0 - uTime * 0.01, 3) * 0.5 + 0.5);
        vec3 col = uColor * uRadiance * limb * gran * fac * (1.0 - 0.75 * spot);
        gl_FragColor = vec4(min(col, vec3(3.0e4)), 1.0); // stay inside half-float range
        ${LOGDEPTH_F}
      }`,
  });
}

/** Camera-facing glow/corona sprite for stars and distant bright points. */
export function makeGlowMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: v3(1, 1, 1) }, uIntensity: { value: 1 }, uCore: { value: 0.1 }, uRays: { value: 1 }, uMode: { value: 0 }, uSeed: { value: 0 } },
    vertexShader: /* glsl */ `
      ${LOGDEPTH_PARS_V}
      varying vec2 vUv;
      void main(){
        vUv = uv * 2.0 - 1.0;
        vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec2 scale = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
        mv.xy += position.xy * scale;
        gl_Position = projectionMatrix * mv;
        ${LOGDEPTH_V}
        // Same point, smaller numbers: a star kiloparsecs away has w ~ 10²⁰ m, and perspective-
        // correct interpolation would overflow 32-bit floats (the sprite turns into a flat square).
        // All four corners share w, so this changes nothing else.
        gl_Position /= max(abs(gl_Position.w), 1.0);
      }`,
    // Glare of a bright star (its point-spread function): the core, a veiling halo of light
    // scattered in the eye that falls off like a Moffat profile, and either the eye's own
    // fine radial streaks (ciliary corona) with a faint rainbow ring (lenticular halo) —
    // Realistic — or four soft diffraction spikes, Enhanced.
    fragmentShader: /* glsl */ `
      ${LOGDEPTH_PARS_F}
      uniform vec3 uColor; uniform float uIntensity, uCore, uRays, uMode, uSeed;
      varying vec2 vUv;
      void main(){
        float r = length(vUv);
        if (r > 1.0) discard;
        float a = atan(vUv.y, vUv.x);
        float core = exp(-r * r / (uCore * uCore));
        float rc = r / (uCore * 1.8);
        float halo = 0.55 * pow(1.0 + rc * rc, -1.4) + 0.06 * exp(-r * 4.0);
        vec3 c = uColor * (core + halo);
        float outside = smoothstep(uCore * 0.8, uCore * 2.5, r);
        if (uMode < 0.5) {
          float st = abs(sin(a * 37.0 + uSeed) * sin(a * 59.0 + 2.0 * uSeed) * sin(a * 83.0 + 0.7));
          float corona = pow(st, 2.5) * exp(-r * 4.5) * 0.3 * outside;
          c += uColor * corona * uRays;
          // Lenticular halo: red on the outside, blue inside.
          vec3 ring = vec3(exp(-pow((r - 0.47) / 0.03, 2.0)), exp(-pow((r - 0.45) / 0.03, 2.0)), exp(-pow((r - 0.43) / 0.03, 2.0)));
          c += ring * dot(uColor, vec3(0.33)) * 0.018 * uRays;
        } else {
          float sp = pow(abs(cos(a * 2.0 + 0.785)), 300.0) + 0.5 * pow(abs(cos(a * 2.0)), 900.0);
          vec3 fringe = mix(vec3(1.0, 0.85, 0.75), vec3(0.75, 0.85, 1.0), smoothstep(0.1, 0.7, r));
          c += uColor * fringe * sp * exp(-r * 3.2) * 0.35 * outside * uRays;
        }
        c *= 1.0 - smoothstep(0.85, 1.0, r);
        gl_FragColor = vec4(min(c * uIntensity, vec3(3.0e4)), 1.0);
        ${LOGDEPTH_F}
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}
