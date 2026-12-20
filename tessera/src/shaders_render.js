/* ───────────── GLSL: rendering passes ─────────────
   1. COLOR   : per-cell colour + overlay data (clouds, jet, fronts, contour flags) into RGBA8 textures
   2. PLANET  : stepped "voxel" terrain — every cell is a triangular prism; tops via gl_VertexID, cliffs via instanced edge list
   3. SHELL   : translucent extruded layers over the cells (cloud deck, jet stream, fronts)
   4. PARTS   : GPU wind-streak particles that follow the model winds (lower layer and jet level)
   5. SKY     : star field and the analytic atmosphere rim                                                          */

const GLSL_COLOR = GLSL_HEAD + GLSL_SIMLIB + `
uniform sampler2D tPos, tA, tB, tC, tS, tE, tR, tD1, tD2, tOm, tAe, tCiv, tV, tBase;
uniform isampler2D tNbr;
uniform int uMode, uFld; uniform float uCInt, uOV, uCivs; uniform vec2 uSeas;   // uSeas = (sin, cos) of the year phase
layout(location=0) out vec4 oCol; layout(location=1) out vec4 oOv;

vec3 turbo(float x){
  x = clamp(x, 0.0, 1.0);
  vec4 v4 = vec4(1.0, x, x*x, x*x*x); vec2 v2 = v4.zw*v4.z;
  return clamp(vec3(dot(v4, vec4(0.13572138, 4.61539260, -42.66032258, 132.13108234)) + dot(v2, vec2(-152.94239396, 59.28637943)),
                    dot(v4, vec4(0.09140261, 2.19418839, 4.84296658, -14.18503333)) + dot(v2, vec2(4.27729857, 2.82956604)),
                    dot(v4, vec4(0.10667330, 12.64194608, -60.58204836, 110.36276771)) + dot(v2, vec2(-89.90310912, 27.34824973))), 0.0, 1.0);
}
vec3 pal5(vec3 a, vec3 b, vec3 c, vec3 d, vec3 e, float t){
  t = clamp(t, 0.0, 1.0)*4.0;
  if(t < 1.0) return mix(a, b, t); if(t < 2.0) return mix(b, c, t-1.0); if(t < 3.0) return mix(c, d, t-2.0); return mix(d, e, t-3.0);
}
float field(ivec2 c, int m){
  vec4 A = texelFetch(tA, c, 0);
  if(m == 1){ return tAir(texelFetch(tS, c, 0).x, A.x) - 273.15; }
  if(m == 2){ ivec4 nb = texelFetch(tNbr, c, 0); float xs = 0.5*A.z + (texelFetch(tA, cuv(nb.x), 0).z + texelFetch(tA, cuv(nb.y), 0).z + texelFetch(tA, cuv(nb.z), 0).z)/6.0; return 1013.25*exp(xs); }
  if(m == 3){ return surfRH(A, texelFetch(tS, c, 0), texelFetch(tE, c, 0), texelFetch(tPos, c, 0).w > 0.0); }
  if(m == 4){ return length(texelFetch(tB, c, 0).xyz); }
  if(m == 5){ return texelFetch(tR, c, 0).x; }
  if(m == 6){ return length(texelFetch(tC, c, 0).xyz); }
  if(m == 8){ return texelFetch(tS, c, 0).x - 273.15; }
  if(m == 7){ float z = texelFetch(tPos, c, 0).z, sg = sign(z)*smoothstep(0.0, 0.26, abs(z));  /* cyclonic positive in both hemispheres, fading to zero across the equator: no hard seam */ return texelFetch(tD1, c, 0).y*sg*1.0e5; }
  return 0.0;
}
vec3 colorize(float f, int m){
  if(m == 8) return turbo(0.06 + 0.9*(f+2.0)/32.0);
  if(m == 1) return turbo(0.04 + 0.92*(f+40.0)/80.0);
  if(m == 2) return pal5(vec3(0.16,0.28,0.80), vec3(0.45,0.70,0.92), vec3(0.93,0.94,0.90), vec3(0.95,0.62,0.30), vec3(0.78,0.14,0.16), (f-982.0)/56.0);
  if(m == 3) return pal5(vec3(0.50,0.36,0.20), vec3(0.80,0.72,0.50), vec3(0.78,0.90,0.88), vec3(0.20,0.58,0.80), vec3(0.06,0.14,0.55), f/1.05);
  if(m == 4) return pal5(vec3(0.05,0.08,0.22), vec3(0.10,0.35,0.70), vec3(0.15,0.75,0.65), vec3(0.95,0.88,0.30), vec3(1.0,0.55,0.70), f/15.0);
  if(m == 5) return pal5(vec3(0.07,0.09,0.15), vec3(0.10,0.30,0.58), vec3(0.10,0.72,0.82), vec3(0.93,0.95,0.38), vec3(1.0,0.35,0.85), sqrt(clamp(f/16.0,0.0,1.0)));
  if(m == 6) return pal5(vec3(0.04,0.06,0.20), vec3(0.15,0.30,0.75), vec3(0.20,0.80,0.80), vec3(1.0,0.90,0.35), vec3(1.0,0.35,0.65), f/75.0);
  if(m == 7) return pal5(vec3(0.10,0.30,0.85), vec3(0.45,0.72,0.95), vec3(0.12,0.12,0.16), vec3(0.98,0.65,0.25), vec3(0.95,0.20,0.25), (f+4.5)/9.0);
  return vec3(0.5);
}
vec3 oceanCol(float elev, float Tg, float hcm){
  float d = clamp(-elev/5200.0, 0.0, 1.0);
  vec3 c = mix(vec3(0.12,0.56,0.68), vec3(0.015,0.09,0.29), pow(d, 0.5));
  c = mix(c, vec3(0.10,0.66,0.66), 0.30*clamp((Tg-294.0)/8.0, 0.0, 1.0)*(1.0-d));
  float ice = sst(0.0, 35.0, hcm);
  // new ice is grey and glassy, thick pack is white; melting ice turns blue with ponds
  vec3 ic = mix(vec3(0.48,0.57,0.65), vec3(0.76,0.81,0.87), sst(15.0, 160.0, hcm));
  ic = mix(ic, vec3(0.46,0.63,0.78), 0.55*sst(272.6, 273.1, Tg));
  return mix(c, ic, ice);
}
// biomes from the living vegetation: forest and grassland each have their own colours, grass browns in the dry
// season and winter
vec3 bioCol(float Tm, float Pm, vec4 V, float elev, float snowc, float z){
  float T = Tm - 273.15, tr = V.x, gr = V.y, leaf = V.w;
  vec3 hotDes = vec3(0.86,0.70,0.40), coldDes = vec3(0.60,0.57,0.50), tundra = vec3(0.52,0.57,0.47);
  vec3 bare = mix(mix(coldDes, tundra, sst(250.0, 650.0, Pm)), hotDes, sst(6.0, 22.0, T)*(1.0-0.45*sst(300.0,900.0,Pm)));
  vec3 forest = mix(vec3(0.10,0.31,0.21), vec3(0.19,0.52,0.17), sst(1.0, 11.0, T));                   // taiga → broadleaf
  forest = mix(forest, vec3(0.02,0.38,0.12), sst(19.0, 24.0, T)*sst(950.0, 1700.0, Pm));             // jungle
  float decid = sst(-3.0, 4.0, T)*(1.0 - sst(13.0, 19.0, T));                                       // temperate broadleaf drops its leaves
  forest = mix(forest, vec3(0.50,0.36,0.18), 0.65*decid*(1.0 - leaf));                               // autumn and bare winter woods
  vec3 grassG = mix(vec3(0.42,0.56,0.32), vec3(0.50,0.68,0.24), sst(-2.0, 10.0, T));                   // steppe / prairie
  grassG = mix(grassG, vec3(0.62,0.66,0.22), sst(17.0, 23.0, T));                                      // savanna
  vec3 grassC = mix(vec3(0.70,0.62,0.38), grassG, leaf);                                               // dry or wintering grass browns
  float cover = clamp(tr + 0.75*gr, 0.0, 1.0), fsh = tr/max(tr + 0.75*gr, 1e-3);
  vec3 c = mix(bare, mix(grassC, forest, fsh), pow(cover, 0.7));
  // seasons, per hemisphere (fading toward the equator): fresh spring green, deep summer green,
  // orange-red autumn woods and golden grass, dull grey-brown winter
  float hs = sign(z)*sst(0.18, 0.5, abs(z));
  float summ = uSeas.x*hs, rise = uSeas.y*hs;                          // summ: +1 midsummer, −1 midwinter; rise: + spring, − autumn
  float spring = sst(0.0, 0.6, rise)*(1.0 - sst(0.3, 0.9, summ)), autumn = sst(0.0, 0.6, -rise)*sst(-0.6, 0.2, summ);
  float summer = sst(0.4, 0.95, summ), winter = sst(0.3, 0.95, -summ);
  float veg = pow(cover, 0.7)*sst(-6.0, 4.0, T);
  c = mix(c, vec3(0.44, 0.74, 0.24), 0.32*spring*veg*(0.4 + 0.6*leaf));
  c = mix(c, c*vec3(0.82, 0.95, 0.80), 0.6*summer*veg*leaf);
  c = mix(c, vec3(0.86, 0.40, 0.10), 0.7*autumn*veg*fsh*(0.35 + 0.65*decid));
  c = mix(c, vec3(0.74, 0.62, 0.30), 0.35*autumn*veg*(1.0 - fsh));
  c = mix(c, vec3(0.46, 0.42, 0.35), 0.35*winter*veg*(1.0 - 0.6*fsh*(1.0 - decid)));    // evergreen forest stays green
  c = mix(c, vec3(0.50,0.46,0.42), sst(2300.0, 4300.0, elev)*(1.0-0.35*cover));
  return mix(c, vec3(0.80,0.84,0.89), snowc);
}
void main(){
  ivec2 fc = ivec2(gl_FragCoord.xy); int idx = fc.y*(uMask+1) + fc.x;
  if(idx >= uN){ oCol = vec4(0); oOv = vec4(0); return; }
  ivec4 nb = texelFetch(tNbr, fc, 0);
  ivec2 u0 = cuv(nb.x), u1 = cuv(nb.y), u2 = cuv(nb.z);
  vec4 P = texelFetch(tPos, fc, 0); float elev = P.w; bool land = elev > 0.0;
  vec4 A = texelFetch(tA, fc, 0), S = texelFetch(tS, fc, 0), E = texelFetch(tE, fc, 0), V = texelFetch(tV, fc, 0);
  float RH = clamp(A.w/qsat(A.x, 800.0*exp(A.z)), 0.0, 1.2);
  float cf = max(1.0-exp(-S.y/0.03), 0.65*sst(0.72, 1.0, RH));
  float snowc = land ? max(sst(2.0, 40.0, S.w), (abs(P.z) > 0.966 || (abs(P.z) > 0.9 && elev > 150.0)) ? 1.0 : 0.0) : 0.0;
  vec3 col;
  if(uMode == 0) col = land ? bioCol(E.x, E.y, V, elev, snowc, P.z) : oceanCol(elev, S.x, S.w);
  else if(uMode == 8){
    // ocean view: sea-surface temperature, ice on top; land muted so the currents stand out
    if(land) col = mix(bioCol(E.x, E.y, V, elev, snowc, P.z), vec3(0.32), 0.55)*0.62;
    else if(uOV > 0.5){            // vertical motion: purple sinks, green wells up
      float w = texelFetch(tOm, fc, 0).w;
      col = pal5(vec3(0.62,0.25,0.95), vec3(0.36,0.20,0.62), vec3(0.10,0.13,0.22), vec3(0.10,0.55,0.62), vec3(0.35,0.98,0.62), 0.5 + 0.5*sign(w)*sqrt(min(abs(w)/2.5, 1.0)));   // square-root scale: gentle gyre motion still shows
      col = mix(col, vec3(0.70,0.75,0.82), 0.6*sst(0.0, 35.0, S.w));
    }
    else col = mix(colorize(S.x - 273.15, 8), vec3(0.80,0.85,0.90), sst(0.0, 35.0, S.w));
  }
  else if(uMode == 10){
    // warming: the last ~3 weeks against this place's normal for the date (learned in the planet's early years)
    vec4 B = texelFetch(tBase, fc, 0);
    if(B.y < 0.5) col = vec3(0.30, 0.32, 0.36) + (land ? 0.08 : 0.0);
    else { float an = V.z - B.x; col = pal5(vec3(0.11,0.25,0.66), vec3(0.36,0.61,0.88), vec3(0.93,0.93,0.93), vec3(0.94,0.54,0.29), vec3(0.70,0.11,0.11), 0.5 + 0.5*sign(an)*pow(min(abs(an)/5.0, 1.0), 0.8)); if(!land) col *= 0.92; }
  }
  else { col = colorize(field(fc, uMode), uMode); if(!land) col *= 0.93; }
  vec4 cv = texelFetch(tCiv, fc, 0);
  if(uMode == 9){                 // carbon: algae on the sea (stepped by temperature), forest on land
    if(land){ col = mix(vec3(0.42,0.36,0.27), vec3(0.06,0.42,0.12), E.z); col = mix(col, vec3(0.86,0.88,0.92), snowc*0.8); }
    else { float a = algaeF(S.x - 273.15, S.w); col = mix(vec3(0.04,0.06,0.15), vec3(0.15,0.95,0.55), a*a); }
  }
  if(land && cv.a > 0.0 && uCivs > 0.5 && (uMode == 0 || uMode == 9)){        // civilisations: farmland, then the civ's own colour
    col = mix(col, vec3(0.80,0.67,0.36), 0.75*cv.a);
    col = mix(col, cv.rgb, 0.42 + 0.3*step(0.95, cv.a));
  }
  if(uMode == 0){                // volcanic veil: a dusty ochre haze over the living planet
    float ae = texelFetch(tAe, fc, 0).x;
    col = mix(col, vec3(0.62,0.54,0.45), 0.8*(1.0 - exp(-4.0*ae)));
  }
  // contour flags: draw the line on the higher side of every bin change
  float flags = 0.0;
  if(uCInt > 0.0){
    float f0 = floor(field(fc, uFld)/uCInt);
    float f1 = floor(field(u0, uFld)/uCInt), f2 = floor(field(u1, uFld)/uCInt), f3 = floor(field(u2, uFld)/uCInt);
    float fl = 0.0;
    if(f1 < f0) fl += 1.0; if(f2 < f0) fl += 2.0; if(f3 < f0) fl += 4.0;
    if(fl > 0.0 && mod(f0, 5.0) == 0.0) fl += 8.0;
    flags = fl;
  }
  // fronts: coherent thermal-front cores only (isolated specks rejected), dilated by one cell
  vec2 fs = vec2(0.0);      // (strength, advection)
  {
    ivec2 cs[4] = ivec2[4](fc, u0, u1, u2);
    for(int i = 0; i < 4; i++){
      vec4 d = texelFetch(tD2, cs[i], 0);
      if(d.w > 0.5){
        float v = d.x*(i == 0 ? 1.0 : 0.55); if(v > fs.x) fs = vec2(v, d.y);
      }
    }
  }
  float best = fs.x, adv = fs.y;
  float lat = abs(P.z);
  float front = clamp((best-1.15)/1.0, 0.0, 1.0)*sst(0.38, 0.50, lat)*(1.0-sst(1200.0, 2600.0, elev));
  float jet = sst(30.0, 56.0, length(texelFetch(tC, fc, 0).xyz));
  oCol = vec4(col, adv*0.5+0.5);
  float cfa = max(cf, 0.9*sst(0.6, 6.0, texelFetch(tR, fc, 0).x));
  oOv = vec4(sst(0.06, 0.75, cfa), jet, front, flags/255.0);
}`;

