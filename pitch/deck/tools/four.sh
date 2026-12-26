#!/bin/bash
# four.sh OUT a b c d  -> preview/OUT.jpg : four previews (960x540 each) two by two
D=$(cd "$(dirname "$0")/.." && pwd)/preview
out=$1; shift
ins=(); for f in "$@"; do ins+=(-i "$D/$f"); done
n=$#
if [ $n -eq 4 ]; then ffmpeg -y -v error "${ins[@]}" -filter_complex "[0:v][1:v]hstack[t];[2:v][3:v]hstack[b];[t][b]vstack" -q:v 3 "$D/$out.jpg"
elif [ $n -eq 2 ]; then ffmpeg -y -v error "${ins[@]}" -filter_complex "[0:v][1:v]hstack" -q:v 3 "$D/$out.jpg"
elif [ $n -eq 3 ]; then ffmpeg -y -v error "${ins[@]}" -filter_complex "[0:v][1:v]hstack[t];[2:v]pad=1920:540[b];[t][b]vstack" -q:v 3 "$D/$out.jpg"
else cp "$D/$1" "$D/$out.jpg"; fi
