#!/usr/bin/env bash
# Encode a lesson clip for the micro-video hub (docs/video.md), on your own computer. Needs ffmpeg (not used in CI).
#
#   scripts/video-encode.sh INPUT [OUTPUT] [--webm] [--start S] [--length S] [--crf N]
#
# Default: MP4, H.264 (High profile, level 4.0, yuv420p, CRF 26, at most 30 frames a second), AAC 96 kbit/s stereo
# at 48 kHz, "+faststart" (plays before it has fully downloaded), no metadata (no GPS position, camera serial or
# creation tool). The picture is scaled so its longest side is at most 1280 pixels (never up), keeping its shape;
# both sides are made even. --webm makes VP9 + Opus in WebM instead (CRF 34).
# It also writes OUTPUT-poster.jpg (the frame at 2 s) for your own look; the console makes the real poster itself.
# The console checks the result again before upload: 20 to 40 s (up to 60 with a warning), at most 25 MB, at least
# 360 pixels on the shortest side and at most 1920 on the longest, and the WebVTT captions file.
set -euo pipefail

usage() { sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit "${1:-0}"; }
[ $# -ge 1 ] || usage 1
case "$1" in -h|--help) usage 0;; esac
command -v ffmpeg >/dev/null 2>&1 || { echo "ffmpeg is not installed: see https://ffmpeg.org/download.html" >&2; exit 2; }

IN="$1"; shift
[ -f "$IN" ] || { echo "No such file: $IN" >&2; exit 1; }
OUT=""; WEBM=0; START=""; LENGTH=""; CRF=""
while [ $# -gt 0 ]; do
  case "$1" in
    --webm) WEBM=1;;
    --start) START="$2"; shift;;
    --length) LENGTH="$2"; shift;;
    --crf) CRF="$2"; shift;;
    -h|--help) usage 0;;
    -*) echo "Unknown option: $1" >&2; usage 1;;
    *) OUT="$1";;
  esac
  shift
done
base="${IN%.*}"
if [ -z "$OUT" ]; then if [ "$WEBM" = 1 ]; then OUT="$base-lesson.webm"; else OUT="$base-lesson.mp4"; fi; fi

TRIM=()
[ -n "$START" ] && TRIM+=(-ss "$START")
[ -n "$LENGTH" ] && TRIM+=(-t "$LENGTH")
# Longest side at most 1280, never scaled up, even sides. -fpsmax 30 (ffmpeg 4.4 or later): at most 30 frames a second.
VF="scale='if(gte(iw,ih),min(1280,iw),-2)':'if(gte(iw,ih),-2,min(1280,ih))',scale=trunc(iw/2)*2:trunc(ih/2)*2"

if [ "$WEBM" = 1 ]; then
  ffmpeg -hide_banner -y "${TRIM[@]}" -i "$IN" -map 0:v:0 "-map" "0:a:0?" -map_metadata -1 -vf "$VF" \
    -fpsmax 30 -c:v libvpx-vp9 -crf "${CRF:-34}" -b:v 0 -row-mt 1 -deadline good -cpu-used 4 -pix_fmt yuv420p \
    -c:a libopus -b:a 96k -ac 2 -ar 48000 "$OUT"
else
  ffmpeg -hide_banner -y "${TRIM[@]}" -i "$IN" -map 0:v:0 "-map" "0:a:0?" -map_metadata -1 -vf "$VF" \
    -fpsmax 30 -c:v libx264 -profile:v high -level:v 4.0 -preset slow -crf "${CRF:-26}" -pix_fmt yuv420p \
    -c:a aac -b:a 96k -ac 2 -ar 48000 -movflags +faststart "$OUT"
fi
ffmpeg -hide_banner -loglevel error -y -ss 2 -i "$OUT" -frames:v 1 -q:v 4 "${OUT%.*}-poster.jpg" || true

if command -v ffprobe >/dev/null 2>&1; then
  dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT")
  size=$(wc -c <"$OUT" | tr -d ' ')
  awk -v f="$OUT" -v d="$dur" -v s="$size" 'BEGIN { printf "Wrote %s: %.1f s, %.1f MB (%d bytes).\n", f, d, s / 1048576, s }'
  awk -v d="$dur" 'BEGIN { if (d < 20) print "Too short: lesson clips are 20 to 40 s (the console refuses under 20)."; else if (d > 60) print "Too long: the console refuses over 60 s."; else if (d > 40) print "Over 40 s: accepted with a warning; aim for 20 to 40." }'
  [ "$size" -le 26214400 ] || echo "Over 25 MB: the console refuses it. Try --crf $(( ${CRF:-26} + 3 )) or a shorter clip."
else
  echo "Wrote $OUT."
fi
echo "Now write its captions (WebVTT): see docs/video.md, 'Captions'."