/* ── planet: top faces ── */
const GLSL_PLANET_VS = GLSL_HEAD + `
// horizon culling: skip geometry hidden behind the planet (a point at radius r is visible up to
// acos(1/d) + acos(1/r) from the sub-camera point), plus a cell's width of margin
bool behind(vec3 p, vec3 e, float r){ float d = length(e); return acos(clamp(dot(p, e)/d, -1.0, 1.0)) > acos(min(1.0/d, 1.0)) + acos(1.0/r) + 0.035; }
uniform mat4 uVP; uniform sampler2D tPos, tVP, tCol, tOv; uniform isampler2D tCV; uniform vec3 uCam;
uniform int uMask, uShift, uVMask, uVShift; uniform float uStepR;
out vec3 vB; out vec3 vW; flat out vec4 vCol; flat out float vFlags; flat out float vLand; flat out float vLvl; flat out float vCld;
void main(){
  int cell = gl_VertexID/3, k = gl_VertexID - cell*3;
  ivec2 c = ivec2(cell & uMask, cell >> uShift);
  if(behind(texelFetch(tPos, c, 0).xyz, uCam, 1.02)){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  ivec4 cv = texelFetch(tCV, c, 0);
  int vid = k == 0 ? cv.x : (k == 1 ? cv.y : cv.z);
  vec3 u = texelFetch(tVP, ivec2(vid & uVMask, vid >> uVShift), 0).xyz;
  float e = texelFetch(tPos, c, 0).w;
  float lvl = e <= 0.0 ? 0.0 : 1.0 + floor(e/450.0);
  vec3 w = u*(1.0 + lvl*uStepR);
  gl_Position = uVP*vec4(w, 1.0);
  vW = w; vB = vec3(float(k==0), float(k==1), float(k==2));
  vec4 cc = texelFetch(tCol, c, 0), oo = texelFetch(tOv, c, 0);
  vCol = cc; vFlags = floor(oo.a*255.0+0.5); vLand = e > 0.0 ? 1.0 : 0.0; vLvl = lvl; vCld = oo.r;
}`;
const GLSL_PLANET_FS = GLSL_HEAD + `
uniform vec3 uL, uCam; uniform float uEdge, uLines;
in vec3 vB; in vec3 vW; flat in vec4 vCol; flat in float vFlags; flat in float vLand; flat in float vLvl; flat in float vCld;
uniform float uShadow;
out vec4 o;
void main(){
  vec3 n = normalize(vW);
  float ndl = dot(n, uL);
  float diff = 0.30 + 0.74*smoothstep(-0.25, 0.9, ndl);
  vec3 col = vCol.rgb*(0.93 + 0.0085*vLvl);
  col *= diff*(1.0 - uShadow*0.32*vCld);          // cloud shadow: the ground under thick cloud dims, so cloud edges read even over snow
  if(vLand < 0.5){
    vec3 V = normalize(uCam - vW); vec3 H = normalize(uL + V);
    float sp = pow(max(dot(n, H), 0.0), 90.0)*0.55*step(0.0, ndl);
    col += vec3(0.9, 0.95, 1.0)*sp*(1.0-0.8*smoothstep(0.55, 0.9, dot(vCol.rgb, vec3(0.33))));
  }
  // cell edge shading (voxel tile look), fades out as cells shrink below a few pixels
  float mb = min(vB.x, min(vB.y, vB.z));
  float fw = max(fwidth(mb), 1e-6);
  float wpx = 0.3/fw;
  float edge = (1.0 - smoothstep(0.35, 1.3, mb/fw))*smoothstep(5.0, 14.0, wpx)*uEdge;
  col *= 1.0 - 0.22*edge;
  // contour lines (isobars / isotherms ...)
  float line = 0.0;
  if(uLines > 0.5 && vFlags > 0.5){
    float fl = vFlags, heavy = fl >= 8.0 ? 1.0 : 0.0; if(heavy > 0.5) fl -= 8.0;
    float wd = 1.15 + 0.9*heavy;
    if(mod(fl, 2.0) >= 1.0) { float b = vB.x; line = max(line, 1.0 - smoothstep(wd*0.5, wd+0.6, b/max(fwidth(b),1e-6))); }
    if(mod(floor(fl/2.0), 2.0) >= 1.0) { float b = vB.y; line = max(line, 1.0 - smoothstep(wd*0.5, wd+0.6, b/max(fwidth(b),1e-6))); }
    if(fl >= 4.0) { float b = vB.z; line = max(line, 1.0 - smoothstep(wd*0.5, wd+0.6, b/max(fwidth(b),1e-6))); }
    col = mix(col, vec3(0.03, 0.04, 0.08), line*(0.55 + 0.25*heavy));
  }
  o = vec4(col, 1.0);
}`;

