/** Birds, their nests, eggs and food on screen: turns simulated acts into posture, wing beats, footwork and glances. */
import * as THREE from 'three';
import { Agent, On, fullness, lengthOf } from '../sim/agents';
import { grown } from '../sim/birds';
import { ANIMALS, AnimalId, BIRD_IDS, isBird } from '../sim/species';
import { clamp, hash, lerp, smooth, wrapAngle } from '../sim/rng';
import { DISH_FULL } from '../sim/decor';
import { World } from '../sim/world';
import { BirdId, PLAN, birdGeometry, hipHeight } from './birdBody';
import { Quality } from './quality';
import { SurfaceHooks, depthFor, hook, shared } from './shaders';

const COLS = 8, MAX = 48;
const v3 = (a: number[]) => `vec3(${a.map((x) => x.toFixed(4)).join(',')})`;
const VERT = (b: BirdId) => { const P = PLAN[b]; return /* glsl */ `
uniform highp sampler2D tRig; attribute float iRow; attribute vec4 aRig,aFe; attribute vec3 aAlt,aAltN; varying vec3 vR; varying vec4 vFe; varying vec4 vS; varying vec4 vS2; varying float vPart;
vec4 tx(int i){ return texelFetch(tRig,ivec2(i,int(iRow+.5)),0); }
mat2 ro(float a){ float c=cos(a),s=sin(a); return mat2(c,s,-s,c); }
void rig(inout vec3 p,inout vec3 n){
  vec4 A=tx(0),B=tx(1),C=tx(2),D=tx(3),E=tx(4),F=tx(5),G=tx(6),H=tx(7); int part=int(aRig.x+.5); float side=aRig.y,w=aRig.z,gr=F.y; vec3 q=position,m=normal; vR=position; vFe=aFe; vS=F; vS2=vec4(G.x,G.y,H.x,C.w); vPart=aRig.x;
  float young=1.-smoothstep(.12,.62,gr); vec3 hip=${v3(P.hip)};
  if(part==1){ float sp=C.w, up=max(0.,cos(D.x-w)); float s=sp*(1.-.22*up*w); q=mix(position,aAlt,s); m=normalize(mix(normal,aAltN,s)); vec3 sh=vec3(.09,.055,side*.09); q=sh+(q-sh)*mix(1.,.42,young); float th=sp*(D.y*sin(D.x-w*.95)+.16-.1*w)*side; vec3 d=q-sh; d.yz=ro(th)*d.yz; m.yz=ro(th)*m.yz; float sw=sp*D.y*.22*cos(D.x)*side; d.xz=ro(sw)*d.xz; q=sh+d; q.y-=young*.02; }
  if(part==2){ q=mix(position,aAlt,G.w); m=normalize(mix(normal,aAltN,G.w)); vec3 tb=vec3(${(P.spine[1][0] + 0.03).toFixed(4)},${P.tail.y.toFixed(4)},0.); vec3 d=(q-tb)*mix(1.,.3,young); d.xy=ro(-H.w)*d.xy; m.xy=ro(-H.w)*m.xy; q=tb+d; }
  if(part==0){ q+=m*(G.x*.03*(1.-w*.45)+H.z*w*.012*smoothstep(.05,-.08,q.y-.1)); if(aFe.z>.5) q+=m*G.x*.012; }
  if(part==3&&aFe.w<.5) q+=m*G.x*.01;
  if(part==5){ vec3 j=vec3(${(P.bill.path[0][0] + 0.004).toFixed(4)},${(P.bill.path[0][1] - 0.004).toFixed(4)},0.); vec3 d=q-j; d.xy=ro(-F.w*.55)*d.xy; m.xy=ro(-F.w*.55)*m.xy; q=j+d; }
  if(part==6&&H.y<.5) q=vec3(${P.bill.path[2][0].toFixed(4)},${P.bill.path[2][1].toFixed(4)},0.);
  if(part==0||part>=4){ vec3 nk=${v3(P.neck)}; vec3 d=q-nk; d*=1.+w*.42*young; float yw=D.z*w; d.xz=ro(yw)*d.xz; m.xz=ro(yw)*m.xz; float pt=D.w*w; vec3 ax=vec3(cos(yw),0.,sin(yw)); /* pitch about the head's own ear to ear line */ vec3 e=normalize(cross(ax,vec3(0.,1.,0.))); float c=cos(pt),s=sin(pt); d=d*c+cross(e,d)*s+e*dot(e,d)*(1.-c); m=m*c+cross(e,m)*s+e*dot(e,m)*(1.-c); q=nk+d; }
  float ht=${hipHeight(b).toFixed(4)}, cr=G.z;
  if(part!=3){ vec3 d=q-vec3(hip.xy,0.); d.xy=ro(B.w)*d.xy; m.xy=ro(B.w)*m.xy; d.yz=ro(H.z>1.5?0.:0.)*d.yz; q=vec3(hip.xy,0.)+d; }
  else {
    vec3 d=q-vec3(hip.xy,hip.z*side); float tk=E.x, dn=step(.999,w), ph=E.y+(side>0.?0.:E.w>1.5?0.:3.14159);
    float toe=aRig.w; if(dn>.5&&abs(toe)>1e-4){ float g=min(E.w,1.); float r=.036; float an=min(abs(toe)/r,2.6); vec2 bent=vec2(sin(an)*r*sign(toe),-(1.-cos(an))*r); vec2 k=vec2(d.x-${(P.leg.foot[0] - P.hip[0]).toFixed(4)},0.); float keep=k.x/toe; d.x=mix(d.x,d.x-k.x+bent.x*clamp(keep,.0,1.1),g); d.y+=bent.y*g; float cu=tk; d.x=mix(d.x,d.x-k.x*.55,cu); d.y-=abs(toe)*.6*cu; }
    d.y*=1.-cr*.62*(1.-tk); d.x+=cr*.05*sin(clamp(w,0.,1.)*3.14)*(1.-tk); float sw=E.z*sin(ph)*.75; d.xy=ro(sw)*d.xy; d.y+=E.z*max(0.,cos(ph))*.055*w; d.y*=mix(1.,.72,tk); d.xy=ro(-1.75*tk+B.w*tk)*d.xy; m.xy=ro(-1.75*tk+sw)*m.xy; q=vec3(hip.xy,hip.z*side)+d; if(young>.6) q=mix(q,vec3(hip.xy,hip.z*side)+d*vec3(1.1,.9,1.1),.5); }
  q-=vec3(hip.xy,0.); q.y+=ht*(1.-cr*.62*(1.-E.x));
  vec3 T=B.xyz,U=C.xyz,S=cross(T,U); p=A.xyz+(T*q.x+U*q.y+S*q.z)*A.w; n=normalize(T*m.x+U*m.y+S*m.z);
}`; };

