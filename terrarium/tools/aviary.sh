#!/bin/bash
# the living aviary, the nests and the dish: tools/aviary.sh days
D=${1:-8.3}; P="preset=aviary&q=high&days=$D"
node tools/shots.mjs v_all "$P" "T.st.creatures.update(.05,1,1,T.st.rig.cam); for(let q=0;q<20;q++){T.w.step(.05);T.st.creatures.update(.05,1,1,T.st.rig.cam);} shot('v_all'); return [T.w.day,T.w.count,T.w.nests.map(n=>n.kind+n.built), T.st.renderer.info.render.triangles, T.st.renderer.info.render.calls];" 1100x800 \
 v_nest "$P" "const look=(n,d,y,p)=>{for(let q=0;q<12;q++)T.st.creatures.update(.05,1,1,T.st.rig.cam);T.look(n.x,n.y+3,n.z,d,y,p);T.frame(1);}; for(const k of ['box','cup','scrape']){const n=T.w.nests.find(n=>n.kind===k); if(n){ for(const a of T.w.agents) if(a.nest===n.id&&a.act==='brood'){a.x=a.px=n.x+30;a.y=a.py=40;} look(n,k==='box'?40:26,k==='box'?Math.PI/2-n.hd-.25:.4,k==='box'?.45:.75); shot('v_'+k);} } const d=T.w.decor.find(d=>d.kind==='dish'); look({x:d.x,y:d.y,z:d.z},34,.3,.35); shot('v_dish');" 640x520
python3 tools/sheet.py nests 2 $(for k in box cup scrape dish; do [ -f shots/v_$k.png ] && echo v_$k; done)
