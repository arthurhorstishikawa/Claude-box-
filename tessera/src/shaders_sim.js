/* ───────────── GLSL: simulation passes ─────────────
   State per cell (RGBA32F textures):
     A = (T1, T3, x, q)        lower/upper layer temperature [K], x = ln(SLP/1013.25), lower humidity [g/kg]
     B = (V1.xyz, -)           lower-layer wind (3D tangent vector, m/s)
     C = (V3.xyz, -)           upper-layer wind
     S = (Tg, cloud, soil, snow|ice)  ground/ice-top temperature, cloud water [g/kg], soil wetness 0-1, land: snow [mm w.e.] / ocean: sea-ice thickness [cm]
     R = (precip mm/day, sigma-dot, convection, evaporation)  diagnostics
     E = (Tclim, Pclim mm/yr, vegetation, -)  slow climate
   Dynamics: two-level sigma-coordinate primitive equations (σ=.75 / .25) on the sphere, semi-Lagrangian
   advection on the triangle cells, forward-backward gravity-wave coupling, reduced external wave speed. */
const GLSL_HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp isampler2D;
`;
const GLSL_FS_VERT = GLSL_HEAD + `
void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p*2.0-1.0, 0.0, 1.0); }`;

const GLSL_SIMLIB = `
uniform int uMask, uShift, uN;
ivec2 cuv(int i){ return ivec2(i & uMask, i >> uShift); }
const float PI = 3.14159265359, RE = 6.371e6, OM = 7.292e-5, RG = 287.0, CP = 1004.0, LV = 2.5e6, GR = 9.81;
const float A1C = 82.6, A3C = 315.3;   // R ln(1/.75), R ln 3
const float TREF = 275.0;
float qsat(float T, float p){           // saturation specific humidity in g/kg, p in hPa
  float es = 6.112*exp(17.67*(T-273.15)/(T-29.65));
  return 622.0*es/max(p-0.378*es, 1.0);
}
float hash13(vec3 p){ p = fract(p*0.1031); p += dot(p, p.zyx+31.32); return fract((p.x+p.y)*p.z); }
vec3 proj(vec3 v, vec3 p){ return v - p*dot(v,p); }
float ad(float s, float a, float b, float c, vec4 w){ return s*w.x + a*w.y + b*w.z + c*w.w; }
vec3 ad3(vec3 s, vec3 a, vec3 b, vec3 c, vec4 w){ return s*w.x + a*w.y + b*w.z + c*w.w; }
// barycentric weights (self, n0, n1, n2) of the point p+d on the triangle (c, n_i, n_j) containing it
vec4 slw(vec3 d, vec3 p, vec3 e0, vec3 e1, vec3 e2){
  float c01 = dot(cross(e0,e1),p), c12 = dot(cross(e1,e2),p), c20 = dot(cross(e2,e0),p);
  float a = dot(cross(d,e1),p)/c01, b = dot(cross(e0,d),p)/c01;
  vec3 w;
  if(a >= 0.0 && b >= 0.0){ w = vec3(a, b, 0.0); }
  else {
    a = dot(cross(d,e2),p)/c12; b = dot(cross(e1,d),p)/c12;
    if(a >= 0.0 && b >= 0.0){ w = vec3(0.0, a, b); }
    else { a = dot(cross(d,e0),p)/c20; b = dot(cross(e2,d),p)/c20; w = vec3(max(b,0.0), 0.0, max(a,0.0)); }
  }
  float s = w.x+w.y+w.z; if(s > 0.97) w *= 0.97/s;
  return vec4(1.0-(w.x+w.y+w.z), w);
}
// daily-mean insolation, normalised so the equator at equinox is 1
float insolQ(float sphi, float cphi, float sD, float cD){
  float ch = clamp(-(sphi/max(cphi,1e-3))*(sD/cD), -1.0, 1.0);
  float h0 = acos(ch);
  return h0*sphi*sD + cphi*cD*sin(h0);
}
float qcap(float q){ return min(q,0.97) + 0.12*max(q-0.97, 0.0); }
float tgBase(float qabs){ return 242.0 + 68.0*qcap(qabs); }           // surface radiative-equilibrium temperature
float teq1f(float qn){ return 0.93*tgBase(qn) - 4.0 + 12.0*qcap(qn); }                        // lower-layer target
float teq3f(float qn){ return 213.0 + 24.0*pow(qcap(qn), 1.3); }        // upper-layer target
// idealised zonal-mean sea-level pressure anomaly (ln units) for the balanced start
float xProfile(float lat){
  return (-3.0*exp(-pow(lat/10.0,2.0)) + 8.0*exp(-pow((lat-30.0)/12.0,2.0)) - 11.0*exp(-pow((lat-62.0)/12.0,2.0)) + 4.0*exp(-pow((lat-90.0)/14.0,2.0)))/1013.25;
}
float tAir(float Tg, float T1){ return 0.4*Tg + 0.6*(T1 + 14.0); }
// relative humidity a few metres above the ground (what a weather station reads): the model's moisture lives in the lowest
// ~2 km of air; right above wet ground or sea there is extra vapour, and the warmer surface air can hold more of it
float surfRH(vec4 A, vec4 S, vec4 E, bool land){
  float snowc = land ? clamp((S.w - 2.0)/38.0, 0.0, 1.0) : 0.0, ice = land ? 0.0 : clamp(S.w/35.0, 0.0, 1.0);
  float wet = land ? mix(min(1.0, S.z*(0.6 + 0.6*E.z) + 0.45*E.w*clamp((S.z - 0.08)/0.22, 0.0, 1.0)), 0.7, snowc) : mix(1.0, 0.7, ice);   // snow and ice keep the air above them near saturation
  float qsg = qsat(S.x, 1000.0*exp(A.z));
  float q = A.w + 0.45*wet*max(qsg - A.w, 0.0);
  return clamp(q/qsat(tAir(S.x, A.x), 1013.0*exp(A.z)), 0.0, 1.0);
}   // ~2 m air temperature from ground and the lower model layer
float sst(float a, float b, float x){ float t = clamp((x-a)/(b-a), 0.0, 1.0); return t*t*(3.0-2.0*t); }
// open, near-freezing sea under much colder air: the chilled surface water turns dense and sinks (0..1)
float deepSink(float Tg, float Ta, float iceCm){ return sst(276.0, 272.5, Tg)*sst(4.0, 18.0, Tg - Ta)*(1.0 - sst(10.0, 60.0, iceCm)); }
// algae productivity from sea temperature: 100% inside 5–24 °C, 10% less per degree outside, none under sea ice
float algaeF(float sstC, float iceCm){ if(iceCm > 5.0) return 0.0; float d = max(5.0 - sstC, 0.0) + max(sstC - 24.0, 0.0); return clamp(1.0 - 0.1*ceil(d - 1e-4), 0.0, 1.0); }
`;

/* ── initial condition: thermal-wind-balanced zonal jets + seeded baroclinic perturbations ── */
const GLSL_INIT = GLSL_HEAD + GLSL_SIMLIB + `
uniform sampler2D tPos;
uniform float uSD, uCD;
uniform vec4 uWaves[8];
layout(location=0) out vec4 oA; layout(location=1) out vec4 oB; layout(location=2) out vec4 oC; layout(location=3) out vec4 oS;
float qnAt(float phi){ return insolQ(sin(phi), max(cos(phi),1e-3), uSD, uCD); }
float teq1(float phi){ return teq1f(qnAt(phi)); }
float teq3(float phi){ return teq3f(qnAt(phi)); }
float xp(float phi){ return xProfile(abs(phi)*57.29578); }
void main(){
  ivec2 fc = ivec2(gl_FragCoord.xy); int idx = fc.y*(uMask+1) + fc.x;
  if(idx >= uN){ oA = vec4(280.0,220.0,0.0,5.0); oB = vec4(0); oC = vec4(0); oS = vec4(280.0,0.0,0.5,0.0); return; }
  vec4 P = texelFetch(tPos, fc, 0); vec3 p = P.xyz; float elev = P.w;
  float sphi = p.z, cphi = sqrt(max(1.0-sphi*sphi, 1e-6)), phi = asin(clamp(sphi,-1.0,1.0));
  float T1 = teq1(phi), T3 = teq3(phi);
  float pert = 0.0;
  for(int i=0;i<8;i++) pert += sin(dot(uWaves[i].xyz, p) + uWaves[i].w);
  pert *= 0.45 * cphi*cphi;                                  // ≈ ±1.5 K, mid-latitude weighted
  T1 += pert;
  // geostrophic balance of the zonal-mean state (including friction-free thermal wind)
  float dphi = 0.012;
  float pp = phi+dphi, pm = phi-dphi;
  float T1p = teq1(pp), T1m = teq1(pm), T3p = teq3(pp), T3m = teq3(pm), xpp = xp(pp), xpm = xp(pm);
  float T1c = teq1(phi), T3c = teq3(phi);
  float F1 = (-A1C*(T1p-T1m) - RG*T1c*(xpp-xpm))/(2.0*dphi*RE);
  float F3 = (-(A1C+0.5*A3C)*(T1p-T1m) - 0.5*A3C*(T3p-T3m) - RG*T3c*(xpp-xpm))/(2.0*dphi*RE);
  float f = 2.0*OM*sphi;
  float fs = abs(f) < 2.5e-5 ? 2.5e-5*(f < 0.0 ? -1.0 : 1.0) : f;
  float tap = sst(0.16, 0.50, abs(sphi));            // no shear across the equator (avoids inertial instability)
  float u1 = clamp(0.7*F1/fs*tap, -20.0, 20.0), u3 = clamp(0.7*F3/fs*tap, -55.0, 55.0);
  vec3 east = normalize(vec3(-p.y, p.x, 1e-6));
  vec3 V3 = u3*east, V1 = u1*east;
  float X = xp(phi);
float qs = qsat(T1, 800.0);
  float q = qs*(0.35 + 0.35*cphi*cphi);
  float alb = elev > 0.0 ? 0.25 : 0.07;
  float Tg = tgBase(qnAt(phi)*(1.0-alb)/0.76);
  Tg = elev > 0.0 ? Tg - 6.5e-3*elev : mix(Tg, 272.0+28.0*cphi*cphi, 0.5);
  Tg = clamp(Tg, 205.0, 313.0);
  float snow = (elev > 0.0 && (abs(phi) > 1.13 || elev > 2800.0 || Tg < 262.0)) ? 300.0 : 0.0;
  oA = vec4(T1, T3, X, q);
  oB = vec4(V1, 0.0); oC = vec4(V3, 0.0);
  if(elev <= 0.0 && Tg < 271.4) snow = 120.0 + 60.0*clamp((271.4-Tg)/15.0, 0.0, 1.0);   // sea ice [cm]
  oS = vec4(Tg, 0.0, 0.5, snow);
}`;

/* ── biomes: what the climate can carry. Trees need a long wet, warm-enough growing season; grass makes do with less
   rain and cold, but is shaded out under a closed canopy. ── */
const GLSL_BIOME = `
float aridity(float Pm, float TmC){ return Pm/max(160.0, 280.0 + 38.0*TmC); }      // rain ÷ what warm air could evaporate
float capTrees(float Pm, float TmC){ return sst(0.28, 0.8, aridity(Pm, TmC))*sst(-7.0, 5.0, TmC); }
float capGrass(float Pm, float TmC){ return sst(0.07, 0.28, aridity(Pm, TmC))*sst(-13.0, 1.0, TmC); }
`;
const GLSL_INIT_E = GLSL_HEAD + GLSL_SIMLIB + GLSL_BIOME + `
uniform sampler2D tPos, tS;
layout(location=0) out vec4 oE; layout(location=1) out vec4 oV;
void main(){
  ivec2 fc = ivec2(gl_FragCoord.xy); int idx = fc.y*(uMask+1) + fc.x;
  if(idx >= uN){ oE = vec4(280.0, 500.0, 0.3, 0.0); oV = vec4(0); return; }
  vec4 P = texelFetch(tPos, fc, 0); vec3 p = P.xyz; float elev = P.w;
  float phi = asin(clamp(p.z,-1.0,1.0)), lat = abs(phi)*57.2958;
  float Tm = 301.0 - 55.0*pow(sin(abs(phi)), 1.8) - 6.5e-3*max(elev,0.0);
  float itcz = 2300.0*exp(-pow(lat/9.0, 2.0));
  float mid = 900.0*exp(-pow((lat-47.0)/14.0, 2.0));
  float sub = -380.0*exp(-pow((lat-26.0)/9.0, 2.0));
  float n = 0.75 + 0.5*hash13(floor(p*14.0));
  float Pm = max(40.0, (260.0 + itcz + mid + sub)*n);
  float tr = elev > 0.0 ? capTrees(Pm, Tm-273.15) : 0.0, gr = elev > 0.0 ? capGrass(Pm, Tm-273.15)*(1.0-0.6*tr) : 0.0;
  float veg = min(1.0, tr + 0.6*gr);
  oE = vec4(Tm, Pm, veg, tr);
  oV = vec4(tr, gr, 0.0, 1.0);
}`;

/* ── ocean: one wind-driven reduced-gravity layer. O = (current xyz [m/s], eta: thickness anomaly [m]).
   Wind stress pushes the water, Earth's rotation turns it, the sloping layer pushes back (geostrophy), friction stops it.
   That is enough for basin gyres with fast western boundary currents, equatorial currents and upwelling. ── */
const GLSL_OCN_HEAD = GLSL_HEAD + GLSL_SIMLIB + `
uniform sampler2D tPos, tG0, tG1, tO, tB; uniform isampler2D tNbr;
uniform float uDt, uGH, uHo, uRo, uKo, uTau;
layout(location=0) out vec4 oO;
`;
const GLSL_OCN_U = GLSL_OCN_HEAD + `
void main(){
  ivec2 fc = ivec2(gl_FragCoord.xy); int idx = fc.y*(uMask+1) + fc.x;
  vec4 P = texelFetch(tPos, fc, 0);
  if(idx >= uN || P.w > 0.0){ oO = vec4(0); return; }
  ivec4 nb = texelFetch(tNbr, fc, 0); ivec2 u0 = cuv(nb.x), u1 = cuv(nb.y), u2 = cuv(nb.z);
  vec4 P0 = texelFetch(tPos, u0, 0), P1 = texelFetch(tPos, u1, 0), P2 = texelFetch(tPos, u2, 0);
  vec3 p = P.xyz, g0 = texelFetch(tG0, fc, 0).xyz, g1 = texelFetch(tG1, fc, 0).xyz, g2 = -g0-g1;
  vec4 O = texelFetch(tO, fc, 0), O0 = texelFetch(tO, u0, 0), O1 = texelFetch(tO, u1, 0), O2 = texelFetch(tO, u2, 0);
  bool l0 = P0.w > 0.0, l1 = P1.w > 0.0, l2 = P2.w > 0.0;
  float h0 = l0 ? O.w : O0.w, h1 = l1 ? O.w : O1.w, h2 = l2 ? O.w : O2.w;     // no slope across a coast
  vec3 gEta = (h0*g0 + h1*g1 + h2*g2)/RE;
  vec3 V1 = texelFetch(tB, fc, 0).xyz;
  vec3 tau = 1.6e-6*uTau*length(V1)*V1/uHo;                 // wind stress / (rho_w * mixed depth)
  vec3 U = O.xyz + uDt*proj(tau - uGH/uHo*gEta, p);
  U /= 1.0 + uDt*uRo;
  float th = 2.0*OM*p.z*uDt; U = U*cos(th) - cross(p, U)*sin(th);
  // lateral friction (land neighbours count as still water: no-slip coasts)
  U += uKo*(((l0 ? vec3(0) : O0.xyz) + (l1 ? vec3(0) : O1.xyz) + (l2 ? vec3(0) : O2.xyz))/3.0 - U);
  // no flow into the coast
  if(l0){ vec3 n = normalize(proj(P0.xyz-p, p)); U -= n*max(dot(U, n), 0.0); }
  if(l1){ vec3 n = normalize(proj(P1.xyz-p, p)); U -= n*max(dot(U, n), 0.0); }
  if(l2){ vec3 n = normalize(proj(P2.xyz-p, p)); U -= n*max(dot(U, n), 0.0); }
  float sp = length(U); if(sp > 2.0) U *= 2.0/sp;
  oO = vec4(proj(U, p), O.w);
}`;
const GLSL_OCN_H = GLSL_OCN_HEAD + `
void main(){
  ivec2 fc = ivec2(gl_FragCoord.xy); int idx = fc.y*(uMask+1) + fc.x;
  vec4 P = texelFetch(tPos, fc, 0);
  if(idx >= uN || P.w > 0.0){ oO = vec4(0); return; }
  ivec4 nb = texelFetch(tNbr, fc, 0); ivec2 u0 = cuv(nb.x), u1 = cuv(nb.y), u2 = cuv(nb.z);
  bool l0 = texelFetch(tPos, u0, 0).w > 0.0, l1 = texelFetch(tPos, u1, 0).w > 0.0, l2 = texelFetch(tPos, u2, 0).w > 0.0;
  vec3 g0 = texelFetch(tG0, fc, 0).xyz, g1 = texelFetch(tG1, fc, 0).xyz, g2 = -g0-g1;
  vec4 O = texelFetch(tO, fc, 0), O0 = texelFetch(tO, u0, 0), O1 = texelFetch(tO, u1, 0), O2 = texelFetch(tO, u2, 0);
  // flux-form divergence through ocean faces only (coasts are walls)
  float D = ((l0 ? 0.0 : dot(0.5*(O.xyz+O0.xyz), g0)) + (l1 ? 0.0 : dot(0.5*(O.xyz+O1.xyz), g1)) + (l2 ? 0.0 : dot(0.5*(O.xyz+O2.xyz), g2)))/RE;
  float eta = O.w - uDt*uHo*D;
  float nm = 0.0, ns = 0.0; if(!l0){ ns += O0.w; nm += 1.0; } if(!l1){ ns += O1.w; nm += 1.0; } if(!l2){ ns += O2.w; nm += 1.0; }
  if(nm > 0.0) eta += 0.5*uKo*(ns/nm - O.w);
  eta /= 1.0 + uDt/(300.0*86400.0);
  oO = vec4(O.xyz, clamp(eta, -400.0, 400.0));
}`;

// running mean of the current (~8 days, so passing weather does not flip it) and the vertical motion of the sea, w [m/day]: + upwelling, - sinking
//   wind-driven: divergent surface flow is replaced from below (upwelling), convergent flow is pushed down (downwelling)
//   deep sinking: open polar water chilled by bitter winter air turns dense and sinks, drawing warmer deep water up around it
const GLSL_OCN_M = GLSL_HEAD + GLSL_SIMLIB + `
uniform sampler2D tO, tOm, tPos, tG0, tG1, tS, tA, tB; uniform isampler2D tNbr; uniform float uA, uTau, uHe, uRe;
layout(location=0) out vec4 oM;
void main(){
  ivec2 fc = ivec2(gl_FragCoord.xy); int idx = fc.y*(uMask+1) + fc.x;
  vec4 m = texelFetch(tOm, fc, 0), P = texelFetch(tPos, fc, 0);
  if(idx >= uN || P.w > 0.0){ oM = vec4(0); return; }
  // surface current = surface-intensified gyre flow + Ekman drift of the thin wind-dragged top layer,
  // which Earth's rotation turns to the right of the wind (left in the south): r U + f k×U = tau/(rho He)
  vec3 p = P.xyz, V1 = texelFetch(tB, fc, 0).xyz, F = 1.6e-6*uTau*length(V1)*V1/uHe;
  float f = 2.0*OM*p.z;
  vec3 Uek = (uRe*F - f*cross(p, F))/(uRe*uRe + f*f);
  vec3 U = mix(m.xyz, 2.5*texelFetch(tO, fc, 0).xyz + Uek, uA);
  ivec4 nb = texelFetch(tNbr, fc, 0); ivec2 u0 = cuv(nb.x), u1 = cuv(nb.y), u2 = cuv(nb.z);
  bool l0 = texelFetch(tPos, u0, 0).w > 0.0, l1 = texelFetch(tPos, u1, 0).w > 0.0, l2 = texelFetch(tPos, u2, 0).w > 0.0;
  vec3 g0 = texelFetch(tG0, fc, 0).xyz, g1 = texelFetch(tG1, fc, 0).xyz, g2 = -g0-g1;
  vec3 m0 = texelFetch(tOm, u0, 0).xyz, m1 = texelFetch(tOm, u1, 0).xyz, m2 = texelFetch(tOm, u2, 0).xyz;
  float D = ((l0 ? 0.0 : dot(0.5*(m.xyz+m0), g0)) + (l1 ? 0.0 : dot(0.5*(m.xyz+m1), g1)) + (l2 ? 0.0 : dot(0.5*(m.xyz+m2), g2)))/RE;
  float w = D*uHe*86400.0;                                    // through the base of the wind-dragged surface layer
  vec4 S = texelFetch(tS, fc, 0); float Ta = tAir(S.x, texelFetch(tA, fc, 0).x);
  w -= 8.0*deepSink(S.x, Ta, S.w);
  oM = vec4(U, mix(m.w, clamp(w, -12.0, 12.0), min(1.0, uA*8.0)));
}`;

/* ── volcanic aerosol: optical depth carried by the upper-level wind, slowly settling out ── */
const GLSL_AERO = GLSL_HEAD + GLSL_SIMLIB + `
uniform sampler2D tAe, tPos, tC, tG0, tG1; uniform isampler2D tNbr; uniform float uDt, uDecay; uniform vec4 uVolc;   // xyz site, w = optical depth added this step at the vent
layout(location=0) out vec4 oAe;
void main(){
  ivec2 fc = ivec2(gl_FragCoord.xy); int idx = fc.y*(uMask+1) + fc.x;
  if(idx >= uN){ oAe = vec4(0); return; }
  ivec4 nb = texelFetch(tNbr, fc, 0); ivec2 u0 = cuv(nb.x), u1 = cuv(nb.y), u2 = cuv(nb.z);
  vec3 p = texelFetch(tPos, fc, 0).xyz, g0 = texelFetch(tG0, fc, 0).xyz, g1 = texelFetch(tG1, fc, 0).xyz, g2 = -g0-g1;
  float a = texelFetch(tAe, fc, 0).x, a0 = texelFetch(tAe, u0, 0).x, a1 = texelFetch(tAe, u1, 0).x, a2 = texelFetch(tAe, u2, 0).x;
  // conservative upwind finite-volume transport by the upper wind (a bit slower than the jet core):
  // what leaves one cell enters its neighbour, so the veil keeps its mass while it spreads
  vec3 V = 0.7*texelFetch(tC, fc, 0).xyz, V0 = 0.7*texelFetch(tC, u0, 0).xyz, V1 = 0.7*texelFetch(tC, u1, 0).xyz, V2 = 0.7*texelFetch(tC, u2, 0).xyz;
  float f0 = dot(0.5*(V+V0), g0), f1 = dot(0.5*(V+V1), g1), f2 = dot(0.5*(V+V2), g2);
  float v = a - uDt/RE*((f0 > 0.0 ? a : a0)*f0 + (f1 > 0.0 ? a : a1)*f1 + (f2 > 0.0 ? a : a2)*f2);
  float d = acos(clamp(dot(p, uVolc.xyz), -1.0, 1.0));
  v += uVolc.w*exp(-d*d/(0.045*0.045));
  oAe = vec4(max(v*(1.0 - uDt*uDecay), 0.0), 0.0, 0.0, 0.0);
}`;

/* ── one cell, every field, one readback: texel x of an 8×1 target holds field x ── */
const GLSL_PICK = GLSL_HEAD + `
uniform sampler2D t0, t1, t2, t3, t4, t5, t6, t7; uniform ivec2 uCell;
layout(location=0) out vec4 o;
void main(){
  int k = int(gl_FragCoord.x);
  o = k == 0 ? texelFetch(t0, uCell, 0) : k == 1 ? texelFetch(t1, uCell, 0) : k == 2 ? texelFetch(t2, uCell, 0) : k == 3 ? texelFetch(t3, uCell, 0)
    : k == 4 ? texelFetch(t4, uCell, 0) : k == 5 ? texelFetch(t5, uCell, 0) : k == 6 ? texelFetch(t6, uCell, 0) : texelFetch(t7, uCell, 0);
}`;

/* ── pass 1: advection + thermodynamics + moisture + surface ── */
const GLSL_THERMO = GLSL_HEAD + GLSL_SIMLIB + `
uniform sampler2D tPos, tG0, tG1, tA, tB, tC, tS, tE, tMass, tO, tAe, tEn;
uniform isampler2D tNbr;
uniform float uEnso; uniform vec2 uDome;   // heat-dome strength now, northern / southern hemisphere (shape in tEn.w)
uniform float uUpw, uGHK, uIceF, uIceB, uIceL, uSeaW, uSeaMix, uIceEdge, uStormIn;   // uIceF: ice growth/melt speed-up for short years (the seasons are compressed)     // uGHK: greenhouse push from CO2 [K], before feedbacks
uniform sampler2D tZon, tSt; uniform float uNB, uCpl; uniform vec4 uPoke, uPA; uniform float uOroT, uDay, uNoise;
float vn3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(hash13(i), hash13(i+vec3(1,0,0)), f.x), mix(hash13(i+vec3(0,1,0)), hash13(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i+vec3(0,0,1)), hash13(i+vec3(1,0,1)), f.x), mix(hash13(i+vec3(0,1,1)), hash13(i+vec3(1,1,1)), f.x), f.y), f.z); }
uniform float uDt, uSD, uCD, uAlphaX, uStab, uKS, uSeaSST, uWarm, uEvap, uConv, uMfix, uEfix, uTauR, uLat, uXr, uXz;
layout(location=0) out vec4 oA; layout(location=1) out vec4 oS; layout(location=2) out vec4 oR; layout(location=3) out vec4 oRD;
void main(){
  ivec2 fc = ivec2(gl_FragCoord.xy); int idx = fc.y*(uMask+1) + fc.x;
  if(idx >= uN){ oA = vec4(280.0,220.0,0.0,5.0); oS = vec4(280.0,0.0,0.5,0.0); oR = vec4(0); oRD = vec4(0); return; }
  ivec4 nb = texelFetch(tNbr, fc, 0);
  ivec2 u0 = cuv(nb.x), u1 = cuv(nb.y), u2 = cuv(nb.z);
  vec4 P = texelFetch(tPos, fc, 0), P0 = texelFetch(tPos, u0, 0), P1 = texelFetch(tPos, u1, 0), P2 = texelFetch(tPos, u2, 0);
  vec3 p = P.xyz; float elev = P.w; bool land = elev > 0.0;
  vec3 e0 = proj(P0.xyz-p, p), e1 = proj(P1.xyz-p, p), e2 = proj(P2.xyz-p, p);
  float dm = (length(e0)+length(e1)+length(e2))*(RE/3.0);
  vec3 g0 = texelFetch(tG0, fc, 0).xyz, g1 = texelFetch(tG1, fc, 0).xyz, g2 = -g0-g1;
  vec4 A = texelFetch(tA, fc, 0), A0 = texelFetch(tA, u0, 0), A1 = texelFetch(tA, u1, 0), A2 = texelFetch(tA, u2, 0);
  vec3 V1 = texelFetch(tB, fc, 0).xyz, V10 = texelFetch(tB, u0, 0).xyz, V11 = texelFetch(tB, u1, 0).xyz, V12 = texelFetch(tB, u2, 0).xyz;
  vec3 V3 = texelFetch(tC, fc, 0).xyz, V30 = texelFetch(tC, u0, 0).xyz, V31 = texelFetch(tC, u1, 0).xyz, V32 = texelFetch(tC, u2, 0).xyz;
  vec4 S = texelFetch(tS, fc, 0); float c0 = texelFetch(tS, u0, 0).y, c1 = texelFetch(tS, u1, 0).y, c2 = texelFetch(tS, u2, 0).y;
  vec4 E = texelFetch(tE, fc, 0);

  // ── semi-Lagrangian advection ──
  float k = uDt/RE;
  vec4 w1 = slw(-V1*k, p, e0, e1, e2), w3 = slw(-V3*k, p, e0, e1, e2), wm = slw(-0.5*(V1+V3)*k, p, e0, e1, e2);
  float T1 = ad(A.x, A0.x, A1.x, A2.x, w1);
  float T3 = ad(A.y, A0.y, A1.y, A2.y, w3);
  float X  = ad(A.z, A0.z, A1.z, A2.z, wm);
  float q  = ad(A.w, A0.w, A1.w, A2.w, w1);
  float cl = ad(S.y, c0, c1, c2, wm);
  // scalar diffusion (damps the 2Δx sub-lattice mode)
  T1 += uKS*((A0.x+A1.x+A2.x)/3.0 - A.x); T3 += uKS*((A0.y+A1.y+A2.y)/3.0 - A.y);
  X  += uKS*((A0.z+A1.z+A2.z)/3.0 - A.z); q  += uKS*((A0.w+A1.w+A2.w)/3.0 - A.w);

  if(uPoke.w > 0.0){            // user brush: gaussian anomaly
    float ang = acos(clamp(dot(p, uPoke.xyz), -1.0, 1.0)), wb = exp(-(ang*ang)/(uPoke.w*uPoke.w));
    T1 += uPA.x*wb; T3 += 0.5*uPA.x*wb; q = max(q + uPA.y*wb, 0.0); X += uPA.z*wb;
  }
  // ── divergence → vertical motion and surface-pressure tendency (forward step of forward-backward) ──
  float D1 = (dot(V10,g0)+dot(V11,g1)+dot(V12,g2))/RE;
  float D3 = (dot(V30,g0)+dot(V31,g1)+dot(V32,g2))/RE;
  float sig = clamp(0.25*(D1-D3), -3.0e-5, 3.0e-5);   // sigma-dot at mid-level (positive = sinking)
  X -= uAlphaX*uDt*0.5*clamp(D1+D3, -2.0e-4, 2.0e-4);
  { vec2 ms = texelFetch(tMass, ivec2(0), 0).xy; X -= uMfix*log(max(ms.x/max(ms.y,1e-9), 0.5)); }
  { float latd = asin(clamp(p.z,-1.0,1.0));
    float fb = (latd/3.14159265+0.5)*uNB - 0.5; float b0 = clamp(floor(fb), 0.0, uNB-1.0), b1 = min(b0+1.0, uNB-1.0), fw = clamp(fb-b0, 0.0, 1.0);
    vec4 z0 = texelFetch(tZon, ivec2(int(b0),0), 0), z1 = texelFetch(tZon, ivec2(int(b1),0), 0);
    float xb = mix(z0.x/max(z0.y,1e-9), z1.x/max(z1.y,1e-9), fw);
    float xt = xProfile(abs(latd)*57.29578);
    // a collapsed stratospheric vortex pushes pressure up over the pole (negative Arctic Oscillation)
    xt += uCpl*0.00035*texelFetch(tSt, ivec2(p.z >= 0.0 ? 0 : 1, 0), 0).y*sst(0.72, 0.92, abs(p.z));
    X += uDt*(uXr*(xt - X) + uXz*(xt - xb));
    // broken vortex: the polar high stretches into 1–2 lobes reaching the mid-latitudes; winds around them pour polar air south
    { int hh = p.z >= 0.0 ? 0 : 1; float dTs = texelFetch(tSt, ivec2(hh,0), 0).y, code = texelFetch(tSt, ivec2(hh,1), 0).w;
      float wn = -(p.z >= 0.0 ? 1.0 : -1.0)*uSD/0.3978;
      float c = uCpl*sst(4.0, 22.0, dTs)*sst(0.05, 0.4, wn);
      if(c > 0.0){
        float m = floor(code/10.0), ph = code - 10.0*m, lon = atan(p.y, p.x);
        float band = sst(0.5, 0.72, abs(p.z))*(1.0 - 0.6*sst(0.9, 0.99, abs(p.z)));
        float pat = 0.022*band*cos(m*(lon - ph)) + 0.006*sst(0.8, 0.97, abs(p.z));
        X += uDt*c*(pat - (X - xb)*band)/(1.5*86400.0);
      } } }
  T1 += uDt*uStab*sig; T3 += uDt*uStab*sig;
  { vec4 ms = texelFetch(tMass, ivec2(0), 0); float inv = 1.0/max(ms.y,1e-9); T1 -= uEfix*ms.z*inv; T3 -= uEfix*ms.w*inv; }
  float dyn1 = T1 - A.x, dyn3 = T3 - A.y;                    // purely dynamical increments (for the energy fixer)

  // ── insolation, albedo, surface energy ──
  float sphi = p.z, cphi = sqrt(max(1.0-sphi*sphi,1e-6));
  float qn = insolQ(sphi, cphi, uSD, uCD);
  qn *= exp(-0.8*texelFetch(tAe, fc, 0).x);      // volcanic veil: sulfate droplets reflect sunlight back to space
  float Tg = S.x, soil = S.z, snow = S.w;
  float upw = 0.0, nbW = 0.0;      // nbW: warmest open-water neighbour [K] (warm water melting the ice edge)
  if(!land){
    // ocean currents carry heat and sea ice; coasts are walls (a land neighbour contributes this cell's own value)
    vec4 Oc = texelFetch(tO, fc, 0), Oa = texelFetch(tO, u0, 0), Ob = texelFetch(tO, u1, 0), Ocn = texelFetch(tO, u2, 0);
    vec4 Sa = texelFetch(tS, u0, 0), Sb = texelFetch(tS, u1, 0), Sc = texelFetch(tS, u2, 0);
    bool la = P0.w > 0.0, lb = P1.w > 0.0, lc = P2.w > 0.0;
    vec4 wo = slw(-Oc.xyz*k, p, e0, e1, e2);
    if(!la && Sa.w < 5.0) nbW = max(nbW, Sa.x); if(!lb && Sb.w < 5.0) nbW = max(nbW, Sb.x); if(!lc && Sc.w < 5.0) nbW = max(nbW, Sc.x);
    Tg = ad(S.x, la ? S.x : Sa.x, lb ? S.x : Sb.x, lc ? S.x : Sc.x, wo);
    snow = max(ad(S.w, la ? S.w : Sa.w, lb ? S.w : Sb.w, lc ? S.w : Sc.w, wo), 0.0);
    // eddy mixing: neighbouring water shares its heat over a few weeks (under ice the water sits at freezing),
    // and a melting ice edge draws heat from the open water beside it, so seas chill on the approach to the pack
    {
      float ia = sst(5.0, 35.0, Sa.w), ib = sst(5.0, 35.0, Sb.w), ic = sst(5.0, 35.0, Sc.w);
      float wa = mix(Sa.x, 271.4, ia), wb = mix(Sb.x, 271.4, ib), wc = mix(Sc.x, 271.4, ic);
      float n = (la ? 0.0 : 1.0) + (lb ? 0.0 : 1.0) + (lc ? 0.0 : 1.0);
      float m = ((la ? 0.0 : wa) + (lb ? 0.0 : wb) + (lc ? 0.0 : wc))/max(n, 1.0);
      float self = sst(5.0, 35.0, snow);
      if(n > 0.0 && self < 0.5){
        Tg += uDt*(m - Tg)*uSeaMix;
        float nIce = (la ? 0.0 : ia) + (lb ? 0.0 : ib) + (lc ? 0.0 : ic);
        Tg -= uDt*(nIce/3.0)*max(Tg - 271.4, 0.0)*uIceEdge;
      }
    }
    // divergent surface water is replaced from below by cold deep water (equatorial and coastal upwelling)
    float wv = Oc.w;                                                       // m/day, + up
    upw = uUpw*max(wv, 0.0)/(25.0*86400.0)*max(Tg - 276.0, 0.0);
    // deep sinking: the sunk water is replaced by warmer (~3 °C) deep water, which keeps the spot open longer
    float ds = deepSink(Tg, T1 + 14.0, snow);
    upw -= ds*(276.5 - Tg)/(8.0*86400.0);
  }
  float glac = (land && (abs(p.z) > 0.966 || (abs(p.z) > 0.9 && elev > 150.0))) ? 1.0 : 0.0;   // permanent ice sheet: all land poleward of 75°, high ground poleward of 64°   // permanent polar ice sheet
  float snowc = land ? max(sst(2.0, 40.0, snow), glac) : 0.0;
  float hI = land ? 0.0 : snow*0.01;                          // sea-ice thickness [m]
  float ice = land ? 0.0 : sst(0.0, 0.35, hI);                // thin ice is patchy, ~35 cm closes the pack
  float alb = land ? mix(0.19 + 0.10*(1.0-E.z), mix(0.68, 0.82, glac), snowc*(1.0 - 0.5*E.w*(1.0-glac)))
                   : mix(0.07, Tg > 272.9 ? 0.55 : 0.65, ice);   // melt ponds darken summer ice
  float ps1 = 800.0*exp(X);
  float qs1 = qsat(T1, ps1);
  float RH = clamp(q/qs1, 0.0, 1.2);
  float cfr = max(1.0-exp(-cl/0.03), 0.65*sst(0.72, 1.0, RH));
  float qabs = qn*(1.0-alb)*(1.0-0.50*cfr)/0.76;
  float Tgeq = tgBase(qabs);
  if(land){
    Tgeq -= 6.5e-3*elev + 14.0*glac; Tgeq += uWarm*(1.0-0.75*soil)*(1.0-snowc)*sst(0.2,0.9,qn);   // dry ground heats most, but humid air over wet ground traps heat too
    if(Tgeq > 306.0) Tgeq = 306.0 + (Tgeq-306.0)*0.55;
  } else {
    if(Tgeq > 299.0) Tgeq = 299.0 + (Tgeq-299.0)*0.35;
    Tgeq = mix(Tgeq, 272.0 + uSeaSST*cphi*cphi, (0.42 + (0.33 + uSeaW)*sst(0.6, 0.95, abs(sphi)))*(1.0-ice));   // polar seas mix deep: summer sun barely warms them   // ice insulates the sea from ocean heat
  }
  if(!land) Tgeq += uEnso*texelFetch(tEn, fc, 0).x*(1.0-ice);   // El Niño warms (La Niña cools) the eastern half of the widest tropical ocean
  Tgeq += uGHK;      // extra CO2 traps outgoing heat (ice/snow albedo and vapour then amplify it on their own)
  float tauG = land ? 3.5*86400.0 : mix(40.0, 2.5, ice)*86400.0;   // ice has a thin, fast-responding surface
  float ratio = land ? 0.75 : mix(0.05, 0.75, ice);
  float tauSH = land ? 1.1*86400.0 : 1.6*86400.0;
  float Tgn = Tg + uDt*((Tgeq-Tg)/tauG + ratio*(T1+14.0-Tg)/tauSH);
  Tgn -= uDt*upw;
  Tgn = clamp(Tgn, 180.0, 330.0);

  // ── radiative relaxation + surface sensible heat ──
  float Teq1 = teq1f(qn*(1.0 - mix(0.6, 0.78, glac)*max(snowc, ice))) + uGHK;   // snow and ice reflect sunlight and keep the air above them cold
  float Teq3 = teq3f(qn);
  // sudden stratospheric warming descends into the upper polar troposphere
  float stw = 0.35*uCpl*texelFetch(tSt, ivec2(p.z >= 0.0 ? 0 : 1, 0), 0).y*sst(0.72, 0.92, abs(p.z));   // about a third of the stratospheric warming reaches ~8 km
  Teq3 += stw; float tauR3 = mix(uTauR, 3.0, sst(1.0, 6.0, stw));
  T1 += uDt*((Teq1-T1)/(uTauR*86400.0) + (Tg - 14.0*(1.0-0.5*snowc) - T1)/tauSH*(land ? 0.55 : 0.45));
  T3 += uDt*(Teq3-T3)/(tauR3*86400.0);

  // ── evaporation ──
  float spd1 = length(V1);
  float qsg = qsat(Tg, 1000.0*exp(X));
  float wet = land ? min(1.0, soil*(0.6 + 0.6*E.z) + 0.45*E.w*sst(0.08, 0.3, soil))*(1.0-snowc) : (1.0-0.9*ice);   // plants pull water up from deep soil: forests keep feeding the air (rainforests make much of their own rain)
  float dEv = uEvap*uDt*(spd1+2.5)*max(qsg-q, 0.0)*wet*(1.0 + 0.9*sst(291.0, 300.0, Tg));       // g/kg; warm tropical seas and jungles pour out vapour (the fuel of the rain belt)
  dEv = min(dEv, 1.2);
  q += dEv;

  // ── stochastic heating: slowly evolving large patches (~1500 km) so waves of many sizes compete ──
  if(uNoise > 0.0){
    float tn = uDay/2.5; vec4 EN = texelFetch(tEn, fc, 0);      // the two noise fields are worked out on the CPU every 2.5 days (y: now, z: next)
    float nn = (mix(EN.y, EN.z, smoothstep(0.0, 1.0, fract(tn))) - 0.5)*2.0;
    T1 += uNoise*uDt/86400.0*nn; T3 += 0.5*uNoise*uDt/86400.0*nn;
  }
  // heat dome: a stalled ridge. Sinking air warms the whole column and smothers clouds and storms; sun and dry soil do the rest
  float dome = texelFetch(tEn, fc, 0).w*(p.z >= 0.0 ? uDome.x : uDome.y);
  T1 += 1.6*dome*uDt/86400.0; T3 += 0.9*dome*uDt/86400.0;
  // ── orographic uplift: moist lower air forced up slopes condenses, windward side rains ──
  float precip = 0.0;      // g/kg removed this step
  if(land){
    float he0 = max(P0.w,0.0), he1 = max(P1.w,0.0), he2 = max(P2.w,0.0);
    vec3 gh = (he0*g0 + he1*g1 + he2*g2)/RE;
    float wo = dot(V1, gh);
    // forced ascent cools the windward side, descent warms the lee (foehn): mountains bend the flow
    float wc = clamp(wo, -0.02, 0.04), kc = wc > 0.0 ? 0.0025 : 0.001;
    T1 -= uOroT*uDt*wc*kc; T3 -= uOroT*uDt*wc*kc*0.4;
    if(wo > 0.0){
      float dq = q*(1.0 - exp(-0.55*wo/2000.0*uDt))*0.8;
      q -= dq; precip += dq; T1 += uLat*0.5*2.49*dq; T3 += uLat*0.5*2.49*dq;
    }
  }

  // ── convective adjustment: moist lapse-rate relaxation moves heat and moisture upward ──
  RH = clamp(q/qsat(T1, ps1), 0.0, 1.2);
  // warm moist air is far less stable than cold air (condensing vapour heats the rising parcel), so in the tropics
  // convection fires at a gentler lapse rate and lower humidity: the rain belt can live over land as well as sea
  float wrm = sst(278.0, 290.0, T1);
  // hot, moist ground: air right at the surface is far more buoyant than the 2 km layer suggests, so land storms
  // fire in the afternoon heat (most tropical land rain falls this way)
  float hotL = land ? sst(293.0, 301.0, Tg)*sst(0.15, 0.4, soil) : 0.0;
  float satf = sst(0.55 - 0.12*wrm - 0.15*hotL + 0.35*dome, 0.95 - 0.12*wrm - 0.2*hotL + 0.35*dome, RH);
  float Gam = 80.0 - 40.0*satf - 9.0*wrm*satf;
  float ex = max(T1 - T3 + 0.4*hotL*max(Tg - (T1 + 14.0), 0.0) + 4.5*hotL - Gam, 0.0) * min(1.0, uDt/(8.0*3600.0)) * uConv;
  float conv = 0.0;
  if(ex > 0.0){
    float sens = 0.5*ex; T1 -= sens; T3 += sens;
    float dq = min(0.3*ex*satf, 0.5*q);
    q -= dq; precip += dq; conv = dq;
    q += min(0.7, uStormIn*hotL)*dq;   // land storms suck in moist air from all around: tropical land rains far more than its own vapour allows
    float lat = uLat*0.5*2.49*dq; T1 += lat; T3 += lat;
  }
  // ── large-scale condensation ──
  float qs = qsat(T1, ps1);
  if(q > qs){
    float dqsdT = qs*5417.0/(T1*T1);
    float dq = (q-qs)/(1.0 + uLat*0.5*2.49*dqsdT);
    dq *= min(1.0, uDt/1800.0);
    q -= dq; cl += dq;
    float lat = uLat*0.5*2.49*dq; T1 += lat; T3 += lat;
  }
  // cloud water: autoconversion to rain, evaporation when subsaturated
  float RH2 = clamp(q/max(qsat(T1, ps1),1e-3), 0.0, 1.2);
  float rain = max(cl - 0.015, 0.0) * min(1.0, uDt/(3.0*3600.0));
  cl -= rain; precip += rain;
  float evc = cl * min(1.0, (1.0-min(RH2,1.0)) * min(1.0, uDt/(5.0*3600.0)) + 0.6*dome*min(1.0, uDt/43200.0));
  cl -= evc; q += evc;
  cl = max(cl, 0.0);
  // ── rain and snow cooling ──
  float Ta = tAir(Tgn, T1);
  // part of the falling rain evaporates in the dry air below the cloud and chills it (downdraft cold pools)
  float RHb = clamp(q/qsat(T1, ps1), 0.0, 1.0);
  float evp = precip*0.45*(1.0-RHb)*(1.0-0.6*sst(263.0, 253.0, T1));
  q += evp; precip -= evp; T1 -= uLat*2.49*evp;
  // snow that melts on its way down takes its melting heat out of the air: the snow line drags itself down
  float fallmelt = precip*sst(272.0, 274.5, Ta)*(1.0-sst(276.0, 279.0, Ta));
  T1 -= 0.33*fallmelt;
  bool snowing = Ta < 274.0;
  // precipitation bookkeeping: g/kg removed → mm (×5.1)
  float pmm = precip*5.1;                        // mm this step
  float prate = pmm*86400.0/uDt;                 // mm/day

  // ── land surface: soil bucket, snow ──
  float soiln = soil, snown = snow;
  // rain soaks the ground at roughly the wet-bulb temperature of the air: showers cool hot land
  if(land && !snowing){
    float Twb = T1 + 14.0 - 6.0*(1.0-RHb);
    Tgn += clamp(prate*0.045, 0.0, 2.5)*uDt/86400.0*min(Twb - Tgn, 0.0);
  }
  if(land){
    float evmm = dEv*5.1;
    soiln = soil + (pmm*(snowing ? 0.0 : 1.0) - evmm*1.0)/260.0;
    // melt is driven by the energy the bare ground would receive (sun + warm air), not by the 0 °C snow surface itself
    float Tbare = tgBase(qn*0.78*(1.0-0.5*cfr)/0.76) - 6.5e-3*elev;
    float meltPot = max(Tbare - 271.0, 0.0)*4.0 + max(T1 - 14.0 - 271.0, 0.0)*3.0;     // mm/day
    float melt = min(snow, meltPot*uDt/86400.0);
    soiln += melt/260.0;
    snown = snow - melt + (snowing ? pmm : 0.0);
    // evaporation/sublimation off snow-free soil only; slow runoff when saturated
    soiln = clamp(soiln, 0.0, 1.0); snown = clamp(max(snown, glac*60.0), 0.0, 800.0);
    // a snow surface cannot rise above 0 °C: extra heat goes into melting it
    Tgn = min(Tgn, mix(Tgn, 273.15, snowc));
  } else {
    // ── sea ice: freezes from the sea, thickens slowly under cold air, melts from the top and from ocean heat ──
    const float TF = 271.35;
    float h = hI;
    if(Tgn < TF && h < 0.1){ h += (TF - Tgn)*0.06; Tgn = TF; }        // open water at freezing → new ice
    if(h > 0.0){
      float dd = uDt/86400.0;
      float grow = 4.5e-4*max(TF - Tgn, 0.0)/(h + 0.12);                 // conduction through the ice (Stefan): thick ice grows slowly
      float Tie = tgBase(qn*(1.0-0.55)*(1.0-0.5*cfr)/0.76);               // what a ponded ice top would warm to
      float top = max(Tie - 273.15, 0.0)*0.0021 + max(Ta - 273.15, 0.0)*0.003;   // m/day
      float Tocn = 272.0 + uSeaSST*cphi*cphi;
      float bot = (max(Tocn - TF, 0.0)*uIceB + 0.0003)*(0.25 + 1.5*sst(0.15, 0.9, qn));   // ocean heat from below: mostly summer sun soaking in through leads                    // ocean heat from below
      float lat = max(nbW - TF, 0.0)*uIceL;                               // warm open water next door melts the edge (sides and underside)
      h += (grow - top - bot - lat)*dd*uIceF;
      if(h > 0.0) Tgn = min(Tgn, 273.15);                                 // a melting ice top holds 0 °C
      else Tgn = max(Tgn, TF + 0.2);                                      // just-opened water starts near freezing
      h += snowing ? pmm*0.0015 : 0.0;                                    // snow on the pack
    }
    snown = clamp(h, 0.0, 6.0)*100.0;
  }
  T1 = clamp(T1, 170.0, 325.0); T3 = clamp(T3, 170.0, 270.0);
  q = clamp(q, 0.0, 45.0); X = clamp(X, -0.35, 0.35);
  oA = vec4(T1, T3, X, q);
  oS = vec4(Tgn, cl, soiln, snown);
  oR = vec4(prate, sig, conv, dEv*5.1*86400.0/uDt);
  oRD = vec4(dyn1, dyn3, D1, D3);
}`;

/* ── pass 2: momentum (backward step: uses the already updated T and pressure) ── */
const GLSL_MOM = GLSL_HEAD + GLSL_SIMLIB + `
uniform sampler2D tPos, tG0, tG1, tA, tB, tC, tRD;
uniform isampler2D tNbr;
uniform float uDt, uKV, uOro, uFric, uFricU, uKD, uUz, uSD, uNB;
uniform sampler2D tZon, tSt; uniform float uCpl;
// climatological zonal-mean winds (m/s): trades, westerlies, polar easterlies; jet aloft. Shifts with the season.
vec2 uTarget(float latd, float sD){
  float L = latd - 7.0*sD/0.398, aL = abs(L);
  float win = 1.0 + 0.3*clamp(-sign(latd)*sD/0.398, -1.0, 1.0);
  float u1 = -10.0*exp(-pow((aL-13.0)/10.0, 2.0)) + 8.0*win*exp(-pow((aL-47.0)/11.0, 2.0)) - 3.5*exp(-pow((aL-73.0)/8.0, 2.0));
  float u3 = 30.0*win*exp(-pow((aL-40.0)/13.0, 2.0)) + 10.0*win*exp(-pow((aL-62.0)/9.0, 2.0)) - 4.0*exp(-pow(L/12.0, 2.0));
  return vec2(u1, u3);
}
layout(location=0) out vec4 oB; layout(location=1) out vec4 oC;
void main(){
  ivec2 fc = ivec2(gl_FragCoord.xy); int idx = fc.y*(uMask+1) + fc.x;
  if(idx >= uN){ oB = vec4(0); oC = vec4(0); return; }
  ivec4 nb = texelFetch(tNbr, fc, 0);
  ivec2 u0 = cuv(nb.x), u1 = cuv(nb.y), u2 = cuv(nb.z);
  vec4 P = texelFetch(tPos, fc, 0), P0 = texelFetch(tPos, u0, 0), P1 = texelFetch(tPos, u1, 0), P2 = texelFetch(tPos, u2, 0);
  vec3 p = P.xyz; float elev = max(P.w, 0.0);
  vec3 e0 = proj(P0.xyz-p, p), e1 = proj(P1.xyz-p, p), e2 = proj(P2.xyz-p, p);
  vec3 g0 = texelFetch(tG0, fc, 0).xyz, g1 = texelFetch(tG1, fc, 0).xyz, g2 = -g0-g1;
  vec4 A = texelFetch(tA, fc, 0), A0 = texelFetch(tA, u0, 0), A1 = texelFetch(tA, u1, 0), A2 = texelFetch(tA, u2, 0);
  vec3 V1 = texelFetch(tB, fc, 0).xyz, V10 = texelFetch(tB, u0, 0).xyz, V11 = texelFetch(tB, u1, 0).xyz, V12 = texelFetch(tB, u2, 0).xyz;
  vec3 V3 = texelFetch(tC, fc, 0).xyz, V30 = texelFetch(tC, u0, 0).xyz, V31 = texelFetch(tC, u1, 0).xyz, V32 = texelFetch(tC, u2, 0).xyz;
  float k = uDt/RE;
  vec4 w1 = slw(-V1*k, p, e0, e1, e2), w3 = slw(-V3*k, p, e0, e1, e2);
  vec3 V1a = proj(ad3(V1, V10, V11, V12, w1), p), V3a = proj(ad3(V3, V30, V31, V32, w3), p);

  vec3 gT1 = (A0.x*g0 + A1.x*g1 + A2.x*g2)/RE;
  vec3 gT3 = (A0.y*g0 + A1.y*g1 + A2.y*g2)/RE;
  vec3 gX  = (A0.z*g0 + A1.z*g1 + A2.z*g2)/RE;
  vec3 gPh = vec3(0.0);
  float T1 = A.x, T3 = A.y;
  vec3 F1 = -A1C*gT1 - RG*T1*gX - (1.0 - T1/TREF)*gPh;
  vec3 F3 = -(A1C + 0.5*A3C)*gT1 - 0.5*A3C*gT3 - RG*T3*gX - (1.0 - T3/TREF)*gPh;
  F1 = proj(F1, p); F3 = proj(F3, p);

  bool land = P.w > 0.0;
  float kf1 = uFric*(land ? 1.0/(0.55*86400.0) : 1.0/(1.2*86400.0))*(1.0 + elev/2500.0);
  float kf3 = uFricU/(86400.0);
  float kc = 1.0/(7.0*86400.0);
  vec3 V1n = (V1a + uDt*(F1 + kc*V3a))/(1.0 + uDt*(kf1+kc));
  vec3 V3n = (V3a + uDt*(F3 + kc*V1a))/(1.0 + uDt*(kf3+kc));
  // Coriolis: exact inertial rotation
  float th = 2.0*OM*p.z*uDt, ct = cos(th), st = sin(th);
  V1n = V1n*ct - cross(p, V1n)*st;
  V3n = V3n*ct - cross(p, V3n)*st;
  // mountains block the lower layer: the upslope component of the wind is partly removed, so air flows around ranges
  if(uOro > 0.0 && P.w > 0.0){
    vec3 gh = (max(P0.w,0.0)*g0 + max(P1.w,0.0)*g1 + max(P2.w,0.0)*g2)/RE;
    float sl = length(gh);
    if(sl > 1e-5){ vec3 nh = gh/sl; float up = dot(V1n, nh);
      if(up > 0.0) V1n -= nh*up*clamp(sl*90.0, 0.0, 0.7)*min(1.0, uDt/1800.0); }
  }
  // zonal-mean wind nudging (eddies untouched): keeps steady trades, westerlies and jets
  if(uUz > 0.0){
    float latd = asin(clamp(p.z,-1.0,1.0));
    float fb = (latd/3.14159265+0.5)*uNB - 0.5; float b0 = clamp(floor(fb), 0.0, uNB-1.0), b1 = min(b0+1.0, uNB-1.0), fw = clamp(fb-b0, 0.0, 1.0);
    vec4 z0 = texelFetch(tZon, ivec2(int(b0),0), 0), z1 = texelFetch(tZon, ivec2(int(b1),0), 0);
    vec2 ub = mix(z0.zw/max(z0.y,1e-9), z1.zw/max(z1.y,1e-9), fw);
    vec2 ut = uTarget(latd*57.29578, uSD);
    vec3 eh = vec3(-p.y, p.x, 0.0)/max(length(p.xy), 1e-4);
    float taper = smoothstep(0.62, 0.42, abs(p.z));          // only equatorward of ~30°: trades stay steady, jets run free
    V1n += eh*(uDt*uUz*(ut.x - ub.x)*taper);
    V3n += eh*(uDt*uUz*0.25*(ut.y - ub.y)*taper);
  }
  // collapsed stratospheric vortex drags the polar-cap westerlies down with it (winter only)
  if(uCpl > 0.0){
    float sg = p.z >= 0.0 ? 1.0 : -1.0, wn = -sg*uSD/0.3978;
    float wcap = sst(0.74, 0.90, abs(p.z))*sst(0.1, 0.5, wn);
    if(wcap > 0.0){
      float latd = asin(clamp(p.z,-1.0,1.0));
      float fb = (latd/3.14159265+0.5)*uNB - 0.5; float b0 = clamp(floor(fb), 0.0, uNB-1.0), b1 = min(b0+1.0, uNB-1.0), fw = clamp(fb-b0, 0.0, 1.0);
      vec4 z0 = texelFetch(tZon, ivec2(int(b0),0), 0), z1 = texelFetch(tZon, ivec2(int(b1),0), 0);
      vec2 ub = mix(z0.zw/max(z0.y,1e-9), z1.zw/max(z1.y,1e-9), fw);
      float Us = texelFetch(tSt, ivec2(sg > 0.0 ? 0 : 1, 0), 0).x;
      vec3 eh = vec3(-p.y, p.x, 0.0)/max(length(p.xy), 1e-4);
      float du = min(Us - ub.y, 0.0)*wcap*uCpl*uDt/(4.0*86400.0);
      V3n += eh*du; V1n += eh*0.3*du;
    }
  }
  // divergence damping: removes the spurious cellular (honeycomb) divergent circulations
  { float dm2 = pow((length(e0)+length(e1)+length(e2))*(RE/3.0), 2.0);
    vec4 r0 = texelFetch(tRD, u0, 0), r1 = texelFetch(tRD, u1, 0), r2 = texelFetch(tRD, u2, 0);
    V1n += uKD*dm2*(r0.z*g0 + r1.z*g1 + r2.z*g2)/RE;
    V3n += uKD*dm2*(r0.w*g0 + r1.w*g1 + r2.w*g2)/RE; }
  // momentum diffusion
  V1n += uKV*((V10+V11+V12)/3.0 - V1); V3n += uKV*((V30+V31+V32)/3.0 - V3);
  V1n = proj(V1n, p); V3n = proj(V3n, p);
  float s1 = length(V1n), s3 = length(V3n);
  if(s1 > 45.0) V1n *= 45.0/s1;
  if(s3 > 100.0) V3n *= 100.0/s3;
  oB = vec4(V1n, 0.0); oC = vec4(V3n, 0.0);
}`;

/* ── slow climate: running means of temperature / precipitation, vegetation ── */
/* ── climate memory + living biomes. V = (tree cover, grass cover, unused, leaf-out).
   Trees grow slowly toward what the climate can carry, and only spread in from forest nearby (seeds), so a cleared
   forest returns from its edges; drought kills them faster than they grow. Grass is quick. ── */
const GLSL_CLIM = GLSL_HEAD + GLSL_SIMLIB + GLSL_BIOME + `
uniform sampler2D tPos, tA, tS, tR, tE, tCiv, tV; uniform isampler2D tNbr;
uniform float uDtc, uTau, uTauV, uBio, uDtB;
layout(location=0) out vec4 oE; layout(location=1) out vec4 oV;
void main(){
  ivec2 fc = ivec2(gl_FragCoord.xy); int idx = fc.y*(uMask+1) + fc.x;
  if(idx >= uN){ oE = vec4(280.0, 500.0, 0.3, 0.0); oV = vec4(0); return; }
  vec4 P = texelFetch(tPos, fc, 0); float elev = P.w;
  vec4 A = texelFetch(tA, fc, 0), S = texelFetch(tS, fc, 0), R = texelFetch(tR, fc, 0), E = texelFetch(tE, fc, 0);
  float a = clamp(uDtc/uTau, 0.0, 1.0);
  float Ts = tAir(S.x, A.x);
  float Tm = mix(E.x, Ts, a);
  float Pm = mix(E.y, R.x*365.0, a);
  float TmC = Tm - 273.15;
  vec4 V = texelFetch(tV, fc, 0);
  float Tf = V.z < 100.0 ? Ts : mix(V.z, Ts, clamp(uDtc/(20.0*86400.0), 0.0, 1.0));   // ~3-week running mean of the air temperature (the warming view compares it with this place's normal for the date)
  if(elev <= 0.0){ oE = vec4(Tm, Pm, 0.0, 0.0); oV = vec4(0.0, 0.0, Tf, 1.0); return; }
  if(uBio < 0.5){ oE = vec4(Tm, Pm, E.z, E.w); oV = vec4(V.x, V.y, Tf, V.w); return; }      // biomes only change once a month (cheap in between)
  float dd = uDtB/86400.0, soil = S.z, foot = texelFetch(tCiv, fc, 0).a;
  ivec4 nb = texelFetch(tNbr, fc, 0);
  vec4 V0 = texelFetch(tV, cuv(nb.x), 0), V1 = texelFetch(tV, cuv(nb.y), 0), V2 = texelFetch(tV, cuv(nb.z), 0);
  // what this climate can carry (farms and cities take the forest)
  float drought = sst(0.03, 0.22, soil);                                  // dry soil this season
  float cT = capTrees(Pm, TmC)*(1.0 - 0.7*foot), cG = min(1.0, capGrass(Pm, TmC)*(1.0 - 0.6*V.x)*(1.0 + 0.4*foot) + 0.25*foot*capTrees(Pm, TmC));   // farmland is crops and pasture, not bare ground: it still transpires
  // trees: seeds come from this cell and its neighbours; growth ~150 days, dieback ~45 days (faster in drought)
  float seed = clamp(2.5*V.x + 1.2*max(V0.x, max(V1.x, V2.x)) + 0.015, 0.0, 1.0);
  float tr = V.x + dd*(cT > V.x ? seed*drought*(cT - V.x)/150.0 : (cT - V.x)*(1.0 + 1.5*(1.0-drought))/110.0);
  float gr = V.y + dd*(cG - V.y)/(cG > V.y ? 18.0 : 30.0);
  // leaf-out: green in the warm, moist season, brown or bare in winter and drought (12-day memory)
  float leafT = sst(268.0, 281.0, Ts)*sst(0.03, 0.2, soil);
  float leaf = V.w + (leafT - V.w)*clamp(dd/12.0, 0.0, 1.0);
  tr = clamp(tr, 0.0, 1.0); gr = clamp(gr, 0.0, 1.0);
  float veg = min(1.0, tr*(0.6 + 0.4*leaf) + 0.65*gr*leaf);
  oE = vec4(Tm, Pm, veg, tr);
  oV = vec4(tr, gr, Tf, leaf);
}`;

/* ── diagnostics: vorticity and frontal parameter ── */
const GLSL_DIAG0 = GLSL_HEAD + GLSL_SIMLIB + `
uniform sampler2D tA; uniform isampler2D tNbr;
layout(location=0) out vec4 oD;
float thf(ivec2 c){ vec4 A = texelFetch(tA, c, 0); return A.x + 0.6*A.w; }
void main(){
  ivec2 fc = ivec2(gl_FragCoord.xy); int idx = fc.y*(uMask+1) + fc.x;
  if(idx >= uN){ oD = vec4(0); return; }
  ivec4 nb = texelFetch(tNbr, fc, 0);
  float t = 0.4*thf(fc) + 0.2*(thf(cuv(nb.x)) + thf(cuv(nb.y)) + thf(cuv(nb.z)));
  oD = vec4(t, 0.0, 0.0, 0.0);
}`;
const GLSL_DIAG1 = GLSL_HEAD + GLSL_SIMLIB + `
uniform sampler2D tPos, tG0, tG1, tA, tB, tC, tTh;
uniform isampler2D tNbr;
layout(location=0) out vec4 oD;
void main(){
  ivec2 fc = ivec2(gl_FragCoord.xy); int idx = fc.y*(uMask+1) + fc.x;
  if(idx >= uN){ oD = vec4(0); return; }
  ivec4 nb = texelFetch(tNbr, fc, 0);
  ivec2 u0 = cuv(nb.x), u1 = cuv(nb.y), u2 = cuv(nb.z);
  vec3 p = texelFetch(tPos, fc, 0).xyz;
  vec3 g0 = texelFetch(tG0, fc, 0).xyz, g1 = texelFetch(tG1, fc, 0).xyz, g2 = -g0-g1;
  vec4 A0 = texelFetch(tA, u0, 0), A1 = texelFetch(tA, u1, 0), A2 = texelFetch(tA, u2, 0);
  vec3 V10 = texelFetch(tB, u0, 0).xyz, V11 = texelFetch(tB, u1, 0).xyz, V12 = texelFetch(tB, u2, 0).xyz;
  vec3 V30 = texelFetch(tC, u0, 0).xyz, V31 = texelFetch(tC, u1, 0).xyz, V32 = texelFetch(tC, u2, 0).xyz;
  float z1 = (dot(V10, cross(p,g0)) + dot(V11, cross(p,g1)) + dot(V12, cross(p,g2)))/RE;
  float z3 = (dot(V30, cross(p,g0)) + dot(V31, cross(p,g1)) + dot(V32, cross(p,g2)))/RE;
  float th0 = texelFetch(tTh, u0, 0).x, th1 = texelFetch(tTh, u1, 0).x, th2 = texelFetch(tTh, u2, 0).x;
  vec3 gth = (th0*g0 + th1*g1 + th2*g2)/RE;
  float G = length(gth)*1e5;                       // K per 100 km
  oD = vec4(z1, z3, G, 0.0);
}`;
const GLSL_DIAG2 = GLSL_HEAD + GLSL_SIMLIB + `
uniform sampler2D tPos, tG0, tG1, tA, tB, tD, tTh;
uniform isampler2D tNbr;
layout(location=0) out vec4 oD;
void main(){
  ivec2 fc = ivec2(gl_FragCoord.xy); int idx = fc.y*(uMask+1) + fc.x;
  if(idx >= uN){ oD = vec4(0); return; }
  ivec4 nb = texelFetch(tNbr, fc, 0);
  ivec2 u0 = cuv(nb.x), u1 = cuv(nb.y), u2 = cuv(nb.z);
  vec4 P = texelFetch(tPos, fc, 0), P0 = texelFetch(tPos, u0, 0), P1 = texelFetch(tPos, u1, 0), P2 = texelFetch(tPos, u2, 0);
  vec3 p = P.xyz;
  vec3 e0 = proj(P0.xyz-p, p), e1 = proj(P1.xyz-p, p), e2 = proj(P2.xyz-p, p);
  vec3 g0 = texelFetch(tG0, fc, 0).xyz, g1 = texelFetch(tG1, fc, 0).xyz, g2 = -g0-g1;
  vec4 A = texelFetch(tA, fc, 0), A0 = texelFetch(tA, u0, 0), A1 = texelFetch(tA, u1, 0), A2 = texelFetch(tA, u2, 0);
  vec4 D = texelFetch(tD, fc, 0); float G0 = texelFetch(tD, u0, 0).z, G1 = texelFetch(tD, u1, 0).z, G2 = texelFetch(tD, u2, 0).z;
  vec3 V1 = texelFetch(tB, fc, 0).xyz;
  vec3 gth = (texelFetch(tTh,u0,0).x*g0 + texelFetch(tTh,u1,0).x*g1 + texelFetch(tTh,u2,0).x*g2)/RE;
  float gm = length(gth);
  vec3 n = gth/max(gm, 1e-12);
  float s = 0.9*(length(e0)+length(e1)+length(e2))/3.0;
  vec4 wp = slw( n*s, p, e0, e1, e2), wn = slw(-n*s, p, e0, e1, e2);
  float Gp = ad(D.z, G0, G1, G2, wp), Gn = ad(D.z, G0, G1, G2, wn);
  float G = D.z;
  float cyc = D.x*(p.z >= 0.0 ? 1.0 : -1.0)*1.0e5;         // cyclonic shear (1e-5 /s) — fronts sit in troughs
  float core = (G >= Gp && G >= Gn && G > 0.5 && cyc > 0.25) ? 1.0 : 0.0;
  float adv = dot(V1, n);                           // >0: wind blows toward the warm side → cold front
  oD = vec4(G*core, clamp(adv/8.0, -1.0, 1.0), G, core);
}`;

/* ── global mean of surface pressure (mass fixer): chained block reductions ── */
const GLSL_RED0 = GLSL_HEAD + GLSL_SIMLIB + `
uniform sampler2D tA, tG0, tRD; uniform int uBlock; uniform ivec2 uInSize;
layout(location=0) out vec4 o;
void main(){
  ivec2 oc = ivec2(gl_FragCoord.xy); vec4 s = vec4(0.0);
  for(int j=0;j<uBlock;j++) for(int i=0;i<uBlock;i++){
    ivec2 c = oc*uBlock + ivec2(i,j);
    if(c.x < uInSize.x && c.y < uInSize.y && (c.y*(uMask+1)+c.x) < uN){
      float a = texelFetch(tG0, c, 0).w; vec2 d = texelFetch(tRD, c, 0).xy;
      s += vec4(exp(texelFetch(tA, c, 0).z)*a, a, d.x*a, d.y*a);
    }
  }
  o = s;
}`;
const GLSL_RED = GLSL_HEAD + `
uniform sampler2D tIn; uniform int uBlock; uniform ivec2 uInSize;
layout(location=0) out vec4 o;
void main(){
  ivec2 oc = ivec2(gl_FragCoord.xy); vec4 s = vec4(0.0);
  for(int j=0;j<uBlock;j++) for(int i=0;i<uBlock;i++){ ivec2 c = oc*uBlock + ivec2(i,j); if(c.x < uInSize.x && c.y < uInSize.y) s += texelFetch(tIn, c, 0); }
  o = s;
}`;

/* ── zonal-mean scatter: additive point splat of (x·a, a) into NB latitude bins ── */
const GLSL_ZVS = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D tA, tG0, tPos, tB, tC; uniform int uMask, uShift, uN; uniform float uNB;
out vec4 vV; out vec4 vV2;
void main(){
  int i = gl_VertexID; ivec2 c = ivec2(i & uMask, i >> uShift);
  float a = texelFetch(tG0, c, 0).w; float z = texelFetch(tPos, c, 0).z;
  float b = floor((asin(clamp(z,-1.0,1.0))/3.14159265 + 0.5)*uNB); b = min(b, uNB-1.0);
  float x = texelFetch(tA, c, 0).z;
  vec3 p = texelFetch(tPos, c, 0).xyz; vec2 eh = vec2(-p.y, p.x)/max(length(p.xy), 1e-4);
  float u1 = dot(texelFetch(tB, c, 0).xy, eh), u3 = dot(texelFetch(tC, c, 0).xy, eh);
  vV = vec4(x*a, a, u1*a, u3*a);
  // lower-level poleward wind and temperature: the zonal eddy heat flux [v'T'] that drives waves up into the stratosphere
  vec3 nr = vec3(-p.z*p.x, -p.z*p.y, 1.0-p.z*p.z); nr /= max(length(nr), 1e-4);
  float vp = dot(texelFetch(tB, c, 0).xyz, nr)*(p.z >= 0.0 ? 1.0 : -1.0), T1 = texelFetch(tA, c, 0).x - 250.0;
  vV2 = vec4(vp*a, T1*a, vp*T1*a, T1*T1*a);
  gl_Position = vec4((b+0.5)/uNB*2.0-1.0, 0.0, 0.0, 1.0); gl_PointSize = 1.0;
}`;
const GLSL_ZFS = `#version 300 es
precision highp float; in vec4 vV; in vec4 vV2; layout(location=0) out vec4 o; layout(location=1) out vec4 o2; void main(){ o = vV; o2 = vV2; }`;