/* ── rivers: one ribbon per stretch (cell centre → shared edge → downstream centre), width from the water it carries ── */
const GLSL_RIVER_VS = GLSL_HEAD + `
bool behind(vec3 p, vec3 e, float r){ float d = length(e); return acos(clamp(dot(p, e)/d, -1.0, 1.0)) > acos(min(1.0/d, 1.0)) + acos(1.0/r) + 0.035; }
uniform mat4 uVP; uniform vec3 uCam; uniform float uStepR, uCell, uPxScale, uPx, uThr;
in vec3 aC; in vec3 aN; in vec2 aSE; in float aL; in float aQ;
out float vQ; out float vS;
void main(){
  if(aQ < uThr || behind(aC, uCam, 1.02)){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float R = 1.0 + aL*uStepR + 0.0004;
  vec3 c = aC*R;
  float px = length(uCam - c)*uPxScale;                       // one screen pixel in world units here
  float w = max(uCell*min(0.16, 0.012 + 0.016*sqrt(aQ)), uPx*px);
  vec3 t = normalize(cross(aC, aN));                           // along the stretch
  gl_Position = uVP*vec4(normalize(c + aN*aSE.x*w + t*aSE.y*w*0.9)*R, 1.0);
  vQ = aQ; vS = aSE.x;
}`;
const GLSL_RIVER_FS = GLSL_HEAD + `
uniform float uThr; in float vQ; in float vS; out vec4 o;
void main(){
  float a = smoothstep(uThr, uThr*2.5, vQ)*(1.0 - smoothstep(0.75, 1.0, abs(vS)));
  vec3 col = mix(vec3(0.30, 0.55, 0.80), vec3(0.10, 0.33, 0.66), smoothstep(2.0, 40.0, vQ));
  o = vec4(col*a, a);
}`;

