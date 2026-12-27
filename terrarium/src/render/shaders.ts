/** Shared GLSL: soft shadows, two-channel normal maps, light through thin tissue, and the photographed surroundings. */
import * as THREE from 'three';

/** Uniform objects shared by reference between every material. */
export const shared = {
  uEnv: { value: null as THREE.Texture | null },
  uEnvRot: { value: 0 },
  uEnvGain: { value: 1 },
  uTime: { value: 0 },
  uNoise: { value: null as THREE.Data3DTexture | null }, // random values on a grid, read back smoothly
  uSky: { value: null as THREE.Texture | null },         // the surroundings as the lens sees them, already blurred
  uFieldA: { value: null as THREE.Texture | null }, // wetness, sand, gravel, moss
  uFieldB: { value: null as THREE.Texture | null }, // mould, detritus, burrows, standing water
  uFieldBox: { value: new THREE.Vector4() },        // origin xz, size xz
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },   // world space, toward the light
  uSunCol: { value: new THREE.Color() },
};

/** On phones the noise is read from a small volume texture: one lookup instead of eight hashes. */
let cheap = false;
export const noise = () => (cheap ? NOISE_TEX : NOISE);
const NOISE_TEX = /* glsl */ `
uniform highp sampler3D uNoise;
float vnoise(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return texture(uNoise,(i+f+.5)*.015625).r; }
float fbm(vec3 p){ return vnoise(p)*.5+vnoise(p*2.03)*.27+vnoise(p*4.1)*.15+vnoise(p*8.3)*.08; }
`;
const NOISE = /* glsl */ `
float h13(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vnoise(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h13(i),h13(i+vec3(1,0,0)),f.x),mix(h13(i+vec3(0,1,0)),h13(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h13(i+vec3(0,0,1)),h13(i+vec3(1,0,1)),f.x),mix(h13(i+vec3(0,1,1)),h13(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ return vnoise(p)*.5+vnoise(p*2.03)*.27+vnoise(p*4.1)*.15+vnoise(p*8.3)*.08; }
`;
export const ENV_GLSL = /* glsl */ `
uniform sampler2D uEnv; uniform float uEnvRot; uniform float uEnvGain;
vec3 skyMap(vec3 d,float lod){ float a=atan(d.z,d.x)+uEnvRot; vec2 uv=vec2(a*.15915494+.5, asin(clamp(d.y,-1.,1.))*.31830989+.5); return textureLod(uEnv,uv,lod).rgb*uEnvGain; }
uniform sampler2D uSky; vec3 skySoft(vec3 d){ return textureLod(uSky,vec2((atan(d.z,d.x)+uEnvRot)*.15915494+.5,asin(clamp(d.y,-1.,1.))*.31830989+.5),0.).rgb*uEnvGain; }
vec3 envSoft(vec3 d,float lod){ vec3 s=skyMap(d,lod)*2.; vec3 t=normalize(cross(d,vec3(.01,1.,.02))),b=cross(t,d); float r=exp2(lod)*.0075;
  for(int i=0;i<6;i++){ float a=float(i)*1.0472; s+=skyMap(normalize(d+(t*cos(a)+b*sin(a))*r),lod); } return min(s/8.,vec3(14.)); }
`;
export const FIELD_GLSL = /* glsl */ `
uniform sampler2D uFieldA; uniform sampler2D uFieldB; uniform vec4 uFieldBox;
vec2 fieldUv(vec2 xz){ return (xz-uFieldBox.xy)/uFieldBox.zw; }
vec4 smoothField(sampler2D t,vec2 uv){ vec2 s=vec2(textureSize(t,0)); vec2 p=uv*s+.5,i=floor(p),f=p-i; f=f*f*(3.-2.*f); return texture2D(t,(i+f-.5)/s); }
`;

const PCSS = /* glsl */ `
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
  shadowCoord.xyz /= shadowCoord.w; shadowCoord.z += shadowBias;
  if( shadowCoord.x<0.||shadowCoord.x>1.||shadowCoord.y<0.||shadowCoord.y>1.||shadowCoord.z>1. ) return 1.;
  // contact-hardening shadows: find what blocks the light, widen the filter with its distance
  float rot=ign(gl_FragCoord.xy)*6.2831853, sum=0., n=0.; float search=shadowRadius*.0055;
  for(int i=0;i<PCSS_BLOCK;i++){ float r=sqrt((float(i)+.5)/float(PCSS_BLOCK)), a=float(i)*2.3999632+rot; float d=unpackRGBAToDepth(texture2D(shadowMap,shadowCoord.xy+vec2(cos(a),sin(a))*r*search)); if(d<shadowCoord.z){ sum+=d; n+=1.; } }
  if(n<.5) return 1.;
  float w=clamp((shadowCoord.z-sum/n)*shadowRadius*.13,1.2/shadowMapSize.x,search*1.4), s=0.;
  for(int i=0;i<PCSS_TAPS;i++){ float r=sqrt((float(i)+.5)/float(PCSS_TAPS)), a=float(i)*2.3999632+rot; s+=step(shadowCoord.z,unpackRGBAToDepth(texture2D(shadowMap,shadowCoord.xy+vec2(cos(a),sin(a))*r*w))); }
  return mix(1.,s/float(PCSS_TAPS),shadowIntensity);
}
`;
let patched = false;
export function patchThree(taps: number, light: boolean) {
  if (patched) return; patched = true; cheap = light;
  if (light) { const n = 64, d = new Uint16Array(n ** 3); let s = 0x2545f491; for (let i = 0; i < d.length; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; d[i] = THREE.DataUtils.toHalfFloat((s >>> 0) / 4294967296); } const t = new THREE.Data3DTexture(d, n, n, n); t.format = THREE.RedFormat; t.type = THREE.HalfFloatType; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 2; t.needsUpdate = true; shared.uNoise.value = t; }
  const c = THREE.ShaderChunk.shadowmap_pars_fragment, a = c.indexOf('float getShadow('), b = c.indexOf('vec2 cubeToUV');
  const end = b > 0 ? c.lastIndexOf('}', b) + 1 : c.lastIndexOf('}') + 1;
  THREE.ShaderChunk.shadowmap_pars_fragment = `#define PCSS_BLOCK ${Math.max(5, Math.round(taps * 0.5))}\n#define PCSS_TAPS ${taps}\n` + c.slice(0, a) + PCSS + c.slice(end);
  THREE.ShaderChunk.normal_fragment_maps = THREE.ShaderChunk.normal_fragment_maps.replace('vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;', 'vec3 mapN; mapN.xy = texture2D( normalMap, vNormalMapUv ).xy * 2.0 - 1.0; mapN.z = sqrt( max( .04, 1.0 - dot( mapN.xy, mapN.xy ) ) );');
}