const lin = (h: number) => { const c = new THREE.Color(h); return v3([c.r, c.g, c.b]); };
/** Plumage, painted by where on the body a point lies. \`p\` is the resting position, \`M\` is 1 for males, \`Y\` 1 for the very young. */
const COAT: Record<BirdId, string> = {
  finch: /* glsl */ `
    vec3 grey=${lin(0x9a9994)}, back=${lin(0x938a80)}, white=${lin(0xf4efe4)}, buff=${lin(0xd9c6a8)}, chest=${lin(0x9a4a22)}, orange=${lin(0xd07026)}, black=vec3(.011,.0105,.011);
    float up=smoothstep(-.045,.03,p.y-max(0.,p.x-.12)*.55)*body, hd=smoothstep(.16,.215,p.x+p.y*.35); if(k==0){
      vec3 belly=mix(buff,white,M*.8+.1); c=mix(belly,back,up); c=mix(c,grey,hd); float br=smoothstep(.092,.112,p.x-p.y*.12)*(1.-hd*.0)*smoothstep(.075,.035,p.y-(p.x-.1)*.42); vec3 bars=mix(white*.72,black,smoothstep(.35,.65,.5+.5*sin((p.x*.86-p.y*.62)*640.+vnoise(p*60.)*1.6))); c=mix(c,mix(grey*vec3(1.05,1.,.94),bars,M),br*(1.-smoothstep(.25,.285,p.x))); c=mix(c,black,M*smoothstep(.012,.004,abs(p.x-.104+p.y*.12)-.017)*smoothstep(.0,-.025,p.y)*smoothstep(.13,.06,abs(p.z)));
      float fl=smoothstep(.06,.03,p.x)*smoothstep(-.17,-.13,p.x)*smoothstep(.055,.085,abs(p.z))*smoothstep(-.125,-.105,p.y); vec2 sq=vec2(p.x*46.,(p.y+.3)*46.); sq.x+=.5*mod(floor(sq.y),2.); vec2 sf=fract(sq)-.5; float dot1=smoothstep(.3,.2,length(sf)+.12*vnoise(vec3(floor(sq),1.))); c=mix(c,mix(chest,white,dot1),fl*M);
      vec2 ck=(p.xy-vec2(.272,.084))/vec2(.046,.042); c=mix(c,orange*(.85+.25*vnoise(p*50.)),M*smoothstep(1.08,.86,length(ck))*smoothstep(.035,.055,abs(p.z))); float under=smoothstep(.128,.112,p.y)*smoothstep(.02,.04,p.y); c=mix(c,white,smoothstep(.322,.327,p.x)*smoothstep(.352,.345,p.x)*under*smoothstep(.022,.034,abs(p.z))); c=mix(c,black,smoothstep(.0052,.0032,abs(p.x-.3185-(.11-p.y)*.06))*under*smoothstep(.03,.045,abs(p.z))); c=mix(c,black,smoothstep(.003,.0015,abs(p.x-.354))*under*.9);
      float rp=smoothstep(-.125,-.15,p.x)*up; c=mix(c,mix(white,black,step(.5,fract(p.x*21.+abs(p.z)*2.))),rp); }
    if(k==1) c=mix(back*.62,back*1.25,smoothstep(.55,.95,abs(vFe.y))); if(k==2) c=back*(.92+.2*smoothstep(.5,1.,vFe.x)); if(k==3){ c=black*1.6; c=mix(c,white,step(.62,fract(vFe.x*4.5+.1))*step(4.4,abs(vFe.z-5.5))); }
    if(Y>0.) c=mix(c,mix(back,buff,1.-up)*.9,smoothstep(.05,.5,Y)*(k==3?0.:1.)); bill=mix(mix(${lin(0xe07a2c)},${lin(0xd23a18)},M),vec3(.02,.018,.018),smoothstep(.0,.35,Y)); leg=${lin(0xe08a4a)}; ringC=mix(${lin(0x8a4a2c)},grey,.35); iris=vec3(.035,.01,.006);`,
  whiteeye: /* glsl */ `
    vec3 olive=${lin(0x8c9a34)}, yellow=${lin(0xe3cf3e)}, pale=${lin(0xe2dccb)}, brown=${lin(0xbfa08c)}, dark=${lin(0x33351f)}; olive*=mix(vec3(.9,.97,.9),vec3(1.12,1.02,.9),vS.z);
    float up=smoothstep(-.03,.035,p.y-max(0.,p.x-.1)*.52)*body; if(k==0){ c=mix(pale,olive,up); c=mix(c,brown,smoothstep(.05,.085,abs(p.z))*(1.-up)*smoothstep(.09,.03,p.x)*.85); float th=smoothstep(.12,.17,p.x)*(1.-up); c=mix(c,yellow,th); c=mix(c,yellow,smoothstep(-.1,-.15,p.x)*(1.-up)); c=mix(c,olive*1.12+yellow*.08,smoothstep(.2,.26,p.x)*up); c=mix(c,vec3(.02,.02,.014),smoothstep(.022,.008,length((p.xy-vec2(.327,.1))*vec2(1.,1.7)))*.85*smoothstep(.005,.02,abs(p.z))); }
    if(k==1) c=mix(dark*.55,olive*1.05,smoothstep(.35,.95,vFe.y*sign(vR.z)*-1.+.1)); if(k==2) c=mix(olive*.75,olive*1.12,smoothstep(.3,1.,vFe.x)); if(k==3) c=mix(dark*.7,olive*.8,smoothstep(.3,1.,abs(vFe.y)));
    if(Y>0.) c=mix(c,mix(olive*.8,pale,.35),smoothstep(.1,.7,Y)*.7); bill=mix(vec3(.028,.03,.034),vec3(.13,.16,.2),smoothstep(.35,.0,vFe.x)*.8); leg=${lin(0x6d7884)}; ringC=mix(vec3(1.25,1.25,1.2),olive,smoothstep(.2,.6,Y)); iris=vec3(.06,.025,.01);`,
  quail: /* glsl */ `
    vec3 slate=${lin(0x5f6c7e)}, rust=${lin(0x68361a)}, um=${lin(0x6f5238)}, buff=${lin(0xc9a878)}, black=vec3(.012,.011,.011), white=vec3(.88,.86,.8);
    float up=smoothstep(-.02,.075,p.y-max(0.,p.x-.1)*.75)*body, hd=smoothstep(.24,.31,p.x); float bl=smoothstep(.45,.7,vnoise(vec3(p.x*26.,atan(p.y,abs(p.z))*7.,3.))); float shaft=smoothstep(.085,.03,abs(fract(vFe.y*17.)-.5))*smoothstep(.42,.6,vnoise(vec3(p.x*9.,floor(vFe.y*17.),2.)));
    vec3 top=mix(um*(.8+.5*vnoise(p*34.)),black*1.6,bl*.62); top=mix(top,buff*1.05,shaft*.8*(1.-hd)); if(k==0){ vec3 m1=mix(slate,rust,smoothstep(.05,-.06,p.x+p.y*.5)); m1=mix(m1,rust*1.05,smoothstep(-.1,-.15,p.y)); vec3 f1=mix(buff*.92,buff*1.1,smoothstep(.0,-.12,p.y)); scal=(1.-M)*(1.-up)*(1.-hd)*smoothstep(-.2,-.02,p.x)*(1.-Y); c=mix(mix(f1,m1,M),top,up); vec3 cr=mix(um*1.02,black*2.,smoothstep(.45,.65,vnoise(p*70.))*.7); c=mix(c,mix(cr,mix(slate*.8,cr,smoothstep(.0,.03,p.y-.215)),M),hd*smoothstep(.12,.2,p.y)); c=mix(c,buff,(1.-M)*hd*smoothstep(.2,.17,p.y)*.9);
      float th=smoothstep(.27,.3,p.x-(p.y-.12)*.3)*smoothstep(.155,.135,p.y); c=mix(c,black,M*th); float bib=length((p.xy-vec2(.355,.118))*vec2(1.,1.25)); c=mix(c,white,M*smoothstep(.011,.006,abs(bib-.082))*smoothstep(.12,.085,p.y)); c=mix(c,white,M*smoothstep(.0075,.004,abs(p.y-.148-(.4-p.x)*.12))*smoothstep(.31,.33,p.x)*smoothstep(.015,.03,abs(p.z))); }
    if(k==1) c=mix(um*.55,um*1.1,smoothstep(.4,1.,abs(vFe.y))); if(k==2){ c=mix(um*(.75+.4*vnoise(vec3(vFe.x*9.,vFe.y*3.,vFe.z))),black*2.,smoothstep(.55,.75,vnoise(vec3(vFe.x*5.,vFe.z,1.)))*.55); c=mix(c,buff,smoothstep(.12,.03,abs(vFe.y))*.7*step(.45,fract(vFe.z*.37))); c=mix(c,rust*1.1,M*smoothstep(.3,.8,fract(vFe.z*.23))*.35); } if(k==3) c=mix(rust*.7,um*.6,1.-M);
    if(Y>0.){ vec3 down=mix(${lin(0x4a3322)},${lin(0xe0bd7c)},smoothstep(.028,.012,abs(abs(p.z)-.052))*smoothstep(.02,.08,p.y)); down=mix(down,${lin(0xd9b878)},(1.-up)*.8); c=mix(c,down,smoothstep(.12,.55,Y)); } bill=mix(vec3(.022,.02,.02),${lin(0x8a6a40)},.25*(1.-M)); leg=${lin(0xe0963c)}; ringC=mix(vec3(.25,.2,.17),slate,M*.6); iris=mix(vec3(.05,.018,.01),vec3(.2,.014,.008),M);`,
};
function materials(b: BirdId, rows: THREE.DataTexture) {
  const h: SurfaceHooks = {
    key: 'bird' + b, uniforms: { ...shared, tRig: { value: rows } }, vertPars: 'uniform float uTime;' + VERT(b), vertNormal: 'vec3 rp=position; rig(rp,objectNormal);', vert: 'transformed=rp;',
    fragPars: /* glsl */ `varying vec3 vR; varying vec4 vFe,vS,vS2; varying float vPart; vec3 gC; vec2 gD=vec2(0.); float gS=.35,gR=.96;
      // small overlapping feathers: each row lies over the roots of the row behind it
      vec3 tile(vec2 q,out vec2 id){ float r=floor(q.x); float a1=q.x-r+1.,y1=q.y+.5*mod(r-1.,2.),f1=(fract(y1)-.5)*2.; if(a1<1.+.8*sqrt(max(0.,1.-f1*f1*.92))){ id=vec2(r-1.,floor(y1)); return vec3(a1/1.8,f1,0.); } float y0=q.y+.5*mod(r,2.); id=vec2(r,floor(y0)); return vec3((q.x-r)/1.8,(fract(y0)-.5)*2.,0.); }
      float gSz=60.,gBare=0.;
      /* relief, evaluated by hand at the neighbouring pixels so that it stays smooth */
      float relief(vec4 fe,vec3 r,int k,float fd){ if(k==0){ vec2 id; vec3 t=tile(vec2(-fe.x,fe.y*1.25)*gSz,id); return (1.-gBare)*fd*((t.x*.5-t.y*t.y*.22)*.0035/ (gSz*.017)+vnoise(vec3(fe.x*95.,fe.y*430.,2.))*.0022); } if(k<=3){ float av=abs(fe.y); return fd*(smoothstep(.12,.0,av)*.0014-av*av*.0022+.0003*sin((fe.x*46.-av*9.)*5.)); } if(k==6) return -.0005*smoothstep(.1,.0,abs(fract(fe.x*(abs(vPart-3.)<.5?16.:9.))-.5)-.36); return 0.; }`,
    color: /* glsl */ `vec3 p=vR,c=vec3(.5),bill=vec3(0.),leg=vec3(0.),ringC=vec3(0.),iris=vec3(.05); int k=int(vFe.w+.5); float body=abs(vPart-3.)<.5?0.:1.,scal=0.; float M=vS.x*smoothstep(.5,.8,vS.y),Y=1.-smoothstep(.22,.72,vS.y); ${COAT[b]}
      float px=length(fwidth(vR));
      float fd0=1.;
      if(k==0){ float sz=mix(${b === 'quail' ? '40.' : '52.'},96.,smoothstep(.16,.26,p.x)); gSz=sz; vec2 id; vec3 t=tile(vec2(-vFe.x,vFe.y*1.25)*sz,id); float fd=smoothstep(.6,.16,px*sz); fd0=smoothstep(.004,.0012,px); float rn=fract(sin(dot(id,vec2(12.99,78.23)))*43758.5); float edge=smoothstep(.6,1.,t.x+t.y*t.y*.12); c=mix(c,vec3(.075,.045,.025),scal*fd*.75*smoothstep(.5,.66,t.x+t.y*t.y*.15)*smoothstep(.98,.84,t.x+t.y*t.y*.15)); float str=vnoise(vec3(vFe.x*95.,vFe.y*430.,2.)); c*=1.+fd*((rn-.5)*.1+edge*${b === 'quail' ? '.2' : '.1'}-.05)+fd0*(str-.5)*.3; c*=.93+.14*vnoise(p*22.); if(vFe.z>.5) c*=1.06; }
      else if(k<=3){ float sh=smoothstep(.10,.03,abs(vFe.y)); float br=.5+.5*sin((vFe.x*46.-abs(vFe.y)*9.)*2.6); float fd=smoothstep(.02,.004,px); c*=1.+fd*(br-.5)*.13; c=mix(c,c*.45,sh*.5*fd); c*=1.+.12*smoothstep(.75,1.,abs(vFe.y)); fd0=fd; gS=.28; gR=.62; }
      else if(k==4){ c=bill*(.85+.25*vnoise(p*40.))*mix(.8,1.1,vFe.x); gS=.5; gR=.32; if(vPart>4.5&&vPart<5.5) c*=.9; }
      else if(k==5){ float r=length(p.xy-vec2(${PLAN[b].eye.x.toFixed(4)},${PLAN[b].eye.y.toFixed(4)}))/${PLAN[b].eye.r.toFixed(4)}; c=mix(vec3(.003),iris,smoothstep(.48,.56,r)); gS=0.; gR=.04; if(vS2.z>.5){ c=ringC*.7; gR=.8; } }
      else if(k==6){ float sc=smoothstep(.1,.0,abs(fract(vFe.x*(abs(vPart-3.)<.5?16.:9.))-.5)-.36); c=leg*(.8+.3*vnoise(p*90.)); c*=1.-.25*sc; gR=.48; gS=.5; fd0=smoothstep(.01,.002,px); }
      else if(k==7){ c=vec3(.62,.16,.12); gS=.8; gR=.3; if(Y>.4) c=mix(c,vec3(.75,.35,.08),.4); } else if(k==8){ c=vec3(.42,.31,.16)*(.7+.5*fract(vR.z*37.)); } else { c=mix(ringC,c,smoothstep(.82,1.,vFe.y)); float rb=.5+.5*sin(vFe.x*6.2832*24.); c*=.9+.14*rb; gR=.9; gS=.8; }
      float bare=${b === 'quail' ? '0.' : 'smoothstep(.34,.12,vS.y)'}; if(bare>0.&&k<=3){ float dn=smoothstep(.62,.8,vnoise(p*vec3(38.,60.,60.)))*step(.0,p.y); c=mix(c,mix(vec3(.62,.27,.19),vec3(.55,.5,.42),dn*.7),bare); gBare=bare; gS=mix(gS,.9,bare); gR=mix(gR,.45,bare); } if(k==4) c=mix(c,vec3(.75,.42,.16),bare*.8);
      c=mix(c,c*vec3(.7,.66,.6),vS2.y*.5); gC=c; diffuseColor.rgb=c; { vec3 rx=dFdx(vR),ry=dFdy(vR); vec4 fx=dFdx(vFe),fy=dFdy(vFe); float h0=relief(vFe,vR,k,fd0); gD=vec2(relief(vFe+fx,vR+rx,k,fd0)-h0,relief(vFe+fy,vR+ry,k,fd0)-h0); }`,
    rough: 'roughnessFactor=gR;',
    normal: /* glsl */ `{ vec3 vp=-vViewPosition/ (1.); vec3 sx=dFdx(vp),sy=dFdy(vp); float sc=length(sx)/max(length(dFdx(vR)),1e-6); vec2 dh=clamp(gD,-.004,.004)*clamp(sc,0.,40.); vec3 r1=cross(sy,normal),r2=cross(normal,sx); float det=dot(sx,r1); vec3 g=sign(det)*(dh.x*r1+dh.y*r2); if(abs(det)>1e-9) normal=normalize(abs(det)*normal-g*.9); }`,
    sss: 'sssColor=gC*gS*vec3(1.12,1.,.9); sssWrap=.55;',
  };
  return { m: hook(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }), h), d: depthFor(h) };
}