/* ── cliffs (instanced, one quad per (cell, edge) where the neighbour is lower) ── */
const GLSL_WALL_VS = GLSL_HEAD + `
uniform mat4 uVP; uniform sampler2D tPos, tVP, tCol; uniform isampler2D tCV, tNbr;
uniform int uMask, uShift, uVMask, uVShift; uniform float uStepR; uniform vec3 uL, uCam;
// horizon culling: skip geometry hidden behind the planet (a point at radius r is visible up to
// acos(1/d) + acos(1/r) from the sub-camera point), plus a cell's width of margin
bool behind(vec3 p, vec3 e, float r){ float d = length(e); return acos(clamp(dot(p, e)/d, -1.0, 1.0)) > acos(min(1.0/d, 1.0)) + acos(1.0/r) + 0.035; }

in ivec2 aW;
out vec3 vW; flat out vec3 vCol;
float lv(float e){ return e <= 0.0 ? 0.0 : 1.0 + floor(e/450.0); }
void main(){
  int cell = aW.x, k = aW.y;
  ivec2 c = ivec2(cell & uMask, cell >> uShift);
  if(behind(texelFetch(tPos, c, 0).xyz, uCam, 1.02)){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  ivec4 cv = texelFetch(tCV, c, 0), nb = texelFetch(tNbr, c, 0);
  int ni = k == 0 ? nb.x : (k == 1 ? nb.y : nb.z);
  ivec2 nc = ivec2(ni & uMask, ni >> uShift);
  int va = k == 0 ? cv.y : (k == 1 ? cv.z : cv.x), vb = k == 0 ? cv.z : (k == 1 ? cv.x : cv.y);
  vec3 a = texelFetch(tVP, ivec2(va & uVMask, va >> uVShift), 0).xyz, b = texelFetch(tVP, ivec2(vb & uVMask, vb >> uVShift), 0).xyz;
  vec4 pc = texelFetch(tPos, c, 0);
  float top = lv(pc.w), bot = lv(texelFetch(tPos, nc, 0).w);
  int id = gl_VertexID;
  bool isB = (id == 1 || id == 2 || id == 4), isTop = (id == 0 || id == 1 || id == 3);
  vec3 base = isB ? b : a; float r = 1.0 + (isTop ? top : bot)*uStepR;
  vec3 w = base*r; gl_Position = uVP*vec4(w, 1.0); vW = w;
  vec3 mid = normalize(a+b); vec3 nw = normalize(mid - pc.xyz*dot(mid, pc.xyz));
  float dl = 0.30 + 0.62*max(dot(nw, uL)*0.7 + dot(pc.xyz, uL)*0.3, 0.0) + 0.1;
  vec3 cc = texelFetch(tCol, c, 0).rgb;
  vCol = mix(cc, vec3(0.44,0.40,0.36), 0.38)*dl*0.8;
}`;
const GLSL_WALL_FS = GLSL_HEAD + `
in vec3 vW; flat in vec3 vCol; out vec4 o;
void main(){ o = vec4(vCol, 1.0); }`;

