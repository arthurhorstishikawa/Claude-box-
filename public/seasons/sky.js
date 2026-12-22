// The sky in three dimensions. Each storm is a volume, ray-marched at low resolution. Its shape is
// a continuous function of the model state in storms.js, so it can be walked under or orbited.
import * as THREE from './vendor/three.module.min.js';
import { shape, BASE, clamp } from './storms.js';

const FS = `precision highp float; precision highp sampler3D;
varying vec2 vUv;
uniform sampler3D uN; uniform float uT; uniform float uJ; uniform vec2 uSub;
uniform vec3 uRo,uF,uR,uU; uniform vec2 uTan;
uniform vec3 uZen,uHor,uSunC,uAmb,uSun; uniform float uSunA,uNight,uFair,uGround;
uniform vec3 uGrass;
uniform vec3 uS; uniform float uH,uW,uBody,uErode,uTilt,uRise,uLine,uTwist,uSpin,uIce,uSeed;
uniform float uAv,uFwd,uBack,uRain,uReach,uRainX,uRainW,uTrail,uHail,uSnow,uShelf,uLead,uWall,uWallX,uFun,uFunX,uWind;
uniform vec4 uFlash;
const float BASE=${BASE.toFixed(2)};
const int N=64;
float smin(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
float smax(float a,float b,float k){return -smin(-a,-b,k);}
vec2 nz(vec3 p){return texture(uN,p).rg;}

// How near the end of a squall line: 0 along its middle, 1 at the tip.
float tip(float z){float L=uLine*30.;return uLine*smoothstep(L*.42,L+1.5,abs(z+uLine*3.*sin(uSeed)));}
// The front swept into a bow, its ends hooked back like bookends, with outflow surges along it.
float deep(float E){return uLine*7.*(1.-.65*E);}
float front(float z,float E){return uLine*((1.-z*z*.0032)*1.5-E*E*(z<0.?4.2:2.6)+.75*sin(z*.41+uSeed)+.4*sin(z*.97+uSeed*2.3));}
// Signed depth (km) inside the storm. Structure first (towers, plates, anvil), noise second.
float gB; // billow value at the last sample: creases sit in shade
float col1(vec2 d,float y,float w,float top,float lift){return smin(smin(w-length(d),(top-y)*.85,1.),lift*1.6,.25);}
float storm(vec3 p,float det){
  vec3 q=p-uS;gB=.5;
  float L=uLine*30.,E=tip(q.z),bow=front(q.z,E),zc=q.z-clamp(q.z,-L,L);
  // Cells along the line: shoulder to shoulder in the middle, separate shrinking towers at the ends
  float cell=.5+.5*sin(q.z*.78+uSeed+.8*sin(q.z*.21));
  float H=uH-uLine*(uH-BASE)*(.24*(.5+.5*sin(q.z*.62+uSeed)*sin(q.z*.23+1.))+E*(.3+.42*(1.-cell)+.22*E));
  float y=q.y-BASE,h=clamp(y/max(H-BASE,.1),0.,1.);
  float ax=uTilt*y*.42+uLine*sin(q.z*.3+uSeed)*1.1+bow;
  float dx=q.x-ax,D=deep(E),bk=clamp(-dx/max(D+2.,.1),0.,1.);
  H-=uLine*(H-BASE)*(.3*bk+.12*bk*sin(q.x*.9+q.z*.5+uSeed));
  vec2 v=vec2(dx<0.?min(0.,dx+D):dx,zc);
  float ang=atan(q.z,q.x-ax);
  float lam=uTwist*smoothstep(8.2,4.6,q.y);               // laminar, rotating lower storm
  // Profile: a cauliflower column, or a flared bell with stacked plates once it rotates.
  float w=uW*(1.+uLine*.2*sin(q.z*.5+uSeed*2.)-E*(.22+1.05*(1.-cell)*smoothstep(.25,.9,E)))*mix(.84+.28*sin(h*3.6+.5),1.02-.62*h+.72*h*h+.2*exp(-y*y*.5),uTwist);
  float pl=q.y*1.15+ang*.159*2.+uSpin*.32+uSeed;          // helical phase
  float st=fract(pl);w+=lam*(.5*(1.-st)*smoothstep(0.,.16,st)-.16);
  float lift=y-uErode*(H-BASE)*.75;
  // Behind a shelf the storm's front hangs low, so the two join without a gap
  lift+=uLine*uShelf*.55*smoothstep(-1.5,1.5,q.x-ax);
  // Clear slot: dry air wraps behind the mesocyclone and eats into the base.
  if(uFun+uTwist>.05){vec2 sl=q.xz-vec2(uWallX-2.1,1.9);lift-=uTwist*uReach*1.7*exp(-dot(sl,sl)*.42);}
  float f=col1(v,q.y,w,H,lift)-(1.-uBody)*(uW+.12);
  float solo=(1.-uLine)*(1.-uTwist);
  if(solo>.02&&y>-1.&&length(v)<uW*2.+2.){
    // An ordinary storm is a cluster: turrets push up around the core, each on its own clock
    for(int i=0;i<4;i++){float k=float(i),a=k*1.75+uSeed,g=.5+.5*sin(uRise*.55+k*1.9+uSeed);vec2 c=vec2(cos(a),sin(a))*uW*(.78+.12*k);
      f=smax(f,col1(q.xz-c-vec2(uTilt*y*.42,0.),q.y,uW*(.62-.05*k),BASE+(H-BASE)*(.42+.13*k+.2*g),lift)-(1.-uBody*solo)*(uW+.5),.4);}
  }
  if(uTwist>.02){
    // Flanking line: younger towers stepping up into the main updraft from the southwest.
    for(int i=0;i<3;i++){float k=float(i)+1.;vec2 c=vec2(-uW*.62-k*1.75,k*1.15+.4);
      float t=BASE+(H-BASE)*(.66-.17*k+.05*sin(uRise*.5+k*2.));
      f=smax(f,col1(q.xz-c-vec2(uTilt*y*.3,0.),q.y,1.55-.22*k,t,y-.12*k)-(1.-uBody*uTwist)*2.4,.55);}
    // Vault: the rain falls well downwind of the updraft.
    vec2 r=vec2(q.x-uRainX*1.05,q.z+2.6);
    f=smax(f,col1(r,q.y,uRainW*1.12,BASE+(H-BASE)*.6,y-.5-.12*length(r))-(1.-uBody*uTwist*smoothstep(.1,.7,uRain))*(uRainW+.4),1.3);
  }
  if(f>-2.6){
    float c=cos(uSpin),s=sin(uSpin);vec2 u=mix(q.xz,mat2(c,-s,s,c)*vec2(q.x-ax,q.z),uTwist);
    vec3 np=vec3(u.x,q.y-uRise,u.y)*.088+uSeed*.137;
    float b=nz(np).r;gB=b;b-=.5;
    if(det>.5){float n1=nz(np*2.9+.3).r;b+=(n1-.5)*.46;gB=gB*.6+n1*.4;if(det>1.5&&abs(f)<1.6){float n2=nz(np*7.7+.6).r;b+=(n2-.5)*.3*(1.-.7*E);gB+=(n2-.5)*.45;}}
    float up=smoothstep(-.1,1.5,y);
    if(uTwist>.05){float rr=length(vec2(q.x-uWallX,q.z-.8)),sp=sin(atan(q.z-.8,q.x-uWallX)*2.+rr*1.25+uSpin*1.2+b*2.5),un=uTwist*uBody*(1.-up)*exp(-rr*rr*.02);f+=sp*.2*un;gB=mix(gB,.5+.5*sp,un*.75);}
    f+=b*mix(mix(2.5,3.1,smoothstep(4.,9.,q.y)),.5,lam)*up*uBody;
    // Underside: smooth where air rises, ragged and churning behind a gust front.
    f+=b*(1.-up)*mix(.35,1.3,uLine)*uBody;
    f-=lam*uBody*.14*smoothstep(.12,0.,min(st,1.-st));
  }
  if(uAv>.004){
    float ya=uH-1.55,u=q.x-uTilt*(uH-BASE)*.42-bow;
    float rz=(uFwd+uBack)*mix(.42,.5,uTwist);
    float wob=nz(vec3(q.x*.012,.2,q.z*.012)+uSeed*.21).g-.5;
    float e=length(vec2(u/(u>0.?uFwd*mix(1.12,1.45,uTwist):uBack*mix(1.1,1.5,uTwist)),zc/(rz*mix(1.,1.25,uTwist))))+wob*.5;
    if(e<1.5){
      float th=mix(1.15,2.,uTwist)*(1.-min(e*e,1.)*.72)+uLine*uTrail*.2*smoothstep(1.,-5.,u);
      float yy=q.y-ya-.35*e*e;                            // the edge lifts and thins
      float g=smin(yy>0.?(th*.62-yy)*1.3:th+yy,(1.-e)*3.5,.45)-(1.-uAv)*mix(1.8,1.2,uTwist);
      vec2 n=nz(vec3(q.x*.03-uT*.0006,q.y*.1,q.z*.045)+uSeed*.21);
      g+=(n.g-.5)*mix(1.5,1.1,uTwist);
      if(det>.5){
        // Mammatus pouches hang from the underside; the top is streaked with ice.
        float un=smoothstep(.35,-.5,yy)*uIce,mm=nz(vec3(q.x*.17,.37,q.z*.17)+uSeed*.1).r;
        g+=(mm-.42)*1.5*un*smoothstep(1.,.75,e);g+=(nz(vec3(q.x*.06,q.y*.3,q.z*.2)).g-.5)*.8*(1.-un);
        g+=(nz(vec3(q.x*.035,q.y*.16,q.z*.13)+uSeed*.3).g-.5)*1.5*smoothstep(.5,1.,e);if(g>f)gB=mix(.55,mm,un);
      }
      f=smax(f,g,.8);
    } else f=max(f,-(e-1.)*min(uFwd,uBack));
  }
  return f;
}
float cap(vec3 p,vec3 a,vec3 b,float r0,float r1){vec3 d=b-a;float t=clamp(dot(p-a,d)/dot(d,d),0.,1.);vec3 e=p-a-d*t;e.y*=1.5;return mix(r0,r1,t)-length(e);}
// Low cloud: the tiered shelf ahead of a line; wall cloud, tail and inflow band under a supercell.
vec4 gL; // shelf detail at the last sample: lip, depth under the storm, striation, billow
float low(vec3 p,bool full){
  float f=-3.;vec3 q=p-uS;gL=vec4(.5,0.,0.,0.);
  if(uShelf>.01){
    float E=tip(q.z),L=max(uLine*30.,2.),zc=max(abs(q.z)-L,0.),fr=uLead+front(q.z,E);
    if(zc<2.5&&q.x<fr+2.4&&q.x>fr-14.){           // skip the noise where there can be no shelf
    float n=nz(vec3(q.x*.05-uT*.004,q.y*.1,q.z*.045)).g-.5,n2=nz(vec3(q.x*.24-uT*.02,q.y*.55,q.z*.15)).g-.5;
    float y=q.y+n*.7,h=clamp((y-.45)/(BASE+1.2),0.,1.);
    // Stacked laminar lips: each plate juts forward over a dark recess, and they step back upward
    float st=fract(h*4.4+n*.9),lip=(1.-st)*(1.-st)*smoothstep(0.,.16,st);
    float edge=fr+n*1.7-4.4*pow(h,1.15)+1.5*lip*(1.-E*.6);
    float u=edge-q.x;                                       // km behind the leading edge
    // The whale's mouth: behind the lip the underside lifts and turns ragged
    float in1=smoothstep(.5,3.2,u),b=full&&in1>0.?nz(vec3(q.x*.13-uT*.012,q.y*.3,q.z*.13)).r-.45:0.;
    float lo=.42+E*.55+1.2*in1+n2*mix(.16,.8,in1)-b*1.1*in1;
    float fine=full&&in1<1.?nz(vec3(q.x*.4,q.y*2.3+n*2.,q.z*.06)).g-.5:0.;  // hair-thin striations
    float g=min(smin(u*.8,(q.y-lo)*1.2,.25),(BASE+2.6-.6*max(u-1.4,0.)-1.3*E-y)*.9)+n2*.22+fine*.16*(1.-in1);
    // Toward the ends the shelf thins, lifts and tears into scud
    g-=E*E*(.55+2.6*max(n2+.12,0.)+1.6*max(-n,0.))+zc*.8;
    f=min(g,(8.-u)*.6)-(1.-uShelf)*1.6;
    gL=vec4(lip,in1,fine,b);}
  }
  if(uWall>.01){
    vec3 w=q-vec3(uWallX,BASE,.8);
    float a=uSpin*3.,c=cos(a),s=sin(a);
    float n=nz(vec3(mat2(c,-s,s,c)*w.xz,w.y*1.4).xzy*.3).r-.5,r=length(w.xz);
    float g=smin(1.5+w.y*.55-r,w.y+1.05*uWall-.18*r,.3);
    g=min(g,.8-w.y)+n*.62;
    // Tail cloud drawn in from the rain side, and the long laminar inflow band
    float m=nz(vec3(q.x*.22+uT*.03,q.y*.4,q.z*.3)).g-.5;
    float tail=cap(q,vec3(uWallX+.6,BASE-.55,.5),vec3(uWallX+4.6,BASE-.25,-.9),.5,.12)+m*.55-(1.-uWall)*1.;
    float band=cap(q,vec3(1.2,BASE+.35,1.6),vec3(9.,BASE+.7,3.8),.6,.02)+m*.55-(1.-uWall)*1.2;
    f=max(f,smax(smax(g,tail,.3),band,.4));
  }
  return f;
}
float rainD(vec3 p){
  float topy=BASE+.8+uErode*(uH-BASE)*.6;
  if(uRain<.004||p.y>topy)return 0.;
  vec3 q=p-uS;q.z+=uTwist*2.6;float L=uLine*30.,zc=q.z-clamp(q.z,-L,L),E=tip(q.z);if(E>.85)return 0.;
  float x=q.x+(BASE-p.y)*uWind*.012,k=x-uRainX-front(q.z,E);if(k<0.)k=min(0.,k+deep(E)*1.1);
  float ft=1.+.45*uRain*smoothstep(.9,0.,p.y);float g=exp(-(k*k+zc*zc)/(uRainW*uRainW*ft));
  float tr=uTrail>.1?smoothstep(-uTrail-2.,-uTrail+4.,x)*smoothstep(uRainX+1.,uRainX-3.,x)*exp(-zc*zc/9.)*.4:0.;
  float v=nz(vec3(x*.16,uT*.004,q.z*.16)).g;
  float st=nz(vec3(x*.5+p.y*.05,p.y*.03+uT*.09,q.z*.5)).g;
  float head=smoothstep(-.35,.3,p.y-BASE*(1.-uReach)*1.05+(v-.5)*1.2);
  return (g+tr)*(1.-smoothstep(.15,.85,E))*uRain*(mix(.12,.42,uLine)+mix(2.3,1.4,uLine)*v*v)*(.45+1.1*st)*head*smoothstep(topy,topy-1.,p.y)*clamp(uBody*2.+uAv*.7,0.,1.);
}
vec3 skyc(vec3 rd){
  float hz=clamp(rd.y,0.,1.);
  vec3 c=mix(uHor,uZen,pow(hz,.55));
  float sd=acos(clamp(dot(rd,uSun),-1.,1.));
  c+=uSunC*(.3*exp(-sd*3.2)+.5*exp(-sd*11.))*uSunA;
  c=mix(c,vec3(1.,.97,.86),smoothstep(.052,.044,sd)*uSunA);
  if(uNight>.01){
    vec3 a=floor(rd*190.);float s=fract(sin(dot(a,vec3(12.9,78.2,37.7)))*43758.5);
    c+=uNight*smoothstep(.9975,1.,s)*vec3(.9,.95,1.)*smoothstep(.02,.2,rd.y);
    vec3 m=normalize(vec3(-uSun.x,.55,-.62));float d=acos(clamp(dot(rd,m),-1.,1.));
    float disc=smoothstep(.05,.045,d)*smoothstep(.036,.044,length(rd-m-vec3(.018,.012,0.)));
    c=mix(c,vec3(.93,.94,.88),disc*uNight);c+=uNight*.12*exp(-d*7.);
  }
  return c;
}
void main(){
  vec2 s=vUv*2.-1.+uSub;
  vec3 rd=normalize(uF+uR*s.x*uTan.x+uU*s.y*uTan.y);
  vec3 col=skyc(rd);
  float tg=rd.y<-.0005?uRo.y/-rd.y:1e5;
  if(rd.y<0.){
    vec3 p=uRo+rd*tg;vec3 c=uHor*.8;
    if(uGround>.5){
      vec2 cell=floor(p.xz*mat2(.9,.3,-.3,.9)*.22);float k=fract(sin(dot(cell,vec2(41.3,289.1)))*4375.5);
      c=uGrass*(.82+.2*k)*(uAmb*.7+uSunC*.55)*(.6+.8*nz(vec3(p.x*.07,.3,p.z*.07)).g);
      vec2 q=p.xz-uS.xz;float L=uLine*30.;q.y-=clamp(q.y,-L,L);
      c*=1.-.62*max(uBody,uAv*.7)*exp(-dot(q,q)/(uW*uW*3.));
    }
    col=mix(c,uHor,smoothstep(0.,110.,min(tg,110.)));
  }
  if(uFair>.01&&rd.y>.02){
    float t=(2.6-uRo.y)/rd.y;vec3 p=uRo+rd*t;
    vec3 c=vec3(p.x*.045+uT*.0012,.4,p.z*.045);
    float f1=nz(c*3.1).r*.35+nz(c*8.3).r*.17+nz(c*21.).r*.08-.1,d=nz(c).g*.75+f1,d2=nz(c+uSun*.03).g*.75+nz(c*3.1+uSun*.06).r*.35+nz(c*8.3+uSun*.1).r*.17-.06;
    float a=smoothstep(.75-uFair*.42,.86-uFair*.38,d)*smoothstep(.02,.16,rd.y);
    col=mix(col,mix(uAmb*.82,uSunC+uAmb*.18,clamp(.7-(d2-d)*4.-uFair*.35*(d-.4),0.,1.)),a*.9);
  }
  if(uBody+uAv+uRain>.006){
    // Clip the ray to the storm's box
    float ex=max(max(uFwd,uBack)*mix(1.45,1.95,uTwist)+uTilt*6.,uTrail+3.)+5.+uLine*5.,ez=(uFwd+uBack)*mix(.62,.86,uTwist)+uLine*30.+4.+uTwist*4.;
    vec3 b0=vec3(uS.x-ex,0.,uS.z-ez),b1=vec3(uS.x+ex,uH+1.8,uS.z+ez);
    vec3 ir=1./(rd+vec3(1e-5)),a0=(b0-uRo)*ir,a1=(b1-uRo)*ir,mn=min(a0,a1),mx=max(a0,a1);
    float t0=max(max(mn.x,mn.y),max(mn.z,0.)),t1=min(min(mx.x,mx.y),min(mx.z,tg));
    if(t1>t0){
      float jit=fract(52.9829189*fract(dot(gl_FragCoord.xy+5.588238*uJ,vec2(.06711056,.00583715))));
      float t=t0+jit*.5,tr=1.,gl=1.,fwd=pow(max(dot(rd,uSun),0.),9.)*uSunA;vec3 ac=vec3(0.);
      vec3 L=normalize(uSun+vec3(0.,.25,0.));
      // Tornado: solved exactly against its axis, then slotted in at the right depth
      float tf=1e5,fa=0.;vec3 fc=vec3(0.);
      if(uFun>.01){
        vec2 ax=uS.xz+vec2(uFunX,.8);float hl=dot(rd.xz,rd.xz);tf=dot(ax-uRo.xz,rd.xz)/hl;
        vec3 p=uRo+rd*tf;float bt=BASE-.4,y=p.y/bt,side=((p.x-ax.x)*rd.z-(p.z-ax.y)*rd.x)/sqrt(hl);
        side-=sin(p.y*1.5+uT*.7)*.13*(1.2-y)+sin(uT*.23)*.1;
        float r=mix(.07,.5,pow(clamp(y,0.,1.),1.8))*(.4+.6*uFun),d=side/r;
        float e=(nz(vec3(d*.09+uT*.22,p.y*.35,uT*.05)).g-.5)*.6,tip=1.-uFun*1.06;
        if(tf>0.&&p.y>-.02){
          fa=smoothstep(1.05,.7,abs(d)+e)*smoothstep(tip-.02,tip+.14,y)*step(y,1.3);
          fc=uAmb*(.26+.2*sqrt(max(1.-d*d,0.))+.18*nz(vec3(d*.12+uT*.3,p.y*.4-d*.1,.5)).r);
          float de=smoothstep(1.,.1,length(vec2(side/.55,p.y/.42))+(nz(vec3(side*.4+uT*.12,p.y*.5-uT*.1,.2)).g-.5)*1.1)*smoothstep(.75,1.,uFun);
          fc=mix(fc,mix(vec3(.36,.29,.22),uAmb*.5,.4),de);fa=max(fa,de*.85);
        } else tf=1e5;
      }
      vec3 rc=mix(mix(uHor*.42,uAmb*.6,.55),vec3(.86,.9,.95)*(uAmb+uSunC*.25),uSnow*.75);
      rc=mix(rc,vec3(.30,.42,.40)*(uAmb.g+.3),clamp(uHail,0.,1.)*.35);
      float pm=-1.,pd=0.;                                  // last sample outside: depth and step
      for(int i=0;i<N;i++){
        if(t>t1||tr<.04)break;
        vec3 p=uRo+rd*t;
        if(t>tf){ac+=tr*fa*fc;tr*=1.-fa;tf=1e5;}
        float f=storm(p,t<48.?2.:1.),ds=max(-f*.7,.2+t*.0065);
        float g=p.y<BASE+1.+uShelf*1.8?low(p,true):-3.;vec4 lw=gL;
        // Just crossed into cloud: step back to the surface, so its edge is crisp and free of grain
        float m=max(f,g);
        if(m>.12&&pm<0.&&pd>.1){t-=pd*clamp((m-.05)/(m-pm),0.,.95);pd=0.;continue;}
        float rn=rainD(p);
        if(p.y<BASE+1.5+uShelf*1.6)ds=min(ds,max(.45,.3+t*.02));
        if(f>0.||g>0.)ds=.16+t*.0065;
        ds=min(ds,max(tf-t+.02,.05));
        float fl=uFlash.w*exp(-dot(p-uFlash.xyz,p-uFlash.xyz)/22.);
        if(f>0.){
          float den=mix(3.4,1.5,smoothstep(uH-3.2,uH-1.4,p.y)*uIce)*mix(.35,1.,smoothstep(0.,.6,max(uBody,uAv*.7)));
          float bl=gB,a=1.-exp(-min(f*3.2+.1,1.6)*den*ds);
          vec3 c;
          if(tr>.06){
            float sh=clamp(storm(p+L*.35,0.),0.,.8)*1.1+clamp(storm(p+L*1.1,0.),0.,1.6)*.75+clamp(storm(p+L*3.2,0.),0.,2.6)*.42;
            gl=max(exp(-sh*1.25),.3*exp(-sh*.3));
          }
          float ht=smoothstep(BASE-.2,BASE+7.,p.y),cr=smoothstep(.12,.78,bl);
          c=mix(uAmb*.2,uAmb*.8,ht)*mix(mix(.42,.7,ht),mix(1.32,1.12,ht),cr)+uSunC*gl*mix(.24,.8,ht)*mix(.72,1.06,cr);
          c+=uSunC*fwd*exp(-f*4.)*.5;
          c=mix(c,c*vec3(.74,1.02,.9),uHail*smoothstep(7.5,2.8,p.y)*.65);
          c+=fl*vec3(.75,.8,1.)*1.3;
          c=mix(c,uHor,1.-exp(-t*.0055));
          ac+=tr*a*c;tr*=1.-a;
        }
        if(g>0.){
          float a=1.-exp(-min(g*3.+.1,1.6)*4.*ds),k=smoothstep(.9,BASE+.8,p.y);
          float o1=clamp(low(p+vec3(.34,.42,0.),false)*1.5,0.,1.),o2=clamp(-low(p-vec3(0.,.5,0.),false),0.,1.);
          // Under the parent storm the shelf falls into shade; its lips catch the open sky ahead
          float sh=uShelf*max(lw.y,smoothstep(BASE-.1,BASE+1.9,p.y)*.8);
          vec3 c=(uAmb*mix(.34,.74,k)+uSunC*.13*k)*mix(1.25,.42,o1)*mix(1.,.72,o2)*vec3(.94,1.,1.02)*mix(.62,1.,uShelf);
          c*=mix(1.,(.72+.55*lw.x)*(1.+lw.z*.7),uShelf)*mix(1.,.5+.55*lw.w,sh)*mix(1.,.6,uShelf*smoothstep(BASE-.3,BASE+1.5,p.y));
          c=mix(c,c*vec3(.8,1.06,.98),uShelf*lw.y*.7);c+=fl*.6;ac+=tr*a*mix(c,uHor,1.-exp(-t*.0055));tr*=1.-a;
        }
        if(rn>.002){float a=1.-exp(-rn*ds*mix(mix(.62,.3,uTwist),.36,uLine));ac+=tr*a*(rc+fl*.4);tr*=1.-a;}
        t+=ds;pm=m;pd=ds;
      }
      if(tf<t1){ac+=tr*fa*fc;tr*=1.-fa;}
      if(tr<.04){ac/=1.-tr;tr=0.;}
      col=ac+col*tr;
    }
  }
  col+=uFlash.w*vec3(.05,.055,.07);
  col+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)*.012;
  gl_FragColor=vec4(clamp(col,0.,1.),1.);
}`;

