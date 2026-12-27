#!/bin/bash
# App icons and launch screens for both phones, photographed in the game
S="{ const v=T.make('jar'); v.addMoss(0,0,9,3); v.addPlant('fern',0,0,1.9); v.addPlant('oxalis',-3.2,2.2,.8); v.addPlant('oxalis',3.4,1.8,.7); v.run(.02); v.env.clock=.42; T.use(v); T.st.dof=0;"
node tools/shots.mjs a "preset=empty&q=high&days=0.01" "$S T.look(0,7,0,33,.35,.12); shot('icon'); T.look(0,7,0,51,.35,.12); shot('icon_wide'); }" 1024x1024
python3 - <<'PY'
from PIL import Image, ImageDraw
import glob, os
i=Image.open('shots/icon.png').convert('RGB'); w=Image.open('shots/icon_wide.png').convert('RGB'); R='android/app/src/main/res/'
i.save('ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png')
def cut(im,s,r):
    m=Image.new('L',(s*4,s*4)); ImageDraw.Draw(m).rounded_rectangle([0,0,s*4-1,s*4-1],r*s*4,fill=255); o=im.resize((s,s),Image.LANCZOS).convert('RGBA'); o.putalpha(m.resize((s,s),Image.LANCZOS)); return o
for d,k in dict(mdpi=1,hdpi=1.5,xhdpi=2,xxhdpi=3,xxxhdpi=4).items():
    s=int(48*k); cut(i,s,.2).save(f'{R}mipmap-{d}/ic_launcher.png'); cut(i,s,.5).save(f'{R}mipmap-{d}/ic_launcher_round.png'); a=int(108*k)
    w.resize((a,a),Image.LANCZOS).save(f'{R}mipmap-{d}/ic_launcher_background.png'); Image.new('RGBA',(a,a)).save(f'{R}mipmap-{d}/ic_launcher_foreground.png')
for f in glob.glob(R+'drawable*/splash.png')+glob.glob('ios/App/App/Assets.xcassets/Splash.imageset/*.png'):
    z=Image.open(f).size; Image.new('RGB',z,(15,18,13)).save(f,optimize=True)
i.resize((512,512),Image.LANCZOS).save('public/icon.png'); w.resize((512,512),Image.LANCZOS).save('shots/icon_w.png')
o=Image.new('RGB',(900,260),(40,44,60)); x=10
for s in (240,120,64,48): c=cut(i,s,.22); o.paste(c,(x,10),c); x+=s+14
v=w.crop((171,171,853,853)); c=cut(v,240,.5); o.paste(c,(x,10),c); o.save('shots/icons.png')
PY
