#!/bin/sh
# Contact sheets of a film's stills: sh engine/sheet.sh <id>  ->  out/stills/<id>/sheet-N.jpg (9 beats each)
id=$1; d=out/stills/$id; rm -f $d/sheet-*.jpg
ls $d/*.jpg | grep -v sheet- | sort > $d/list.txt
n=0; split -l 9 $d/list.txt $d/part-
for p in $d/part-*; do
  n=$((n+1)); args=""; for f in $(cat $p); do args="$args -i $f"; done; c=$(wc -l < $p | tr -d ' ')
  ffmpeg -y -v error $args -filter_complex "$(i=0; while [ $i -lt $c ]; do printf '[%d:v]scale=640:360[v%d];' $i $i; i=$((i+1)); done; i=0; while [ $i -lt $c ]; do printf '[v%d]' $i; i=$((i+1)); done)xstack=inputs=$c:layout=$(python3 -c "print('|'.join(f'{(i%3)*640}_{(i//3)*360}' for i in range($c)))"):fill=black" -q:v 3 $d/sheet-$n.jpg 2>/dev/null || cp $(head -1 $p) $d/sheet-$n.jpg
done; rm -f $d/part-* $d/list.txt; ls $d/sheet-*.jpg
