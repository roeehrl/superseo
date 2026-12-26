#!/bin/bash
# cut.sh NAME SCREEN X Y W H   (box in mockup pixels) -> img/NAME.jpg, and a line in img/manifest.tsv
set -e
D=$(cd "$(dirname "$0")/.." && pwd)
S=$D/../shots2x
name=$1; screen=$2; x=$3; y=$4; w=$5; h=$6
k=$(python3 -c "import json;print(json.load(open('$S/sizes.json'))['$screen']['scale'])")
q=${7:-2}
ffmpeg -y -v error -i "$S/$screen.png" -vf "crop=$((w*k)):$((h*k)):$((x*k)):$((y*k))" -q:v $q "$D/img/$name.jpg"
sz=$(stat -f %z "$D/img/$name.jpg")
grep -v "^$name	" "$D/img/manifest.tsv" 2>/dev/null > "$D/img/manifest.tmp" || true
printf "%s\t%s\t%s\t%s\t%s\t%s\n" "$name" "$screen" "$x" "$y" "$w" "$h" >> "$D/img/manifest.tmp"
mv "$D/img/manifest.tmp" "$D/img/manifest.tsv"
echo "$name $screen ${w}x${h} -> $((w*k))x$((h*k)) px, $((sz/1024)) KB"