/** Tileable 3D noise. Red: rounded cellular billows. Green: soft value noise. */
function noise3() {
  const n = 48, d = new Uint8Array(n * n * n * 2); let s = 7;
  const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 | 0) >>> 0) / 4294967296;
  const cells = [4, 8, 16].map(c => ({ c, p: Float32Array.from({ length: c * c * c * 3 }, rnd), v: Float32Array.from({ length: c * c * c }, rnd) }));
  let o = 0;
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let r = 0, g = 0, a = .56;
    for (const { c, p, v } of cells) {
      const X = x * c / n, Y = y * c / n, Z = z * c / n, i = X | 0, j = Y | 0, k = Z | 0, fx = X - i, fy = Y - j, fz = Z - k; let m = 9;
      for (let dz = -1; dz < 2; dz++) for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) {
        const q = (((k + dz + c) % c) * c + (j + dy + c) % c) * c + (i + dx + c) % c, ex = dx + p[q * 3] - fx, ey = dy + p[q * 3 + 1] - fy, ez = dz + p[q * 3 + 2] - fz, e = ex * ex + ey * ey + ez * ez; if (e < m) m = e;
      }
      r += a * (1 - Math.min(1, m * 1.15));
      const u = fx * fx * (3 - 2 * fx), w = fy * fy * (3 - 2 * fy), t = fz * fz * (3 - 2 * fz), V = (A, B, C) => v[(((k + C) % c) * c + (j + B) % c) * c + (i + A) % c], l = (A, B, T) => A + (B - A) * T;
      g += a * l(l(l(V(0, 0, 0), V(1, 0, 0), u), l(V(0, 1, 0), V(1, 1, 0), u), w), l(l(V(0, 0, 1), V(1, 0, 1), u), l(V(0, 1, 1), V(1, 1, 1), u), w), t);
      a *= .5;
    }
    d[o++] = clamp((r - .28) * 1.55) * 255; d[o++] = clamp((g - .49) * 1.5 + .5) * 255;
  }
  const t = new THREE.Data3DTexture(d, n, n, n);
  t.format = THREE.RGFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