export interface SurfaceHooks {
  /** Extra vertex declarations, then code that may change \`transformed\` and \`objectNormal\`. */
  vertPars?: string; vertNormal?: string; vert?: string;
  fragPars?: string; /** after the colour map */ color?: string; /** after roughness */ rough?: string; /** after the normal map; may change normal */ normal?: string; /** after emissive, before lights */ sss?: string; /** last, on gl_FragColor */ end?: string;
  uniforms?: Record<string, THREE.IUniform>; key: string;
}
/** Adds code to a standard material. When \`sss\` is given it must set \`vec3 sssColor; float sssWrap;\`. */
export function hook(m: THREE.MeshStandardMaterial, h: SurfaceHooks) {
  m.customProgramCacheKey = () => h.key;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uNoise: shared.uNoise }, h.uniforms ?? {});
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWorld; varying vec3 vWNormal;\n${h.vertPars ?? ''}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${h.vertNormal ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${h.vert ?? ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n{ vec4 wq=vec4(transformed,1.); vec3 wn=objectNormal;\n#ifdef USE_INSTANCING\nwq=instanceMatrix*wq; wn=mat3(instanceMatrix)*wn;\n#endif\nvWorld=(modelMatrix*wq).xyz; vWNormal=normalize(mat3(modelMatrix)*wn); }`);
    let f = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWorld; varying vec3 vWNormal;\n${noise()}\n${h.fragPars ?? ''}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${h.color ?? ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${h.rough ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${h.normal ?? ''}`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${h.end ?? ''}`);
    if (h.sss) f = f.replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
vec3 gSss=vec3(0.); float gWrap=0.;
void RE_Direct_SSS( const in IncidentLight L, const in vec3 P, const in vec3 N, const in vec3 V, const in vec3 cN, const in PhysicalMaterial mat, inout ReflectedLight r ){
  RE_Direct_Physical( L, P, N, V, cN, mat, r );
  float nl=dot(N,L.direction), back=saturate((-nl+gWrap)/(1.+gWrap)), wrap=max(0.,saturate((nl+gWrap)/(1.+gWrap))-saturate(nl)), glow=pow(saturate(dot(V,-normalize(L.direction+N*.35))),5.);
  r.directDiffuse += L.color*gSss*(back*.75+wrap*.5+glow*1.1)*RECIPROCAL_PI;
}
#undef RE_Direct
#define RE_Direct RE_Direct_SSS`).replace('#include <lights_fragment_begin>', `{ vec3 sssColor=vec3(0.); float sssWrap=0.; ${h.sss} gSss=sssColor; gWrap=sssWrap; }\n#include <lights_fragment_begin>`);
    s.fragmentShader = f;
  };
  return m;
}
/** A shadow-casting material that repeats the same vertex deformation. */
export function depthFor(h: Pick<SurfaceHooks, 'vertPars' | 'vert' | 'vertNormal' | 'uniforms' | 'key'> & { cut?: string; cutPars?: string }, side: THREE.Side = THREE.DoubleSide) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side });
  m.customProgramCacheKey = () => 'd' + h.key;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uNoise: shared.uNoise }, h.uniforms ?? {});
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${h.cut ? 'varying vec3 vWorld;' : ''}\n${h.vertPars ?? ''}`).replace('#include <begin_vertex>', `#include <begin_vertex>\nvec3 objectNormal=normal;\n${h.vertNormal ?? ''}\n${h.vert ?? ''}`);
    if (h.cut) s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${noise()}\n${h.cutPars ?? ''}`).replace('#include <map_fragment>', h.cut);
  };
  return m;
}
/** World-space texturing without UVs, for rocks and wood. */
export const TRIPLANAR = /* glsl */ `
vec3 triW(vec3 n){ vec3 w=pow(abs(n),vec3(5.)); return w/(w.x+w.y+w.z); }
vec4 tri(sampler2D t,vec3 p,vec3 w){ return texture2D(t,p.zy)*w.x+texture2D(t,p.xz)*w.y+texture2D(t,p.xy)*w.z; }
vec3 triN(sampler2D t,vec3 p,vec3 n,vec3 w,float k){ vec2 a=(texture2D(t,p.zy).xy*2.-1.)*k,b=(texture2D(t,p.xz).xy*2.-1.)*k,c=(texture2D(t,p.xy).xy*2.-1.)*k;
  return normalize(n+vec3(0.,a.y,a.x)*w.x+vec3(b.x,0.,b.y)*w.y+vec3(c.x,c.y,0.)*w.z); }
`;
