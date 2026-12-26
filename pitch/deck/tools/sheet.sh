#!/bin/bash
# sheet.sh OUT W name name ...  -> look/OUT.jpg : cuts side by side, each W wide, padded to the tallest
D=$(cd "$(dirname "$0")/.." && pwd)
out=$1; w=$2; shift 2
ins=(); f=""; i=0; lab=""
maxh=0
for n in "$@"; do
  read iw ih < <(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=p=0:s=' ' "$D/img/$n.jpg")
  h=$(( ih * w / iw )); [ $h -gt $maxh ] && maxh=$h
done
maxh=$(( (maxh+1)/2*2 ))
for n in "$@"; do
  ins+=(-i "$D/img/$n.jpg"); f="$f[$i:v]scale=$w:-2,pad=$w:$maxh:0:0:color=0x333333[v$i];"; lab="$lab[v$i]"; i=$((i+1))
done
if [ $i -eq 1 ]; then ffmpeg -y -v error "${ins[@]}" -filter_complex "${f%;}" -map "[v0]" -q:v 4 "$D/look/$out.jpg"
else ffmpeg -y -v error "${ins[@]}" -filter_complex "$f${lab}hstack=inputs=$i" -q:v 4 "$D/look/$out.jpg"; fi
echo "$out: $((w*i))x$maxh"
