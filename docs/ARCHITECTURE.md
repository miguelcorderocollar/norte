# Architecture

The *shape*, not the code. It assumes the recommendations in [DECISIONS.md](DECISIONS.md). If a decision goes the other way, the affected part is marked.

## One sentence

Agents put **cards** into an always-on **store** over MCP. Miguel answers them on his **phone**. The answer waits on the card until **whoever works there next** picks it up.

## Components

![Components](diagrams/components.svg)

| Part | What it does | Notes |
|---|---|---|
| **Norte skill + hook** (on each agent host) | Teaches the habit: when to ask, how to write a card, when to check. A `SessionStart`-style hook runs `check` automatically where the host supports hooks. | One skill text, adapted per host (Claude Code skill, Codex `AGENTS.md`, T3). |
| **MCP endpoint** | The only way in. Remote MCP over HTTPS, one revocable token per machine. | Same tools for every host. "If it speaks MCP, it can ask." |
| **Card store** | Every card, its status, its answer, forever. | SQLite (D1 on Cloudflare). Voice files in object storage. |
| **Rules** | Budgets, "you said no before", defaults and expiry, merging near-duplicates. | Plain code, no ML in v0. |
| **Digest & push** | 2 digests a day; an interrupt only for blocking cards in "interrupt me" projects. | Web Push. |
| **Voice → text** | Transcribes voice notes so agents get text. | Whisper. Audio kept 30 days (my call, see ASSUMPTIONS.md). |
| **Push adapters** (optional) | Shortcut for getting an answer to a live agent. First one: post into the waiting T3 thread. | Added only where pickup is slow. |
| **Phone app** | Mood doors, one card at a time, tap / type / hold to talk. | PWA on the Home Screen. See the [mockup](diagrams/phone.svg). |

## The main flow

![Sequence](diagrams/sequence.svg)

1. An agent reaches a decision it shouldn't make alone. It calls `ask` with a card.
2. Norte stores it and replies with the card ID and a reminder: **carry on, your default applies if nobody answers**. The agent writes the card ID into its plan or notes and keeps working on something else, or ends.
3. At digest time Norte pushes one calm summary.
4. Miguel opens a door, sees one card, taps or talks. A voice note is transcribed.
5. Later, an agent working on that project (same session or a new one, any machine) calls `check`, usually through the start hook.
6. It gets the answer **plus the whole card** (ask, why, reply-to, links), so it doesn't need the original session's memory.
7. It acts, then calls `ack` with one line on what it did. The card shows "picked up ✓". No ping.

## MCP tools (conceptual)

| Tool | In | Out |
|---|---|---|
| `ask` | The 7-field card (see below) | Card ID, or "you already decided this: …" (from the no-list), or "over budget: use your default" |
| `offer` | Same card, as "I could do X" | Card ID |
| `check` | Project (and optionally branch/thread) | Answered cards not yet picked up, with full context |
| `ack` | Card ID + what I did | OK |
| `withdraw` | Card ID + why ("decided myself", "no longer needed") | OK |

Every reply from every tool carries a footer: **answers waiting for this project: N**. That's the "piggyback" from [OPTIONS §2](OPTIONS.md#2-how-answers-reach-the-agent).

Where a host supports MCP Tasks (Claude Code CLI, beta), `ask` can *also* return a task handle, so a live agent can choose to wait. Never required.

## The card

Required (7): **ask**, **why**, **project**, **choices + agent's pick**, **if no answer** (default + date), **reply-to**, **links**.
Optional, set by the agent: **kind** (architecture · design & UI · ideas · code · practical), **effort** (tap · a minute · real thinking), **blocking**.
Set by Norte: who asked (host, machine), created, status, answer, `person`.

### Card life

| Status | Means | Next |
|---|---|---|
| **waiting** | Asked, not answered. | answered · declined · deferred · defaulted · withdrawn |
| **answered** | Miguel answered. Waiting for an agent to pick it up. | picked up |
| **picked up** | An agent acted and said what it did. | (done) |
| **declined** | Miguel said no, maybe with a reason. Goes on the project's no-list. Agents are told on `check`. | (done) |
| **deferred** | "Not now." Hidden until a date or until he opens that project. | waiting |
| **defaulted** | Expired; the agent's default applies. Agents are told on `check`. Miguel can still answer, which reopens it. | answered |
| **withdrawn** | The agent no longer needs it. | (done) |

Nothing is deleted. "I can come back to anything" (VISION.md) means every card is reachable in history and can be reopened.

## Getting answers back: four layers

| Layer | Works when | Reliability |
|---|---|---|
| 1. Piggyback on any Norte tool reply | The agent uses Norte at all | High |
| 2. Start hook runs `check` | Host has hooks (Claude Code yes; others to check) | High |
| 3. Skill: check at coordination points | Model follows the instruction | **Unknown: the riskiest assumption** |
| 4. Push adapter (T3 thread, PR comment, MCP Task) | A live listener exists | High, but only where built |

## Hosting, privacy, auth

*Assumes Decision 3 = Cloudflare. With a VPS the boxes are the same; only the runtime changes.*

- **Always on:** Cloudflare Workers + D1 + R2. Nothing to patch.
- **Phone login:** Cloudflare Access (passkey or email code). One person.
- **Agent tokens:** one per machine, scoped to the five tools, revocable from the phone.
- **What's stored:** summaries, choices, links and answers. Not code. Agents are told in the skill: never put secrets or code in a card.
- **Leaves the store:** voice audio, to the transcription model. Nothing else goes to a third party.
- **More people later:** a `person` field on every record from day one.

## Failure modes

| What breaks | What happens | Why it's acceptable |
|---|---|---|
| Laptop asleep when answered | Answer waits; picked up on next `check`. | That's the design. |
| Nobody ever returns to the project | Card stays "answered". It shows in history as "not picked up". | Nothing was really waiting. Possible later: a T3 adapter wakes the thread. |
| Agent forgets to check | Hook and piggyback catch most cases. | Measured in the probe (PLAN.md). |
| Norte is down | `ask` fails; the skill says "use your default and note it". | Agents must never block on Norte. |
| Too many cards | Budgets push decisions back to agents; expiry clears the pile. | The pile can't grow without limit. |
| Wrong answer picked up by the wrong agent | Reply-to includes branch/thread; `ack` records who acted. Visible in the card. | Rare, and traceable. |

## Deliberately not here

No agent runner. No chat threads. No board. No counts or streaks. No AI theming in v0. See [OPTIONS §8](OPTIONS.md#8-what-v0-is-and-what-it-deliberately-isnt).
