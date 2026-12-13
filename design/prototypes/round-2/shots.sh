#!/usr/bin/env bash
# Screenshots for the PR. Needs playwright-core and /usr/bin/chromium; pass the folder that holds shot.mjs.
set -e
here="$(cd "$(dirname "$0")" && pwd)"; tool="$1"; mkdir -p "$here/screenshots"
for f in a-aurora b-wayfinding c-quarters d-daybreak; do
  for s in board phones-light phones-dark social; do (cd "$tool" && node shot.mjs "$here/$f.html" "$here/screenshots/$f-$s.png" 1320 "#$s") & done; wait
done