/* ── translucent shells: kind 0 clouds, 1 jet stream, 2 fronts ── */
const GLSL_SHELL_VS = GLSL_HEAD + `
uniform mat4 uVP; uniform sampler2D tPos, tVP, tCol, tOv, tC, tR, tAe; uniform isampler2D tCV;
uniform int uMask, uShift, uVMask, uVShift, uKind; uniform vec3 uL, uCam; uniform float uAlpha;
// horizon culling: skip geometry hidden behind the planet (a point at radius r is visible up to
// acos(1/d) + acos(1/r) from the sub-camera point), plus a cell's width of margin
bool behind(vec3 p, vec3 e, float r){ float d = length(e); return acos(clamp(dot(p, e)/d, -1.0, 1.0)) > acos(min(1.0/d, 1.0)) + acos(1.0/r) + 0.035; }

out vec3 vW; out float vAlpha; flat out vec3 vCol;
void main(){
  int cell = gl_VertexID/3, k = gl_VertexID - cell*3;
  ivec2 c = ivec2(cell & uMask, cell >> uShift);
  if(behind(texelFetch(tPos, c, 0).xyz, uCam, 1.05)){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 oo = texelFetch(tOv, c, 0), cc = texelFetch(tCol, c, 0);
  vec3 pc = texelFetch(tPos, c, 0).xyz;
  float a = 0.0, r = 1.0; vec3 col = vec3(1.0);
  if(uKind == 0){
    a = oo.r; float q = floor(clamp(oo.r, 0.0, 0.999)*4.0);
    r = 1.0185 + 0.0030*q;
    float pr = texelFetch(tR, c, 0).x;
    col = mix(vec3(0.97,0.98,1.0), vec3(0.50,0.54,0.64), 0.75*smoothstep(1.5, 10.0, pr));
    float hz = 0.72*(1.0 - exp(-4.0*texelFetch(tAe, c, 0).x));          // volcanic veil sits on top of the weather
    col = mix(col, vec3(0.70,0.60,0.48), hz*(1.0 - 0.4*a)); a = max(a, hz);
    float dl = 0.42 + 0.66*smoothstep(-0.3, 0.9, dot(pc, uL)); col *= dl; a *= 0.88;
  } else if(uKind == 1){
    float sp = length(texelFetch(tC, c, 0).xyz);
    a = oo.g*0.3; r = 1.046 + 0.0018*floor(sp/10.0);
    col = mix(vec3(0.10,0.85,0.95), vec3(1.0,0.93,0.45), smoothstep(30.0, 56.0, sp));
    col = mix(col, vec3(1.0,0.45,0.78), smoothstep(62.0, 90.0, sp));
  } else {
    a = oo.b*0.92; r = 1.0305;
    float t = cc.a*2.0 - 1.0;
    col = t > 0.28 ? vec3(0.22,0.58,1.0) : (t < -0.28 ? vec3(1.0,0.30,0.26) : vec3(0.82,0.46,1.0));
  }
  a *= uAlpha;
  vAlpha = a; vCol = col;
  if(a < 0.035){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  ivec4 cv = texelFetch(tCV, c, 0);
  int vid = k == 0 ? cv.x : (k == 1 ? cv.y : cv.z);
  vec3 w = texelFetch(tVP, ivec2(vid & uVMask, vid >> uVShift), 0).xyz*r;
  vW = w; gl_Position = uVP*vec4(w, 1.0);
}`;
const GLSL_SHELL_FS = GLSL_HEAD + `
in vec3 vW; in float vAlpha; flat in vec3 vCol; out vec4 o;
void main(){ o = vec4(vCol*vAlpha, vAlpha); }`;

