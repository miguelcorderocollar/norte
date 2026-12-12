# Norte

**Agents get lost. This is the direction.**

A deck of everything that needs you — agent questions and offered work — that you clear in
minutes from a phone, and that agents read back over MCP at their next checkpoint.

Not an issue tracker. Not a chat app. The place that keeps you oriented, and that you open
because you feel like it.

> *perder el norte* — to lose your bearings.

## Status

Pre-implementation. [docs/PRD.md](docs/PRD.md) — PRD v1.1.

## Shape of the thing

- **MCP server** — any harness (Claude Code, Codex, OpenCode, T3, Copilot) can ask, check and
  receive answers without inbound networking.
- **PWA** — one entry screen that asks how you feel, then a deck. Push, voice answers, works
  offline.
- **Durable card** — a question or an offer outlives the process that made it. That is the
  whole point.
- **A skill, not just a database** — agents are told, in `AGENTS.md` and a skill, to check
  Norte at coordination boundaries. That is what replaces webhooks.

## Name

Spanish for *north*; also the thing you lose when twenty parallel threads need something
from you and none of them is louder than another.
