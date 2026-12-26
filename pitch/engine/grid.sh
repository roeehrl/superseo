#!/bin/sh
# sh engine/grid.sh out.jpg a.jpg b.jpg ...   up to 9 pictures on one sheet
out=$1; shift; n=$#; args=""; fc=""; lay=""; i=0
for f in "$@"; do args="$args -i $f"; fc="$fc[$i:v]scale=640:360[v$i];"; lay="$lay$( [ $i -gt 0 ] && printf '|')$(( (i%3)*640 ))_$(( (i/3)*360 ))"; i=$((i+1)); done
ins=""; i=0; while [ $i -lt $n ]; do ins="$ins[v$i]"; i=$((i+1)); done
ffmpeg -y -v error $args -filter_complex "$fc${ins}xstack=inputs=$n:layout=$lay:fill=black" -q:v 3 "$out"
