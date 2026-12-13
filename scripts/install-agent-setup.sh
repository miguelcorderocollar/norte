#!/usr/bin/env bash
# Connect this machine's agents to Norte: MCP server + the norte skill.
#
#   scripts/install-agent-setup.sh <norte-url> <token> [--apply]
#
# Without --apply it only prints what it would do.
# Get a token from Norte → Settings → Agents (one per machine).
# Locally: scripts/install-agent-setup.sh http://localhost:5173 norte-dev-token
set -euo pipefail

URL="${1:-}"
TOKEN="${2:-}"
APPLY="${3:-}"
if [[ -z "$URL" || -z "$TOKEN" ]]; then
  sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'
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
  run "mkdir -p ~/.claude/skills && ln -sfn '$SKILL' ~/.claude/skills/norte"
else
  echo "Claude Code not found; skipping."
fi
echo

# Codex: config.toml entry reading the token from NORTE_TOKEN + skill.
if command -v codex >/dev/null || [[ -d ~/.codex ]]; then
  CONFIG=~/.codex/config.toml
  if grep -q '^\[mcp_servers.norte\]' "$CONFIG" 2>/dev/null; then
    echo "Codex: [mcp_servers.norte] already in $CONFIG."
  else
    run "printf '\n[mcp_servers.norte]\nurl = \"%s/mcp\"\nbearer_token_env_var = \"NORTE_TOKEN\"\n' '$URL' >> $CONFIG"
  fi
  run "mkdir -p ~/.agents/skills && ln -sfn '$SKILL' ~/.agents/skills/norte"
  echo "Codex reads the token from NORTE_TOKEN. Add this to your shell profile yourself:"
  echo "  export NORTE_TOKEN=$TOKEN"
else
  echo "Codex not found; skipping."
fi
echo

echo "T3 Code: add an HTTP MCP server named 'norte' with URL $URL/mcp and header 'Authorization: Bearer <token>' (T3 settings or t3_mcp_server_update)."
if [[ "$APPLY" != "--apply" ]]; then
  echo
  echo "Nothing changed. Re-run with --apply to do it."
fi
