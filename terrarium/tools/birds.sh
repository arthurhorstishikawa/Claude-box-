#!/bin/bash
# portraits of the birds on open ground: tools/birds.sh [act]
A=${1:-rest}; one() { echo "T.use(T.make('aviary!')); T.w.env.clock=.5; for (const [i,f] of [[0,false],[1,true]]) { T.w.agents.length=0; T.pose('$1',{x:0,z:0,hd:.3,d:2.1,yaw:.15,pitch:.12,female:f,act:'$A'}); for(let q=0;q<30;q++) T.st.creatures.update(.05,1,1,T.st.rig.cam); shot('b_$1'+i); }"; }
node tools/shots.mjs b1 "preset=empty&q=high&days=0.01" "$(one finch)" 640x520 b2 "preset=empty&q=high&days=0.01" "$(one whiteeye)" 640x520 b3 "preset=empty&q=high&days=0.01" "$(one quail)" 640x520
python3 tools/sheet.py birds 2 b_finch0 b_finch1 b_whiteeye0 b_whiteeye1 b_quail0 b_quail1
