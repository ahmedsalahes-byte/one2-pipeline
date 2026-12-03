#!/usr/bin/env bash
# Joins the encoded segments of one quality and hands the film to the uploader.
set -euo pipefail
W="$1"; JOB="$2"
curl -sf "$W/slot/$JOB" -o /tmp/slot.json
Q=$(node -e "console.log(require('/tmp/slot.json').q)")
N=$(node -e "console.log(require('/tmp/slot.json').n||1)")
echo "stitch quality $Q from $N segments"
: > /tmp/list.txt
for i in $(seq 0 $((N-1))); do
  f="/tmp/segs/seg-${Q}-${i}.mp4"
  [ -s "$f" ] || { echo "missing $f"; exit 1; }
  echo "file '$f'" >> /tmp/list.txt
done
ffmpeg -nostdin -loglevel error -y -f concat -safe 0 -i /tmp/list.txt -c copy -movflags +faststart /tmp/out.mp4
ls -l /tmp/out.mp4
SLOTFILE=/tmp/slot.json node pipeline/upload_file.mjs "$W" "$JOB" /tmp/out.mp4 video/mp4
rm -f /tmp/out.mp4 /tmp/slot.json
