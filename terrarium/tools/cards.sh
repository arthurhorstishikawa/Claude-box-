#!/bin/bash
# Renders the pictures used in the menus from the real renderer into public/cards
Q="preset=empty&q=high&days=0.01"
A="const g=(x,z)=>T.w.ter.top(x,z); for(const [k,d,yaw,pt] of [['woodlouse',2.3,.9,.4],['springtail',2.6,.9,.42],['worm',1.9,.9,.6],['snail',2.2,.8,.32],['spider',2.1,1.2,.34],['centipede',2,.8,.7]]){ T.w.agents.length=0; T.pose(k,{x:-4,z:1,hd:-.2,d:d,yaw,pitch:pt,walk:k=='worm'||k=='centipede'?.03:0}); shot('card_'+k); }"
P="for(const [k,h,d] of [['fern',2.2,20],['fittonia',2,14],['oxalis',2,14],['grass',2.8,22],['peperomia',2,14],['creeper',.6,11]]){ const w=T.make('tank'); w.addMoss(0,0,7,1.2); w.addPlant(k,0,0,1); if(k=='creeper'){w.addPlant(k,1.5,1,1);w.addPlant(k,-1.6,.6,1);} w.run(.02); T.use(w); T.look(0,w.ter.top(0,0)+h,0,d,.3,.35); shot('card_'+k); } { const w=T.make('tank'); w.addMoss(0,0,9,3); w.addDecor('rock',0,-1,2.4); w.addMoss(0,0,9,3); T.use(w); T.look(0,w.ter.ground(0,1)+1,1.5,13,.3,.4); shot('card_moss'); }"
G="const top=(w,d=12,x=0,z=2)=>{T.use(w);T.look(x,w.ter.ground(x,z)+.4,z,d,.3,.55);}; { const w=T.make('tank'); w.brush('soil',0,1,3,1.6); top(w,15); shot('card_soil'); } { const w=T.make('tank'); w.brush('sand',0,2,8,2); top(w); shot('card_sand'); } { const w=T.make('tank'); for(let i=0;i<14;i++)w.brush('dig',0,2,7,.9); top(w); w.brush('gravel',0,2,8,2); top(w); shot('card_gravel'); } { const w=T.make('tank'); w.brush('pond',0,1,3.4,2); w.pour(0,1,42,2); w.run(.04); w.addMoss(3.5,-1,2.5); w.addMoss(-4,0,2.4); top(w,17,0,1); shot('card_pond'); } { const w=T.make('tank'); w.brush('dig',0,1.5,2.6,2.2); top(w,16); shot('card_dig'); } for(const [k,d] of [['rock',13],['slate',14],['pebbles',10],['branch',25],['bark',15]]){ const w=T.make('tank'); w.addDecor(k,0,1,undefined,.5); T.use(w); T.look(0,w.ter.ground(0,1)+(k=='branch'?2.5:.8),1,d,.3,.4); shot('card_'+k); }"
S="const top=(w,d=12,x=0,z=2)=>{T.use(w);T.look(x,w.ter.ground(x,z)+.4,z,d,.3,.55);}; { const w=T.make('tank'); w.addLitter(0,2,14); top(w); shot('card_litter'); for(const i of w.ter.cells) w.env.mic[i]=w.env.A*1.6; for(let i=0;i<7;i++) w.items.push({id:9000+i,kind:'cap',sp:'cap',x:Math.sin(i*2.1)*1.1,y:0,z:2+Math.cos(i*3.3)*.9,rot:i,seed:i*77,c:1.6,n:.1,c0:1.6,len:1.1+.35*(i%3),wid:0,age:2.5+.2*i,holder:0}); T.look(0,w.ter.ground(0,2)+.6,2,8,.3,.3); shot('card_mould'); } { const w=T.make('tank'); w.seedAlgae(.16); T.use(w); T.look(0,4.6,8,16,0,.02); shot('card_algae'); } { const w=T.make('tank'); w.addMoss(0,0,9,1.6); for(let i=0;i<8;i++)w.mist(20); T.use(w); T.look(0,10,8,20,.1,.05); shot('card_pour'); }"
B="for(const [k,act] of [['finch','watch'],['whiteeye','watch'],['quail','watch']]){ T.use(T.make('aviary!')); T.w.env.clock=.5; T.w.agents.length=0; T.w.addMoss(0,0,12,1.6); T.pose(k,{x:0,z:0,hd:.35,d:1.75,yaw:.2,pitch:.14,female:false,act}); for(let q=0;q<34;q++)T.st.creatures.update(.05,1,1,T.st.rig.cam); shot('card_'+k); }"
D="for(const [k,d,h,p] of [['tree',120,30,.15],['nestbox',62,38,.12],['dish',24,1,.5]]){ T.use(T.make('aviary!')); T.w.env.clock=.5; const i=T.w.addDecor(k,0,0,undefined,-1.1); T.use(T.w); T.st.creatures.update(.05,1,1,T.st.rig.cam); T.look(0,T.w.ter.ground(0,0)+h,0,d,.3,p); shot('card_'+k); }"
F="for(const k of ['woodland','glade','globe','cloche','aviary']){ const w=T.make(k,8); w.run(1.1); T.use(w); shot('card_'+k+'-set'); }"
E="for(const k of ['jar','globe!','tank','cloche!','demijohn','aviary!']){ {const w=T.make(k);w.env.set.lid=0;T.use(w);} shot('card_'+k.replace('!','')+'-empty'); }"
node tools/shots.mjs a "$Q" "$A" 360x270 p "$Q" "$P" 360x270 g "$Q" "$G" 360x270 s "$Q" "$S" 360x270 b "$Q" "$B" 360x270 d "$Q" "$D" 360x270 && node tools/shots.mjs f "$Q" "$F" 400x400 e "$Q" "$E" 400x400
python3 - <<'PY'
import glob,os
from PIL import Image
os.makedirs('public/cards',exist_ok=True)
n=sorted(glob.glob('shots/card_*.png'))
for f in n:
    i=Image.open(f).convert('RGB'); i.save('public/cards/'+os.path.basename(f)[5:-4]+'.webp',quality=82,method=6)
o=Image.new('RGB',(7*200,-(-len(n)//7)*200))
for k,f in enumerate(n):
    i=Image.open(f).convert('RGB'); i.thumbnail((200,200)); o.paste(i,(k%7*200,k//7*200))
o.save('shots/cards.png')
PY