/* ── wind particles ── */
const GLSL_PART_UPD = GLSL_HEAD + GLSL_SIMLIB + `
uniform sampler2D tP, tIdx, tPos, tW, tOv; uniform vec2 uIdxSize; uniform float uVis, uFrame, uMinSp, uLife, uJet, uVScale;
layout(location=0) out vec4 oP; layout(location=1) out vec4 oV;
vec3 rndSph(vec2 s){ float z = hash13(vec3(s, uFrame*0.37))*2.0-1.0; float a = hash13(vec3(s.yx+7.3, uFrame*0.61))*6.2831853; float r = sqrt(max(1.0-z*z,0.0)); return vec3(r*cos(a), r*sin(a), z); }
void main(){
  ivec2 fc = ivec2(gl_FragCoord.xy); vec4 P = texelFetch(tP, fc, 0); vec2 sd = vec2(fc);
  vec3 p = P.xyz; float age = P.w;
  vec3 v = vec3(0.0);
  bool dead = age >= 1.0 || dot(p,p) < 0.5;
  if(!dead){
    float lat = asin(clamp(p.z, -1.0, 1.0)), lon = atan(p.y, p.x);
    ivec2 ic = ivec2(clamp(int((lon/6.2831853 + 0.5)*uIdxSize.x), 0, int(uIdxSize.x)-1), clamp(int((lat/3.14159265 + 0.5)*uIdxSize.y), 0, int(uIdxSize.y)-1));
    int cell = int(texelFetch(tIdx, ic, 0).x + 0.5);
    ivec2 c = ivec2(cell & uMask, cell >> uShift);
    v = texelFetch(tW, c, 0).xyz*uVScale;
    p = normalize(p + v*(uVis/RE));
    age += (1.0/uLife)*(0.7 + 0.6*hash13(vec3(sd, 3.1)));
    if(uJet > 0.5 && length(v) < uMinSp*0.7) age = 1.0;
  } else {
    vec3 q = rndSph(sd);
    float lat = asin(q.z), lon = atan(q.y, q.x);
    ivec2 ic = ivec2(clamp(int((lon/6.2831853 + 0.5)*uIdxSize.x), 0, int(uIdxSize.x)-1), clamp(int((lat/3.14159265 + 0.5)*uIdxSize.y), 0, int(uIdxSize.y)-1));
    int cell = int(texelFetch(tIdx, ic, 0).x + 0.5);
    ivec2 c = ivec2(cell & uMask, cell >> uShift);
    vec3 vv = texelFetch(tW, c, 0).xyz*uVScale;
    if(length(vv) >= uMinSp){ p = q; age = hash13(vec3(sd, uFrame))*0.25; v = vv; } else { p = q; age = 1.0; v = vec3(0.0); }
  }
  oP = vec4(p, age); oV = vec4(v, length(v));
}`;
const GLSL_PART_VS = GLSL_HEAD + `
uniform mat4 uVP; uniform sampler2D tP, tV; uniform vec3 uCam; uniform float uR, uTrail, uPx, uPxScale, uPartW, uJet;
// horizon culling: skip geometry hidden behind the planet (a point at radius r is visible up to
// acos(1/d) + acos(1/r) from the sub-camera point), plus a cell's width of margin
bool behind(vec3 p, vec3 e, float r){ float d = length(e); return acos(clamp(dot(p, e)/d, -1.0, 1.0)) > acos(min(1.0/d, 1.0)) + acos(1.0/r) + 0.035; }

out float vA; out float vT;
void main(){
  int inst = gl_InstanceID; ivec2 sz = textureSize(tP, 0); ivec2 fc = ivec2(inst % sz.x, inst / sz.x);
  vec4 P = texelFetch(tP, fc, 0);
  // skip streaks behind the planet, and dead / respawning ones
  if(P.w >= 1.0 || behind(P.xyz, uCam, uR + 0.002)){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = 0.0; vT = 0.0; return; }
  vec4 V = texelFetch(tV, fc, 0);
  float sp = V.w; vec3 p = P.xyz;
  int id = gl_VertexID; float side = (id & 1) == 0 ? -1.0 : 1.0; float head = id >= 2 ? 1.0 : 0.0;
  vec3 dir = sp > 1e-3 ? V.xyz/sp : vec3(0.0, 0.0, 1.0);
  float dcam = length(uCam);
  float len = min(0.022 + sp*uTrail*2.4e-7, 0.11)*clamp((dcam-1.0)/2.2, 0.25, 1.0);
  vec3 pp = normalize(p - dir*len*(1.0-head));
  vec3 w = pp*uR;
  vec3 sdv = normalize(cross(p, dir));
  float dist = length(uCam - w);
  w += sdv*side*uPx*dist*uPxScale*(0.35 + 0.65*head);
  gl_Position = uVP*vec4(w, 1.0);
  float fade = sin(3.14159265*clamp(P.w, 0.0, 1.0));
  vA = fade*clamp((dcam-1.0)/1.6, 0.4, 1.0)*(uJet > 1.5 ? 0.35 + 0.65*smoothstep(0.3, 3.0, sp) : smoothstep(0.4, 4.0, sp))*(P.w < 1.0 ? 1.0 : 0.0)*(0.1 + 0.9*head); vT = sp;
}`;
const GLSL_PART_FS = GLSL_HEAD + `
uniform float uJet; in float vA; in float vT; out vec4 o;
void main(){
  vec3 c = uJet > 1.5 ? mix(vec3(0.55,0.85,1.0), vec3(1.0,1.0,1.0), smoothstep(2.0, 12.0, vT)) : uJet > 0.5 ? mix(vec3(0.35,0.95,1.0), vec3(1.0,0.82,0.45), smoothstep(30.0, 70.0, vT)) : mix(vec3(0.50,0.78,0.95), vec3(0.82,0.96,1.0), smoothstep(5.0, 20.0, vT));
  o = vec4(c, vA*(uJet > 1.5 ? 0.42 : uJet > 0.5 ? 0.55 : 0.5));
}`;

