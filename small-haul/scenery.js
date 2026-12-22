// Turns a generated tile of country into things you can see: ground, water, forest, grass, sky.
{
  const { SIZE, HALF, T: TILE, NT, CELL, clamp, lerp, rng } = PuddleWorld;
  const T = THREE, M = HaulModels;

  // Soft shadow edges with 9 lookups instead of three.js's 16: phones shade a lot of pixels.
  {
    const c = T.ShaderChunk.shadowmap_pars_fragment, a = c.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )'), b = c.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )'), tap = (x, y) => `texture2DCompare(shadowMap,(b+vec2(${x}.5,${y}.5))/shadowMapSize,shadowCoord.z)`;
    const row = y => `((1.-f.x)*${tap('-', y)}+${tap('', y)}+f.x*${tap('1', y)})`;
    if (a > 0 && b > a) T.ShaderChunk.shadowmap_pars_fragment = c.slice(0, a) + `#elif defined( SHADOWMAP_TYPE_PCF_SOFT )
      vec2 b=floor(shadowCoord.xy*shadowMapSize), f=fract(shadowCoord.xy*shadowMapSize);
      shadow=((1.-f.y)*${row('-')}+${row('')}+f.y*${row('1')})*.25;
    ` + c.slice(b);
  }
  // One set of uniforms drives every weather-aware shader.
  const U = {
    uTime: { value: 0 }, uWet: { value: 0 }, uRain: { value: 0 }, uRunoff: { value: 0 },
    uWind: { value: new T.Vector2(0.4, 0.2) }, uCar: { value: new T.Vector4(0, 0, 0, 1) }, uFocus: { value: new T.Vector2() },
    uSkyTop: { value: new T.Color() }, uSkyLow: { value: new T.Color() }, uSun: { value: new T.Vector3(0.5, 0.75, 0.35).normalize() }, uSunCol: { value: new T.Color() },
    uSplat: { value: null }, uState: { value: null }, uFlow: { value: null }, uHeight: { value: null }, uDetail: { value: null },
    uMirror: { value: null }, uMirrorMat: { value: new T.Matrix4() }, uMirrorOn: { value: 0 },
    uNoise: { value: null }, uFill: { value: 0 }, uSoak: { value: 0 }, uFlood: { value: -99 }, uFloodOn: { value: 0 }, uRise: { value: 0 }, uTide: { value: -99 }, uNight: { value: 0 }, uWave: { value: null }, uWin: { value: new T.Vector2() },
  };
  const COMMON = `
    uniform float uTime,uWet,uRain,uRunoff,uFill,uSoak,uFlood,uFloodOn,uTide; uniform vec2 uWind; uniform vec3 uSkyTop,uSkyLow,uSun,uSunCol; uniform vec2 uWin;
    uniform sampler2D uSplat,uState,uFlow,uDetail,uNoise,uWave;
    vec2 mapUv(vec2 p){ return ((p+${HALF.toFixed(1)})/${CELL.toFixed(6)}+.5)/${NT.toFixed(1)}; } // the maps wrap, so any place in the endless tile has its texel
    float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
    float vn(vec2 p){ return texture2D(uNoise,p*.015625).r; } // smooth noise, baked: one lookup
    // waves from the solver around the car: height offset, slope, foam
    vec4 waveAt(vec2 p){ vec2 q=((p+${HALF.toFixed(1)})/${CELL.toFixed(6)}-uWin+.5)/128.; if(max(abs(q.x-.5),abs(q.y-.5))>.5) return vec4(0.); vec4 t=texture2D(uWave,q); return vec4((t.x-.50196)*.6375,(t.yz-.50196)*2.55,t.w); }
    // slope of the water surface: raindrop rings and a breath of wind
    vec2 ripples(vec2 p){
      vec2 g=vec2(0.);
      if(uRain>.02) for(int k=0;k<2;k++){
        vec2 q=p*(k==0?1.7:2.6)+float(k)*7.3, c=floor(q); float r=h21(c+3.1*float(k)), t=fract(uTime*(.9+r*.5)+r*7.);
        vec2 o=c+.25+.5*vec2(h21(c+floor(uTime*(.9+r*.5)+r*7.)),h21(c+9.+floor(uTime*(.9+r*.5)+r*7.))); vec2 d=q-o; float l=length(d)+1e-4;
        float w=exp(-pow((l-t*.55)*13.,2.))*(1.-t)*step(h21(c+1.7),min(1.,uRain*.75)); g+=d/l*w*sin((l-t*.55)*30.)*1.1;
      }
      float a=uTime*1.3; vec2 w=uWind*.03+.006;
      g+=w*vec2(sin(p.x*5.+p.y*3.+a*2.),cos(p.y*6.-p.x*2.+a*1.7));
      return g;
    }
    vec3 skyAt(vec3 d){
      float y=clamp(d.y,0.,1.); vec3 c=mix(uSkyLow,uSkyTop,pow(y,.55));
      vec2 q=d.xz/(y+.35)*1.6+uTime*.012*uWind; float n=vn(q*2.)*.6+vn(q*4.7)*.4;
      c=mix(c,uSkyLow*1.12+.05,smoothstep(.5,.8,n)*.7);
      return c+uSunCol*pow(max(dot(d,uSun),0.),350.)*5.;
    }`;

  function patch(mat, { vertHead = '', vertBody = '', vertNormal = '', fragColor = '', fragRough = '', fragNormal = '', fragOut = '' }) {
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vWN;\n' + vertHead)
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + vertNormal)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vertBody + '\nvW=(modelMatrix*vec4(transformed,1.)).xyz; vWN=normalize(mat3(modelMatrix)*objectNormal);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vWN;\n' + COMMON)
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + fragColor)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + fragRough)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + fragNormal)
        .replace('#include <opaque_fragment>', fragOut + '\n#include <opaque_fragment>');
    };
    return mat;
  }

  // Tiling close-up detail: pebbles (height, tint), fine grain, clods.
  function detailTexture() {
    const S = 512, C = 26, d = new Uint8Array(S * S * 4), r = rng(3), px = [], py = [], tint = [], big = [];
    for (let i = 0; i < C * C; i++) { px.push(r()); py.push(r()); tint.push(r()); big.push(0.75 + r() * 0.5); }
    const tn = (x, y, f) => { // tiling value noise
      const X = (x / S) * f, Y = (y / S) * f, ix = Math.floor(X), iy = Math.floor(Y), u = X - ix, v = Y - iy, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
      const h = (i, j) => PuddleWorld.hash(((i % f) + f) % f + f * 31, ((j % f) + f) % f);
      return lerp(lerp(h(ix, iy), h(ix + 1, iy), a), lerp(h(ix, iy + 1), h(ix + 1, iy + 1), a), b);
    };
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const gx = (x / S) * C, gy = (y / S) * C, ix = Math.floor(gx), iy = Math.floor(gy);
      let a = 9, b = 9, id = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const k = ((iy + j + C) % C) * C + ((ix + i + C) % C), D = Math.hypot(ix + i + px[k] - gx, iy + j + py[k] - gy) / big[k];
        if (D < a) { b = a; a = D; id = k; } else if (D < b) b = D;
      }
      const o = (y * S + x) * 4;
      d[o] = Math.sqrt(clamp((b - a) * 1.7, 0, 1)) * 255; d[o + 1] = tint[id] * 255;
      d[o + 2] = (tn(x, y, 64) * 0.5 + tn(x, y, 128) * 0.5) * 255; d[o + 3] = (tn(x, y, 12) * 0.5 + tn(x, y, 24) * 0.3 + tn(x, y, 48) * 0.2) * 255;
    }
    const t = new T.DataTexture(d, S, S, T.RGBAFormat); t.wrapS = t.wrapT = T.RepeatWrapping; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.anisotropy = 4; t.needsUpdate = true;
    return t;
  }

  // The noise the shaders lean on: 64 x 64 random values with smooth blends between them, tiling.
  function noiseTexture() {
    const S = 256, d = new Uint8Array(S * S * 4), r = rng(9), v = Float32Array.from({ length: 4096 }, r), e = t => t * t * (3 - 2 * t);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const X = (x + 0.5) / 4, Y = (y + 0.5) / 4, i = X | 0, j = Y | 0, a = e(X - i), at = (p, q) => v[(q & 63) * 64 + (p & 63)];
      d[(y * S + x) * 4] = lerp(lerp(at(i, j), at(i + 1, j), a), lerp(at(i, j + 1), at(i + 1, j + 1), a), e(Y - j)) * 255;
    }
    const v0 = (x, y) => d[((y & 255) * S + (x & 255)) * 4]; // slope of the noise in g,b: ripples need it
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const o = (y * S + x) * 4; d[o + 1] = clamp(128 + (v0(x + 1, y) - v0(x - 1, y)), 0, 255); d[o + 2] = clamp(128 + (v0(x, y + 1) - v0(x, y - 1)), 0, 255); }
    const t = new T.DataTexture(d, S, S, T.RGBAFormat); t.wrapS = t.wrapT = T.RepeatWrapping; t.minFilter = t.magFilter = T.LinearFilter; t.needsUpdate = true;
    return t;
  }

  // Ground and water share one mesh that follows the camera, fine underfoot and coarser with distance.
  // Its corners read their height from the wrapping maps; `edge` hides the joins between finenesses.
  const GRID = `attribute vec2 edge; uniform highp sampler2D uHeight;
      ivec2 wrap(ivec2 c){ return ((c%${NT})+${NT})%${NT}; }
      ivec2 cellOf(vec2 p){ return ivec2(floor((p+${HALF.toFixed(1)})/${CELL.toFixed(8)}+.5)); }
      float hAt(ivec2 c){ return texelFetch(uHeight,wrap(c),0).r; }
      float groundAt(ivec2 c){ ivec2 e=ivec2(edge); return (hAt(c+e)+hAt(c-e))*.5; }`;

  const groundMaterial = patch(new T.MeshStandardMaterial({ roughness: 1 }), {
    vertHead: GRID, vertBody: 'transformed.y=groundAt(cellOf((modelMatrix*vec4(position,1.)).xz));',
    fragColor: `
      vec2 P=vW.xz, uvM=mapUv(P);
      vec4 sp=texture2D(uSplat,uvM), st=texture2D(uState,uvM), fl=texture2D(uFlow,uvM);
      vec4 dt=texture2D(uDetail,P*.56), dt2=texture2D(uDetail,P*.13+.3); vec4 dg=texture2D(uDetail,P*1.55+.17); dg.rg=mix(dg.rg,vec2(.62,.5),smoothstep(9.,34.,distance(cameraPosition,vW)));
      float sand=sp.r,dirt=sp.g,grav=sp.b; float wob=(dt.a-.5)*.7;
      sand=smoothstep(.3,.7,sand+wob); dirt=smoothstep(.3,.7,dirt+wob*.9); grav=smoothstep(.32,.62,grav+(dg.r-.5)*.5);
      float big=vn(P*.13)*.6+vn(P*.37+9.)*.4;
      vec3 cg=mix(vec3(.085,.12,.04),vec3(.19,.215,.085),big); cg=mix(cg,vec3(.3,.265,.13),smoothstep(.5,.85,vn(P*.2+40.))*.6); cg=mix(cg,vec3(.13,.09,.055),smoothstep(.6,.85,vn(P*.5+70.))*.55); cg*=.72+dt.b*.35+dt2.a*.3;
      vec3 cs=mix(vec3(.46,.35,.22),vec3(.6,.48,.32),dt2.a); cs*=.86+dt.b*.26;
      vec3 cd=mix(vec3(.19,.125,.075),vec3(.34,.24,.15),dt.a*.6+dt2.a*.4); cd*=.75+dt.b*.42; cd=mix(cd,vec3(.36,.31,.25)*(.6+dg.g*.6),smoothstep(.8,.9,dg.g)*smoothstep(.45,.7,dg.r));
      vec3 cr=mix(vec3(.25,.235,.21),vec3(.42,.4,.365),dg.g); cr=mix(cr,vec3(.36,.27,.2),step(.8,dg.g)*.5); cr*=(.5+.6*dg.r)*(.72+dt.b*.3+dt2.a*.3); cr=mix(cr,cd,smoothstep(.45,.75,dt2.a+wob*.3)*.35);
      // steep faces show bare earth
      vec3 WN=vec3(st.r*2.-1.00392,0.,st.g*2.-1.00392); WN.y=sqrt(max(.05,1.-dot(WN,WN))); float slope=1.-WN.y; vec3 grass=mix(cg,cd*.9,smoothstep(.13,.3,slope+wob*.12));
      vec3 col=mix(grass,cs,sand); col=mix(col,cd,dirt); col=mix(col,cr,grav);
      float gully=fl.b; col=mix(col,mix(cd,cr,.5)*.95,smoothstep(.45,.85,gully+wob*.3)*(1.-grav)*(1.-sand*.4)*.85); float bed=smoothstep(.72,.95,gully+wob*.35)*(1.-dirt*.7); col=mix(col,cr*vec3(.92,.9,.8),bed*.85);
      float tr=st.b; col*=1.-tr*mix(.34,.2,sand);
      float damp=max(max(uWet*(.75+.25*dt2.a),smoothstep(-.03,.03,sp.a*.6-(1.-uSoak)*.5)*step(.01,sp.a)*step(.01,uSoak)),smoothstep(-.35,-.72,vW.y)*step(.5,sand));
      col*=mix(1.,mix(.66,.5,dirt),damp);
      // under water, and just above the waterline, the ground is soaked dark
      float silt=smoothstep(.02,-.06,vW.y-uTide+(dt2.a-.5)*.12); col=mix(col,vec3(.3,.225,.14)*(.75+dt.b*.4),silt*.5*(1.-grav*.5)); damp=max(damp,silt*.9); // a flood leaves mud up to its high-water mark
      float under=max(smoothstep(.0,.05,sp.a*.6-(1.-uFill)*.5),smoothstep(-.02,.03,fl.a*.6-.1-(1.-uRunoff)*.3)*step(.01,fl.a)); under=max(under,smoothstep(.03,-.03,vW.y-uFlood)); damp=max(damp,under); col*=1.-under*.28;
      diffuseColor.rgb=col;`,
    fragRough: `roughnessFactor=mix(mix(.96,mix(.62,.42,dirt+grav*.5),damp),.3,under);`,
    fragNormal: `
      { vec2 e=vec2(.012,0.); float mixG=max(grav,bed); vec2 Pn=mixG>.5?P*1.55+.17:P*.56; vec4 ax=texture2D(uDetail,Pn+e.xy), ay=texture2D(uDetail,Pn+e.yx);
        float nf=mix(1.,.15,smoothstep(8.,30.,distance(cameraPosition,vW))), k0=mixG>.5?mix(dt.a,texture2D(uDetail,Pn).r,mixG):mix(dt.a,dt.r,mixG);
        vec2 g=vec2(dot(vec2(ax.r,ax.a),vec2(mixG,1.-mixG))-k0,dot(vec2(ay.r,ay.a),vec2(mixG,1.-mixG))-k0)*mix(mix(.7,1.5,dirt),.6,grav)*nf;
        float rp=P.x*2.1+P.y*6.5+(dt2.a-.5)*14.; g+=sand*(1.-tr)*(1.-damp*.6)*cos(rp)*vec2(.05,.16);
        float px=1./${NT.toFixed(1)}; g-=vec2(texture2D(uState,uvM+vec2(px,0.)).a-texture2D(uState,uvM-vec2(px,0.)).a,texture2D(uState,uvM+vec2(0.,px)).a-texture2D(uState,uvM-vec2(0.,px)).a)*.55;
        vec3 nw=normalize(WN-vec3(g.x,0.,g.y)*.75);
        normal=normalize((viewMatrix*vec4(nw,0.)).xyz); }`,
    fragOut: `
      { vec3 V=normalize(cameraPosition-vW), Nw=normalize((vec4(normal,0.)*viewMatrix).xyz); float f=pow(1.-max(dot(V,Nw),0.),3.);
        vec3 R=reflect(-V,Nw); R.y=abs(R.y); float amt=damp*(1.-under)*(1.-grav*.4)*f*.22;
        outgoingLight=mix(outgoingLight,skyAt(R),clamp(amt,0.,.95)); }`,
  });

  // What the water mirrors: the sky, plus the car, plants and houses from the reflection pass.
  const MIRROR = `uniform sampler2D uMirror; uniform mat4 uMirrorMat; uniform float uMirrorOn;
    vec3 mirrored(vec3 R, vec2 bend){ vec3 s=skyAt(R); vec4 q=uMirrorMat*vec4(vW,1.); vec2 u=q.xy/q.w+bend; vec4 m=texture2D(uMirror,u); vec2 e=smoothstep(vec2(0.),vec2(.04),u)*smoothstep(vec2(0.),vec2(.04),1.-u); return mix(s,m.rgb,m.a*uMirrorOn*e.x*e.y); }`;
  const withVarying = (mat, decl) => { const base = mat.onBeforeCompile; mat.onBeforeCompile = sh => { base(sh); sh.fragmentShader = sh.fragmentShader.replace('varying vec3 vWN;', 'varying vec3 vWN; ' + decl).replace(COMMON_END, COMMON_END + MIRROR); }; mat.customProgramCacheKey = () => decl; return mat; };
  const COMMON_END = 'pow(max(dot(d,uSun),0.),350.)*5.;\n    }';

  const WAVE_V = `float waveY(vec2 p){ vec2 q=((p+${HALF.toFixed(1)})/${CELL.toFixed(6)}-uWin+.5)/128.; return max(abs(q.x-.5),abs(q.y-.5))>.5?0.:(texture2D(uWave,q).x-.50196)*.6375; }`;

  // Standing and running water is its own surface. Each vertex floats at the simulated water level;
  // on dry land next to water it takes its neighbours' level, which is below ground there, so the
  // shoreline is simply where the flat water meets the rising bank.
  const waterMaterial = withVarying(patch(new T.MeshStandardMaterial({ transparent: true, roughness: 0.08, depthWrite: false }), {
    vertHead: `${GRID} varying float vD; varying float vRun; varying float vFl; uniform sampler2D uSplat,uFlow,uWave; uniform float uRunoff,uFill,uFlood; uniform vec2 uWin; ${WAVE_V}`,
    vertBody: `{ vec2 g=(modelMatrix*vec4(position,1.)).xz; ivec2 c=cellOf(g); float sum=0.,n=0., here=groundAt(c), dry=(1.-uFill)*.5;
        for(int z=-1;z<=1;z++) for(int x=-1;x<=1;x++){ ivec2 i=wrap(c+ivec2(x,z)); float w=texelFetch(uSplat,i,0).a*.6-dry; if(w>.012){ float k=(x==0&&z==0)?3.:1.; k*=smoothstep(.012,.05,w)+.05; sum+=(texelFetch(uHeight,i,0).r+w)*k; n+=k; } }
        // a stream's surface is known even under its banks, so its edge is a clean line
        float brim=texelFetch(uFlow,wrap(c),0).a, run=brim>0.?brim*.6-.1-(1.-uRunoff)*.3:-.12; float level=max(n>0.?sum/n:here-.12,here+max(run,-.12)); vRun=run; n+=step(.0,run); if(run<=0.&&level>here&&texelFetch(uSplat,wrap(c),0).a*.6-dry<.012) level=here-.03; /* a dry spot just downhill: the sheet must not hang over it */
        // flood water: one level sheet, simply higher than whatever else is here
        vFl=smoothstep(-.01,.02,uFlood-level); if(uFlood>level||(uFlood>-90.&&n<.5&&brim<=0.&&here-uFlood<2.)){ level=uFlood; vFl=1.; n=1.; } // and it runs on flat inside the bank
        level+=waveY(g)*step(.5,n); vD=max(level-here,-.12); transformed.y=level; }`,
    fragColor: `vec2 P=vW.xz, uvM=mapUv(P); vec4 fl=texture2D(uFlow,uvM), sp=texture2D(uSplat,uvM), dt=texture2D(uDetail,P*.56);
      float d=vD+(dt.a-.5)*.022; float run=smoothstep(-.02,.03,vRun); vec2 vel=(fl.rg-.50196)*9.; float spd=length(vel);
      vec3 deep=mix(vec3(.105,.072,.042),vec3(.12,.115,.1),sp.b); deep=mix(deep,vec3(.085,.1,.075),run); deep=mix(deep,vec3(.17,.125,.075)*(.85+.3*vn(P*.3+uTime*.05)),vFl);
      // the current carries its ripples along: two copies drift downstream and fade into each other
      float foam=0.; vec2 flowG=vec2(0.); if(run>.01){ float t0=fract(uTime*.7), t1=fract(uTime*.7+.5), k=abs(t0*2.-1.); vec2 o=vel*1.35;
        vec4 a0=texture2D(uNoise,(P-o*(t0-.5))*.034), a1=texture2D(uNoise,(P-o*(t1-.5))*.034+.37), b0=texture2D(uNoise,(P-o*(t0-.5))*.093+.11), b1=texture2D(uNoise,(P-o*(t1-.5))*.093+.71);
        vec4 A=mix(a0,a1,k), B=mix(b0,b1,k); flowG=((A.gb-.50196)*.9+(B.gb-.50196)*.8)*(.35+spd*.28)*run; float rough=A.r*.5+B.r*.5;
        foam=smoothstep(.62,.9,rough+(spd-1.5)*.13)*smoothstep(1.1,2.3,spd)*run; foam=max(foam,smoothstep(.055,.0,d)*smoothstep(.45,.7,rough)*.55*run); }
      vec4 wv=waveAt(P); foam=max(foam,smoothstep(.12,.75,wv.w*(.45+vn(P*5.+uTime*.6)*.9))*.75);
      if(vFl>.01){ vec2 o=uWind*uTime*.05; float a=vn(P*.55-o), b=vn(P*1.9-o*2.); foam=max(foam,(smoothstep(.09,.0,d)*smoothstep(.35,.7,b)*.6+smoothstep(.035,.0,abs(a-.52))*smoothstep(.5,.8,b)*.4)*vFl); } // scum along the edge, streaks in the open
      diffuseColor.rgb=mix(deep,vec3(.75,.73,.66),foam*.7); float body=smoothstep(.0,.3,d); diffuseColor.a=smoothstep(.0,.014,d)*mix(.3,mix(.93,.72,run),sqrt(body)); diffuseColor.a=max(diffuseColor.a,foam*.6*smoothstep(0.,.014,d)); float show=mix(1.,uFloodOn,vFl); show*=smoothstep(.8,.93,abs(normalize(cross(dFdx(vW),dFdy(vW))).y)); // no curtains where two levels meet at a ledge`,
    fragNormal: `vec2 rg=ripples(P)*.55+wv.yz*.8; rg+=flowG; normal=normalize((viewMatrix*vec4(normalize(vec3(-rg.x,1.,-rg.y)),0.)).xyz);`,
    fragOut: `{ vec3 V=normalize(cameraPosition-vW), Nw=normalize(vec3(-rg.x,1.,-rg.y)); vec3 R=reflect(-V,Nw); R.y=abs(R.y); float f=.05+.95*pow(1.-max(dot(V,Nw),0.),4.); f=clamp(f*1.5+.1,0.,.95)*(1.-foam*.7)*(1.-run*.3); float shore=smoothstep(.0,.014,d);
        vec3 M=mirrored(R,rg*vec2(.05,.09)); outgoingLight=mix(outgoingLight*diffuseColor.a,M,f*shore); diffuseColor.a=mix(diffuseColor.a,1.,f*shore); outgoingLight/=max(diffuseColor.a,.02); diffuseColor.a*=show; }`,
  }), 'varying float vD; varying float vRun; varying float vFl;');

  const pondMaterial = withVarying(patch(new T.MeshStandardMaterial({ transparent: true, roughness: 0.1, color: 0x2f6f70, depthWrite: false }), {
    vertHead: 'attribute float depth; varying float vD; uniform float uRise; uniform sampler2D uWave; uniform vec2 uWin; ' + WAVE_V, vertBody: 'float wy=waveY(position.xz)*smoothstep(0.,.1,depth+uRise); vD=depth+uRise+wy; transformed.y+=uRise+wy;',
    fragColor: `float sh=smoothstep(0.,.75,vD); diffuseColor.rgb=mix(vec3(.2,.34,.27),vec3(.03,.14,.17),sh);
      float lap=sin(vD*38.-uTime*1.6+vn(vW.xz*1.4)*5.); float rim=smoothstep(.13,.0,vD)*smoothstep(.3,1.,lap); vec4 wv=waveAt(vW.xz); rim=max(rim,smoothstep(.12,.75,wv.w*(.45+vn(vW.xz*5.+uTime*.6)*.9))*1.2); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.85),rim*.6);
      diffuseColor.a=smoothstep(-.005,.05,vD)*mix(.5,.93,sh)*(1.-uFloodOn); // in a flood the big sheet takes over`,
    fragNormal: `{ vec2 rg=ripples(vW.xz)*1.2+(vec2(vn(vW.xz*1.3+uTime*.5),vn(vW.xz*1.3-uTime*.45+8.))-.5)*(.1+.05*length(uWind))+wv.yz; normal=normalize((viewMatrix*vec4(normalize(vec3(-rg.x,1.,-rg.y)),0.)).xyz); }`,
    fragOut: `{ vec3 V=normalize(cameraPosition-vW), Nw=normalize((vec4(normal,0.)*viewMatrix).xyz); vec3 R=reflect(-V,Nw); R.y=abs(R.y); float f=pow(1.-max(dot(V,Nw),0.),3.); outgoingLight=mix(outgoingLight,mirrored(R,Nw.xz*vec2(.05,.09)),.25+.65*f); }`,
  }), 'varying float vD;');
  const SWAY = `uniform float uTime; uniform vec2 uWind; uniform vec4 uCar;
    vec2 swayAt(vec2 p,float h){ float g=sin(uTime*1.7+p.x*.35+p.y*.27)*.5+.5; vec2 w=uWind*(.045+.05*g)+vec2(sin(uTime*2.9+p.x*2.),cos(uTime*2.3+p.y*2.))*.018*(1.+length(uWind)*.25);
      vec2 d=p-uCar.xy; float l=length(d)+1e-3; return w*h*h/(1.+.25*h)+d/l*smoothstep(1.5,.5,l)*uCar.w*min(h,.9)*.95; }`;
  const plantMaterial = patch(new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }), {
    vertHead: SWAY,
    vertBody: `#ifdef USE_INSTANCING
      { vec4 r=instanceMatrix*vec4(0.,0.,0.,1.); float s=length(instanceMatrix[1].xyz); vec2 b=swayAt(r.xz,position.y*s); mat3 im=mat3(instanceMatrix); transformed.xyz+=(transpose(im)*vec3(b.x,-dot(b,b)*.25,b.y))/(s*s); }
      #endif`,
  });
  { const base = plantMaterial.onBeforeCompile; plantMaterial.onBeforeCompile = sh => { base(sh); sh.fragmentShader = sh.fragmentShader.replace(COMMON, ''); }; }

  // Lawn: a patch of tufts that follows the camera, planted by reading the ground maps on the GPU.
  function makeLawn(count, span) {
    const g = new T.InstancedBufferGeometry(), t = M.tuftGeometry(), r = rng(77), a = new Float32Array(count * 4);
    for (const k of ['position', 'normal', 'color']) g.setAttribute(k, t.attributes[k]);
    for (let i = 0; i < count * 4; i++) a[i] = r();
    g.setAttribute('seed', new T.InstancedBufferAttribute(a, 4)); g.instanceCount = count;
    const mat = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
        attribute vec4 seed; uniform vec2 uFocus; uniform float uWet; uniform highp sampler2D uHeight; uniform sampler2D uSplat,uState,uFlow; ${SWAY}
        float hf(vec2 p){ vec2 q=(p+${HALF.toFixed(1)})/${CELL.toFixed(8)}, b=floor(q), f=q-b; ivec2 i=((ivec2(b)%${NT})+${NT})%${NT}, j=(i+1)%${NT};
          return mix(mix(texelFetch(uHeight,i,0).r,texelFetch(uHeight,ivec2(j.x,i.y),0).r,f.x),mix(texelFetch(uHeight,ivec2(i.x,j.y),0).r,texelFetch(uHeight,j,0).r,f.x),f.y); }`)
        .replace('#include <color_vertex>', `#include <color_vertex>
          vec2 hm=uFocus+(fract(seed.xy-uFocus/${span.toFixed(1)})-.5)*${span.toFixed(1)}; vec2 uvm=((hm+${HALF.toFixed(1)})/${CELL.toFixed(6)}+.5)/${NT.toFixed(1)};
          vec4 sp=texture2D(uSplat,uvm);
          float gr=smoothstep(.45,.1,sp.r+sp.g+sp.b); float flat_=texture2D(uState,uvm).b; float gully=texture2D(uFlow,uvm).b;
          float edge=smoothstep(.5,.4,length(hm-uFocus)/${span.toFixed(1)}); float size=gr*edge*(.6+seed.z*.8)*(1.-smoothstep(.45,.7,gully)*.85);
          float tone=sin(hm.x*.21)*sin(hm.y*.17+1.); vColor*=mix(vec3(.82,.92,.8),vec3(1.12,1.04,.85),tone*.5+.5)*(.85+seed.w*.3)*mix(1.,.68,uWet);`)
        .replace('#include <begin_vertex>', `
          float ca=cos(seed.w*6.28), sa=sin(seed.w*6.28); vec3 q=position*size; q.xz=mat2(ca,-sa,sa,ca)*q.xz; float hh=q.y; q.y*=1.-flat_*.75;
          vec2 b=swayAt(hm,hh)*1.5; vec3 transformed=vec3(hm.x+q.x+b.x,hf(hm)-.03+q.y-dot(b,b)*.5,hm.y+q.z+b.y); if(size<.05) transformed=vec3(0.,-90.,0.);`);
      // both faces of a blade catch the light like the lawn under it
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize(vNormal);');
    };
    const m = new T.Mesh(g, mat); m.frustumCulled = false; m.receiveShadow = true;
    return m;
  }

  const dome = new T.Mesh(new T.SphereGeometry(300, 24, 16), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, uniforms: U, vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 d; uniform float uNight; ${COMMON} void main(){ vec3 n=normalize(d); vec3 c=skyAt(vec3(n.x,max(n.y,0.),n.z)); c=mix(c,uSkyLow*.86,smoothstep(0.,-.5,n.y)); if(uNight>.05&&n.y>0.){ vec3 a=abs(n); vec2 p=(a.y>max(a.x,a.z)?n.xz/a.y:a.x>a.z?n.yz/a.x+3.:n.xy/a.z+7.)*70.; vec2 i=floor(p), f=fract(p)-.5; float r=h21(i); c+=step(.965,r)*smoothstep(.22,.02,length(f+(vec2(h21(i+3.),h21(i+9.))-.5)*.5))*(.25+.75*fract(r*91.))*uNight*smoothstep(.02,.3,n.y); } gl_FragColor=vec4(c,1.); }`,
  }));
  dome.renderOrder = 3; // after everything solid, so only visible sky gets shaded

  // The windscreen: beads that land and slide, cleared by two sweeping blades, plus the mud that
  // splashes up. All drawn as light on glass, so it costs one thin layer.
  const makeGlass = () => new T.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: true, side: T.DoubleSide,
    uniforms: { ...U, uWipe: { value: new T.Vector4(0, 0, 0, 0) }, uMud: { value: 0 }, uSpray: { value: 0 }, uLit: { value: 1 }, uMist: { value: 0 } },
    vertexShader: 'varying vec2 q; void main(){ q=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 q; uniform vec4 uWipe; uniform float uMud,uSpray,uLit,uMist; ${COMMON}
      // how long ago (0 to 1) a blade last crossed this point; 1 where none reaches
      float swept(vec2 p,float px,float a,float d){ vec2 v=p-vec2(px,-.265); float r=length(v), an=atan(v.x,v.y); if(r<.075||r>.4||an<-1.25||an>.32) return 1.; float g=(an-a)*d; return g<0.?clamp(-g/1.6,0.,1.)*.45:.45+.45*clamp(g/1.6,0.,1.); }
      void main(){ float on=clamp(uRain*.7+uSpray,0.,1.6), age=min(swept(q,-.4,uWipe.x,uWipe.y),swept(q,.1,uWipe.x,uWipe.y)); if(uWipe.z<.5) age=1.;
        float clear=mix(1.,smoothstep(.05,1.,age)*(age<1.?.28:1.),uWipe.z); vec3 c=vec3(0.); float a=0.;
        if(on>.02) for(int k=0;k<2;k++){ float S=k==0?34.:19.; vec2 g=q*S; float col=floor(g.x), slip=k==0?0.:uTime*(.5+h21(vec2(col,3.))*1.5)*step(.5,h21(vec2(col,8.))); g.y+=slip+h21(vec2(col,1.))*9.; vec2 i=floor(g), f=fract(g)-.5; float r=h21(i+float(k)*31.), life=k==0?fract(uTime*.13*(.6+r)+r*9.):.4;
          vec2 o=(vec2(h21(i+5.),h21(i+11.))-.5)*.55, d=f-o; d.y*=k==0?1.:.72; float R=(.1+.17*fract(r*37.))*smoothstep(0.,.12,life)*smoothstep(1.,.75,life)*step(r,min(1.,on*.75)*clear); if(R>.02){ float l=length(d)/R; if(l<1.){ float rim=smoothstep(.45,1.,l); vec2 n=d/R; float hi=smoothstep(.55,.1,length(n-vec2(.28,.42)))+.5*smoothstep(.35,0.,length(n+vec2(.1,.62))); vec3 w=mix(uSkyLow*1.05,uSkyTop*.45,smoothstep(-.6,.8,n.y)); c=w*(1.-rim*.55)+hi*uSkyLow*.9; a=max(a,(.34+.3*rim+hi*.5)*smoothstep(1.,.88,l)); } } }
        float film=on*clear*.1; a=max(a,film); if(a<=film) c=uSkyLow*.8;
        float dirt=smoothstep(.62,.95,vn(q*22.+3.)*.5+vn(q*61.)*.5+uMud*.42-(1.-smoothstep(.1,1.,uWipe.z>.5?age:1.))*.4+max(0.,-q.y-.12)*.5)*min(1.,uMud*1.6+.12); c=mix(c,vec3(.2,.135,.08)*uLit,dirt*step(.001,dirt)); a=max(a,dirt*.82);
        float edge=smoothstep(.17,.29,abs(q.y))*.16+smoothstep(.38,.55,abs(q.x))*.1; float mist=uMist*edge*2.2; a=max(a,mist); if(mist>=a) c=uSkyLow*.7;
        float glare=pow(max(0.,1.-abs(q.y*.7+q.x*.5-.12)*5.),2.)*.05*uLit; a=max(a,glare); if(glare>=a) c=vec3(1.)*uLit; if(a<.004) discard; gl_FragColor=vec4(c,a); }`,
  });

  function makeRain(count) {
    const p = new Float32Array(count * 6), e = new Float32Array(count * 2), r = rng(5);
    for (let i = 0; i < count; i++) { const v = [r(), r(), r()]; p.set(v, i * 6); p.set(v, i * 6 + 3); e[i * 2 + 1] = 1; }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('end', new T.BufferAttribute(e, 1));
    const m = new T.LineSegments(g, new T.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...U, uEye: { value: new T.Vector3() }, uKeep: { value: 0 } },
      vertexShader: `attribute float end; uniform float uTime,uRain,uKeep; uniform vec2 uWind; uniform vec3 uEye; varying float a;
        void main(){ vec3 box=vec3(34.,22.,34.); vec3 vel=vec3(uWind.x*2.2,-26.,uWind.y*2.2); vec3 q=position*box+vel*uTime*(.85+position.x*.3); vec3 c=uEye; q=mod(q-c,box)-box*.5+c; q+=vec3(0.,4.,0.)-vel*end*.022;
        a=step(fract(position.z*7.7+position.x*3.1),uRain*.42)*(.2+.16*end)*step(uKeep,length(q-c)); gl_Position=projectionMatrix*viewMatrix*vec4(q,1.); }`,
      fragmentShader: 'varying float a; void main(){ if(a<.01) discard; gl_FragColor=vec4(.8,.88,.95,a); }',
    }));
    m.frustumCulled = false; m.renderOrder = 5;
    return m;
  }

  // Smoke and dust with real thickness. Every puff is a ball of drifting density; the shader walks a
  // few steps through it, thinning it with noise and letting the sun in from its side.
  function makeSmoke(max, steps) {
    const g = new T.InstancedBufferGeometry(), at = new T.InstancedBufferAttribute(new Float32Array(max * 4), 4), tone = new T.InstancedBufferAttribute(new Float32Array(max * 4), 4), more = new T.InstancedBufferAttribute(new Float32Array(max * 2), 2);
    g.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('at', at); g.setAttribute('tone', tone); g.setAttribute('more', more); g.instanceCount = 0;
    for (const a of [at, tone, more]) a.setUsage(T.DynamicDrawUsage);
    const mesh = new T.Mesh(g, new T.ShaderMaterial({
      transparent: true, depthWrite: false, premultipliedAlpha: true, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, defines: { STEPS: steps }, uniforms: U,
      vertexShader: `attribute vec4 at,tone; attribute vec2 more; varying vec3 vP; varying vec4 vAt,vTone; varying vec2 vMore;
        void main(){ vAt=at; vTone=tone; vMore=more; vec3 r=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), u=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); vP=at.xyz+(r*position.x+u*position.y)*at.w*1.06; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`,
      fragmentShader: `uniform sampler2D uNoise; uniform vec3 uSun,uSunCol,uSkyTop,uSkyLow; varying vec3 vP; varying vec4 vAt,vTone; varying vec2 vMore;
        float dens(vec3 q){ float r=dot(q,q); if(r>1.) return 0.; vec2 w=vec2(q.x+q.y*.63,q.z-q.y*.47)*vAt.w+vMore.x; float n=texture2D(uNoise,w*.045).r*.62+texture2D(uNoise,w*.12+q.y*.05).r*.38; return smoothstep(.0,.6,(1.-r)*1.15-(1.-n)*.95); }
        void main(){ vec3 o=(cameraPosition-vAt.xyz)/vAt.w, d=normalize(vP-cameraPosition); float b=dot(o,d), h=b*b-dot(o,o)+1.; if(h<=0.) discard; h=sqrt(h); float a=max(-b-h,0.), e=-b+h, floor_=(vMore.y-vAt.y)/vAt.w;
          if(d.y<-.001) e=min(e,(floor_-o.y)/d.y); if(e<=a) discard;
          float s=(e-a)/float(STEPS), left=1.; vec3 sum=vec3(0.), lit=vTone.rgb*(uSunCol*.95+uSkyLow*.35)+uSkyLow*.035, dim=vTone.rgb*(uSunCol*.3+uSkyLow*.55)+uSkyLow*.02; // even soot catches a little sky
          for(int i=0;i<STEPS;i++){ vec3 q=o+d*(a+s*(float(i)+.5)); float k=dens(q); if(k<.01) continue; k*=smoothstep(floor_,floor_+.25,q.y+.04); float shade=dens(q+uSun*.42); float take=1.-exp(-k*s*3.4*vTone.a); sum+=mix(lit,dim,shade*.85)*take*left; left*=1.-take; }
          float close=smoothstep(1.2,4.2,length(cameraPosition-vAt.xyz)-vAt.w*.6); gl_FragColor=vec4(sum,1.-left)*close; }`,
    }));
    mesh.frustumCulled = false; mesh.renderOrder = 4;
    const puffs = [], pool = Array.from({ length: max }, () => ({ life: 0 })); let turn = 0;
    return {
      mesh,
      add(x, y, z, vx, vy, vz, size, grow, life, rgb, thick, ground) { const p = pool[turn]; turn = (turn + 1) % max; Object.assign(p, { x, y, z, vx, vy, vz, size, grow, life, full: life, rgb, thick, ground, seed: Math.random() * 60 }); },
      step(dt, wind, eye, car) {
        puffs.length = 0; const slow = Math.exp(-dt * 1.9);
        for (const p of pool) { if (p.life <= 0 || (p.life -= dt) <= 0) continue; p.vx = wind.x * 0.5 + (p.vx - wind.x * 0.5) * slow; p.vz = wind.y * 0.5 + (p.vz - wind.y * 0.5) * slow; p.vy = 0.28 + (p.vy - 0.28) * slow; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.size += p.grow * dt; p.grow *= Math.exp(-dt * 1.1); p.seed += dt * 0.35; p.far = (p.x - eye.x) ** 2 + (p.y - eye.y) ** 2 + (p.z - eye.z) ** 2; puffs.push(p); }
        puffs.sort((a, b) => b.far - a.far);
        puffs.forEach((p, i) => { const t = p.life / p.full; at.setXYZW(i, p.x, p.y, p.z, p.size); tone.setXYZW(i, p.rgb[0], p.rgb[1], p.rgb[2], p.thick * (p.full - p.life > 0.2 ? lerp(0.5, 1, clamp((Math.hypot(p.x - car.x, p.z - car.z) - 0.8) / 1.6, 0, 1)) : 1) * Math.min(1, (1 - t) * 9) * t * Math.min(1, t * 2.2)); more.setXY(i, p.seed, p.ground); });
        g.instanceCount = puffs.length; mesh.visible = puffs.length > 0; if (puffs.length) at.needsUpdate = tone.needsUpdate = more.needsUpdate = true;
      },
    };
  }

  const FAR = 1; // layer for what the water does not mirror
  const unmirrored = o => { o.traverse(c => c.layers.set(FAR)); return o; };

  // The camera-following land: rings of ever larger squares, cut into blocks so those out of view are skipped.
  function makeLand() {
    const pos = [], edge = [], ids = new Map(), blocks = [];
    const rings = [[0, 72, 1], [72, 160, 2], [160, 336, 4], [336, 480, 8]];
    rings.forEach(([inner, outer, step], level) => {
      const cut = new Map(), corner = (x, z) => {
        const key = level * 4e6 + (z + 500) * 1000 + x + 500; if (ids.has(key)) return ids.get(key);
        const i = pos.length / 3; ids.set(key, i); pos.push(x * CELL, 0, z * CELL);
        const odd = v => level < 3 && (v / step) % 2 !== 0; edge.push(Math.abs(z) === outer && odd(x) ? step : 0, Math.abs(x) === outer && odd(z) ? step : 0); return i;
      };
      for (let z = -outer; z < outer; z += step) for (let x = -outer; x < outer; x += step) {
        if (x >= -inner && x < inner && z >= -inner && z < inner) continue;
        const k = Math.floor((x + outer) / outer * 2) * 4 + Math.floor((z + outer) / outer * 2); if (!cut.has(k)) cut.set(k, []);
        const a = corner(x, z), b = corner(x + step, z), c = corner(x, z + step), d = corner(x + step, z + step); cut.get(k).push(a, c, b, b, c, d);
      }
      for (const index of cut.values()) blocks.push({ index, level });
    });
    const P = new T.Float32BufferAttribute(pos, 3), E = new T.Float32BufferAttribute(edge, 2), Nn = new T.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3);
    const land = new T.Group(), water = new T.Group(), v = new T.Vector3();
    for (const { index, level } of blocks) {
      const g = new T.BufferGeometry(), box = new T.Box3(); g.setAttribute('position', P); g.setAttribute('normal', Nn); g.setAttribute('edge', E); g.setIndex(new T.BufferAttribute(new Uint32Array(index), 1));
      for (const i of index) box.expandByPoint(v.fromBufferAttribute(P, i)); g.boundingSphere = box.getBoundingSphere(new T.Sphere()); g.boundingSphere.radius = Math.hypot(g.boundingSphere.radius, 16);
      const m = new T.Mesh(g, groundMaterial); m.receiveShadow = true; m.renderOrder = 2; land.add(m); // drawn after what stands on it
      if (level < 3) { const w = new T.Mesh(g, waterMaterial); w.receiveShadow = true; w.renderOrder = 1; water.add(w); }
    }
    unmirrored(land); unmirrored(water);
    const SNAP = 8;
    return { land, water, follow(x, z) { const cx = Math.round((x + HALF) / CELL / SNAP) * SNAP * CELL - HALF, cz = Math.round((z + HALF) / CELL / SNAP) * SNAP * CELL - HALF; land.position.set(cx, 0, cz); water.position.set(cx, 0, cz); } };
  }

  // The wrapping maps on the graphics chip. Gardens are sent in one at a time, tyre marks as small patches.
  function makeMaps(renderer) {
    const gl = renderer.getContext(), tex = {};
    const make = (data, float) => { const t = new T.DataTexture(data, NT, NT, float ? T.RedFormat : T.RGBAFormat, float ? T.FloatType : T.UnsignedByteType); t.wrapS = t.wrapT = T.RepeatWrapping; t.minFilter = t.magFilter = float ? T.NearestFilter : T.LinearFilter; t.needsUpdate = true; renderer.initTexture(t); return t; };
    const blank = new Uint8Array(NT * NT * 4); tex.splat = make(blank); tex.flow = make(blank); tex.state = make(blank); tex.height = make(new Float32Array(NT * NT), true);
    U.uSplat.value = tex.splat; U.uFlow.value = tex.flow; U.uState.value = tex.state; U.uHeight.value = tex.height; U.uDetail.value ||= detailTexture(); U.uNoise.value ||= noiseTexture();
    const M = 128, wave = new T.DataTexture(new Uint8Array(M * M * 4).fill(128), M, M, T.RGBAFormat); wave.minFilter = wave.magFilter = T.LinearFilter; wave.needsUpdate = true; U.uWave.value = wave;
    const bind = t => { renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(t).__webglTexture); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); };
    const wrap = v => ((v % NT) + NT) % NT;
    return {
      jobs: tile => [['height', tile.H, gl.RED, gl.FLOAT], ['splat', tile.splat, gl.RGBA, gl.UNSIGNED_BYTE], ['flow', tile.flow, gl.RGBA, gl.UNSIGNED_BYTE], ['state', tile.state, gl.RGBA, gl.UNSIGNED_BYTE]].map(([name, data, format, type]) => () => { bind(tex[name]); gl.texSubImage2D(gl.TEXTURE_2D, 0, wrap(tile.tx * TILE), wrap(tile.tz * TILE), TILE, TILE, format, type, data); }),
      update(world) {
        if (world.packWaves()) { wave.image.data = world.wave; wave.needsUpdate = true; } U.uWin.value.set(...world.windowAt);
        if (!world.changed.length) return;
        bind(tex.state); gl.pixelStorei(gl.UNPACK_ROW_LENGTH, NT);
        for (const [x0, z0, x1, z1] of world.changed) for (let z = z0; z <= z1;) { const oz = wrap(z), h = Math.min(z1 - z + 1, NT - oz); for (let x = x0; x <= x1;) { const ox = wrap(x), w = Math.min(x1 - x + 1, NT - ox); gl.texSubImage2D(gl.TEXTURE_2D, 0, ox, oz, w, h, gl.RGBA, gl.UNSIGNED_BYTE, world.state, (oz * NT + ox) * 4); x += w; } z += h; }
        gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); world.changed.length = 0;
      },
    };
  }

  // What stands in one tile: houses, plants, pond, pump. Handed out as small jobs so that a tile
  // can appear while you drive without a dropped frame.
  // Trees lean and shiver in the wind, more towards the top.
  const treeMaterial = patch(new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }), {
    vertHead: 'uniform float uTime; uniform vec2 uWind;',
    vertBody: `#ifdef USE_INSTANCING
      { vec4 r=instanceMatrix*vec4(0.,0.,0.,1.); float s=length(instanceMatrix[1].xyz), h=position.y; vec2 b=(uWind*(.55+.45*sin(uTime*1.3+r.x*.23+r.z*.19))*.0022+vec2(sin(uTime*2.1+r.x),cos(uTime*1.8+r.z))*.0006*(1.+length(uWind)))*h*h; b+=vec2(sin(uTime*5.+position.x*3.+h*2.),cos(uTime*4.4+position.z*3.+h))*.004*length(uWind)*min(length(position.xz),1.); mat3 im=mat3(instanceMatrix); transformed.xyz+=(transpose(im)*vec3(b.x,0.,b.y))/(s*s); }
      #endif`,
  });
  const shared = {}, once = (key, make) => (shared[key] ||= make()), BULKY = new Set(['stump', 'log', 'boulder', 'reed']);
  function furnish(tile, lowPower) {
    const group = new T.Group(), CUT = 6, cells = Array.from({ length: CUT * CUT }, (_, i) => { const big = new T.Group(), small = new T.Group(); group.add(big, small); return { big, small, x: ((i % CUT) + 0.5) * SIZE / CUT - HALF + tile.tx * SIZE, z: (Math.floor(i / CUT) + 0.5) * SIZE / CUT - HALF + tile.tz * SIZE }; }), trash = [], jobs = [], woods = [], out = { group, tile };
    const still = o => { o.traverse(c => { c.updateMatrix(); c.matrixAutoUpdate = false; }); return o; };
    jobs.push(() => { // pond, with its depth baked in per corner
      const { pond } = tile, g = new T.RingGeometry(0.01, pond.r + 4, 72, 40); g.rotateX(-Math.PI / 2); trash.push(g); const p = g.attributes.position, d = tile.depths, dep = new Float32Array(p.count);
      for (let i = 0; i < p.count; i++) { const ring = Math.floor(i / 73), a = (i % 73) / 72 * Math.PI * 2, q = 0.01 + (pond.r + 3.99) * ring / 40; p.setXYZ(i, Math.cos(a) * q, 0, -Math.sin(a) * q); dep[i] = d[i]; }
      const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const a = ix[i], b = ix[i + 1], c = ix[i + 2]; if ((p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) - (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a)) < 0) { ix[i + 1] = c; ix[i + 2] = b; } }
      g.setAttribute('depth', new T.BufferAttribute(dep, 1)); g.computeBoundingSphere(); const m = new T.Mesh(g, pondMaterial); m.position.set(pond.x, pond.level, pond.z); m.receiveShadow = true; group.add(still(unmirrored(m)));
    });
    for (const h of tile.houses) jobs.push(() => { const m = once('house-' + h.id, () => M.houses[h.id]()).clone(); m.position.set(h.x, h.y - 0.05, h.z); m.rotation.y = h.face; group.add(still(m)); });
    jobs.push(() => { const p = tile.pump, m = once('pump', M.pumpModel).clone(); m.position.set(p.x, p.y, p.z); m.rotation.y = p.face; group.add(still(m)); });
    for (const name in tile.plants) jobs.push(() => {
      const { at, solid } = tile.plants[name], bins = cells.map(() => []); if (!at.length) return;
      for (let i = 0; i < at.length; i += 6) bins[clamp(Math.floor((at[i + 2] - tile.tz * SIZE + HALF) / SIZE * CUT), 0, CUT - 1) * CUT + clamp(Math.floor((at[i] - tile.tx * SIZE + HALF) / SIZE * CUT), 0, CUT - 1)].push(i);
      const tree = M.trees[name], geo = once('plant-' + name, () => (tree ? tree() : M.plants[name === 'stone' ? 'pebble' : name]().geometry('matte'))), thin = tree && once('far-' + name, () => tree(true)), o = new T.Object3D(), hue = new T.Color();
      bins.forEach((list, c) => {
        if (!list.length) return;
        const mesh = new T.InstancedMesh(geo, tree ? treeMaterial : solid || name === 'stone' ? M.finishes.matte : plantMaterial, list.length), bulky = !!tree || BULKY.has(name);
        list.forEach((i, n) => { o.position.set(at[i], at[i + 1], at[i + 2]); o.rotation.set(at[i + 5], at[i + 4], -at[i + 5] * 0.7); o.scale.setScalar(at[i + 3]); o.updateMatrix(); mesh.setMatrixAt(n, o.matrix); if (tree) { const v = Math.abs(Math.sin(at[i] * 12.9 + at[i + 2] * 78.2)); mesh.setColorAt(n, hue.setRGB(0.78 + v * 0.4, 0.84 + v * 0.26, 0.86 + (1 - v) * 0.2)); } });
        if (tree) { woods.push({ mesh, cell: cells[c], full: geo, thin }); mesh.geometry = thin; }
        mesh.computeBoundingSphere(); mesh.boundingSphere.radius += tree ? 6 : 1; if (tree) mesh.boundingSphere.center.y += 4; mesh.castShadow = !lowPower || bulky; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; if (!bulky) unmirrored(mesh); cells[c][bulky ? 'big' : 'small'].add(mesh); trash.push(mesh);
      });
    });
    out.jobs = jobs;
    out.cull = (x, z, sight) => { for (const c of cells) { const d = Math.max(Math.abs(c.x - x), Math.abs(c.z - z)) - SIZE / CUT / 2; c.big.visible = d < sight; c.near = d < (lowPower ? 13 : 24); const cast = d < (lowPower ? 11 : 19); if (cast !== c.cast) { c.cast = cast; for (const m of c.big.children) m.castShadow = cast; for (const m of c.small.children) m.castShadow = cast && !lowPower; } c.small.visible = d < Math.min(sight, lowPower ? 30 : 48); } for (const w of woods) w.mesh.geometry = w.cell.near ? w.full : w.thin; };
    out.dispose = () => { group.parent && group.parent.remove(group); trash.forEach(t => t.dispose()); };
    return out;
  }

  // Things the flood carries off: leaves, twigs and bits of bark that ride the current.
  function makeFlotsam(n) {
    const leaf = new T.SphereGeometry(0.2, 10, 6), bark = new T.CylinderGeometry(0.05, 0.065, 0.62, 7); leaf.scale(1, 0.1, 0.55); bark.rotateZ(Math.PI / 2);
    const o = new T.Object3D(), mesh = [[leaf, 0xffffff], [bark, 0x7a573a]].map(([g, c], b) => { const m = new T.InstancedMesh(g, new T.MeshLambertMaterial({ color: c }), n); m.frustumCulled = false; m.castShadow = true; for (let i = 0; i < n; i++) m.setColorAt(i, b ? new T.Color(1, 1, 1) : new T.Color([0x6f8f34, 0xb58a2c, 0x9a4f22, 0x4f7a30][i % 4])); m.visible = false; return m; });
    const bits = Array.from({ length: n * 2 }, (_, i) => ({ m: mesh[i % 2], i: i >> 1, x: 1e9, z: 0, y: 0, vx: 0, vz: 0, a: i * 2.4, s: 0, size: 0.7 + (i * 0.37 % 1) * 0.6 })), flow = { x: 0, z: 0 };
    return {
      meshes: mesh,
      step(dt, world, car, wind, clock) {
        const on = world.rise > 0.12; if (!on && !mesh[0].visible) return; let any = false;
        for (const b of bits) {
          const far = Math.hypot(b.x - car.x, b.z - car.z);
          if (far > 24) { b.s = 0; if (on) { const a = Math.random() * 6.28, r = 7 + Math.random() * 15; b.x = car.x + Math.sin(a) * r; b.z = car.z + Math.cos(a) * r; if (world.still(b.x, b.z) < 0.12) b.x = 1e9; } }
          if (b.x < 1e8) {
            const deep = world.still(b.x, b.z) + world.water(b.x, b.z), g = world.height(b.x, b.z);
            if (deep > 0.05) { world.flowAt(b.x, b.z, flow); const k = Math.min(1, dt * 2.5); b.vx += (flow.x + wind.x * 0.06 - b.vx) * k; b.vz += (flow.z + wind.y * 0.06 - b.vz) * k; const dx = b.x - car.x, dz = b.z - car.z; if (far < 1.5 && far > 0.01) { b.vx += dx / far * dt * 14; b.vz += dz / far * dt * 14; } b.x += b.vx * dt; b.z += b.vz * dt; b.a += (b.vx - b.vz) * dt * 0.5; b.y = g + deep; b.s = Math.min(1, b.s + dt); }
            else { b.vx = b.vz = 0; b.y += (g + 0.04 - b.y) * Math.min(1, dt * 3); if (!on) b.s = Math.max(0, b.s - dt * 0.05); }
          }
          any ||= b.s > 0; o.position.set(b.x < 1e8 ? b.x : 0, b.y, b.z); o.rotation.set(Math.sin(clock * 1.7 + b.a) * 0.12, b.a, Math.cos(clock * 1.4 + b.a) * 0.12); o.scale.setScalar(b.s * b.size); o.updateMatrix(); b.m.setMatrixAt(b.i, o.matrix);
        }
        for (const m of mesh) { m.visible = any || on; m.instanceMatrix.needsUpdate = true; }
      },
    };
  }

  globalThis.HaulScenery = { makeFlotsam, makeGlass, U, FAR, dome, makeLawn, makeRain, makeSmoke, makeLand, makeMaps, furnish, unmirrored };
}