class Flock {
  data = new Float32Array(MAX * COLS * 4); tex = new THREE.DataTexture(this.data, COLS, MAX, THREE.RGBAFormat, THREE.FloatType); mats: ReturnType<typeof materials>; lods: { mesh: THREE.Mesh; row: THREE.InstancedBufferAttribute; n: number }[]; n = 0;
  constructor(b: BirdId, q: Quality) { this.mats = materials(b, this.tex); this.lods = [q.lod < 0.7 ? 0.7 : 1, 0.36, 0.14].map((k) => { const s = birdGeometry(b, k), g = new THREE.InstancedBufferGeometry(); for (const a of Object.keys(s.attributes)) g.setAttribute(a, s.attributes[a]); g.setIndex(s.index); const row = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1); g.setAttribute('iRow', row); const mesh = new THREE.Mesh(g, this.mats.m); mesh.customDepthMaterial = this.mats.d; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; return { mesh, row, n: 0 }; }); }
  flush() { for (const l of this.lods) { (l.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = l.n; l.mesh.visible = l.n > 0; l.row.needsUpdate = true; l.n = 0; } if (this.n) this.tex.needsUpdate = true; this.n = 0; }
  dispose() { for (const l of this.lods) l.mesh.geometry.dispose(); this.mats.m.dispose(); this.mats.d.dispose(); this.tex.dispose(); }
}
interface Pose { pos: THREE.Vector3; yaw: number; pitch: number; roll: number; spread: number; flap: number; amp: number; hy: number; hp: number; tuck: number; step: number; stride: number; grip: number; jaw: number; fluff: number; crouch: number; fan: number; tail: number; eye: number; gy: number; gp: number; look: number; seen: number; t: number; hop: number; aim: THREE.Vector3; len: number }

