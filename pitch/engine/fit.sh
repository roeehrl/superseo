#!/bin/sh
# sh engine/fit.sh <in.mp4> <out.mp4> [MiB]   Two-pass encode of a film to fit a size (default 28 MiB).
# The sound and the subtitle track are copied as they are; only the picture is encoded again.
in=$1; out=$2; mib=${3:-28}
dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$in")
abr=$(ffprobe -v error -select_streams a:0 -show_entries stream=bit_rate -of csv=p=0 "$in")
vk=$(python3 -c "print(int($mib*8388.608/$dur - $abr/1000 - 8))")
log=$(mktemp -d)/x264
echo "fit: $dur s, sound $((abr/1000))k, picture ${vk}k"
ffmpeg -y -v error -i "$in" -map 0:v -c:v libx264 -preset slow -b:v ${vk}k -g 300 -pix_fmt yuv420p -pass 1 -passlogfile "$log" -an -f null /dev/null &&
ffmpeg -y -v error -i "$in" -map 0:v -map 0:a -map 0:s? -c:v libx264 -preset slow -b:v ${vk}k -g 300 -pix_fmt yuv420p -pass 2 -passlogfile "$log" \
  -c:a copy -c:s mov_text -metadata:s:s:0 language=eng -movflags +faststart "$out" &&
ls -la "$out" | awk '{printf "%.1f MiB %s\n", $5/1048576, $9}'
