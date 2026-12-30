#!/usr/bin/env bash
# Upload images to Norte and print their ids, one per line, for `attachment_ids`
# on `ask`, `update_card` or `feedback_reply`.
#
#   norte-upload.sh <file> [<file>...] [--base <url>] [--json]
#
# - Resizes to about 1600 px on the long edge and converts to WebP when `magick`
#   or `ffmpeg` is installed (GIFs are sent as they are, to keep animation).
#   Without either, the file is sent as it is if it is under 3 MB.
# - Key: $NORTE_KEY, else the Authorization header of the `norte` MCP server in
#   ~/.claude.json (Claude Code) or ~/.codex/config.toml (Codex), as
#   scripts/install-agent-setup.sh writes them. The key is never printed; curl
#   reads it from stdin, so it doesn't show in `ps` either. A sign-in (OAuth, as
#   the Claude Code plugin uses) leaves no key here: set NORTE_KEY.
# - Norte's address: --base, else $NORTE_URL, else that same config, else the
#   address given to the Claude Code plugin.
# - --json prints the whole answer ({ id, url, width, height, size }) instead of the id.
# Uploads not attached within a day are removed.
set -euo pipefail
# Never trace this script: the key passes through variables below.
{ set +x; } 2>/dev/null

usage() { sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//' >&2; exit "${1:-1}"; }
die() { echo "norte-upload: $*" >&2; exit 1; }

FILES=()
BASE="${NORTE_URL:-}"
JSON=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --base) [[ $# -ge 2 ]] || usage; BASE="$2"; shift 2 ;;
    --base=*) BASE="${1#--base=}"; shift ;;
    --json) JSON=1; shift ;;
    -h | --help) usage 0 ;;
    --) shift; FILES+=("$@"); break ;;
    -*) echo "norte-upload: unknown option $1 (for a file name starting with -, put -- before it)" >&2; usage ;;
    *) FILES+=("$1"); shift ;;
  esac
