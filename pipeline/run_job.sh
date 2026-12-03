#!/usr/bin/env bash
# One machine = one quality segment. All secrets come from the delete-on-read slot.
set -euo pipefail
W="$1"; JOB="$2"
curl -sf "$W/slot/$JOB" -o /tmp/slot.json
SRC=$(node -e "console.log(require('/tmp/slot.json').src)")
Q=$(node -e "console.log(require('/tmp/slot.json').q)")
SEG=$(node -e "console.log(require('/tmp/slot.json').seg||0)")
N=$(node -e "console.log(require('/tmp/slot.json').n||1)")
echo "::add-mask::$SRC"
echo "quality $Q segment $SEG of $N"
H=$Q; [ "$Q" = "source" ] && H=0
if [ "$N" = "1" ]; then
  for i in 1 2 3 4 5 6; do curl -sfL --retry 5 --retry-all-errors --retry-delay 5 -C - -o /tmp/src.bin "$SRC" && break; sleep 10; done; [ -s /tmp/src.bin ]
  if [ "$H" = "0" ]; then cp /tmp/src.bin /tmp/out.mp4
  else ffmpeg -nostdin -loglevel error -y -i /tmp/src.bin -vf "scale=-2:min(ih\,$H)" -c:v libx264 -preset superfast -crf 27 -c:a aac -b:a 96k -movflags +faststart /tmp/out.mp4; fi
else
  # Keyframe-aligned time segment: ffmpeg seeks to the keyframe before the cut, then
  # starts the output exactly at the cut with a fresh keyframe, so segments join cleanly.
  DUR=""
  # The source host throttles when many jobs probe it at once, so retry, then fall back to
  # probing only the first few MB (the container header carries the duration).
  for i in 1 2 3 4 5 6 7 8; do
    DUR=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$SRC" 2>/dev/null || true)
    [ -n "$DUR" ] && break
    sleep $((i*4))
  done
  if [ -z "$DUR" ]; then
    echo "probe retry via header download"
    curl -sfL --retry 4 --retry-all-errors -r 0-8388607 -o /tmp/head.bin "$SRC" || true
    [ -s /tmp/head.bin ] && DUR=$(ffprobe -v error -show_entries format=duration -of csv=p=0 /tmp/head.bin 2>/dev/null || true)
  fi
  [ -n "$DUR" ] || { echo "ffprobe failed for $SRC"; exit 1; }
  # -ss before -i seeks fast; the length is passed as -t so the last segment can never
  # run past the end of the source (which is what killed segment 5).
  read -r SS LEN <<< "$(python3 -c "d=$DUR; a=d*$SEG/$N; b=d*($SEG+1)/$N; print(f'{a:.3f} {max(0.1,b-a):.3f}')")"
  echo "segment $SEG starts $SS length $LEN of $DUR"
  if [ "$H" = "0" ]; then ffmpeg -nostdin -loglevel error -y -ss "$SS" -t "$LEN" -i "$SRC" -c copy -avoid_negative_ts make_zero /tmp/out.mp4
  else ffmpeg -nostdin -loglevel error -y -ss "$SS" -t "$LEN" -i "$SRC" -vf "scale=-2:min(ih\,$H)" -c:v libx264 -preset superfast -crf 27 -c:a aac -b:a 96k -force_key_frames "expr:gte(t,n_forced*2)" -avoid_negative_ts make_zero /tmp/out.mp4; fi
fi
if [ "$N" != "1" ]; then
  # segment jobs hand their piece to the stitch job through a build artifact
  mkdir -p /tmp/seg && cp /tmp/out.mp4 "/tmp/seg/seg-${Q}-${SEG}.mp4"
  echo "segment ready"
  exit 0
fi
SLOTFILE=/tmp/slot.json node pipeline/upload_file.mjs "$W" "$JOB" /tmp/out.mp4 video/mp4
rm -f /tmp/out.mp4 /tmp/slot.json
