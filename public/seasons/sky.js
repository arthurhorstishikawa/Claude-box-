// The sky: one fragment shader. The storm is a density field whose shape is a continuous
// function of the model state, shaded by sampling the same field toward the sun.
import { shape, BASE, clamp } from './storms.js';

const FS = `precision highp float;
uniform vec2 uRes; uniform sampler2D uN; uniform float uT;
uniform float uHy, uTop, uCam;
uniform vec3 uZen, uHor, uSunC, uAmb; uniform vec3 uSun; uniform float uNight, uFair, uMoon;
uniform float uX,uH,uW,uBody,uErode,uTilt,uRise,uLine,uTwist,uIce,uSeed;
uniform float uAv,uFwd,uBack;
uniform float uRain,uReach,uRainX,uRainW,uTrail,uHail,uSnow;
uniform float uShelf,uLead,uWall,uWallX,uFun,uFunX,uFat;
uniform vec3 uOver; uniform vec2 uFlash; uniform float uDark, uWind;
const float BASE=${BASE.toFixed(2)};
float n2(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*(3.-2.*f);return texture2D(uN,(i+f+.5)/256.).r;}
float bil(vec2 p,int oct){float v=0.,a=.55;for(int i=0;i<5;i++){if(i>=oct)break;v+=a*abs(2.*n2(p)-1.);p=mat2(1.6,1.2,-1.2,1.6)*p+7.3;a*=.5;}return v;}
float fb(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*n2(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=.5;}return v;}
float smin(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
float smax(float a,float b,float k){return -smin(-a,-b,k);}

// Signed depth (km) inside one convective tower.
float tower(vec2 p,float cx,float top,float hw,float s){
  float h=clamp((p.y-BASE)/max(top-BASE,.1),0.,1.);
  float ax=cx+uTilt*(p.y-BASE)*.42;
  float w=hw*(.82+.3*sin(h*3.6+.5)-.16*uTwist*h);
  float f=smin(w-abs(p.x-ax),(top-p.y)*.9,1.1);
  f=smin(f,(p.y-BASE-uErode*(top-BASE)*.75)*1.6,.25);
  return f-(1.-s)*(hw+.12);
}
float storm(vec2 p,int oct){
  if(uBody+uAv<.004)return -9.;
  vec2 q=p-vec2(uX,0.);
  float f=tower(q,0.,uH,uW,uBody);
  // Squall line: new towers rise at the front, age, and drift back through the line.
  if(uLine>.01)for(int i=0;i<3;i++){
    float a=fract(uRise*.055+float(i)/3.),e=sin(3.1416*a);
    f=smax(f,tower(q,3.1-a*8.,BASE+(uH-BASE)*(.42+.55*sin(min(a*2.2,1.57))),uW*.72,uBody*uLine*smoothstep(0.,.5,e)),.8);
  }
  // Supercell: the rain falls from a separate vault downwind of the updraft.
  if(uTwist>.02)f=smax(f,tower(q-vec2(0.,.5),uRainX*.85-uTilt*1.5,BASE+(uH-BASE)*.66,uRainW*.95,uBody*uTwist*smoothstep(.1,.7,uRain)),1.3);
  vec2 np=vec2(q.x*.34,(q.y-uRise)*.34)+uSeed;
  // Rotation winds the updraft into tilted bands.
  float band=sin((q.y*2.1-q.x*.75)+uT*.35)*uTwist*smoothstep(11.,4.,q.y);
  float rough=mix(2.1,1.15,uTwist*smoothstep(9.,4.,q.y));
  f+=(bil(np,oct)-.33)*rough*smoothstep(-.1,1.1,p.y-BASE)*uBody+band*.2*uBody;
  // Anvil: ice spreading where the air can rise no further.
  if(uAv>.004){
    float ya=uH-1.05,u=q.x-uTilt*(uH-BASE)*.42,e=u>0.?u/uFwd:-u/uBack;
    float th=mix(1.45,1.9,uTwist)*(1.-e*e*.75);
    th+=uLine*uTrail*.09*smoothstep(.5,-4.,u);
    float m=(1.-e)*3.;
    float a=smin(th-abs(q.y-ya-.25*e*e),m,.6)-(1.-uAv)*1.9;
    float mam=bil(vec2(q.x*.8,q.y*.5)+uSeed*3.,2)*smoothstep(ya,ya-1.,q.y)*uIce;
    a+=(fb(vec2(q.x*.22-uT*.006,q.y*.9)+uSeed)-.48)*1.5+(mam-.25)*.55;
    f=smax(f,a,.9);
  }
  return f;
}
float shelf(vec2 p){
  float u=(p.x-uX-uLead+1.4)/5.6;if(u<-.6||u>1.||uShelf<.01)return -1.;
  float lo=mix(1.35,1.0,u)+.12*sin(p.x*3.+uT*.4),hi=mix(BASE+.9,1.15,pow(max(u,0.),.75));
  float f=min(hi-p.y,p.y-lo)*.9+(fb(vec2(p.x*.7-uT*.12,p.y*1.6))-.5)*.35;
  f+=.05*sin(p.y*11.-u*5.);
  return min(min(f,(1.-u)*1.2),(u+.6)*2.)-(1.-uShelf)*1.3;
}
float wallc(vec2 p){
  if(uWall<.01)return -1.;
  vec2 q=p-vec2(uX+uWallX,BASE);
  float f=smin(1.25+q.y*.35-abs(q.x),q.y+.95*uWall,.3);
  f=min(f,.7-q.y);
  return f+(fb(q*1.7+vec2(uT*.25,-uT*.1))-.5)*.55;
}
void main(){
  vec2 uv=gl_FragCoord.xy/uRes;
  float asp=uRes.x/uRes.y,v=(uv.y-uHy)/(1.-uHy);
  float k=uTop/(1.-uHy);
  vec2 p=vec2((uv.x-.5)*asp*k,(uv.y-uHy)*k);
  float hz=clamp(v,0.,1.);
  vec3 col=mix(uHor,uZen,pow(hz,.62));
  vec2 sp=vec2((uv.x-.5)*asp,v)-uSun.xy;float sd=length(sp);
  col+=uSunC*(.32*exp(-sd*4.)+.5*exp(-sd*13.))*uSun.z;
  col=mix(col,vec3(1.,.97,.86),smoothstep(.052,.046,sd)*uSun.z);
  if(uNight>.01){
    vec2 g=floor(gl_FragCoord.xy/2.5);float h=fract(sin(dot(g,vec2(12.9,78.2)))*43758.5);
    col+=uNight*smoothstep(.9965,1.,h)*vec3(.9,.95,1.)*hz;
    vec2 m=vec2((uv.x-.5)*asp+.42,v-.74);float d=length(m);
    float disc=smoothstep(.052,.048,d)*smoothstep(uMoon-.004,uMoon+.004,length(m-vec2(.02,.012)));
    col=mix(col,vec3(.93,.94,.88),disc*uNight);col+=uNight*.12*exp(-d*7.);
  }
  vec3 lit=uSunC,amb=uAmb;
  // Fair-weather cloud
  if(uFair>.01&&v>0.){
    vec2 c=vec2(p.x*.16+uCam*.00012+uT*.01,p.y*.5);
    float d=fb(c*vec2(1.,1.)+11.)+.35*bil(c*2.,3);
    float a=smoothstep(.78-uFair*.3,1.02-uFair*.2,d)*smoothstep(.05,.3,v)*smoothstep(1.1,.6,v);
    float s=fb(c+11.+vec2(.05,.16))+.35*bil(c*2.+vec2(.1,.3),2);
    col=mix(col,mix(amb*1.05,lit*1.02+amb*.25,clamp(.75-(s-d)*2.5-(s-.7),0.,1.)),a*.85);
  }
  if(v>-.02){
    float fl=uFlash.x*exp(-pow((p.x-uFlash.y)/4.5,2.));
    // Rain behind and below the cloud
    float rt=uErode*(uH-BASE)*.7;float ry=smoothstep(BASE+1.+rt,BASE-.2+rt*.3,p.y);
    if(uRain>.004&&ry>0.){
      float x=p.x-uX+(BASE-p.y)*uWind*.012;
      float g=exp(-pow((x-uRainX)/uRainW,2.));
      float tr=uTrail>.1?smoothstep(-uTrail-2.,-uTrail+4.,x)*smoothstep(uRainX+1.,uRainX-3.,x)*.42:0.;
      float st=n2(vec2(x*5.+p.y*.7,p.y*.35+uT*2.2)),st2=n2(vec2(x*1.4,uT*.12));
      float head=smoothstep(-.35,.25,p.y-BASE*(1.-uReach)*1.05+(st2-.5)*.7);
      float a=clamp((g+tr)*uRain*(.55+.5*st2)*(.72+.45*st),0.,1.)*head*ry*clamp(uBody*2.+uAv*.7,0.,1.);
      vec3 rc=mix(mix(uHor*.42,amb*.62,.55),vec3(.86,.9,.95)*(amb+lit*.25),uSnow*.75);
      rc=mix(rc,vec3(.30,.42,.40)*(amb.g+.3),clamp(uHail,0.,1.)*.45*g);
      col=mix(col,rc+fl*.35,a*.93);
    }
    float f=storm(p,5),fs=shelf(p),fw=wallc(p);
    float den=mix(3.,1.35,smoothstep(uH-2.6,uH-.8,p.y)*uIce);
    float a=1.-exp(-max(f,0.)*den*mix(.35,1.,smoothstep(0.,.6,max(uBody,uAv*.7)))*(p.y<BASE+1.?3.:1.));
    if(a>.004){
      vec2 L=normalize(vec2(uSun.x*1.3,max(uSun.y,.12)+.25));
      float sh=0.;
      sh+=clamp(storm(p+L*.45,4),0.,1.2)*.75;
      sh+=clamp(storm(p+L*1.3,3),0.,1.6)*.5;
      sh+=clamp(storm(p+L*3.,2),0.,2.4)*.3;
      float li=exp(-sh*1.05);
      float ht=smoothstep(BASE-.2,BASE+6.5,p.y);
      vec3 sc=mix(amb*.34,amb*.86,ht);
      vec3 c=sc+lit*li*mix(.3,.95,ht);
      c+=lit*.22*exp(-f*2.2)*exp(-sd*1.5);
      c=mix(c,c*vec3(.8,1.02,.92),uHail*smoothstep(8.,3.,p.y)*.6);
      c+=fl*vec3(.75,.8,1.)*(1.1-.6*ht)*(.5+.5*exp(-f));
      col=mix(col,c,a);
    }
    if(fw>0.){float a2=1.-exp(-fw*9.);col=mix(col,amb*(.22+.12*fb(p*3.+uT*.2))+fl*.4,a2);}
    // Tornado
    if(uFun>.01){
      float bt=BASE-.5,y=p.y/bt,tip=1.-uFun*1.06;
      float cx=uX+uFunX+sin(p.y*1.3+uT*.7)*.16*(1.2-y)+sin(uT*.23)*.2;
      float r=mix(.1,.62,pow(clamp(y,0.,1.),1.7))*uFat*(.4+.6*uFun);
      float d=(p.x-cx)/r,ed=(n2(vec2(d*1.5+uT*5.,p.y*4.))-.5)*.35;
      float a3=smoothstep(1.05,.72,abs(d)+ed)*smoothstep(tip-.02,tip+.14,y)*step(y,1.25);
      vec3 c=amb*(.3+.24*clamp(.5+d*.5*sign(uSun.x-.001),0.,1.)+.1*n2(vec2(d*3.+uT*7.,p.y*6.+d)));
      col=mix(col,c+fl*.4,a3*.96);
      vec2 b=vec2((p.x-cx)/(.75*uFat),p.y/(.5*uFat));
      float de=smoothstep(1.,.1,length(b)+(fb(b*2.+vec2(uT*2.,-uT))-.5)*.9)*smoothstep(.75,1.,uFun);
      col=mix(col,mix(vec3(.36,.29,.22),amb*.5,.4),de*.85);
    }
    if(fs>0.){float a2=1.-exp(-fs*4.5);float t=smoothstep(1.,BASE+.8,p.y);
      col=mix(col,amb*mix(.24,.62,t)+lit*.16*t+fl*.4,a2);}
  }
  // Under the base: a ceiling that closes in from the side the storm is on.
  float ov=mix(mix(uOver.x,uOver.y,smoothstep(0.,.5,uv.x)),uOver.z,smoothstep(.5,1.,uv.x));
  if(ov>.003&&v>-.02){
    float pv=max(v,0.)+.13;
    vec2 c=vec2((uv.x-.5)*asp/pv*.8+uT*.05,.55/pv+uT*.02);
    float n=fb(c*1.5)*.65+bil(c*.8+4.,4)*.6;
    float a=ov*smoothstep(-.02,.34,v+(n-.5)*.18)*.94;
    vec3 c2=amb*mix(.62,.2,uDark)*(.6+n*.75);
    c2=mix(c2,c2*vec3(.82,1.12,.98),uHail);
    c2+=uFlash.x*vec3(.55,.6,.75)*(.35+n*.5);
    // the funnel and rain near the horizon stay visible below the ceiling's edge
    col=mix(col,c2,a*(1.-uFun*.75*smoothstep(.36,.12,v)*exp(-pow((p.x-uX-uFunX)/2.2,2.))));
  }
  col=pow(clamp(col,0.,1.),vec3(.96));
  col+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)*.012;
  gl_FragColor=vec4(col,1.);
}`;