/* ── stratospheric polar vortex, one texel per hemisphere: (Us vortex wind, dTp polar warming, Fs smoothed wave flux, U3 tropospheric 55–70° wind)
   Radiation spins the vortex up in winter; upward-propagating planetary waves (measured as the eddy heat flux at 50–72°) brake it.
   A weaker vortex lets more wave activity in (positive feedback), so a strong burst of waves can make it collapse suddenly:
   a sudden stratospheric warming. Waves cannot enter easterlies, so the collapse ends and radiation slowly rebuilds the vortex. ── */
const GLSL_STRAT = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D tZon, tZon2, tSt; uniform float uNB, uDt, uSD, uKick, uRamp, uDay; uniform vec4 uSP, uSP2;
layout(location=0) out vec4 o;
float h1(float x){ return fract(sin(x*12.9898 + 4.1414)*43758.5453); }
void main(){
  int h = int(gl_FragCoord.x), row = int(gl_FragCoord.y); float sg = h == 0 ? 1.0 : -1.0;
  float F = 0.0, W = 0.0, U = 0.0, WU = 0.0;
  for(int b = 0; b < 256; b++){
    if(float(b) >= uNB) break;
    float lat = ((float(b)+0.5)/uNB - 0.5)*180.0*sg;
    vec4 z = texelFetch(tZon, ivec2(b,0), 0), z2 = texelFetch(tZon2, ivec2(b,0), 0);
    if(z.y <= 0.0) continue;
    if(lat > 50.0 && lat < 72.0){ float T = z2.y/z.y; F += max(z2.w/z.y - T*T, 0.0)*z.y; W += z.y; }   // planetary-wave amplitude: eddy temperature variance
    if(lat > 55.0 && lat < 70.0){ U += z.w; WU += z.y; }
  }
  F = W > 0.0 ? sqrt(F/W) : 0.0; U = WU > 0.0 ? U/WU : 0.0;      // rms wave amplitude [K]
  vec4 S = texelFetch(tSt, ivec2(h,0), 0), Cl = texelFetch(tSt, ivec2(h,1), 0);   // row 1: (winter wave climatology, its variance, internal noise, lobe phase)
  float Us = S.x, dTp = S.y, Fs = S.z, dd = uDt/86400.0;
  float wn = -sg*uSD/0.3978;                               // +1 midwinter, -1 midsummer
  Fs += (F - Fs)*min(1.0, dd/2.0);
  if(row == 1){
    if(wn > 0.3 && uRamp > 0.0){ Cl.x += (Fs - Cl.x)*min(1.0, dd/40.0); Cl.y += ((Fs - Cl.x)*(Fs - Cl.x) - Cl.y)*min(1.0, dd/40.0); }
    // internal stratospheric variability: red noise, ~4-day memory
    float r1 = max(h1(uDay*3.17 + float(h)*91.7), 1e-6), r2 = h1(uDay*5.31 + float(h)*17.3 + 0.5);
    float gn = sqrt(-2.0*log(r1))*cos(6.2831853*r2);
    Cl.z += -Cl.z*dd/4.0 + sqrt(2.0*dd/4.0)*gn;
    // where the broken vortex's lobes sit: re-picked while the vortex is intact, frozen (and slowly drifting) once it breaks
    if(dTp < 3.0) Cl.w = floor(h1(uDay*0.71 + float(h)*3.3)*2.0 + 1.0)*10.0 + h1(uDay*1.93 + float(h))*6.2831853;
    else Cl.w += dd*0.04;
    o = Cl; return;
  }
  float Urad = 18.0 + 42.0*wn - 1.4*dTp;                  // a warm polar stratosphere cannot hold strong westerlies (thermal wind)
  float G = (Fs - Cl.x)/max(sqrt(Cl.y), 0.15) + Cl.z;      // wave burst (relative to this planet's normal winter) + internal variability
  float P = Us > 0.0 ? clamp(1.3 - Us/70.0, 0.3, 1.3) : 0.0;
  float drag = uRamp*uSP.x*max(G - uSP.y, 0.0)*P*clamp(wn + 0.3, 0.0, 1.0);   // m/s per day
  Us += dd*((Urad - Us)/uSP.z - drag);
  dTp += dd*(uSP.w*drag - dTp/uSP2.x);
  if((uKick > 0.5 && uKick < 1.5 && h == 0) || (uKick > 1.5 && h == 1)){ Us = min(Us, -12.0); dTp = max(dTp, 40.0); }
  o = vec4(Us, max(dTp, 0.0), Fs, U);
}`;
