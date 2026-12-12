# Norte

**Agents get lost. This is the direction.**

A durable decision queue for one human supervising many agents across many projects.

Norte is where an agent stops and asks, where the question waits safely until you have
time, and where your answer — typed on a laptop or spoken into a phone — resumes the
work. Not an issue tracker. Not a chat app. The place that keeps you oriented.

> *perder el norte* — to lose your bearings.

## Status

Pre-implementation. See [docs/PRD.md](docs/PRD.md) for the v0 product definition.

## Shape of the thing

- **MCP server** — any harness (Claude Code, Codex, Copilot, OpenCode, Cursor) can ask,
  wait, and receive an answer without inbound networking.
- **Web app (PWA)** — installable, push notifications, voice answers, works offline.
- **Durable request** — a question outlives the process that asked it. That is the whole
  point.

## Name

Spanish for *north*; also the thing you lose when twenty parallel threads need something
from you and none of them is louder than another.
