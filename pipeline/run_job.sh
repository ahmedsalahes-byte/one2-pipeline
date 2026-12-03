#!/usr/bin/env bash
# One machine = one quality. All secrets come from the delete-on-read slot, nothing sensitive is printed.
set -euo pipefail
W="$1"; JOB="$2"
curl -sf "$W/slot/$JOB" -o /tmp/slot.json
SRC=$(node -e "console.log(require('/tmp/slot.json').src)"); Q=$(node -e "console.log(require('/tmp/slot.json').q)")
echo "::add-mask::$SRC"
# re-create the slot for upload_file (it reads once): pass values through env instead
echo "quality $Q"
curl -sfL --retry 5 --retry-delay 5 -o /tmp/src.bin "$SRC"
H=$Q; [ "$Q" = "source" ] && H=0
if [ "$H" = "0" ]; then cp /tmp/src.bin /tmp/out.mp4
else ffmpeg -nostdin -loglevel error -y -i /tmp/src.bin -vf "scale=-2:$H" -c:v libx264 -preset veryfast -crf 24 -c:a aac -b:a 96k -movflags +faststart /tmp/out.mp4; fi
rm -f /tmp/src.bin
SLOTFILE=/tmp/slot.json node pipeline/upload_file.mjs "$W" "$JOB" /tmp/out.mp4 video/mp4
rm -f /tmp/out.mp4 /tmp/slot.json
