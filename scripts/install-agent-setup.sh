#!/usr/bin/env bash
# Connect this machine's agents to Norte: MCP server + the norte skill.
#
#   scripts/install-agent-setup.sh <norte-url> <token> [--apply] [--with-hook]
#
# Without --apply it only prints what it would do.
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
  sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'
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
  run "mkdir -p ~/.agents/skills && rm -rf ~/.agents/skills/norte && cp -r '$SKILL' ~/.agents/skills/norte"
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
      [[ -f "$SETTINGS" ]] || echo '{}' > "$SETTINGS"
      cp "$SETTINGS" "$SETTINGS.norte-backup"
      # Add our entry only if no SessionStart hook already runs this script; keep everything else.
      TMP="$(mktemp)"
      jq --arg cmd "$HOOK" '
        .hooks //= {} | .hooks.SessionStart //= [] |
        if any(.hooks.SessionStart[]?.hooks[]?; .command == $cmd) then .
        else .hooks.SessionStart += [{matcher: "startup|resume", hooks: [{type: "command", command: $cmd, timeout: 5}]}] end
      ' "$SETTINGS" > "$TMP" && mv "$TMP" "$SETTINGS"
    else
      echo "would run: install SessionStart hook: copy skills/norte/hooks/session-start.sh to ~/.claude/hooks/norte-session-start.sh and add a SessionStart entry to ~/.claude/settings.json (backup: settings.json.norte-backup)"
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
