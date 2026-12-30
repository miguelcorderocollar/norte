# Architecture

Updated 2026-12-13 to match v0 as built (in `app/`). How to run it: [RUNNING.md](RUNNING.md).

## Stack (v0)

| Layer | Choice |
|---|---|
| Runtime | One Cloudflare Worker serves the app, the API and MCP. Configured in `app/cloudflare.config.ts` (the new `cf` CLI). |
| Data | D1 (SQLite). Migrations are bundled and applied on first request. Times in epoch ms; a `person` column on every row. |
| API | Hono. `/api/*` for the app, `/mcp` for agents. |
| MCP | Official TypeScript SDK, stateless Streamable HTTP (JSON responses). 18 tools. |
| App | React 19 + Vite, React Router, TanStack Query, Tailwind 4, shadcn/ui on Base UI, Hugeicons. Installable PWA. |
| Push | Web Push with VAPID, signed with WebCrypto. Pushes carry no payload; the service worker asks the API what to show. |
| Voice | Browser records; the Worker sends the audio to OpenRouter (`openai/whisper-large-v3-turbo` by default) and returns text. Audio is never stored. |
| Auth | App: Better Auth in the Worker. You sign in with GitHub (allow-listed login) or a magic link (allow-listed email, sent with Resend). Sessions are stored in D1 and last 90 days. Open in local dev. Agents: one bearer token per machine, stored hashed, revocable in Settings. |
| Search | One SQLite FTS5 table (`search_index`, migration 0006) over projects, cards (ask, why, details, choices, answer, follow-ups) and feedback (threads, items, comments). Triggers keep it current on every insert and edit. `GET /api/search?q=` and the MCP `search` tool read it: porter stemming, last word as a prefix, bm25 with the title weighted 6x, snippets around the match. |
| Scheduler | Cron every 15 minutes: apply expired defaults (only in projects that turned them on), then send a digest if one is due. |
| Event log | One append-only `events` table (migration 0026, #153): id (the cursor), person, project, kind (`card.answered`, `note.added`, ...), subject id, actor, time. Every card and note change writes one row in the same `DB.batch` as the change, so they can't drift. `GET /api/changes?after=<id>&limit=&project=&kind=` and MCP `check since` read it with one indexed query. The scheduler prunes rows older than 30 days in its defaults batch. `card_events` stays as each card's history. |

## One sentence

Agents put **cards** into an always-on **store** over MCP. Miguel answers them on his **phone**. The answer waits on the card until **whoever works there next** picks it up.

## Components

![Components](diagrams/components.svg)

| Part | What it does | Notes |
|---|---|---|
| **Norte skill + hook** (on each agent host) | Teaches the habit: when to ask, how to write a card, when to check. A `SessionStart`-style hook runs `check` automatically where the host supports hooks. | v0: the skill (`skills/norte`) plus the 📬 piggyback. The start hook isn't built yet. |
| **MCP endpoint** | The only way in. Remote MCP over HTTPS, one revocable token per machine. | Same tools for every host. "If it speaks MCP, it can ask." |
| **Card store** | Every card, its status, its answer, forever. | SQLite (D1 on Cloudflare). No files: audio isn't kept. |
| **Rules** | Budgets, "you said no before", defaults and expiry, merging near-duplicates. | Plain code, no ML in v0. |
| **Digest & push** | Configurable: digests at set times (default 09:00 and 19:00), hourly, every card, or off; free windows and quiet hours. Interrupts only for blocking cards in "interrupt me" projects. | Web Push. |
| **Voice → text** | Transcribes voice notes so agents get text. You see the text before it's sent. | OpenRouter, cheap Whisper model. Audio not kept. |
| **Feedback threads** | Long-running notes from Miguel. Agents mark items seen, reply, and set statuses (seen, in progress, addressed, won't do). | New in round 1. |
| **Push adapters** (optional) | Shortcut for getting an answer to a live agent. First one: post into the waiting T3 thread. | Added only where pickup is slow. |
| **Phone app** | Mood doors, one card at a time, tap / type / hold to talk. | PWA on the Home Screen. See the [mockup](diagrams/phone.svg). |

## The main flow

![Sequence](diagrams/sequence.svg)

1. An agent reaches a decision it shouldn't make alone. It calls `ask` with a card.
2. Norte stores it and replies with the card ID and a reminder: **carry on with other work, and leave this undone until it's answered**. Where the project lets agents go ahead without an answer, the reply gives the date and the default instead. The agent writes the card ID into its plan or notes and keeps working on something else, or ends.
3. At digest time Norte pushes one calm summary.
4. Miguel opens a door, sees one card, taps or talks. A voice note is transcribed.
5. Later, an agent working on that project (same session or a new one, any machine) calls `check`, usually through the start hook.
6. It gets the answer **plus the whole card** (ask, why, reply-to, links), so it doesn't need the original session's memory.
7. It acts, then calls `ack` with one line on what it did. The card shows "picked up ✓". No ping.

## MCP tools (as built)

| Tool | What it does |
|---|---|
| `ask` | Put a card in front of Miguel: question, offer, approval or task. Refuses near-duplicates and things he declined. No card limit. |
| `check` | Answers to act on, declined/defaulted outcomes, cards where Miguel wants more context, new feedback. Ends with an event cursor; `since: <cursor>` adds what changed after it. |
| `ack` | "I acted on this answer", with one line on what was done. |
| `add_context` | Answer Miguel's "Ask for more" on a card. Can also replace `details`, `recommended` (the agent's pick) and `choices`; a changed pick is noted in the card's history. The card goes back to him. |
| `get_card`, `list_cards` | Read one card with its history; list cards by project, status or text. |
| `search` | Full-text search over cards, feedback (threads, items, comments) and projects, with filters for type, project, status, tag, priority, card kind, created date (`after`/`before`) and shared-link `url`. With no `query` it lists cards and notes by filter, newest first, across threads and projects. One query on `search_meta` (scoped by person). Notes shared into Norte keep `source_url` and `source_title` (migration 0028); `feedback_read` shows them. |
| `decisions` | What Miguel already answered or declined in a project. Read before asking. |
| `update_card` | Add context, links, details or a note; change the agent's plan (`default_action`); snooze a waiting card (`snooze_until`). |
| `reopen` | Put an answered, declined, defaulted or picked-up card back to waiting, with a reason; his answer stays in history. For a different question use `ask` with `follows`. |
| `link` | Attach one issue, PR or page link to a card or feedback item, in any status. Same URL updates state. |
| `upload_link` | One-time links to upload images from a shell, without a key. The ids then go in `attachment_ids`. |
| `withdraw` | Take back a card that's no longer needed. |
| `projects`, `set_project` | List projects; create one or set its name, description and repo. Projects are also created by `ask`. `set_project` also takes stage and guidelines until Miguel saves them in the app (`settings_owner_at`); the "agents may" toggles are app-only. |
| `feedback_threads`, `feedback_read` | List threads; read one. New items are marked, and reading marks them seen. |
| `feedback_update` | Retag a note or move it to another thread or project (batch up to 15). Never edits his text. |
| `feedback_reply`, `feedback_status` | Comment on an item or set its status. Agents don't add items or threads: threads are Miguel's space (he adds items in the app); agents use `ask`. |

Every reply ends with a 📬 line when something is waiting for agents in that project. That's the "piggyback" from [OPTIONS §2](OPTIONS.md#2-how-answers-reach-the-agent).

## The card

Main fields: **ask**, **why**, **project**, **choices + agent's pick**, **reply-to**, **links**. **If no answer** (default + date) is required only in projects that go ahead without an answer.

**No answer (#264).** A card waits until it's answered, declined or withdrawn. The owner can turn on "Go ahead if I don't answer" per project, only in the app (`projects.defaults_on_at`, the moment it was turned on). The date a default applies is worked out when it's read (`APPLIES_AT` in `worker/cards.ts`): the card's own date, or the moment the setting was turned on plus the card's wait, whichever is later. So no card is rewritten when the setting changes, and nothing fires at once. A card without a plan never defaults. Triggers in migration `0034` drop a default where the setting is off, so an older Worker (during a deploy, or after a rollback) can't apply one.
Set by the agent: **kind** (direction · architecture · design & UI · review · ideas · only you), **effort** (tap · a minute · real thinking), **blocking**, **type** (question · offer · approval · task).

**Two levels of context.** `why` is the first level: two lines, always shown. `details` is the second: as long as needed, behind a "More context" button. Agents write both when they ask, because it's cheap then.

**Asking for more.** If that's still not enough, Miguel taps "Ask for more" and types or says what he needs. The card becomes **needs more context**, its default (if the project has them on) stops counting down, and `check` shows his question to agents on the project. One answers with `add_context`. The card goes back to waiting, with at least a day before any default, and appears in the next digest. Questions and answers stay on the card as follow-ups.

**Later: a follow-up agent.** When no project agent answers quickly, Norte could start a short-lived cloud agent with read-only GitHub access to answer from the repo, PRs and the card's history. It would only explain, never act. It's a card in round 2.
Set by Norte: who asked (host, machine), created, status, answer, `person`.

### Card life

| Status | Means | Next |
|---|---|---|
| **waiting** | Asked, not answered. | answered · declined · deferred · needs more context · withdrawn · defaulted (only if the project goes ahead without an answer) |
| **needs more context** | Miguel asked a follow-up. Waiting on an agent's `add_context`. A default is paused. | waiting · answered |
| **answered** | Miguel answered. Waiting for an agent to pick it up. | picked up |
| **picked up** | An agent acted and said what it did. | (done) |
| **declined** | Miguel said no, maybe with a reason. Goes on the project's no-list. Agents are told on `check`. | (done) |
| **deferred** | "Not now." Hidden until a date or until he opens that project. | waiting |
| **defaulted** | No answer by the date, in a project that goes ahead without one: the agent's default applies. Agents are told on `check`. Miguel can still answer, which reopens it. | answered |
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

*Decision 4 = Cloudflare, free tier.*

- **Always on:** Cloudflare Workers + D1. Nothing to patch. Local first; deployment steps in [RUNNING.md](RUNNING.md).
- **Phone login:** Better Auth: GitHub or a magic link, allow-listed. One person for now; passkeys can come later. (Cloudflare Access was the plan, but its free plan needs a card on file.)
- **Agent tokens:** one per machine, for `/mcp` only, revocable in Settings.
- **What's stored:** summaries, choices, links and answers. Not code. Agents are told in the skill: never put secrets or code in a card.
- **Leaves the store:** voice audio, to the transcription model. Nothing else goes to a third party.
- **More people later:** a `person` field on every record from day one.

## Failure modes

| What breaks | What happens | Why it's acceptable |
|---|---|---|
| Laptop asleep when answered | Answer waits; picked up on next `check`. | That's the design. |
| Nobody ever returns to the project | Card stays "answered". It shows in history as "not picked up". | Nothing was really waiting. Possible later: a T3 adapter wakes the thread. |
| Agent forgets to check | Piggyback catches most cases; a start hook would catch more. | Watched during local use; the hook comes if pickup is slow. |
| Norte is down | `ask` fails; the skill says to leave that undone, note it and carry on with other work. | Agents must never block on Norte. |
| Too many cards | Budgets push decisions back to agents; expiry clears the pile. | The pile can't grow without limit. |
| Wrong answer picked up by the wrong agent | Reply-to includes branch/thread; `ack` records who acted. Visible in the card. | Rare, and traceable. |

## Deliberately not here

No agent runner. No chat threads. No board. No counts or streaks. No AI theming in v0. See [OPTIONS §8](OPTIONS.md#8-what-v0-is-and-what-it-deliberately-isnt).

## Links to issues and PRs

A card or feedback item has `links: Link[]`. `Link = { provider: "github" | "linear" | "url", kind: "issue" | "pr" | "commit" | "other", url, key?, title?, state? }` (`app/shared/links.ts`). One small parser per provider turns a URL into a Link; unknown URLs become `provider: "url"`. Adding Linear-style providers later means one parser and one icon. State (open, merged, closed) is whatever the agent sends; Norte doesn't look it up yet (no GitHub token in the Worker). Old cards stored `{ label, url }`; they are upgraded when read.
