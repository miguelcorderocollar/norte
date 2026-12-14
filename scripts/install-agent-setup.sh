#!/usr/bin/env bash
# Connect this machine's agents to Norte: MCP server + the norte skill.
#
#   scripts/install-agent-setup.sh <norte-url> <token> [--apply] [--with-hook]
#
# Without --apply it only prints what it would do.
# The skill is copied to ~/.agents/skills/norte (Claude Code links to it), with
# its image upload helper: ~/.agents/skills/norte/scripts/norte-upload.sh.
# Re-run with --apply after the skill changes, to update the copy.
# --with-hook also adds a Claude Code SessionStart hook that checks Norte when a
# session starts (copies skills/norte/hooks/session-start.sh to ~/.claude/hooks
# and merges one entry into ~/.claude/settings.json; other hooks are kept).
# Get a token from Norte → Settings → Agents (one per machine).
# Locally: scripts/install-agent-setup.sh http://localhost:5173 norte-dev-token
set -euo pipefail

URL=""
TOKEN=""
APPLY=""
WITH_HOOK=""
for arg in "$@"; do
  case "$arg" in
    --apply) APPLY="--apply" ;;
    --with-hook) WITH_HOOK=1 ;;
    *) if [[ -z "$URL" ]]; then URL="$arg"; elif [[ -z "$TOKEN" ]]; then TOKEN="$arg"; fi ;;
  esac
done
if [[ -z "$URL" || -z "$TOKEN" ]]; then
  sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'
  exit 1
fi
URL="${URL%/}"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
SKILL="$REPO/skills/norte"

run() {
  if [[ "$APPLY" == "--apply" ]]; then
    echo "+ $*"
    eval "$@"
  else
    echo "would run: $*"
  fi
}

echo "Norte at $URL/mcp"
echo

# The skill (and its scripts), for every agent: Codex reads ~/.agents/skills, Claude Code links to it below.
run "mkdir -p ~/.agents/skills && rm -rf ~/.agents/skills/norte && cp -r '$SKILL' ~/.agents/skills/norte && chmod +x ~/.agents/skills/norte/scripts/*.sh"
echo

# Claude Code: user-scoped MCP server + skill.
if command -v claude >/dev/null; then
  if claude mcp get norte >/dev/null 2>&1; then
    echo "Claude Code: 'norte' MCP server already exists (remove it with 'claude mcp remove norte -s user' to replace it)."
  else
    run "claude mcp add --scope user --transport http norte '$URL/mcp' --header 'Authorization: Bearer $TOKEN'"
  fi
  run "mkdir -p ~/.claude/skills && ln -sfn ../../.agents/skills/norte ~/.claude/skills/norte"
else
  echo "Claude Code not found; skipping."
fi
echo

# Codex: config.toml entry with the token as a header (apps launched from the desktop don't see shell env vars) + skill.
if command -v codex >/dev/null || [[ -d ~/.codex ]]; then
  CONFIG=~/.codex/config.toml
  if grep -q '^\[mcp_servers.norte\]' "$CONFIG" 2>/dev/null; then
    echo "Codex: [mcp_servers.norte] already in $CONFIG."
  else
    run "printf '\n[mcp_servers.norte]\nurl = \"%s/mcp\"\nhttp_headers = { Authorization = \"Bearer %s\" }\n' '$URL' '$TOKEN' >> $CONFIG"
  fi
else
  echo "Codex not found; skipping."
fi
echo

# Claude Code SessionStart hook (opt-in): shows new answers and notes when a session starts.
if [[ -n "$WITH_HOOK" ]]; then
  if command -v claude >/dev/null && command -v jq >/dev/null && command -v curl >/dev/null; then
    HOOK=~/.claude/hooks/norte-session-start.sh
    SETTINGS=~/.claude/settings.json
    if [[ "$APPLY" == "--apply" ]]; then
      echo "+ install SessionStart hook ($HOOK, $SETTINGS)"
      mkdir -p ~/.claude/hooks
      cp "$SKILL/hooks/session-start.sh" "$HOOK" && chmod +x "$HOOK"
      SETTINGS="$(readlink -f "$SETTINGS")" # write through a symlinked dotfile
      [[ -f "$SETTINGS" ]] || echo '{}' > "$SETTINGS"
      [[ -s "$SETTINGS" ]] || echo '{}' > "$SETTINGS" # an empty file counts as {}
      if ! jq -e 'type == "object"' "$SETTINGS" >/dev/null 2>&1; then
        echo "Hook: $SETTINGS is not valid JSON (an object); left untouched. Fix it, then re-run."
        exit 1
      fi
      TMP="$(mktemp)"
      trap 'rm -f "$TMP"' EXIT
      # Add our entry only if no SessionStart hook already runs this script; keep everything else.
      jq --arg cmd "$HOOK" '
        .hooks //= {} | .hooks.SessionStart //= [] |
        if any(.hooks.SessionStart[]?.hooks[]?; .command == $cmd) then .
        else .hooks.SessionStart += [{matcher: "startup|resume", hooks: [{type: "command", command: $cmd, timeout: 5}]}] end
      ' "$SETTINGS" > "$TMP"
      if [[ -s "$TMP" ]] && jq -e . "$TMP" >/dev/null 2>&1; then
        BACKUP="$SETTINGS.norte-backup"
        [[ -e "$BACKUP" ]] && BACKUP="$BACKUP-$(date +%Y%m%d-%H%M%S)"
        cp "$SETTINGS" "$BACKUP"
        cat "$TMP" > "$SETTINGS" # keeps the file's mode and any symlink
        echo "  backup: $BACKUP"
      else
        echo "Hook: could not merge into $SETTINGS; left untouched."
        exit 1
      fi
      rm -f "$TMP"
    else
      echo "would run: install SessionStart hook: copy skills/norte/hooks/session-start.sh to ~/.claude/hooks/norte-session-start.sh and add a SessionStart entry to ~/.claude/settings.json (a backup is kept next to it)"
    fi
  else
    echo "Hook: needs claude, jq and curl; skipping."
  fi
  echo
fi

echo "T3 Code: add an HTTP MCP server named 'norte' with URL $URL/mcp and header 'Authorization: Bearer <token>' (T3 settings or t3_mcp_server_update)."
if [[ "$APPLY" != "--apply" ]]; then
  echo
  echo "Nothing changed. Re-run with --apply to do it."
fi
