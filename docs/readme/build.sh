#!/usr/bin/env bash
# Remakes the README pictures from the promo page's screens (app/public/promo, seeded demo data).
# Needs ImageMagick 7 (`magick`). Usage: docs/readme/build.sh
# Retake the screens first with `node scripts/promo-shots.mjs` in app/ (docs/promo-page.md).
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="$HERE/../../app/public/promo"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# A phone: the screen with round corners inside a flat frame.
# phone <screen> <width> <height|0 for the whole screen> <frame colour> <out.png>
phone() {
  local src="$1" w="$2" h="$3" frame="$4" out="$5"
  local b=$((w / 40)) r=$((w / 9))
  magick "$src" -resize "${w}x" "$TMP/screen.png"
  local sh
  sh="$(magick identify -format %h "$TMP/screen.png")"
  # Round the screen's corners.
  magick "$TMP/screen.png" -alpha set \
    \( -size "${w}x${sh}" xc:none -fill white -draw "roundrectangle 0,0 $((w - 1)),$((sh - 1)) $r,$r" \) \
    -compose DstIn -composite "$TMP/round.png"
  # Put it in the frame.
  magick -size "$((w + 2 * b))x$((sh + 2 * b))" xc:none -fill "$frame" \
    -draw "roundrectangle 0,0 $((w + 2 * b - 1)),$((sh + 2 * b - 1)) $((r + b)),$((r + b))" \
    "$TMP/round.png" -geometry "+${b}+${b}" -compose Over -composite "$TMP/framed.png"
  if [[ "$h" != 0 ]]; then
    magick "$TMP/framed.png" -crop "x${h}+0+0" +repage "$out"
  else
    cp "$TMP/framed.png" "$out"
  fi
}

for theme in light dark; do
  if [[ "$theme" == light ]]; then frame="#14191C"; else frame="#3A444A"; fi

  # Hero: the answer screen in the middle, the list and Home either side. 1600 x 760, shown at half size.
  phone "$SRC/focus-$theme.webp" 560 760 "$frame" "$TMP/mid.png"
  phone "$SRC/cards-$theme.webp" 440 670 "$frame" "$TMP/left.png"
  phone "$SRC/home-$theme.webp" 440 670 "$frame" "$TMP/right.png"
  magick -size 1600x760 xc:none \
    "$TMP/left.png" -geometry +28+90 -composite \
    "$TMP/right.png" -geometry +1110+90 -composite \
    "$TMP/mid.png" -geometry +506+0 -composite "$TMP/hero.png"
  # Fade the bottom out, so it sits on any page colour.
  magick -size 1600x600 xc:white \( -size 1600x160 gradient:white-black \) -append "$TMP/fade.png"
  magick "$TMP/hero.png" \
    \( +clone -alpha extract "$TMP/fade.png" -compose Multiply -composite \) \
    -alpha off -compose CopyOpacity -composite "$TMP/hero-faded.png"
  magick "$TMP/hero-faded.png" -quality 86 -define webp:alpha-quality=100 "$HERE/hero-$theme.webp"

  # One phone per screen, for "What it does".
  for name in focus cards home notes; do
    phone "$SRC/$name-$theme.webp" 400 0 "$frame" "$TMP/$name.png"
    magick "$TMP/$name.png" -quality 84 -define webp:alpha-quality=100 "$HERE/$name-$theme.webp"
  done
done
ls -la "$HERE"/*.webp