done
[[ ${#FILES[@]} -gt 0 ]] || usage
command -v curl >/dev/null || die "needs curl."

MAX_BYTES=$((3 * 1024 * 1024))
LONG_EDGE=1600

# ---------- the key and the address ----------

AUTH=""
CFG_URL=""
if [[ -n "${NORTE_KEY:-}" ]]; then
  AUTH="Bearer ${NORTE_KEY#Bearer }"
fi
# Claude Code: user scope, then this directory's project scope.
CLAUDE_CFG="${CLAUDE_JSON:-$HOME/.claude.json}"
if [[ ( -z "$AUTH" || -z "$BASE" ) && -r "$CLAUDE_CFG" ]] && command -v jq >/dev/null; then
  ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
  SERVER="$(jq -c --arg d "$ROOT" --arg p "$PWD" '(.mcpServers.norte // .projects[$d].mcpServers.norte // .projects[$p].mcpServers.norte // empty)' "$CLAUDE_CFG" 2>/dev/null || true)"
  if [[ -n "$SERVER" ]]; then
    [[ -n "$AUTH" ]] || AUTH="$(printf '%s' "$SERVER" | jq -r '.headers.Authorization // empty')"
    CFG_URL="$(printf '%s' "$SERVER" | jq -r '.url // empty')"
  fi
fi
# With NORTE_KEY set, the Claude Code plugin's address (its `url` option).
CLAUDE_SETTINGS="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/settings.json"
if [[ -n "$AUTH" && -z "$BASE$CFG_URL" && -r "$CLAUDE_SETTINGS" ]] && command -v jq >/dev/null; then
  CFG_URL="$(jq -r '.pluginConfigs["norte@norte"].options.url // empty' "$CLAUDE_SETTINGS" 2>/dev/null || true)"
fi
# Codex: [mcp_servers.norte] with url = "…" and http_headers = { Authorization = "Bearer …" }.
CODEX_CFG="${CODEX_HOME:-$HOME/.codex}/config.toml"
if [[ ( -z "$AUTH" || -z "$CFG_URL$BASE" ) && -r "$CODEX_CFG" ]]; then
  SECTION="$(awk '/^\[/{on = ($0 == "[mcp_servers.norte]")} on' "$CODEX_CFG")"
  [[ -n "$AUTH" ]] || AUTH="$(printf '%s\n' "$SECTION" | sed -n 's/.*Authorization *= *"\([^"]*\)".*/\1/p' | head -n1)"
  [[ -n "$CFG_URL" ]] || CFG_URL="$(printf '%s\n' "$SECTION" | sed -n 's/^url *= *"\([^"]*\)".*/\1/p' | head -n1)"
fi
[[ -n "$AUTH" ]] || die "no key. A sign-in (OAuth) can't be used here: set NORTE_KEY to an agent key (Norte → Settings → Agents → Keys)."
case "$AUTH" in *$'\n'* | *'"'* | *\\*) die "the key in the config has characters it can't send." ;; esac
[[ -n "$BASE" ]] || BASE="${CFG_URL%/}"
BASE="${BASE%/}"
BASE="${BASE%/mcp}"
[[ -n "$BASE" ]] || die "no address. Pass --base https://<your-norte> or set NORTE_URL."
# The key travels with the request: plain http only to this machine.
case "$BASE" in https://* | http://localhost | http://localhost:* | http://127.0.0.1 | http://127.0.0.1:*) ;; *) die "--base must be https:// (http:// only for localhost)" ;; esac

# ---------- one file ----------

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# The type from the first bytes, like the server checks it.
sniff() {
  local h
  h="$(od -An -tx1 -N12 "$1" | tr -d ' \n')"
  case "$h" in
    89504e470d0a1a0a*) echo image/png ;;
    ffd8ff*) echo image/jpeg ;;
    47494638*) echo image/gif ;;
    52494646????????57454250) echo image/webp ;;
    *) echo "" ;;
  esac
}

# Resize to fit LONG_EDGE (never enlarge) and convert to WebP. Prints the new file, or nothing.
shrink() {
  local in="$1" out="$TMP/$2.webp"
  if command -v magick >/dev/null; then
    magick "${in}[0]" -auto-orient -resize "${LONG_EDGE}x${LONG_EDGE}>" -strip -quality 82 "$out" >/dev/null 2>&1 && [[ -s "$out" ]] && { echo "$out"; return; }
  fi
  if command -v ffmpeg >/dev/null; then
    ffmpeg -nostdin -loglevel error -y -i "$in" -frames:v 1 \
      -vf "scale=w='min($LONG_EDGE,iw)':h='min($LONG_EDGE,ih)':force_original_aspect_ratio=decrease" \
      -c:v libwebp -quality 82 "$out" >/dev/null 2>&1 && [[ -s "$out" ]] && { echo "$out"; return; }
  fi
  return 0
}

upload() {
  local file="$1" n="$2" send type size resp status body
  [[ -f "$file" && -r "$file" ]] || die "$file: not a readable file."
  type="$(sniff "$file")"
  [[ -n "$type" ]] || die "$file: not a PNG, JPEG, WebP or GIF."
  send="$file"
  if [[ "$type" != image/gif ]]; then
    local small
    small="$(shrink "$file" "$n" || true)"
    if [[ -n "$small" ]]; then
      send="$small"
      type=image/webp
    fi
  fi
  size="$(wc -c <"$send" | tr -d ' ')"
  [[ "$size" -le "$MAX_BYTES" ]] || die "$file: $((size / 1024)) KB is over the 3 MB limit. Install ImageMagick (magick) or ffmpeg to resize it, or make it smaller."

  # curl reads the Authorization header from stdin, so the key is never on the command line.
  resp="$(printf 'header = "Authorization: %s"\n' "$AUTH" | curl -sS -m 60 -K - -X POST "$BASE/api/attachments" \
    -H "Content-Type: $type" --data-binary "@$send" -w '\n%{http_code}')" || die "$file: couldn't reach $BASE."
  status="${resp##*$'\n'}"
  body="${resp%$'\n'*}"
  if [[ "$status" != 200 ]]; then
    local msg=""
    command -v jq >/dev/null && msg="$(printf '%s' "$body" | jq -r '.error // empty' 2>/dev/null || true)"
    die "$file: refused ($status). ${msg:-$body}"
  fi
  if [[ -n "$JSON" ]]; then
    printf '%s\n' "$body"
  elif command -v jq >/dev/null; then
    printf '%s' "$body" | jq -r '.id'
  else
    printf '%s' "$body" | sed -n 's/.*"id":"\([^"]*\)".*/\1/p'
  fi
}

i=0
for f in "${FILES[@]}"; do
  i=$((i + 1))
  upload "$f" "$i"
done