/* ── sky: stars, nebula glow, atmosphere rim ── */
const GLSL_SKY_VS = GLSL_HEAD + `
uniform mat4 uInvVP; uniform vec3 uCam; out vec3 vDir;
void main(){
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vec2 ndc = p*2.0-1.0; gl_Position = vec4(ndc, 0.9999, 1.0);
  vec4 w = uInvVP*vec4(ndc, 1.0, 1.0); vDir = w.xyz/w.w - uCam;
}`;
const GLSL_SKY_FS = GLSL_HEAD + `
uniform vec3 uCam, uL; uniform int uPass; in vec3 vDir; out vec4 o;
float h13(vec3 p){ p = fract(p*0.1031); p += dot(p, p.zyx+31.32); return fract((p.x+p.y)*p.z); }
vec3 stars(vec3 d){
  vec3 c = vec3(0.0);
  for(int i=0;i<3;i++){
    float sc = 55.0 + 46.0*float(i);
    vec3 g = d*sc; vec3 id = floor(g); vec3 f = fract(g) - 0.5;
    float h = h13(id + float(i)*17.0);
    if(h > 0.965){
      vec3 off = vec3(h13(id+1.7), h13(id+4.1), h13(id+9.3)) - 0.5;
      float dd = length(f - off*0.7);
      float b = smoothstep(0.16, 0.0, dd)*(0.4 + 0.6*h13(id+2.2));
      vec3 tint = mix(vec3(0.7,0.8,1.0), vec3(1.0,0.85,0.7), h13(id+5.5));
      c += tint*b;
    }
  }
  return c;
}
void main(){
  vec3 d = normalize(vDir), ro = uCam;
  float b = dot(ro, d), cc = dot(ro, ro) - 1.0, disc = b*b - cc;
  if(uPass == 0){
    vec3 col = stars(d)*0.9;
    float neb = 0.5 + 0.5*sin(d.x*3.1 + d.y*2.3)*sin(d.z*2.7 - d.x*1.3);
    col += vec3(0.018,0.022,0.045)*neb + vec3(0.004,0.006,0.012);
    o = vec4(col, 1.0); return;
  }
  // atmosphere (additive)
  float Ra = 1.075;
  vec3 col = vec3(0.0); float a = 0.0;
  bool hit = disc > 0.0 && (-b - sqrt(disc)) > 0.0;
  if(hit){
    vec3 h = ro + d*(-b - sqrt(disc)); vec3 n = normalize(h);
    float gz = 1.0 - clamp(dot(n, -d), 0.0, 1.0);
    float lit = 0.35 + 0.65*smoothstep(-0.3, 0.7, dot(n, uL));
    a = pow(gz, 3.2)*1.05*lit;
    col = mix(vec3(0.25,0.55,1.0), vec3(0.75,0.88,1.0), pow(gz, 6.0));
  } else {
    float tca = -b; float dist = length(ro + d*max(tca, 0.0));
    if(tca > 0.0 && dist < Ra){
      vec3 n = normalize(ro + d*tca);
      float h = (dist - 1.0)/(Ra - 1.0);
      float lit = 0.3 + 0.7*smoothstep(-0.4, 0.6, dot(n, uL));
      a = exp(-max(h, 0.0)*7.0)*smoothstep(1.0, 0.0, h)*0.95*lit*step(0.999, dist + 0.0001);
      col = mix(vec3(0.22,0.50,1.0), vec3(0.65,0.85,1.0), exp(-max(h,0.0)*14.0));
    }
  }
  o = vec4(col*a, a);
}`;