const VS = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,1.,1.);}';
export class Sky {
  constructor(renderer) {
    this.r = renderer; this.scale = .42;
    const V3 = () => new THREE.Vector3(), u = this.u = { uN: { value: noise3() } };
    for (const m of FS.matchAll(/uniform (float|vec[234]) ([\w,]+);/g)) for (const n of m[2].split(',')) u[n] = { value: { float: 0, vec2: new THREE.Vector2(), vec3: V3(), vec4: new THREE.Vector4() }[m[1]] };
    for (const n in u) if (n !== 'uN' && u[n].value?.clone) u[n].value = u[n].value.clone();
    const target = () => new THREE.WebGLRenderTarget(8, 8, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.rt = target(); this.h = [target(), target()]; this.n = 0; this.fresh = true;
    const quad = m => { const s = new THREE.Scene(), q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); q.frustumCulled = false; s.add(q); return s; };
    const o = { vertexShader: VS, depthTest: false, depthWrite: false, toneMapped: false };
    this.s1 = quad(new THREE.ShaderMaterial({ ...o, uniforms: u, fragmentShader: FS }));
    // Frames are rendered small with shifting samples, then gathered into a history three times as fine that
    // is turned with the camera, so the cloud detail builds up over a few frames.
    this.a = { t: { value: null }, h: { value: null }, uk: { value: 1 }, uD: { value: 20 }, uPx: { value: new THREE.Vector2() }, uTan: u.uTan, uRo: u.uRo, uF: u.uF, uR: u.uR, uU: u.uU, pRo: { value: V3() }, pF: { value: V3() }, pR: { value: V3() }, pU: { value: V3() }, uSub: u.uSub };
    this.s3 = quad(new THREE.ShaderMaterial({ ...o, uniforms: this.a, fragmentShader: `precision highp float;varying vec2 vUv;uniform sampler2D t,h;uniform float uk,uD;uniform vec2 uTan,uPx,uSub;uniform vec3 uRo,uF,uR,uU,pRo,pF,pR,pU;
vec3 past(vec2 q){ // Catmull-Rom: turning the camera must not soften the history
 vec2 N=vec2(textureSize(h,0)),x=q*N,c=floor(x-.5)+.5,f=x-c;if(max(abs(f.x-step(.5,f.x)),abs(f.y-step(.5,f.y)))<.004)return texture2D(h,q).rgb;
 vec2 a=f*(-.5+f*(1.-.5*f)),b=1.+f*f*(-2.5+1.5*f),d=f*(.5+f*(2.-1.5*f)),e=f*f*(-.5+.5*f),m=b+d,o=(c+d/m)/N,l=(c-1.)/N,r=(c+2.)/N;
 vec4 k=vec4(texture2D(h,vec2(o.x,l.y)).rgb,1.)*m.x*a.y+vec4(texture2D(h,vec2(l.x,o.y)).rgb,1.)*a.x*m.y+vec4(texture2D(h,o).rgb,1.)*m.x*m.y+vec4(texture2D(h,vec2(r.x,o.y)).rgb,1.)*e.x*m.y+vec4(texture2D(h,vec2(o.x,r.y)).rgb,1.)*m.x*e.y;return k.rgb/k.a;}
void main(){vec2 s=vUv*2.-1.;vec3 rd=normalize(uF+uR*s.x*uTan.x+uU*s.y*uTan.y),d=uRo+rd*uD-pRo;float z=dot(d,pF);vec2 q=vec2(dot(d,pR)/uTan.x,dot(d,pU)/uTan.y)/z*.5+.5;
// Each low-resolution sample lands on one spot of the fine grid; only the pixels near that spot take it.
ivec2 L=textureSize(t,0);vec2 g=(vUv-uSub*.5)*vec2(L),o=fract(g)-.5;ivec2 i=ivec2(floor(g));vec3 n=texelFetch(t,clamp(i,ivec2(0),L-1),0).rgb,lo=n,hi=n;
for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){vec3 v=texelFetch(t,clamp(i+ivec2(x,y),ivec2(0),L-1),0).rgb;lo=min(lo,v);hi=max(hi,v);}
vec3 soft=texture2D(t,vUv-uSub*.5).rgb;bool off=z<0.||q.x<0.||q.y<0.||q.x>1.||q.y>1.;
if(off||uk>=1.){gl_FragColor=vec4(soft,1.);return;}
float w=exp(-dot(o,o)*9.);gl_FragColor=vec4(mix(clamp(past(q),lo-.03,hi+.03),mix(soft,n,w),max(uk,.3*w+.012)),1.);}` }));
    this.out = { t: { value: null } };
    this.s2 = quad(new THREE.ShaderMaterial({ ...o, uniforms: this.out, fragmentShader: 'varying vec2 vUv;uniform sampler2D t;void main(){vec2 p=1./vec2(textureSize(t,0));vec3 c=texture2D(t,vUv).rgb,b=(texture2D(t,vUv+vec2(p.x,0.)).rgb+texture2D(t,vUv-vec2(p.x,0.)).rgb+texture2D(t,vUv+vec2(0.,p.y)).rgb+texture2D(t,vUv-vec2(0.,p.y)).rgb)*.25;gl_FragColor=vec4(c+clamp((c-b)*.6,-.06,.06),1.);}' }));
    this.c = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }
  /** cam: a three camera whose position is overridden by ro (km). st: storm state or null. */
  draw(w, h, cam, ro, L, st, o) {
    const u = this.u, W = Math.max(8, Math.round(w * this.scale)), H = Math.max(8, Math.round(h * this.scale));
    if (this.rt.width !== W || this.rt.height !== H) { this.rt.setSize(W, H); for (const t of this.h) t.setSize(Math.round(w * 1.5), Math.round(h * 1.5)); this.fresh = true; }
    const A = this.a, n = ++this.n; A.pRo.value.copy(u.uRo.value); A.pF.value.copy(u.uF.value); A.pR.value.copy(u.uR.value); A.pU.value.copy(u.uU.value);
    const halton = (i, b) => { let f = 1, r = 0; while (i) { f /= b; r += f * (i % b); i = i / b | 0; } return r; };
    const p = st ? shape(st) : null, set = v => { for (const k in v) { const x = v[k], t = u[k].value; if (Array.isArray(x)) t.fromArray(x); else u[k].value = x; } };
    cam.updateMatrixWorld(); const e = cam.matrixWorld.elements, th = Math.tan(cam.fov * Math.PI / 360);
    set({
      uJ: n % 64, uSub: [(halton(n % 16 + 1, 2) - .5) * 2 / W, (halton(n % 16 + 1, 3) - .5) * 2 / H], uT: o.t % 6000, uRo: ro, uR: [e[0], e[1], e[2]], uU: [e[4], e[5], e[6]], uF: [-e[8], -e[9], -e[10]], uTan: [th * cam.aspect, th],
      uZen: L.zen, uHor: L.hor, uSunC: L.sunC, uAmb: L.amb, uSun: L.dir, uSunA: L.sunA, uNight: L.night, uFair: o.fair, uGround: o.ground ? 1 : 0, uGrass: o.grass || [.4, .5, .25],
      uS: [o.x || 0, 0, o.z || 0], uH: st?.H ?? 3, uW: (st?.wide ?? 1) * (1.15 + .21 * Math.max(st?.line ?? 0, p?.twist ?? 0)), uBody: st?.body ?? 0, uErode: st?.erode ?? 0, uTilt: p?.tilt ?? 0, uRise: (st?.rise ?? 0) * .8, uLine: st?.line ?? 0, uTwist: p?.twist ?? 0, uSpin: st?.spin ?? 0, uIce: st?.ice ?? 0, uSeed: ((st?.seed ?? 0) * 3.37) % 40,
      uAv: st?.av ?? 0, uFwd: (p?.fwd ?? 1) * 1.4, uBack: (p?.back ?? 1) * 1.4, uRain: st?.rain ?? 0, uReach: st?.reach ?? 0, uRainX: p?.rainX ?? 0, uRainW: (p?.rainW ?? 1) * 1.2, uTrail: p?.trail ?? 0, uHail: st?.hail ?? 0, uSnow: o.snow || 0,
      uShelf: p?.shelf ?? 0, uLead: p?.lead ?? 0, uWall: p?.wall ?? 0, uWallX: p?.wallX ?? 0, uFun: st?.funnel ?? 0, uFunX: p?.tornX ?? 0, uWind: o.wind || 0, uFlash: [...(o.flashAt || [0, 6, 0]), o.flash || 0],
    });
    const r = this.r; r.setRenderTarget(this.rt); r.render(this.s1, this.c);
    const [src, dst] = n % 2 ? this.h : [this.h[1], this.h[0]], jump = Math.abs((o.flash || 0) - (this.fl || 0)); this.fl = o.flash || 0;
    A.t.value = this.rt.texture; A.h.value = src.texture; A.uPx.value.set(1 / W, 1 / H); A.uk.value = this.fresh || o.cut ? 1 : clamp(jump * 4, 0, .8); A.uD.value = Math.max(4, Math.hypot(ro[0] - (o.x || 0), ro[2] - (o.z || 0))); this.fresh = false;
    r.setRenderTarget(dst); r.render(this.s3, this.c); this.out.t.value = dst.texture; r.setRenderTarget(null); r.render(this.s2, this.c);
  }
}