export class BirdView {
  group = new THREE.Group(); private flocks = {} as Record<BirdId, Flock>; private poses = new Map<number, Pose>(); private frame = 0; private nests = new Map<number, { g: THREE.Group; built: number }>(); private eggs: THREE.InstancedMesh; private seeds: THREE.InstancedMesh; private seedAt = ''; private grain: THREE.BufferGeometry[] = []; private straw: THREE.Material;
  constructor(private w: World, q: Quality) {
    for (const b of BIRD_IDS as BirdId[]) { this.flocks[b] = new Flock(b, q); for (const l of this.flocks[b].lods) this.group.add(l.mesh); }
    const em = hook(new THREE.MeshPhysicalMaterial({ roughness: 0.42, clearcoat: 0.15 }), { key: 'bigegg', vertPars: 'varying vec3 vLo; varying float vI;', vert: 'vLo=position; vI=float(gl_InstanceID);', fragPars: 'varying vec3 vLo; varying float vI;', color: 'float ol=smoothstep(.3,.22,diffuseColor.b); float sp=smoothstep(.62,.7,vnoise(vLo*7.+vI*3.))+smoothstep(.7,.74,vnoise(vLo*17.+vI)); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.07,.04,.02),clamp(sp,0.,1.)*ol*.75);', sss: 'sssColor=diffuseColor.rgb*.5; sssWrap=.6;' });
    const eg = new THREE.SphereGeometry(1, 28, 20), P = eg.getAttribute('position'); for (let i = 0; i < P.count; i++) { const y = P.getY(i), k = 0.76 * (1 - 0.14 * y); P.setX(i, P.getX(i) * k); P.setZ(i, P.getZ(i) * k); } eg.computeVertexNormals(); this.eggs = new THREE.InstancedMesh(eg, em, 60);
    const sm = hook(new THREE.MeshStandardMaterial({ roughness: 0.5 }), { key: 'seed', sss: 'sssColor=diffuseColor.rgb*.5; sssWrap=.4;' }), sg = new THREE.SphereGeometry(1, 7, 5); sg.scale(1, 0.7, 0.72); this.grain = [sg, new THREE.SphereGeometry(1, 4, 2).scale(1.1, 0.77, 0.8)]; this.seeds = new THREE.InstancedMesh(sg, sm, 1500); for (const m of [this.eggs, this.seeds]) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.count = 0; this.group.add(m); }
    this.straw = hook(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }), { key: 'straw', sss: 'sssColor=diffuseColor.rgb*.6; sssWrap=.4;' });
  }
  posOf(id: number) { return this.poses.get(id)?.aim ?? null; }
  each(f: (id: number, p: THREE.Vector3, len: number) => void) { this.poses.forEach((p, id) => f(id, p.aim, p.len)); }
  update(dt: number, alpha: number, speed: number, cam: THREE.PerspectiveCamera, height: number) {
    this.frame++; const { w } = this, px = height / (2 * Math.tan((cam.fov * Math.PI) / 360)); if (!w.con.birds) return; const far = cam.position.length() > 80; this.seeds.geometry = this.grain[far ? 1 : 0]; this.seeds.castShadow = !far;
    for (const a of w.agents) if (isBird(a.sp)) this.bird(a, dt, alpha, Math.min(speed, 4), cam, px);
    for (const it of w.items) if (it.kind === 'corpse' && isBird(it.sp as AnimalId)) this.body(it, cam, px);
    for (const [id, p] of this.poses) if (p.seen !== this.frame) this.poses.delete(id); for (const b of BIRD_IDS as BirdId[]) this.flocks[b].flush(); this.nesting(); this.food();
  }
  private pose(id: number, x: number, y: number, z: number, yaw: number): Pose { let p = this.poses.get(id); if (!p) { p = { pos: new THREE.Vector3(x, y, z), yaw, pitch: 0.4, roll: 0, spread: 0, flap: 0, amp: 0, hy: 0, hp: 0, tuck: 0, step: 0, stride: 0, grip: 0, jaw: 0, fluff: 0, crouch: 0, fan: 0, tail: 0, eye: 0, gy: 0, gp: 0, look: 0, seen: 0, t: hash(id, 1) * 50, hop: 0, aim: new THREE.Vector3(), len: 1 }; this.poses.set(id, p); } p.seen = this.frame; return p; }
  private bird(a: Agent, dt: number, alpha: number, speed: number, cam: THREE.PerspectiveCamera, px: number) {
    const b = a.sp as BirdId, x = lerp(a.px, a.x, alpha), y = lerp(a.py, a.y, alpha), z = lerp(a.pz, a.z, alpha), v = this.pose(a.id, x, y, z, a.hd), L = lengthOf(a), g = grown(a), r = (k: number) => hash(a.id + Math.floor(v.t * k), Math.floor(v.t * k)), air = a.act === 'fly'; v.len = L; v.t += dt * Math.min(speed, 2);
    const to = (k: 'pitch' | 'roll' | 'spread' | 'amp' | 'tuck' | 'grip' | 'jaw' | 'fluff' | 'crouch' | 'fan' | 'tail' | 'eye' | 'stride' | 'hop', goal: number, rate: number) => { v[k] += (goal - v[k]) * (1 - Math.exp(-dt * rate * Math.max(1, speed * 0.7))); }; const was = v.pos.clone(), near = v.pos.distanceTo(new THREE.Vector3(x, y, z)) < L * 1.5 || air; if (near) v.pos.lerp(new THREE.Vector3(x, y, z), 1 - Math.exp(-dt * (air ? 45 : 18) * Math.max(1, speed))); else v.pos.set(x, y, z); const went = v.pos.distanceTo(was), sp = went / Math.max(1e-4, dt) / Math.max(1, speed); v.yaw = wrapAngle(v.yaw + wrapAngle(a.hd - v.yaw) * (1 - Math.exp(-dt * (air ? 14 : 9) * Math.max(1, speed))));
    // what each act looks like
    const perched = a.on === On.Perch && a.ps >= 0, quail = b === 'quail'; let pitch = perched ? (b === 'finch' ? 0.72 : 0.55) : quail ? 0.12 : 0.34, crouch = 0, fluff = 0.12, hy: number | null = null, hp = 0, jaw = 0, spread = 0, amp = 0, fan = 0, tail = 0, tuck = 0, eye = 0, roll = 0, stride = 0, both = b === 'quail' ? 0 : 2, hop = 0; const t = v.t, ph = hash(a.id, 3) * 9;
    if (air) { const left = Math.hypot(a.tx - x, a.ty - y, a.tz - z), arrive = smooth(16, 4, left), climb = Math.atan2(a.vy, Math.hypot(a.vx, a.vz) + 8); pitch = lerp(0.12 + climb * 0.55, 1.0, arrive * 0.75); spread = 1; amp = 1.05 - 0.15 * arrive; fan = 0.25 + 0.7 * arrive; tuck = 1 - arrive * 0.95; tail = arrive * 0.5; hp = -pitch * 0.8; hy = 0; fluff = 0; roll = clamp(wrapAngle(a.hd - v.yaw) * 1.6, -0.7, 0.7); }
    else switch (a.act) {
      case 'sleep': crouch = 0.75; fluff = 1; hy = (a.id % 2 ? 1 : -1) * 2.75; hp = -0.1; eye = 1; pitch *= 0.72; break;
      case 'brood': case 'lay': crouch = 1; fluff = 0.7; pitch = 0.12; break;
      case 'nestling': { crouch = 1; pitch = 0.35; const beg = fullness(a) < 0.7 && this.w.env.sun > 0.12; if (beg) { hp = 0.75; jaw = 0.7 + 0.3 * Math.sin(t * 9 + ph); hy = 0.3 * Math.sin(t * 5 + ph); } else { hp = -0.35; eye = g < 0.3 ? 1 : 0; hy = 0.5 * Math.sin(ph); } fluff = 0.05; break; }
      case 'eat': { const c = (t * 1.25 + ph) % 1, down = smooth(0, 0.16, c) * (1 - smooth(0.55, 0.75, c)); pitch = lerp(0.25, -0.42, down); hp = lerp(0.05, -0.55, down); jaw = down > 0.9 ? 0.4 * (0.5 + 0.5 * Math.sin(t * 40)) : c > 0.75 ? 0.22 * (0.5 + 0.5 * Math.sin(t * 34)) : 0; hy = c > 0.75 ? null : 0; crouch = 0.15 * down; break; }
      case 'drink': { const c = (t * 0.55 + ph) % 1, down = smooth(0, 0.12, c) * (1 - smooth(0.55, 0.7, c)); pitch = lerp(0.3, -0.5, down); hp = lerp(b === 'finch' ? 0 : 0.8, -0.5, down); jaw = down * 0.12; hy = 0; break; }
      case 'bathe': { const c = (t * 0.7 + ph) % 1, on = smooth(0.1, 0.2, c) * (1 - smooth(0.75, 0.9, c)); crouch = 0.75; pitch = 0.15 - 0.3 * on * Math.abs(Math.sin(t * 7)); spread = on * 0.4; amp = on * 0.8; fluff = 0.85; roll = on * 0.16 * Math.sin(t * 31); fan = 0.5 * on; hp = -0.4 * on; break; }
      case 'preen': { const c = Math.floor(t * 0.45 + ph) % 4, s = c % 2 ? 1 : -1, nib = 0.09 * Math.sin(t * 24); fluff = 0.55; hy = c < 2 ? s * 2.2 + nib : c === 2 ? s * 0.9 : s * 2.6; hp = c < 2 ? -0.55 + nib : c === 2 ? -1.15 + nib : 0.0 + nib; jaw = 0.12 + 0.12 * Math.sin(t * 24); spread = c < 2 ? 0.07 : 0; break; }
      case 'sing': { const c = (t * 0.5 + ph) % 1, on = c < 0.7 ? 1 : 0; pitch += 0.12; hp = 0.12; jaw = on * (0.35 + 0.35 * Math.sin(t * 27) * Math.sin(t * 5.3)); fluff = 0.2; hy = 0.4 * Math.sin(t * 1.3); v.gp = on; break; }
      case 'court': { hy = 0.45 * Math.sin(t * 7); pitch += 0.15; jaw = 0.4 * (0.5 + 0.5 * Math.sin(t * 29)); fluff = 0.35; hop = Math.abs(Math.sin(t * 5)) * 0.12; tail = 0.25 * Math.sin(t * 7); break; }
      case 'scratch': { const c = (t * 0.8 + ph) % 1; if (c < 0.55) { stride = 1.1; v.step += dt * 26 * Math.min(speed, 2); pitch = -0.02; both = 0; hop = 0.02 * Math.abs(Math.sin(t * 13)); } else { pitch = -0.3; hp = -0.45 + 0.25 * Math.sin(t * 15); hy = 0.4 * Math.sin(t * 3); } break; }
      case 'gather': case 'build': pitch = a.act === 'build' ? 0.1 : -0.35; hp = -0.45 + 0.35 * Math.sin(t * 13); hy = 0.6 * Math.sin(t * 6); crouch = a.act === 'build' ? 0.7 : 0; break;
      case 'feed': pitch = -0.25; hp = -0.5 + 0.12 * Math.sin(t * 17); jaw = 0.35; hy = 0; crouch = 0.3; break;
      default: if (a.food === 'peck' && a.act === 'watch' && a.kills && this.w.time < a.until && a.until - this.w.time > 0.6) { pitch = -0.2; hp = -0.5; hy = 0; }
    }
    if (a.on === On.Ground && !air && sp > 1.2) { const st = quail ? L * 0.36 : L * 0.62; v.step += (went / st) * Math.PI * (quail ? 1 : 1); stride = clamp(sp / 6); if (quail) { hp += 0.12 * Math.sin(v.step * 2); pitch = Math.min(pitch, 0.06); } else { hop = Math.abs(Math.sin(v.step)) * 0.16; both = 2; pitch = 0.3; } }
    if (a.act === 'flee' && quail) { pitch = -0.02; hp = 0.15; } if (a.alarm > 0.3 && !air) { fluff = 0; hp += 0.12; }
    // eyes sit at the sides, so a bird looks about by turning its whole head, in jerks, and holds it still in between
    if (t > v.look) { v.look = t + 0.25 + 1.5 * r(7) ** 2; v.gy = (hash(a.id, Math.floor(t * 9)) - 0.5) * 2.3; v.gp = (hash(a.id, Math.floor(t * 9) + 5) - 0.5) * 0.7; } const gy = hy ?? v.gy, gp = hy === null ? hp + v.gp * 0.7 : hp, hk = 1 - Math.exp(-dt * (a.act === 'sleep' ? 3 : 22) * Math.max(1, speed * 0.6));
    to('pitch', pitch, air ? 9 : 13); to('spread', spread, 17); to('amp', amp, 14); to('fan', fan, 9); to('tail', tail + (perched && hash(a.id, Math.floor(t * 0.7)) > 0.7 ? 0.22 * Math.max(0, Math.sin(t * 16)) * smooth(0.75, 0.2, (t * 0.7) % 1) : 0), 14); to('tuck', tuck, 11); to('grip', perched ? 1 : 0, 14); to('jaw', jaw, 38); to('fluff', fluff, 3); to('crouch', crouch, 6); to('eye', eye, 30); to('stride', stride, 18); to('roll', roll, air ? 7 : 40); to('hop', hop, 40);
    const level = -v.pitch * (a.act === 'eat' || a.act === 'drink' || a.act === 'scratch' || a.act === 'gather' || a.act === 'feed' ? 0 : 0.86); v.hy += (gy - v.hy) * hk; v.hp += (gp + level * (Math.abs(gy) > 1.9 ? 0.2 : 1) - v.hp) * hk; v.flap = (v.flap + dt * 6.28318 * (quail ? 15 : 17) * (0.75 + 0.25 * v.amp) * Math.min(1.2, speed)) % 6283.18;
    const nest = a.act === 'brood' || a.act === 'nestling' || a.act === 'lay'; this.write(b, v, L, nest ? 0.2 : v.hop * L, a.female ? 0 : 1, g, a.genes.tint, 0, a.carry && !nest ? 1 : 0, both, cam, px);
  }
  private body(it: World['items'][number], cam: THREE.PerspectiveCamera, px: number) { const v = this.pose(-it.id, it.x, it.y, it.z, it.rot); v.pos.set(it.x, this.w.ter.top(it.x, it.z), it.z); v.yaw = it.rot; v.pitch = 0; v.roll = 1.75; v.tuck = 0.45; v.spread = 0.1; v.hp = 0.5; v.hy = 0.5; v.eye = 1; v.fluff = 0.2; v.grip = 0.8; v.len = it.len; this.write(it.sp as BirdId, v, it.len * Math.cbrt(clamp(it.c / it.c0, 0.2, 1)), 0.02 * it.len, it.wid > 0.5 ? 1 : 0, 1, 0.5, clamp(0.3 + it.age * 0.5), 0, 2, cam, px); }
  private write(b: BirdId, v: Pose, L: number, lift: number, male: number, g: number, tint: number, dead: number, carry: number, both: number, cam: THREE.PerspectiveCamera, px: number) {
    const F = this.flocks[b]; if (F.n >= MAX) return; const size = (L / Math.max(1, cam.position.distanceTo(v.pos))) * px, l = F.lods[size > 150 ? 0 : size > 46 ? 1 : 2], row = F.n++, D = F.data, o = row * COLS * 4, c = Math.cos(v.yaw), s = Math.sin(v.yaw); l.row.setX(l.n++, row);
    const cr = Math.cos(v.roll), sr = Math.sin(v.roll), ux = -s * sr, uz = c * sr; const h = hipHeight(b) * L; if (dead) lift += PLAN[b].spine[3][4] * L * 0.8; v.aim.set(v.pos.x, v.pos.y + (dead ? 0 : h) + lift, v.pos.z); const lx = dead ? 0 : 0;
    D.set([v.pos.x - (dead ? ux * h : lx), v.pos.y + lift - (dead ? cr * h : 0), v.pos.z - (dead ? uz * h : 0), L, c, 0, s, v.pitch, ux, cr, uz, v.spread, v.flap % 6.28318, v.amp, v.hy, v.hp, v.tuck, v.step, v.stride, v.grip > 0.5 ? 1 : both && v.stride > 0.05 ? 2 : v.grip, male, g, tint, v.jaw, v.fluff, dead, v.crouch, v.fan, v.eye, carry, 0, v.tail], o); if (v.grip > 0.02 && v.grip < 0.98 && !both) D[o + 19] = v.grip;
  }
  /** Nests grow strand by strand; eggs and food are drawn one by one. */
  private nesting() {
    const { w } = this, live = new Set<number>(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), V = new THREE.Vector3(), col = new THREE.Color(); let k = 0;
    for (const n of w.nests) { live.add(n.id); const step = Math.ceil(n.built * 8) / 8; let e = this.nests.get(n.id); if (!e || e.built !== step) { if (e) this.drop(n.id); const g = new THREE.Group(); if (step > 0) g.add(this.weave(n.kind, step, n.id)); g.position.set(n.x, n.y, n.z); g.rotation.y = -n.hd; this.group.add(g); e = { g, built: step }; this.nests.set(n.id, e); } else e.g.position.set(n.x, n.y, n.z); }
    for (const id of [...this.nests.keys()]) if (!live.has(id)) this.drop(id);
    const R: Record<BirdId, [number, number]> = { finch: [0.78, 0xf3f3ee], whiteeye: [0.8, 0xdcebec], quail: [1.25, 0x8f8a4a] };
    for (const e of w.eggs) if (e.nest && isBird(e.sp)) { const [r, c] = R[e.sp as BirdId]; for (let i = 0; i < e.k && k < 60; i++) { const a = i * 2.4 + e.id, q = e.k === 1 ? 0 : r * 0.88 * Math.sqrt(e.k / 3); E.set(1.45, a + 1.1, hash(e.id, i) - 0.5); M.compose(V.set(e.x + Math.cos(a) * q, e.y + r * 0.45, e.z + Math.sin(a) * q), Q.setFromEuler(E), S.setScalar(r)); this.eggs.setMatrixAt(k, M); this.eggs.setColorAt(k++, col.set(c)); } } this.eggs.count = k; if (k) { this.eggs.instanceMatrix.needsUpdate = true; if (this.eggs.instanceColor) this.eggs.instanceColor.needsUpdate = true; }
  }
  private drop(id: number) { const e = this.nests.get(id); if (!e) return; e.g.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); this.group.remove(e.g); this.nests.delete(id); }
  private weave(kind: 'box' | 'cup' | 'scrape', built: number, seed: number) {
    const N = Math.round({ box: 760, cup: 900, scrape: 260 }[kind] * built), R = { box: 3.5, cup: 2.5, scrape: 5.4 }[kind], deep = { box: 2.2, cup: 2.9, scrape: 1.1 }[kind], p: number[] = [], c: number[] = [], idx: number[] = [], h = (i: number, k: number) => hash(seed * 31 + i, k), pal = (kind === 'cup' ? [0x8a8a4a, 0x6b7a3a, 0xb9ab86, 0xd9d2bd, 0x5a5134] : [0xb89a5c, 0x9a7c48, 0xcbb27a, 0x7a6038, 0x8c8a4e]).map((q) => new THREE.Color(q));
    for (let i = 0; i < N; i++) { // each strand is a bent ribbon following the bowl
      const f = Math.sqrt(h(i, 1)) * built, a0 = h(i, 2) * 6.28318, len = (kind === 'cup' ? 1.5 : 2.3) * (0.5 + 0.9 * h(i, 3)) / R, wd = (kind === 'cup' ? 0.035 : 0.065) * (0.6 + 0.9 * h(i, 4)), out = 0.84 + 0.3 * h(i, 5), tilt = (h(i, 6) - 0.5) * 0.9, col = pal[Math.floor(h(i, 7) * pal.length)], sh = 0.65 + 0.6 * h(i, 8), b = p.length / 3, stick = h(i, 9) > 0.86 ? 0.35 * (kind === 'cup' ? 0.6 : 1.3) : 0;
      for (let j = 0; j <= 5; j++) { const u = j / 5 - 0.5, a = a0 + u * len * 2.2, g = clamp(f + tilt * u, 0.02, 1.08), rr = R * Math.sin(g * 1.62) * out * (kind === 'cup' && g > 0.85 ? 1 - (g - 0.85) * 0.5 : 1) + stick * Math.abs(u) * 2, y = deep * (1 - Math.cos(g * 1.5)) * (kind === 'cup' ? 1.05 : 1) + (out - 1) * -1.0 + stick * u * 0.8 - 0.25, x = Math.cos(a) * rr, z = Math.sin(a) * rr, t = 1 - Math.pow(Math.abs(u) * 1.9, 4) * 0.9; for (const s of [-1, 1]) { p.push(x + Math.cos(a) * s * wd * 0.4 * t, y + s * wd * t, z + Math.sin(a) * s * wd * 0.4 * t); c.push(col.r * sh, col.g * sh, col.b * sh); } }
      for (let j = 0; j < 5; j++) { const q = b + j * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(idx); g.computeVertexNormals(); const m = new THREE.Mesh(g, this.straw); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; return m;
  }
  private food() {
    const D = this.w.decor.filter((d) => d.food), key = D.map((d) => `${d.x.toFixed(1)},${d.z.toFixed(1)},${d.size.toFixed(1)},${Math.round((d.food!.c / DISH_FULL) * 60)}`).join(); if (key === this.seedAt) return; this.seedAt = key; const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), V = new THREE.Vector3(), pal = [0xe0bd72, 0xd2a552, 0xefdba6, 0xb5803c, 0xa8552c, 0x5a4632].map((q) => new THREE.Color(q)); let n = 0; const per = Math.floor(1500 / Math.max(1, D.length));
    for (const d of D) { const fill = clamp(d.food!.c / (DISH_FULL * (d.size / 5.4) ** 2)), R = d.size * 0.84 * Math.sqrt(Math.min(1, fill * 3 + 0.02)), top = d.size * (0.12 + 0.2 * Math.sqrt(fill)); for (let i = 0; i < per && fill > 0.0005; i++) { if (i / per > 0.15 + fill * 2.4) break; const h = (q: number) => hash(i + d.id * 977, q), r = Math.sqrt((i + 0.5) / per) * R, a = i * 2.39996 + h(1) * 0.3, dome = 1 - (r / Math.max(R, 0.1)) ** 2 * 0.4, big = h(2) > 0.965; E.set(h(3) * 6, h(4) * 6, h(5) * 6); M.compose(V.set(d.x + Math.cos(a) * r, d.y + lerp(d.size * 0.12, top * dome, 0.9) + h(6) * 0.09, d.z + Math.sin(a) * r), Q.setFromEuler(E), S.setScalar(big ? 0.34 : 0.13 + 0.05 * h(7))); this.seeds.setMatrixAt(n, M); this.seeds.setColorAt(n++, big ? pal[4 + (i % 2)] : pal[Math.floor(h(8) * 4)]); } }
    this.seeds.count = n; this.seeds.instanceMatrix.needsUpdate = true; if (this.seeds.instanceColor) this.seeds.instanceColor.needsUpdate = true;
  }
  dispose() { for (const b of BIRD_IDS as BirdId[]) this.flocks[b].dispose(); for (const id of [...this.nests.keys()]) this.drop(id); for (const g of this.grain) g.dispose(); for (const m of [this.eggs, this.seeds]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } this.straw.dispose(); }
}
void ANIMALS;
