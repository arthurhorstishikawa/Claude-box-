#!/bin/bash
# three standard close views: tools/look.sh prefix
V='const V=T.st.rig.target.constructor;'
node tools/shots.mjs $1_mid "preset=glade&q=high" "$V T.st.rig.look(new V(-3,3.5,1),24,.3,.35,true);" 800x600 \
 $1_macro "preset=glade&q=high" "$V T.st.rig.look(new V(0,3.2,1),9,.1,.35,true);" 800x600 \
 $1_jar "preset=woodland&q=high" "" 600x820
