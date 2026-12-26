#!/bin/bash
# portraits of every animal from two sides, on bare soil: tools/zoo.sh [species...]
s=${@:-woodlouse springtail worm snail spider centipede}; set -- $s; half=$(( ($# + 1) / 2 )); mk() { local j="" x=$1; shift; for k in "$@"; do j+="let a$k=T.pose('$k',{x:$x,z:1,hd:.5,d:2.6,walk:.02}); shot('z_$k'); T.w.agents.length=0; T.pose('$k',{x:$x,z:3,hd:-.6,d:1.5,yaw:.9,pitch:.28,aim:.25}); shot('y_$k'); T.w.agents.length=0; "; x=$((x+4)); done; echo "$j"; }
node tools/shots.mjs p1 "preset=empty&q=high&days=0.01" "$(mk -10 "${@:1:$half}")" 640x480 p2 "preset=empty&q=high&days=0.01" "$(mk 0 "${@:$((half+1))}")" 640x480
python3 tools/sheet.py zoo 2 $(for k in $s; do echo z_$k y_$k; done)
