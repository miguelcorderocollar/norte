# The shaping decisions

Each section: the decision, the real options, trade-offs, and **my recommendation**.
The short version, with what I need from Miguel, is in [DECISIONS.md](DECISIONS.md). Evidence is in [RESEARCH.md](RESEARCH.md).

Where I think VISION.md is wrong or can't be done as written, I say so in a box marked **⚠ Vision check**.

---

## 1. How a question waits safely when the asker is gone

The agent that asked may be dead by the time Miguel answers: session closed, laptop asleep, context compacted.

| | Option | Good | Bad |
|---|---|---|---|
| A | **Live session.** The question lives in the running agent (Happy, Remote Control, Codex mobile). | Instant. Nothing to build. | Dies with the process. Exactly the problem. |
| B | **Mailbox addressed to the work.** The card is stored on an always-on server. It is addressed to a *place* (project, plus branch or thread), not a process. Whoever works there next picks up the answer. | Survives anything. Works with every MCP host. Answers are never lost. | If nobody ever touches that work again, the answer just sits. |
| C | **Norte restarts the work.** When an answer arrives and nobody picks it up, Norte launches an agent with the card's instructions. | Truly closes the loop. | Norte becomes an agent runner, which VISION.md says it isn't. Credentials and sandboxes per machine. |
| D | **Store it in GitHub.** Card = an issue or PR comment. | Durable, linkable, free. | Becomes a backlog. Only for repo work. Answering is a form. |

**Recommendation: B.** Plus two card fields that make waiting *safe*, not just durable:

- **Reply-to:** where the answer should land (project + branch/T3 thread + a one-line "what I'll do with it").
- **If no answer:** what the agent will do by itself, and when ("I'll use Postgres if I hear nothing by Friday"). The agent never blocks on Miguel. Ignoring a card is always allowed.

**What this means for "the answer gets back":** the answer goes back *to the work*, not to the process. It reaches the next agent that touches that work. If one is still alive and listening, it arrives sooner (see §2).

