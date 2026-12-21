#!/usr/bin/env bash
# Makes the STAND-IN lesson clips for tests/lesson-clips.js (never shipped: www/video/lessons/ stays empty).
# A 4-second test pattern with a tone, the word STAND-IN, captions and a poster, for puppy and kitten lesson 1.
# Needs ffmpeg (only to remake them; the files are committed, so CI does not need it). Run from anywhere:
#   bash tests/fixtures/lesson-clips/make.sh
set -euo pipefail
cd "$(dirname "$0")"
for course in puppy kitten; do
  d="$course/lesson-1"; mkdir -p "$d"
  ffmpeg -loglevel error -y -f lavfi -i "testsrc=size=320x180:rate=10" -f lavfi -i "sine=frequency=440:sample_rate=48000" -t 4 \
    -vf "drawbox=x=0:y=140:w=320:h=40:color=black@0.8:t=fill,drawtext=text='STAND-IN ($course)':x=10:y=150:fontsize=18:fontcolor=white" \
    -map_metadata -1 -c:v libx264 -profile:v baseline -preset veryslow -crf 40 -pix_fmt yuv420p -c:a aac -b:a 32k -ac 1 \
    -movflags +faststart "$d/clip.mp4" 2>/dev/null \
  || ffmpeg -loglevel error -y -f lavfi -i "testsrc=size=320x180:rate=10" -f lavfi -i "sine=frequency=440:sample_rate=48000" -t 4 \
    -map_metadata -1 -c:v libx264 -profile:v baseline -preset veryslow -crf 40 -pix_fmt yuv420p -c:a aac -b:a 32k -ac 1 \
    -movflags +faststart "$d/clip.mp4"
  ffmpeg -loglevel error -y -ss 1 -i "$d/clip.mp4" -frames:v 1 -q:v 8 "$d/poster.jpg"
  cat > "$d/captions.vtt" <<VTT
WEBVTT

NOTE A stand-in for tests only.

1
00:00.000 --> 00:02.000
<v Narrator>This is a stand-in $course clip.

2
00:02.000 --> 00:04.000
[Quiet tone] Only for tests &amp; checks.
VTT
done
ls -l */lesson-1
