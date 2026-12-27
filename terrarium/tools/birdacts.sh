#!/bin/bash
# one bird through its acts on a twig, and in the air: tools/birdacts.sh species
S=${1:-finch}
run() { echo "T.use(T.make('aviary',2)); const W=T.w; W.env.clock=.5; const P=W.perches.map((p,i)=>[p,i]).filter(([p])=>p.y>30&&p.y<62&&p.z>-14).sort((a,b)=>b[0].z-a[0].z)[0][1]; for(const act of [$1]){ W.agents.length=0; const fly=act==='fly'; const a=T.pose('$S',{perch:P,d:2.3,yaw:Math.atan2(W.perches[P].tx,W.perches[P].tz)+(fly?.5:1.2),pitch:.12,female:false,act}); a.hd=Math.atan2(-W.perches[P].tx,W.perches[P].tz)+1.57; a.hd=Math.atan2(W.perches[P].tx,-W.perches[P].tz); if(fly){a.on=3;a.y=a.py+=6;a.tx=a.x+40;a.ty=a.y+3;a.tz=a.z;a.vx=Math.cos(a.hd)*60;a.vz=Math.sin(a.hd)*60;a.vy=6;} const L=9.5; for(let q=0;q<46;q++) T.st.creatures.update(.05,1,1,T.st.rig.cam); T.st.rig.look(new V(a.x,a.y+L*.28,a.z),24,Math.PI/2-a.hd+(fly?.9:.95),.14,true); T.frame(1); shot('a_'+act);}"; }
node tools/shots.mjs c1 "preset=empty&q=high&days=0.01" "$(run "'watch','preen','sleep'")" 520x460 c2 "preset=empty&q=high&days=0.01" "$(run "'fly','sing','bathe'")" 520x460
python3 tools/sheet.py acts 3 a_watch a_preen a_sleep a_fly a_sing a_bathe
