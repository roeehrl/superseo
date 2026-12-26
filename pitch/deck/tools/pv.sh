#!/bin/bash
# pv.sh name...  -> look/pv-<name>.jpg at 1200 px wide, for viewing
D=$(cd "$(dirname "$0")/.." && pwd)
for n in "$@"; do ffmpeg -y -v error -i "$D/img/$n.jpg" -vf "scale='min(1200,iw)':-1" -q:v 4 "$D/look/pv-$n.jpg"; done
