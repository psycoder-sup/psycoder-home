#!/usr/bin/env bash
# Turn the source flower video into a grayscale frame atlas the hero reads at runtime.
#
#   scripts/encode-frames.sh [input.mp4]
#
# Output: public/flower-frames.png, frames of FRAME_W x FRAME_H tiled ATLAS_COLS per row,
# plus public/flower-frames.json describing the layout.
# The crop keeps the plant in a 2:3 window and stops just above the lit floor; the
# black point plus a gamma lift keep the dim stem visible against the black, and unsharp
# masking keeps petal overlaps and stamens readable after the downscale.
set -euo pipefail

IN="${1:-media/flower-source.mp4}"
OUT_DIR="public"
CROP="480:720:0:18"      # w:h:x:y in source pixels
FRAME_W=128
FRAME_H=192
ATLAS_COLS=10
BLACK=40                 # 0-255; anything darker becomes black

frames=$(ffprobe -v error -count_frames -select_streams v:0 -show_entries stream=nb_read_frames -of csv=p=0 "$IN")
rows=$(( (frames + ATLAS_COLS - 1) / ATLAS_COLS ))

ffmpeg -v error -y -i "$IN" -vf "crop=${CROP},unsharp=7:7:1.1,scale=${FRAME_W}:${FRAME_H}:flags=area,format=gray,lut=y='255*pow(clip((val-${BLACK})/(255-${BLACK}),0,1),0.85)',tile=${ATLAS_COLS}x${rows}" \
  -frames:v 1 -pred mixed "$OUT_DIR/flower-frames.png"

cat > "$OUT_DIR/flower-frames.json" <<JSON
{ "frames": $frames, "width": $FRAME_W, "height": $FRAME_H, "cols": $ATLAS_COLS }
JSON

echo "wrote $OUT_DIR/flower-frames.png ($frames frames)"