const mix3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const S = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Light for an hour of day (0..24) and winter fraction: sky colours, sun direction, ambient. */
export function light(hour, winter = 0) {
  const a = (hour - 6) / 12 * Math.PI, el = Math.sin(a) * (1 - .25 * winter) - winter * .04;
  const day = S(-.12, .28, el), gold = S(-.2, .04, el) * S(.42, .06, el);
  let zen = mix3([.025, .04, .10], mix3([.17, .42, .74], [.36, .52, .68], winter), day);
  let hor = mix3([.07, .10, .19], mix3([.70, .84, .90], [.80, .85, .88], winter), day);
  zen = mix3(zen, [.27, .30, .50], gold * .55); hor = mix3(hor, [.98, .62, .40], gold * .75);
  const sunC = mix3([.10, .13, .22], mix3([.92, .88, .80], [1, .62, .38], gold), S(-.16, .1, el));
  const amb = mix3([.10, .13, .22], mix3([.60, .68, .76], [.56, .50, .58], gold), S(-.2, .22, el));
  const x = Math.cos(a), y = el * .95, z = .42, l = Math.hypot(x, y, z);
  return { zen, hor, sunC, amb, dir: [x / l, y / l, z / l], sunA: S(-.1, .02, el), night: S(.02, -.2, el), day, gold, el };
}