export class Sky {
  constructor(canvas) {
    this.c = canvas; this.scale = .6; this.slow = 0; this.zoom = 11;
    const gl = this.gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
    if (gl) {
      this.build();
      canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
      canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.build(); });
    } else this.x2 = canvas.getContext('2d');
  }
  build() {
    const gl = this.gl, pr = gl.createProgram();
    for (const [t, src] of [[gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'], [gl.FRAGMENT_SHADER, FS]]) {
      const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
      gl.attachShader(pr, s);
    }
    gl.linkProgram(pr); gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    const d = new Uint8Array(256 * 256); let s = 1234567;
    for (let i = 0; i < d.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = s >> 16; }
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, 256, 256, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, d);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.u = {};
    for (let i = 0, n = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS); i < n; i++) {
      const f = gl.getActiveUniform(pr, i); this.u[f.name] = [gl.getUniformLocation(pr, f.name), f.type];
    }
  }
  /** Drop resolution on slow devices, recover on fast ones. */
  tune(ms) {
    this.slow = this.slow * .95 + ms * .05;
    if (this.slow > 27 && this.scale > .28) { this.scale *= .85; this.slow = 18; }
  }
  /** Horizontal km from screen centre to a 0..1 screen position. */
  toScreen(km, aspect, hy) { return .5 + km / (aspect * this.zoom / (1 - hy)); }
  draw(w, h, L, s, o) {
    const dt = o.dt ?? .016;
    const want = s ? clamp(s.H + 1.7, 10.5, 17.5) + (o.pad || 0) : 10.5;
    this.zoom += (want - this.zoom) * (1 - Math.exp(-dt * (o.snap ? 99 : .5)));
    const W = Math.max(2, Math.round(w * this.scale)), H = Math.max(2, Math.round(h * this.scale));
    if (this.c.width !== W || this.c.height !== H) { this.c.width = W; this.c.height = H; }
    if (!this.gl) {
      const g = this.x2.createLinearGradient(0, 0, 0, H), css = c => `rgb(${c.map(v => clamp(v) * 255 | 0)})`;
      g.addColorStop(0, css(L.zen)); g.addColorStop(1, css(L.hor)); this.x2.fillStyle = g; this.x2.fillRect(0, 0, W, H);
      const ov = o.over ? Math.max(...o.over) : 0;
      this.x2.fillStyle = `rgba(35,42,48,${ov * .8})`; this.x2.fillRect(0, 0, W, H); return;
    }
    if (this.lost) return;
    const gl = this.gl, p = s ? shape(s) : null; gl.viewport(0, 0, W, H);
    const v = {
      uRes: [W, H], uT: o.t % 4000, uHy: o.hy, uTop: this.zoom, uCam: o.cam || 0,
      uZen: L.zen, uHor: L.hor, uSunC: L.sunC, uAmb: L.amb, uSun: L.sun, uNight: L.night, uFair: o.fair, uMoon: .043,
      uX: o.x ?? 0, uH: s?.H ?? 3, uW: s?.wide ?? 1, uBody: s?.body ?? 0, uErode: s?.erode ?? 0, uTilt: p?.tilt ?? 0, uRise: s?.rise ?? 0,
      uLine: s?.line ?? 0, uTwist: p?.twist ?? 0, uIce: s?.ice ?? 0, uSeed: ((s?.seed ?? 0) * 3.37) % 40,
      uAv: s?.av ?? 0, uFwd: p?.fwd ?? 1, uBack: p?.back ?? 1,
      uRain: s?.rain ?? 0, uReach: s?.reach ?? 0, uRainX: p?.rainX ?? 0, uRainW: p?.rainW ?? 1, uTrail: p?.trail ?? 0, uHail: s?.hail ?? 0, uSnow: o.snow ?? 0,
      uShelf: p?.shelf ?? 0, uLead: p?.lead ?? 0, uWall: p?.wall ?? 0, uWallX: p?.wallX ?? 0, uFun: s?.funnel ?? 0, uFunX: p?.tornX ?? 0, uFat: 1 + 1.6 * Math.exp(-((((o.x ?? 0) - 1.6) / 2.5) ** 2)),
      uOver: o.over || [0, 0, 0], uFlash: [o.flash || 0, o.flashX || 0], uDark: o.dark ?? .8, uWind: o.wind || 0, uN: 0,
    };
    for (const n in this.u) {
      const [l, t] = this.u[n], x = v[n];
      if (t === gl.FLOAT) gl.uniform1f(l, x); else if (t === gl.FLOAT_VEC2) gl.uniform2fv(l, x);
      else if (t === gl.FLOAT_VEC3) gl.uniform3fv(l, x); else gl.uniform1i(l, x);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

const mix3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const S = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Light for an hour of day (0..24) and winter fraction: sky colours, sun, ambient. */
export function light(hour, winter = 0) {
  const el = Math.sin((hour - 6) / 12 * Math.PI) * (1 - .25 * winter) - winter * .04;
  const day = S(-.12, .28, el), gold = S(-.2, .04, el) * S(.42, .06, el);
  let zen = mix3([.025, .04, .10], mix3([.17, .42, .74], [.36, .52, .68], winter), day);
  let hor = mix3([.07, .10, .19], mix3([.70, .84, .90], [.80, .85, .88], winter), day);
  zen = mix3(zen, [.27, .30, .50], gold * .55); hor = mix3(hor, [.98, .62, .40], gold * .75);
  const sunC = mix3([.10, .13, .22], mix3([.92, .88, .80], [1, .62, .38], gold), S(-.16, .1, el));
  const amb = mix3([.10, .13, .22], mix3([.60, .68, .76], [.56, .50, .58], gold), S(-.2, .22, el));
  return { zen, hor, sunC, amb, sun: [(hour - 12) / 6 * .95, el * .86, S(-.1, .02, el)], night: S(.02, -.2, el), day, gold, el };
}
