// Turns a generated garden into things you can see: ground, puddles, streams, pond, grass, sky.
{
  const { SIZE, HALF, N, CELL, GRASS, SAND, clamp, lerp, smooth, rng, noise } = PuddleWorld;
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
    uNoise: { value: null }, uWave: { value: null }, uWin: { value: new T.Vector2() },
  };
  const COMMON = `
    uniform float uTime,uWet,uRain,uRunoff; uniform vec2 uWind; uniform vec3 uSkyTop,uSkyLow,uSun,uSunCol; uniform vec2 uWin;
    uniform sampler2D uSplat,uState,uFlow,uDetail,uNoise,uWave;
    vec2 mapUv(vec2 p){ return ((p+${HALF.toFixed(1)})/${CELL.toFixed(6)}+.5)/${N.toFixed(1)}; }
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

  const groundMaterial = patch(new T.MeshStandardMaterial({ roughness: 1 }), {
    fragColor: `
      vec2 P=vW.xz, uvM=mapUv(P);
      vec4 sp=texture2D(uSplat,uvM), st=texture2D(uState,uvM), fl=texture2D(uFlow,uvM);
      vec4 dt=texture2D(uDetail,P*.21), dt2=texture2D(uDetail,P*.053+.3);
      float sand=sp.r,dirt=sp.g,grav=sp.b; float wob=(dt.a-.5)*.7;
      sand=smoothstep(.3,.7,sand+wob); dirt=smoothstep(.3,.7,dirt+wob*.9); grav=smoothstep(.32,.62,grav+(dt.r-.5)*.5);
      float big=vn(P*.13)*.6+vn(P*.37+9.)*.4;
      vec3 cg=mix(vec3(.105,.235,.045),vec3(.27,.4,.085),big); cg=mix(cg,vec3(.36,.38,.12),smoothstep(.62,.9,vn(P*.21+40.))*.5); cg*=.72+dt.b*.35+dt2.a*.3;
      vec3 cs=mix(vec3(.72,.52,.29),vec3(.86,.68,.42),dt2.a); cs*=.86+dt.b*.26;
      vec3 cd=mix(vec3(.235,.135,.07),vec3(.4,.25,.14),dt.a*.7+dt2.a*.3); cd*=.75+dt.b*.42; cd=mix(cd,vec3(.45,.38,.3)*(.6+dt.g*.6),smoothstep(.86,.95,dt.g)*smoothstep(.45,.7,dt.r));
      vec3 cr=mix(vec3(.36,.335,.3),vec3(.66,.64,.6),dt.g); cr=mix(cr,vec3(.5,.36,.26),step(.8,dt.g)*.6); cr*=.3+.8*dt.r;
      // steep faces show bare earth
      float slope=1.-vWN.y; vec3 grass=mix(cg,cd*.9,smoothstep(.2,.42,slope+wob*.12));
      vec3 col=mix(grass,cs,sand); col=mix(col,cd,dirt); col=mix(col,cr,grav);
      float gully=fl.b; col=mix(col,mix(cd,cr,.5)*.95,smoothstep(.45,.85,gully+wob*.3)*(1.-grav)*(1.-sand*.4)*.85); float bed=smoothstep(.72,.95,gully+wob*.35)*(1.-dirt*.7); col=mix(col,cr*vec3(.92,.9,.8),bed*.85);
      float tr=st.b; col*=1.-tr*mix(.34,.2,sand);
      float damp=max(max(uWet*(.75+.25*dt2.a),st.g),smoothstep(-.35,-.72,vW.y)*step(.5,sand));
      col*=mix(1.,mix(.66,.5,dirt),damp);
      // under water, and just above the waterline, the ground is soaked dark
      float under=max(smoothstep(.0,.05,st.r*.6),smoothstep(-.02,.03,fl.a*.6-.1-(1.-uRunoff)*.3)*step(.01,fl.a)); damp=max(damp,under); col*=1.-under*.28;
      diffuseColor.rgb=col;`,
    fragRough: `roughnessFactor=mix(mix(.96,mix(.62,.42,dirt+grav*.5),damp),.3,under);`,
    fragNormal: `
      { vec2 e=vec2(.012,0.); vec4 ax=texture2D(uDetail,P*.21+e.xy), ay=texture2D(uDetail,P*.21+e.yx);
        float mixG=max(grav,bed), k0=dot(vec2(dt.r,dt.a),vec2(mixG,1.-mixG));
        vec2 g=vec2(dot(vec2(ax.r,ax.a),vec2(mixG,1.-mixG))-k0,dot(vec2(ay.r,ay.a),vec2(mixG,1.-mixG))-k0)*mix(mix(.9,2.4,dirt),1.25,grav);
        float rp=P.x*2.1+P.y*6.5+(dt2.a-.5)*14.; g+=sand*(1.-tr)*(1.-damp*.6)*cos(rp)*vec2(.05,.16);
        float px=1./${N.toFixed(1)}; g-=vec2(texture2D(uState,uvM+vec2(px,0.)).a-texture2D(uState,uvM-vec2(px,0.)).a,texture2D(uState,uvM+vec2(0.,px)).a-texture2D(uState,uvM-vec2(0.,px)).a)*.55;
        vec3 nw=normalize(vWN-vec3(g.x,0.,g.y)*.75);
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
    vertHead: `varying float vD; varying float vRun; uniform highp sampler2D uHeight; uniform sampler2D uState,uFlow,uWave; uniform float uRunoff; uniform vec2 uWin; ${WAVE_V}
`,
    vertBody: `{ ivec2 c=ivec2(floor((position.xz+${HALF.toFixed(1)})/${CELL.toFixed(8)}+.5)); float sum=0.,n=0.; float here=texelFetch(uHeight,c,0).r;
        for(int z=-1;z<=1;z++) for(int x=-1;x<=1;x++){ ivec2 i=clamp(c+ivec2(x,z),ivec2(0),ivec2(${N - 1})); float w=texelFetch(uState,i,0).r*.6; if(w>.012){ float k=(x==0&&z==0)?3.:1.; k*=smoothstep(.012,.05,w)+.05; sum+=(texelFetch(uHeight,i,0).r+w)*k; n+=k; } }
        // a stream's surface is known even under its banks, so its edge is a clean line
        float brim=texelFetch(uFlow,c,0).a, run=brim>0.?brim*.6-.1-(1.-uRunoff)*.3:-.12; float level=max(n>0.?sum/n:here-.12,here+max(run,-.12)); vRun=run; n+=step(.0,run); level+=waveY(position.xz)*step(.5,n); vD=max(level-here,-.12); transformed.y=level; }`,
    fragColor: `vec2 P=vW.xz, uvM=mapUv(P); vec4 fl=texture2D(uFlow,uvM), sp=texture2D(uSplat,uvM), dt=texture2D(uDetail,P*.21);
      float d=vD+(dt.a-.5)*.022; float run=smoothstep(-.02,.03,vRun); vec2 vel=(fl.rg-.50196)*9.; float spd=length(vel);
      vec3 deep=mix(vec3(.105,.072,.042),vec3(.12,.115,.1),sp.b); deep=mix(deep,vec3(.085,.1,.075),run);
      // the current carries its ripples along: two copies drift downstream and fade into each other
      float foam=0.; vec2 flowG=vec2(0.); if(run>.01){ float t0=fract(uTime*.7), t1=fract(uTime*.7+.5), k=abs(t0*2.-1.); vec2 o=vel*1.35;
        vec4 a0=texture2D(uNoise,(P-o*(t0-.5))*.034), a1=texture2D(uNoise,(P-o*(t1-.5))*.034+.37), b0=texture2D(uNoise,(P-o*(t0-.5))*.093+.11), b1=texture2D(uNoise,(P-o*(t1-.5))*.093+.71);
        vec4 A=mix(a0,a1,k), B=mix(b0,b1,k); flowG=((A.gb-.50196)*.9+(B.gb-.50196)*.8)*(.35+spd*.28)*run; float rough=A.r*.5+B.r*.5;
        foam=smoothstep(.62,.9,rough+(spd-1.5)*.13)*smoothstep(1.1,2.3,spd)*run; foam=max(foam,smoothstep(.055,.0,d)*smoothstep(.45,.7,rough)*.55*run); }
      vec4 wv=waveAt(P); foam=max(foam,smoothstep(.12,.75,wv.w*(.45+vn(P*5.+uTime*.6)*.9))*.75);
      diffuseColor.rgb=mix(deep,vec3(.75,.73,.66),foam*.7); float body=smoothstep(.0,.3,d); diffuseColor.a=smoothstep(.0,.014,d)*mix(.3,mix(.93,.72,run),sqrt(body)); diffuseColor.a=max(diffuseColor.a,foam*.6*smoothstep(0.,.014,d));`,
    fragNormal: `vec2 rg=ripples(P)*.55+wv.yz*.8; rg+=flowG; normal=normalize((viewMatrix*vec4(normalize(vec3(-rg.x,1.,-rg.y)),0.)).xyz);`,
    fragOut: `{ vec3 V=normalize(cameraPosition-vW), Nw=normalize(vec3(-rg.x,1.,-rg.y)); vec3 R=reflect(-V,Nw); R.y=abs(R.y); float f=.05+.95*pow(1.-max(dot(V,Nw),0.),4.); f=clamp(f*1.5+.1,0.,.95)*(1.-foam*.7)*(1.-run*.3); float shore=smoothstep(.0,.014,d);
        vec3 M=mirrored(R,rg*vec2(.05,.09)); outgoingLight=mix(outgoingLight*diffuseColor.a,M,f*shore); diffuseColor.a=mix(diffuseColor.a,1.,f*shore); outgoingLight/=max(diffuseColor.a,.02); }`,
  }), 'varying float vD; varying float vRun;');

  const pondMaterial = withVarying(patch(new T.MeshStandardMaterial({ transparent: true, roughness: 0.1, color: 0x2f6f70 }), {
    vertHead: 'attribute float depth; varying float vD; uniform sampler2D uWave; uniform vec2 uWin; ' + WAVE_V, vertBody: 'float wy=waveY(position.xz)*smoothstep(0.,.1,depth); vD=depth+wy; transformed.y+=wy;',
    fragColor: `float sh=smoothstep(0.,.75,vD); diffuseColor.rgb=mix(vec3(.2,.34,.27),vec3(.03,.14,.17),sh);
      float lap=sin(vD*38.-uTime*1.6+vn(vW.xz*1.4)*5.); float rim=smoothstep(.13,.0,vD)*smoothstep(.3,1.,lap); vec4 wv=waveAt(vW.xz); rim=max(rim,smoothstep(.12,.75,wv.w*(.45+vn(vW.xz*5.+uTime*.6)*.9))*1.2); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.85),rim*.6);
      diffuseColor.a=smoothstep(-.005,.05,vD)*mix(.5,.93,sh);`,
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
        float hf(vec2 p){ vec2 q=clamp((p+${HALF.toFixed(1)})/${CELL.toFixed(6)},0.,${(N - 1.001).toFixed(3)}); ivec2 i=ivec2(q); vec2 f=fract(q);
          return mix(mix(texelFetch(uHeight,i,0).r,texelFetch(uHeight,i+ivec2(1,0),0).r,f.x),mix(texelFetch(uHeight,i+ivec2(0,1),0).r,texelFetch(uHeight,i+ivec2(1,1),0).r,f.x),f.y); }`)
        .replace('#include <color_vertex>', `#include <color_vertex>
          vec2 hm=uFocus+(fract(seed.xy-uFocus/${span.toFixed(1)})-.5)*${span.toFixed(1)}; vec2 uvm=((hm+${HALF.toFixed(1)})/${CELL.toFixed(6)}+.5)/${N.toFixed(1)};
          vec4 sp=texture2D(uSplat,uvm); float in1=step(max(abs(hm.x),abs(hm.y)),${(HALF - 0.3).toFixed(1)});
          float gr=smoothstep(.45,.1,sp.r+sp.g+sp.b)*in1; float flat_=texture2D(uState,uvm).b; float gully=texture2D(uFlow,uvm).b;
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
    fragmentShader: `varying vec3 d; ${COMMON} void main(){ vec3 n=normalize(d); vec3 c=skyAt(vec3(n.x,max(n.y,0.),n.z)); c=mix(c,uSkyLow*.86,smoothstep(0.,-.5,n.y)); gl_FragColor=vec4(c,1.); }`,
  }));
  dome.renderOrder = 3; // after everything solid, so only visible sky gets shaded

  function makeRain(count) {
    const p = new Float32Array(count * 6), e = new Float32Array(count * 2), r = rng(5);
    for (let i = 0; i < count; i++) { const v = [r(), r(), r()]; p.set(v, i * 6); p.set(v, i * 6 + 3); e[i * 2 + 1] = 1; }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('end', new T.BufferAttribute(e, 1));
    const m = new T.LineSegments(g, new T.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...U, uEye: { value: new T.Vector3() } },
      vertexShader: `attribute float end; uniform float uTime,uRain; uniform vec2 uWind; uniform vec3 uEye; varying float a;
        void main(){ vec3 box=vec3(34.,22.,34.); vec3 vel=vec3(uWind.x*2.2,-26.,uWind.y*2.2); vec3 q=position*box+vel*uTime*(.85+position.x*.3); vec3 c=uEye; q=mod(q-c,box)-box*.5+c; q+=vec3(0.,4.,0.)-vel*end*.022;
        a=step(fract(position.z*7.7+position.x*3.1),uRain*.42)*(.2+.16*end); gl_Position=projectionMatrix*viewMatrix*vec4(q,1.); }`,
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
        float dens(vec3 q){ float r=dot(q,q); if(r>1.) return 0.; vec2 w=vec2(q.x+q.y*.63,q.z-q.y*.47)*vAt.w+vMore.x; float n=texture2D(uNoise,w*.045).r*.62+texture2D(uNoise,w*.12+q.y*.05).r*.38; return smoothstep(.0,.45,(1.-r)*1.05-(1.-n)*.62); }
        void main(){ vec3 o=(cameraPosition-vAt.xyz)/vAt.w, d=normalize(vP-cameraPosition); float b=dot(o,d), h=b*b-dot(o,o)+1.; if(h<=0.) discard; h=sqrt(h); float a=max(-b-h,0.), e=-b+h, floor_=(vMore.y-vAt.y)/vAt.w;
          if(d.y<-.001) e=min(e,(floor_-o.y)/d.y); if(e<=a) discard;
          float s=(e-a)/float(STEPS), left=1.; vec3 sum=vec3(0.), lit=vTone.rgb*(uSunCol*.95+uSkyLow*.35), dim=vTone.rgb*(uSunCol*.3+uSkyLow*.55);
          for(int i=0;i<STEPS;i++){ vec3 q=o+d*(a+s*(float(i)+.5)); float k=dens(q); if(k<.01) continue; k*=smoothstep(floor_,floor_+.25,q.y+.04); float shade=dens(q+uSun*.42); float take=1.-exp(-k*s*3.4*vTone.a); sum+=mix(lit,dim,shade*.85)*take*left; left*=1.-take; }
          gl_FragColor=vec4(sum,1.-left); }`,
    }));
    mesh.frustumCulled = false; mesh.renderOrder = 4;
    const puffs = [], pool = Array.from({ length: max }, () => ({ life: 0 })); let turn = 0;
    return {
      mesh,
      add(x, y, z, vx, vy, vz, size, grow, life, rgb, thick, ground) { const p = pool[turn]; turn = (turn + 1) % max; Object.assign(p, { x, y, z, vx, vy, vz, size, grow, life, full: life, rgb, thick, ground, seed: Math.random() * 60 }); },
      step(dt, wind, eye) {
        puffs.length = 0; const slow = Math.exp(-dt * 1.9);
        for (const p of pool) { if (p.life <= 0 || (p.life -= dt) <= 0) continue; p.vx = wind.x * 0.5 + (p.vx - wind.x * 0.5) * slow; p.vz = wind.y * 0.5 + (p.vz - wind.y * 0.5) * slow; p.vy = 0.28 + (p.vy - 0.28) * slow; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.size += p.grow * dt; p.grow *= Math.exp(-dt * 1.1); p.seed += dt * 0.35; p.far = (p.x - eye.x) ** 2 + (p.y - eye.y) ** 2 + (p.z - eye.z) ** 2; puffs.push(p); }
        puffs.sort((a, b) => b.far - a.far);
        puffs.forEach((p, i) => { const t = p.life / p.full; at.setXYZW(i, p.x, p.y, p.z, p.size); tone.setXYZW(i, p.rgb[0], p.rgb[1], p.rgb[2], p.thick * Math.min(1, (1 - t) * 9) * t * Math.min(1, t * 2.2)); more.setXY(i, p.seed, p.ground); });
        g.instanceCount = puffs.length; mesh.visible = puffs.length > 0; if (puffs.length) at.needsUpdate = tone.needsUpdate = more.needsUpdate = true;
      },
    };
  }

  function mapTexture(data) { const t = new T.DataTexture(data, N, N, T.RGBAFormat); t.minFilter = t.magFilter = T.LinearFilter; t.needsUpdate = true; return t; }

  // Builds everything that belongs to one garden. Call dispose() before growing the next.
  function buildGarden(world, lowPower) {
    const group = new T.Group(), trash = [], keep = x => (trash.push(x), x), r = rng(world.seed + 5), { pond } = world;
    U.uDetail.value ||= detailTexture(); U.uNoise.value ||= noiseTexture();
    const wt = keep(new T.DataTexture(world.wave, world.WAVES, world.WAVES, T.RGBAFormat)); wt.minFilter = wt.magFilter = T.LinearFilter; wt.needsUpdate = true; U.uWave.value = wt; U.uWin.value.set(...world.windowAt);
    U.uSplat.value = keep(mapTexture(world.splat)); U.uState.value = keep(mapTexture(world.state)); U.uFlow.value = keep(mapTexture(world.flowMap));
    const ht = keep(new T.DataTexture(world.H, N, N, T.RedFormat, T.FloatType)); ht.needsUpdate = true; U.uHeight.value = ht;

    // ground
    // Full detail wherever water can gather, half detail elsewhere. Vertices halfway along an edge
    // shared by the two are lowered onto that edge so no gaps show.
    const B = (N - 1) >> 1, fine = new Uint8Array(B * B), pos = new Float32Array(N * N * 3), nor = new Float32Array(N * N * 3);
    const wettable = k => world.isHard[k] || world.flowMap[k * 4 + 3] > 0 || world.flowMap[k * 4 + 2] > 20;
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) if (wettable(z * N + x)) for (let q = -2; q <= 2; q += 2) for (let p = -2; p <= 2; p += 2) { const a = clamp((x + p) >> 1, 0, B - 1), b = clamp((z + q) >> 1, 0, B - 1); fine[b * B + a] = 1; }
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
      const i = z * N + x, X = x * CELL - HALF, Z = z * CELL - HALF, e = CELL * 1.5, gx = world.height(X - e, Z) - world.height(X + e, Z), gz = world.height(X, Z - e) - world.height(X, Z + e), L = Math.hypot(gx, 2 * e, gz);
      let h = world.H[i];
      const coarse = (a, b) => a < 0 || b < 0 || a >= B || b >= B ? false : !fine[b * B + a];
      if ((x & 1) && !(z & 1) && (coarse(x >> 1, (z >> 1) - 1) || coarse(x >> 1, z >> 1))) h = (world.H[i - 1] + world.H[i + 1]) / 2;
      if ((z & 1) && !(x & 1) && (coarse((x >> 1) - 1, z >> 1) || coarse(x >> 1, z >> 1))) h = (world.H[i - N] + world.H[i + N]) / 2;
      pos.set([X, h, Z], i * 3); nor.set([gx / L, (2 * e) / L, gz / L], i * 3);
    }
    const TILES = 6, tileOf = (a, b) => ((b * TILES / B) | 0) * TILES + ((a * TILES / B) | 0), lists = Array.from({ length: TILES * TILES }, () => [[], []]);
    const quad = (out, a, s) => out.push(a, a + s * N, a + s, a + s, a + s * N, a + s * N + s);
    for (let b = 0; b < B; b++) for (let a = 0; a < B; a++) { const i = b * 2 * N + a * 2, [idx, pool] = lists[tileOf(a, b)]; if (!fine[b * B + a]) quad(idx, i, 2); else for (const o of [0, 1, N, N + 1]) { quad(idx, i + o, 1); quad(pool, i + o, 1); } }
    // Tiles share one set of vertices; the ones behind the camera are skipped.
    const tiles = (parts, attributes, material, order) => {
      const g = new T.Group();
      for (const index of parts) {
        if (!index.length) continue;
        const geo = keep(new T.BufferGeometry()), box = new T.Box3(), v = new T.Vector3(); for (const k in attributes) geo.setAttribute(k, attributes[k]);
        for (const i of index) box.expandByPoint(v.fromBufferAttribute(attributes.position, i));
        geo.setIndex(new T.BufferAttribute(new Uint32Array(index), 1)); geo.boundingSphere = box.getBoundingSphere(new T.Sphere()); geo.boundingSphere.radius += 0.5;
        const m = new T.Mesh(geo, material); m.renderOrder = order; m.receiveShadow = true; g.add(m);
      }
      group.add(g); return g;
    };
    const ground = tiles(lists.map(l => l[0]), { position: new T.BufferAttribute(pos, 3), normal: new T.BufferAttribute(nor, 3) }, groundMaterial, 2); // drawn after what stands on it
    ground.children.forEach(m => { m.castShadow = !lowPower; });
    const p3 = [], seen = new Map(), compact = k => { if (!seen.has(k)) { seen.set(k, p3.length / 3); p3.push(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]); } return seen.get(k); }, wet = lists.map(l => l[1].map(compact));
    const water = tiles(wet, { position: new T.Float32BufferAttribute(p3, 3), normal: new T.Float32BufferAttribute(p3.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3) }, waterMaterial, 1);

    // cut sides: turf, topsoil, clay, stone
    const layers = [[0, 0x4c7a2c], [0.18, 0x3b6323], [0.2, 0x3a2617], [1.3, 0x4d331f], [1.36, 0x8a5a35], [2.7, 0xa06c42], [2.78, 0x6e675d], [4.6, 0x544f49]];
    const sp = [], sc = [], si = [], c = new T.Color(), n = 160;
    for (let s = 0; s < 4; s++) { const b0 = sp.length / 3; for (let i = 0; i <= n; i++) { const t = (i / n) * SIZE - HALF, [x, z] = [[t, HALF], [HALF, -t], [-t, -HALF], [-HALF, t]][s], h = world.height(x, z);
      layers.forEach(([d, col], l) => { const w = l > 1 && l < 7 ? (noise(t * 0.35 + s * 50, l >> 1) - 0.5) * 0.7 : 0; sp.push(x, l === 7 ? -6.5 : h - d - w * (l > 1 ? 1 : 0), z); c.set(col).multiplyScalar(0.85 + noise(t * 2 + s * 9, l * 3) * 0.3); sc.push(c.r, c.g, c.b); }); }
      for (let i = 0; i < n; i++) for (let l = 0; l < 7; l++) { const a = b0 + i * 8 + l; si.push(a, a + 1, a + 8, a + 8, a + 1, a + 9); } }
    const sg = keep(new T.BufferGeometry()); sg.setAttribute('position', new T.Float32BufferAttribute(sp, 3)); sg.setAttribute('color', new T.Float32BufferAttribute(sc, 3)); sg.setIndex(si); sg.computeVertexNormals(); group.add(new T.Mesh(sg, M.finishes.matte));

    // pond surface, with depth baked in per vertex
    const R = pond.r + 4, pg = keep(new T.RingGeometry(0.01, R, 72, 40)); pg.rotateX(-Math.PI / 2); pg.translate(pond.x, pond.level, pond.z);
    const pp = pg.attributes.position, dep = new Float32Array(pp.count); for (let i = 0; i < pp.count; i++) dep[i] = world.inside(pp.getX(i), pp.getZ(i)) ? pond.level - world.height(pp.getX(i), pp.getZ(i)) : -1;
    pg.setAttribute('depth', new T.BufferAttribute(dep, 1)); const pm = new T.Mesh(pg, pondMaterial); pm.receiveShadow = true; group.add(pm);
    const unmirrored = [ground, water, pm];

    // houses
    const solids = [];
    for (const h of world.houses) {
      const m = M.houses[h.id](); m.position.set(h.x, h.y - 0.05, h.z); m.rotation.y = h.face; group.add(m); m.children.forEach(k => keep(k.geometry));
      if (h.id === 'home') {
        const at = (x, z) => [h.x + Math.cos(h.face) * x + Math.sin(h.face) * z, h.z - Math.sin(h.face) * x + Math.cos(h.face) * z];
        for (const x of [-1.2, 0, 1.2, 3.2]) for (const z of [-0.7, 0.7]) { const p = at(x, z - (x > 2 ? 0.3 : 0)); solids.push({ x: p[0], z: p[1], r: 1.05 }); }
        const s = M.shelfModel(), p = at(-6.6, 0.6); s.position.set(p[0], world.height(p[0], p[1]) - 0.05, p[1]); s.rotation.y = h.face + 0.35; group.add(s); s.children.forEach(k => keep(k.geometry)); h.shelf = s;
        for (const x of [-2.4, -0.8, 0.8, 2.4]) solids.push({ x: p[0] + Math.cos(h.face + 0.35) * x - Math.sin(h.face + 0.35) * 0.9, z: p[1] - Math.sin(h.face + 0.35) * x - Math.cos(h.face + 0.35) * 0.9, r: 1.15 });
      } else solids.push({ x: h.x, z: h.z, r: 1.95 });
    }

    const BULKY = new Set(['toadstool', 'fern', 'pebble', 'pinecone', 'reed', 'twig']); // big enough for their shadow to matter on a phone
    // plants and garden litter, sown where each one would really turn up
    const blockers = p => world.houses.some(h => Math.hypot(h.x - p[0], h.z - p[1]) < (h.id === 'home' ? 9.5 : 3.6) || Math.hypot(h.stop.x - p[0], h.stop.z - p[1]) < 3.4);
    const sow = (name, count, ok, scale, solid, clump = 1) => {
      const spots = []; let tries = 0;
      while (spots.length < count && tries++ < count * 60) {
        const c0 = [r() * (SIZE - 4) - HALF + 2, r() * (SIZE - 4) - HALF + 2]; if (!ok(...c0)) continue;
        for (let k = 0; k < clump && spots.length < count; k++) { const p = k ? [c0[0] + (r() - 0.5) * 5, c0[1] + (r() - 0.5) * 5] : c0; if (world.inside(p[0] - 1, p[1] - 1) && world.inside(p[0] + 1, p[1] + 1) && ok(...p) && world.roadAt(...p) > 0.8 && !blockers(p)) spots.push(p); }
      }
      // one instanced mesh per tile, so whatever is behind the camera is skipped
      const geo = keep(M.plants[name]().geometry('matte')), tiles = new Map(), m = new T.Matrix4(), q = new T.Quaternion(), up = new T.Euler(), TILE = SIZE / 4;
      for (const p of spots) { const k = Math.floor((p[0] + HALF) / TILE) * 9 + Math.floor((p[1] + HALF) / TILE); if (!tiles.has(k)) tiles.set(k, []); tiles.get(k).push(p); }
      for (const list of tiles.values()) {
        const mesh = new T.InstancedMesh(geo, solid ? M.finishes.matte : plantMaterial, list.length);
        list.forEach((p, i) => { const s = lerp(scale[0], scale[1], r()); up.set((r() - 0.5) * 0.12, r() * 6.28, (r() - 0.5) * 0.12); m.compose(new T.Vector3(p[0], world.height(...p) - 0.04, p[1]), q.setFromEuler(up), new T.Vector3(s, s, s)); mesh.setMatrixAt(i, m); if (solid) solids.push({ x: p[0], z: p[1], r: solid * s }); });
        mesh.computeBoundingSphere(); mesh.boundingSphere.radius += 1; mesh.castShadow = !lowPower || BULKY.has(name); mesh.receiveShadow = true; group.add(mesh); if (lowPower && !BULKY.has(name)) unmirrored.push(mesh); trash.push(mesh);
      }
    };
    const kind = (k, f = () => true) => (x, z) => world.kindAt(x, z) === k && f(x, z), patchy = (o, t) => (x, z) => noise(x * 0.09 + o + world.seed % 97, z * 0.09) > t, away = (x, z) => world.pondDist(x, z) > pond.r + 1;
    const q = lowPower ? 0.65 : 1;
    sow('daisy', 90 * q | 0, kind(GRASS, patchy(10, 0.5)), [0.55, 1.15], 0, 5); sow('poppy', 60 * q | 0, kind(GRASS, patchy(60, 0.52)), [0.6, 1.2], 0, 6); sow('clock', 26, kind(GRASS), [0.6, 1.1], 0, 2);
    sow('bluebell', 55 * q | 0, kind(GRASS, patchy(140, 0.55)), [0.6, 1.1], 0, 7); sow('fern', 40 * q | 0, kind(GRASS, patchy(200, 0.45)), [0.6, 1.3], 0, 3);
    sow('clover', 170 * q | 0, kind(GRASS), [0.6, 1.2], 0, 6); sow('toadstool', 34, kind(GRASS, patchy(90, 0.45)), [0.7, 1.7], 0.3, 4);
    sow('pebble', 95, (x, z) => away(x, z) && world.kindAt(x, z) <= SAND, [0.35, 1.7], 0.48, 3); sow('twig', 14, kind(GRASS), [0.7, 1.2], 0.4); sow('pinecone', 12, kind(GRASS), [0.8, 1.2], 0.5, 2);
    sow('reed', 46, (x, z) => { const d = pond.level - world.height(x, z); return world.pondDist(x, z) < pond.r + 2.5 && d > -0.12 && d < 0.35; }, [0.7, 1.25], 0, 7);

    { // stones in the stream beds, half buried
      const st = world.stones, geo = keep(M.plants.pebble().geometry('matte')); if (st.length) { const mesh = new T.InstancedMesh(geo, M.finishes.matte, st.length), o = new T.Object3D(); st.forEach((t, i) => { o.position.set(t.x, world.height(t.x, t.z) - 0.05 * t.s, t.z); o.rotation.set(0, r() * 6.28, 0); o.scale.set(t.s, t.s * 1.15, t.s); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); }); mesh.computeBoundingSphere(); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh); trash.push(mesh); }
      const bankside = (x, z) => { const k = (Math.round((z + HALF) / CELL) * N + Math.round((x + HALF) / CELL)) * 4, f = world.flowMap[k + 2]; return f > 15 && f < 110 && world.kindAt(x, z) === GRASS; };
      sow('fern', 34, bankside, [0.4, 0.9], 0); sow('bluebell', 22, bankside, [0.6, 1], 0, 2); sow('reed', 26, bankside, [0.45, 0.8], 0, 2);
    }

    return { group, solids, r, blockers, water, pond: pm, unmirrored, dispose() { group.parent && group.parent.remove(group); trash.forEach(t => t.dispose()); } };
  }

  globalThis.HaulScenery = { U, dome, makeLawn, makeRain, makeSmoke, buildGarden };
}