> **⚠ Vision check.** VISION.md says "close the loop by itself, so the agent carries on". With B, if no agent ever returns to that project, nothing carries on. I think that's acceptable: if nothing comes back to the work, nothing was really waiting. Making it fully automatic needs option C, which conflicts with "not something that runs agents". A middle path is in §2: Norte doesn't run agents, but it can *poke* a host that does (e.g. post the answer into the T3 thread, which wakes T3's agent).

---

## 2. How answers reach the agent

Laptops sleep. Servers don't. Sessions end.

| | Option | Good | Bad |
|---|---|---|---|
| A | **Pull only.** Agents call `check` at coordination points, as a skill tells them to. | Simple. Works on a sleeping laptop: it checks when it wakes. | Relies on the model remembering. Models skip instructions, especially late in long sessions. |
| B | **Push only.** Norte calls the agent (webhook, wake). | Fast. | Most agents have no address. A sleeping laptop can't be called. |
| C | **Pull is the guarantee, push is the shortcut.** | Reliable *and* fast where possible. | More moving parts (but each one is optional). |

**Recommendation: C.** In order of reliability:

1. **Piggyback.** Every Norte tool response includes "answers waiting for this project: N". Agents that use Norte at all see answers without remembering to check.
2. **Host hooks** where the host has them. A Claude Code `SessionStart` hook (and similar in other hosts) runs `norte check` and puts answers into context. This turns the habit into a mechanism.
3. **The skill** (as VISION.md says): check before planning the next chunk, before spawning agents, and every so often.
4. **Push adapters**, optional, per host: post the answer into the waiting T3 thread; reply on a GitHub PR; MCP Tasks for hosts that support them (Claude Code CLI beta).

> **⚠ Vision check.** VISION.md: "Discipline on their side is what makes this reliable." I think discipline alone **won't** be reliable enough. It's the riskiest assumption in the whole project (see [PLAN.md](PLAN.md)). The skill should be the third line of defence, not the only one.

---

## 3. What a card is

A card is one thing waiting on Miguel: a **question** ("which DB?"), an **offer** ("I could refactor X, want it?"), or an **approval** ("ready to merge, OK?").

| | Option | Good | Bad |
|---|---|---|---|
| A | **Free text.** A message, like chat. | Zero friction for agents. | Can't be answered in seconds. Can't be sorted by mood. Turns into chat. |
| B | **Seven required fields, the rest optional.** | Fast to answer, sortable, still easy to write. | Agents must fill them (the skill + tool schema handles it). |
| C | **Rich form schema** (like MCP elicitation's JSON schemas). | Precise answers. | "Never a form" (VISION.md). |

**Recommendation: B. The smallest useful card:**

| # | Field | Why it can't be dropped |
|---|---|---|
| 1 | **Ask**: one sentence | It's the card. |
| 2 | **Why it matters**: ≤ 2 lines | Without it, Miguel opens links to rebuild context. |
| 3 | **Project** | Grouping, mood, routing the answer back. |
| 4 | **Choices + the agent's pick**: 0–4 options, one marked "I'd do this" | Turns most answers into one tap ("go with yours"). |
| 5 | **If no answer**: default action + date | Makes ignoring safe. Stops the pile growing. |
| 6 | **Reply-to**: branch / thread / session, plus "what I'll do with the answer" | So any later agent can act on it. |
| 7 | **Links**: repo, PR, issue, T3 thread | "Never hunting for context again." |

Filled in by the agent, used for sorting, never required from Miguel: **kind** (architecture · design & UI · ideas · code · practical), **effort** (tap · a minute · real thinking), **blocking?** (is work stopped until answered).

Set by Norte: who asked (host, machine, agent), when, status, the answer (text, voice + transcript, or chosen option).

---

## 4. "Meet me in my mood" without a taxonomy nobody maintains

| | Option | Good | Bad |
|---|---|---|---|
| A | **Miguel tags things.** Folders, labels. | Exactly his categories. | He maintains it. Dead in a month. |
| B | **Agents pick from a tiny fixed list.** Project (automatic from repo), kind (5 values), effort (3 values). The app offers "doors" built from these. | Zero upkeep for Miguel. Predictable. | Agents will sometimes mislabel. Five kinds may feel coarse. |
| C | **AI themes.** An LLM groups open cards into tonight's themes ("3 small UI things in Norte"). | Feels magical, adapts. | Unpredictable, harder to trust, needs a model call per open. |
| D | **No mood. Sort by urgency.** | Simplest. | The thing VISION.md says will make him avoid it. |

**Recommendation: B now, C later as an extra layer.**

How it looks: the app opens on "What do you feel like?" with 3–5 doors: **Something quick** · **a project he's been active in** · **a kind with cards waiting** · **Surprise me**. No totals. A wrong label is fixed with one tap, and that correction tells the agents. See the [phone mockup](diagrams/phone.svg).

---

## 5. Staying pleasant under volume

The question isn't *whether* to protect Miguel's attention but *how hard*.

| | Option | Good | Bad |
|---|---|---|---|
| A | **Ping on every card** (Happy-style). | Nothing waits. | At 20 agents, 20 pings. Research: volume tracks stress. |
| B | **Quiet by default.** 1–3 digests a day. Interrupts only for blocking cards in projects he marked "interrupt me". No unread counts. | Matches the batching research. Calm. | A blocking question may wait hours. |
| C | **Never push.** He opens it when he wants. | Calmest. | Research: no notifications raised anxiety. And things he'd want to know about wait days. |

**Recommendation: B.** The specific things that stop it becoming a chore:

1. **No unread count, no badge.** Ever. A number going up is the chore.
2. **Every card has a default and an expiry.** (Changed in #264: opt-in per project, off by default.) Unanswered cards resolve themselves to the agent's default. The pile can't grow forever. They stay in history, so nothing is lost.
3. **"Go with yours"** answers any card in one tap. Plus "go with yours on all quick ones" in one tap.
4. **Budgets.** Each project gets a soft limit on open cards (start at 5). Past it, Norte tells the agent "decide yourself, using your default" instead of creating a card.
5. **"You said no before."** Declines are remembered per project. A matching ask gets the earlier answer back instead of a new card.
6. **Merging.** Near-duplicate asks from parallel agents become one card.
7. **One card per screen, finishable in 40 seconds.** Leave any time; nothing tracks streaks or progress.
8. **Digest, not list.** The push says "3 quick ones and an architecture question", not 4 notifications.

---

## 6. Hosting, privacy and auth

It must be always on (the phone and the laptop are both often asleep), private (cards contain code context), and one person now.

| | Option | Good | Bad | Money |
|---|---|---|---|---|
| A | **On the laptop.** | Private, free. | The laptop sleeps. Fails the core use case. | 0 |
| B | **Small VPS or home server**, SQLite, behind Tailscale or HTTPS. | Full control, boring tech, easy to debug. | Patching, backups, TLS are Miguel's job. Tailscale must be on the phone. | ~€5/month |
| C | **Cloudflare**: Workers + D1 (SQLite) + R2 (voice files) + Access (login). | Always on, nothing to patch. Remote MCP servers on Workers are a documented pattern. Whisper transcription available on Workers AI. Login and per-agent tokens built in. | Locked to the Workers runtime. Harder to debug locally. | Likely free tier; low single-digit €/month at most |
| D | **Firebase / Supabase.** | Auth + push included. | Another vendor model, more lock-in, less natural for MCP. | Free tier |

**Recommendation: C, Cloudflare.** Always-on with no machine to look after is what this needs. Data is SQLite either way, so leaving later is an export.

Auth shape (my call, easy to change):
- **Phone app:** behind Cloudflare Access (passkey or email code). One user.
- **Agents:** one revocable token per machine, scoped to ask/check/ack. Never the same token as the phone.
- **More people later:** every row carries a `person` from day one. Adding a second person is new tokens and a filter, not a migration.

Privacy: cards hold summaries and links, not code. Voice goes to the transcription model (see §7).

---

## 7. The phone side, and voice

### 7a. Client

| | Option | Good | Bad |
|---|---|---|---|
| A | **PWA** (web app on the Home Screen). | One codebase, ships in days, push works on Android and on iOS once installed. | iOS needs "Add to Home Screen". Possible EU push issue on iPhone (unverified). |
| B | **Native app** (Expo/React Native). | Best push, best mic, widgets. | App store accounts, builds, weeks. |
| C | **Telegram or WhatsApp bot.** | Voice notes and push for free, today. | It's a chat. No mood doors, no cards, messages scroll away. VISION.md: "not a chat app". |

**Recommendation: A.** Move to B only if iOS push turns out unreliable in practice.

### 7b. Voice

| | Option | Good | Bad |
|---|---|---|---|
| A | **Phone keyboard dictation** into a text box. | Free, on-device, private, works today. | Not "hold and talk" like WhatsApp. No audio to replay. |
| B | **Voice note** (hold to record) → server transcription → agent gets text; audio kept. | The WhatsApp feel VISION.md asks for. Agents get text. Miguel can replay. | Audio leaves the phone to a transcription model. A few cents a month. |
| C | **Live voice conversation** (like Happy's voice agent). | Can talk through a hard question. | Expensive, complex, and a conversation is not a 40-second answer. |

**Recommendation: B, with A always there** (the text box accepts keyboard dictation anyway). Transcribe with Whisper on Workers AI to keep audio in the same place as the rest of the data.

---

## 8. What v0 is, and what it deliberately isn't

**v0 is:** one person; MCP tools `ask`, `offer`, `check`, `ack`, `withdraw`; the 7-field card; an always-on store; the skill for Claude Code, Codex and T3 (plus a Claude Code `SessionStart` hook); a PWA with mood doors, one-card-at-a-time, tap / text / voice, decline with an optional reason; defaults and expiry; two daily digests; links out.

**Not v0, on purpose:**

| Left out | Why |
|---|---|
| AI themes for mood (§4 C) | Learn what the fixed doors miss first. |
| Push adapters beyond T3 (GitHub, MCP Tasks) | Prove pull works first. Add where pickup is slow. |
| Smart duplicate detection | Exact project + similar-title matching first. |
| Conversations on a card | One answer, plus at most one follow-up. Otherwise it becomes chat. |
| Native app, widgets, watch | PWA first. |
| Multiple people | `person` column only. |
| Running or restarting agents | VISION.md: not an agent runner. |
| Stats, streaks, "inbox zero" | These are what make it a chore. |

---

## 9. Why this isn't just "Slack plus a bot"

- **Slack holds messages; Norte holds open questions.** A Slack message has no state. Norte knows each card is waiting, answered, picked up, defaulted or declined.
- **The answer reaches a dead agent.** A Slack reply goes to whoever is listening *now*. Norte's answer waits for whoever works there *next*.
- **Mood, not channels.** Slack sorts by who and when. Norte sorts by what Miguel feels like doing.
- **Calm by design.** Slack's model is unread counts and pings: exactly the chore.
- **Slack feels like work.** VISION.md wants something opened on a Sunday.
- **The evidence:** AskOnSlackMCP's 60-second timeout is the Slack approach in miniature. The agent waits a minute, then gives up.

## 10. Why this isn't just "GitHub Issues with a nicer skin"

- **A backlog is what Miguel intends to do. Norte is what waits on him** (VISION.md). Issues are already one of the scattered places.
- **Answering an issue is a form.** Title, markdown, labels. Norte: one tap or one voice note.
- **Issues are per repo.** Norte cuts across every repo, thread and tool.
- **No defaults or expiry.** Issues pile up. Cards resolve themselves.
- **GitHub is a link target, not the home.** Cards link to issues and PRs, and a future adapter can post answers there.