/* ── coarse lat/lon sampling of the state for the event detector (read back to JS) ── */
const GLSL_SAMPLE = GLSL_HEAD + GLSL_SIMLIB + `
uniform sampler2D tIdx, tA, tB, tC, tS, tR, tPos; uniform vec2 uIdxSize, uGrid;
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
void main(){
  vec2 f = gl_FragCoord.xy/uGrid;
  ivec2 ic = clamp(ivec2(f*uIdxSize), ivec2(0), ivec2(uIdxSize)-1);
  int cell = int(texelFetch(tIdx, ic, 0).x + 0.5); ivec2 c = cuv(cell);
  vec4 A = texelFetch(tA, c, 0), S = texelFetch(tS, c, 0);
  o0 = vec4(1013.25*exp(A.z), tAir(S.x, A.x) - 273.15, length(texelFetch(tB, c, 0).xyz), texelFetch(tR, c, 0).x);
  o1 = vec4(length(texelFetch(tC, c, 0).xyz), texelFetch(tPos, c, 0).w, S.w, float(cell));
}`;

/* ── weather stations: gather up to 16 cells into one tiny texture so all stations are read back at once ── */
const GLSL_STATION = GLSL_HEAD + GLSL_SIMLIB + `
uniform sampler2D tA, tB, tS, tR, tO, tE, tPos; uniform vec4 uC[4];
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
void main(){
  int k = int(gl_FragCoord.x); int cell = int(uC[k/4][k - (k/4)*4] + 0.5); ivec2 c = cuv(cell);
  vec4 A = texelFetch(tA, c, 0), S = texelFetch(tS, c, 0);
  o0 = vec4(tAir(S.x, A.x) - 273.15, 1013.25*exp(A.z), length(texelFetch(tB, c, 0).xyz), texelFetch(tR, c, 0).x);
  o1 = vec4(100.0*surfRH(A, S, texelFetch(tE, c, 0), texelFetch(tPos, c, 0).w > 0.0), S.x - 273.15, length(texelFetch(tO, c, 0).xyz), S.w);
}`;
