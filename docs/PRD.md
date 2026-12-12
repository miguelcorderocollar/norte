# Norte — PRD v1.1

| | |
|---|---|
| **Status** | Draft v1.1 — adds the feel requirement and mood lanes |
| **Date** | 2026-12-12 |
| **Owner** | Miguel |
| **Name** | Norte (*north*; *perder el norte* = to lose one's bearings) |
| **One-liner** | A deck of everything that needs you — agent questions and offered work — that you clear in minutes from a phone, and that agents read back over MCP at their next checkpoint. |

---

## 0. What changed from v0

v0 assumed Norte's job was to **interrupt** agents and to be a queue of questions. Two
corrections from review:

1. **The UI is the product.** Not the MCP server. The MCP server is plumbing that returns
   data to an agent. The thing that has to be *good* is the surface Miguel opens when he is
   tired and has ten minutes. v0 buried this; v1 leads with it.
2. **The queue is not one kind of thing.** Some cards are blocking questions. Some are
   invitations to work ("this is waiting for you, want it?"). v0 only modelled the first,
   which is why it drifted toward being an issue tracker. v1 models both as one object with
   two natures.

3. **Feel is a requirement, not polish.** The Tinder reference was never about swiping a
   queue. It was about something casual you open because you want to, where the interaction
   is frictionless and does not feel like a chore. And it has to meet him in whatever mood he
   is in: some days he feels like UI, some days architecture, some days one specific project
   he is motivated about. v1's deck was still a queue with modes; v1.1 makes it a set of
   **lanes** you choose by mood.

Also settled: **no webhooks in v0.** Agents are told — via a skill and `AGENTS.md` — to check
Norte at natural coordination boundaries. That converts the hard "wake a dead process"
problem into the much easier "make checking cheap and habitual" problem.

---

## 1. The need

> "Agents need stuff from me, and we are managing a lot of topics in parallel. Sometimes it's
> not clear. There should be a way for the agents to call to my attention, and a place where I
> can always review — async. Many times I'm not on my computer. … I want it to feel
> frictionless and to feel like something. It doesn't feel like a chore. And maybe sometimes I
> feel like pictures and UI, sometimes I feel like architecture, sometimes I feel like a
> specific project that I'm motivated about."

### 1.1 Three jobs, one surface

| Job | Trigger | Shape |
|---|---|---|
| **Unblock** an agent | Agent cannot proceed | A question with a typed answer |
| **Choose** what to engage with | Work is waiting, nothing is blocked | An offer you accept, defer or dismiss |
| **Remember** what happened | Later, when context is gone | A conversation you can reopen |

All three are the same interaction: *a card arrives; you do one of four things; the world
updates.* That is why one deck beats three screens.

But they are not the same *reason to open the app*. That is the fourth thing, and it is the
one v1 missed:

| Reason to open | State of mind | What the app should do |
|---|---|---|
| **Obligation** | "something is blocked, let me clear it" | Put the blocking cards in front, count them honestly |
| **Motivation** | "I feel like working on X" | Give me that project's cards and nothing else |
| **Mood / craft** | "I feel like UI today", "I feel like architecture" | Give me cards of that flavour, across projects |
| **Idle** | "I'm on the bus, entertain me for 40 seconds" | Give me three easy ones, or nothing |

The entry screen is therefore not a queue. It is a **question about how you feel**, and the
deck is the answer to it. Designing for "obligation" alone produces a to-do list that gets
avoided — which is exactly the failure mode Norte exists to prevent.

### 1.2 Decomposed needs

| # | Need | Today |
|---|---|---|
| N1 | An agent has a question and no one to ask | Writes prose into a chat thread and hopes |
| N2 | The question must reach Miguel wherever he is | He has to go looking; nothing calls him |
| N3 | It must survive him not answering for days | The session dies, the question dies |
| N4 | Answering must be faster than ignoring | Switch machine → find thread → read → type |
| N5 | Answers must be findable across dozens of projects | Scattered across GitHub boards, chats, terminals |
| N6 | He needs to batch by *available energy*, not by project | No notion of what a decision costs |
| N7 | Every harness must participate | Each has its own surface; nothing shared |
| N8 | He must be able to say "not this, not now" without guilt | Nothing supports declining work cheaply |

N8 is new and load-bearing. The deck is only usable if dismissing is a **first-class, costless,
remembered** action — not a silent ignore.

---

## 2. Why existing tools don't solve it

| Camp | Examples | Gets right | Gap |
|---|---|---|---|
| **HITL infrastructure** | HumanLayer (YC F24), agent-inbox (LangChain), LangGraph `interrupt()` | Pause primitive, typed requests, resume-with-feedback, audit trail | Built for *an application's* approvals. No personal inbox, no cross-project model, no MCP, no voice. Miguel is "a channel", not "a person" |
| **Session mirrors** | Happy (24k★), Conductor, Vibe Kanban (sunsetting) | Phone + push + "answer its questions" + "start a task by voice" — closest thing that exists | Mirror a **live session**. Agent dies → question dies. Bound to specific harnesses. No deck, no offers, no effort triage |
| **Vertical AI + approval** | Visto | "AI works, human approves" | One vertical, not a bus |
| **Boards** | GitHub Issues, Linear | A list of intended work, shared with others | A backlog is not a decision. No answers, no resume, no urgency model, no "decline" |

### 2.1 The wedge

> Every tool above ties a question to a **live process**, or reduces it to a **ticket**.

Norte makes the **card itself the durable object**. It carries enough to be answered three
days later, on a phone, by voice, and acted on by a process that did not exist when the
question was asked.

Two consequences that fall out of this and are worth stating plainly:

- **A card can be answered by an agent that is dead.** That is the whole point.
- **A card can be declined.** Nothing in the space treats "no, not this" as a valid, recorded,
  useful outcome. GitHub closes issues; it does not tell you *why* you didn't want them.

### 2.2 Non-competitors, deliberately

- **GitHub Issues / Linear** — a backlog is *intended work*. Norte is *decisions and
  invitations awaiting one specific person*. Do not sync bidirectionally in v0; that is how
  you rebuild Issues with worse UI.
- **Slack / WhatsApp** — a message is not a typed answer with a resume path.
- **T3 Code / Conductor** — those run agents. Norte is the switchboard the agents and Miguel
  both read from.

---

## 3. Object model

```
Workspace ─┬─ Project ─┬─ Conversation ─┬─ Card ─┬─ Answer
           │           │                │        └─ Outcome
           │           │                └─ Round 1..n (messages, voice, links)
           │           └─ Budget
           └─ Person (Miguel) ── Channel (push / digest / email)
```

### 3.1 Card — the central object

One object, two natures, distinguished by `nature`:

| `nature` | Meaning | Blocking? | On accept |
|---|---|---|---|
| `ask` | The agent needs an answer to continue | Usually | The answer is delivered, agent resumes |
| `offer` | Work or a topic is available; nobody is stuck | Never | Opens the conversation; Miguel engages when he wants |

`offer` is the GitHub-board-tasks case. `ask` is the agent-question case. Both appear in the
same deck, because to Miguel they are the same question: *does this need me now?*

| Field | Type | Notes |
|---|---|---|
| `id` | stable id | Human-referenceable: `norte-7f3a` |
| `nature` | `ask` \| `offer` | Determines the action set |
| `project_id` | ref | Repo or area |
| `conversation_id` | ref | Groups rounds of the same topic |
| `title` | string | The one line that fits on a card |
| `ask` | string | For `ask`: the actual question, one sentence. Enforced |
| `context` | markdown | Minimum needed to decide *without opening anything else* |
| `flavor` | enum | What kind of thinking this is: `design`, `architecture`, `product`, `code`, `ops`, `writing`, `research`, `other`. The lane filter — see §8 |
| `options` | array | `{label, consequence, recommended}` — enables one-tap answers |
| `answer_schema` | schema | What a valid answer looks like. Typed I/O, not a string |
| `effort` | `instant` \| `quick` \| `deep` | What it costs Miguel |
| `urgency` | `blocking` \| `today` \| `whenever` | Whether it has to be now |
| `state` | see §3.4 | |
| `links` | array | PR, issue, file, commit, thread URL |
| `asker` | object | Harness, agent, model, machine, `session_ref` |
| `resume_hint` | string | How to get back into this. Agent-supplied, e.g. `` `claude --resume abc123` `` |
| `state_blob` | opaque | Whatever the agent needs. Opaque to Norte |
| `waiters` | array | Live poll subscriptions |
| `decline` | object? | `{reason, at}` when dismissed. Kept, never deleted |
| `deadline` | datetime? | After this the agent must proceed or fail loudly |

### 3.2 Why `resume_hint` matters

Norte does not need to know how Claude Code, Codex, T3 or OpenCode resume. **The agent tells
it.** One string, stored and shown on the card, so from a phone Miguel can see the exact
command or link that puts him back in the right place. It generalises to harnesses that don't
exist yet, and it costs one field.

### 3.3 Conversation

A card belongs to a conversation, which is the GitHub-issue shape: multiple rounds, multiple
questions, one topic. This is what makes the "I can chat" part work — a card is not a
one-shot form, it is a thread you can open.

### 3.4 Card lifecycle

```
            ┌────────── defer ──────────┐
            ▼                           │
  open ──▶ answered ──▶ resumed         │
   │  │        └──────▶ assumed         │
   │  └──▶ declined (kept, with reason) │
   ├──▶ expired (deadline passed)        │
   └──▶ withdrawn (agent resolved it)    │
```

`declined` is terminal and **visible to the agent**. An agent that reads "declined, reason:
not the priority this week" learns. An agent that reads silence learns nothing.

---

## 4. Core loops

### L1 — Ask / offer

Tool call from any harness. Norte validates hard:

- One sentence. If it needs a paragraph, that is a `context` problem, not a question.
- Context present. A card with no context is unanswerable and will be dismissed in reflex.
- `answer_schema` valid.
- Budget available (§5.2).

Rejections are the design: an agent that cannot state its question in one sentence has not
finished thinking, and Norte should say so rather than accept a vague card.

### L2 — Pull (how agents actually find out)

No webhooks in v0. Agents are instructed, at coordination boundaries, to check Norte.

Three ways, in order of robustness:

| Mode | When | Mechanism |
|---|---|---|
| **Checkpoint poll** | Default | `norte.pending(project?)` returns answered/declined cards. Agent acts, then `norte.ack`. Cheap, instant, works on a sleeping laptop |
| **Blocking wait** | Agent is genuinely stuck mid-task | `norte.wait(id, timeout_s)` long-polls; returns the moment an answer exists |
| **Webhook** | Later, for always-on orchestrators | Out of scope in v0 |

The important reframe: **Norte does not need to wake agents.** It needs to be so cheap to
check that checking becomes reflex. A sleeping laptop cannot be woken; an agent that checks
every 20 minutes of work does not need to be.

### L3 — Answer

One card, one screen, thumb-reachable. Action set is small on purpose:

| Action | Meaning | Cost |
|---|---|---|
| **Answer** | Tap an option, speak, or type | 2–40s |
| **Accept** | `offer`: yes, I'll take this | 2s |
| **Defer** | Not now. Choose 3h / tonight / this week | 2s |
| **Decline** | No. Reason optional but prompted | 3s |
| **You decide** | `ask`: unblock the agent, record the assumption | 2s |

Voice is the default for anything with reasoning. Speak for 20 seconds, get a structured
answer, keep the raw audio because the transcript will sometimes be wrong on branch names and
API vocabulary.

### L4 — Resume

Answer lands → waiters return with a typed answer → agent continues. Or the agent finds it at
its next checkpoint poll and calls `norte.ack`.

Idempotent: replaying an answer never re-runs a side effect twice. Delivery is at-least-once
with an `ack`; Norte never assumes delivery happened.

### L5 — The deck (the main event)

The home screen is a question, then a stack of cards.

**The question is a lane.** He picks by *mood*, not by obligation:

| Lane | Contents | When it is picked |
|---|---|---|
| **Needs you** | `blocking` only | "what's stuck?" |
| **Flavor** | design · architecture · product · code · ops · writing | "I feel like UI today" |
| **Project** | one project, everything in it | "I'm in the mood for omatinta" |
| **Quick** | `effort: instant` + `quick`, all flavours | on the bus, 40 seconds |

Flavour lanes are the important ones, and the ones v1 lacked. He does not want to be told his
priority; he wants to be given the thing he currently has an appetite for. That is the
difference between a product he opens and a product he avoids.

**Per card:** swipe or buttons. Left = defer/decline. Right = accept/answer. Tap = open.
Hold = voice.

**After a card:** it leaves with a small motion and the next one slides in. The *feel* matters
more than the feature list — this is the screen that decides whether the product gets used.

**Hard guardrail:** `effort: deep` cards are **not swipeable**. They must be opened and read
before any action is enabled. A swipe deck trains reflex, and approving architecture by reflex
is worse than not answering at all.

### L6 — Compass

One screen answering *"where am I, across everything?"* — open cards, blocked agents, projects
that have gone quiet, decisions assumed on his behalf, cards ageing. Not metrics. A compass.
This is `perder el norte` made literal, and the name's payoff.

---

## 5. MCP surface

Namespaced `norte`. Typed JSON, never prose.

| Tool | Purpose |
|---|---|
| `norte.ask` | Create an `ask` card. Returns `id` + validation errors |
| `norte.offer` | Create an `offer` card. Returns `id` |
| `norte.pending` | **The checkpoint tool.** Cards answered/declined since `since`, or all open in a project |
| `norte.ack` | Confirm the agent acted on an answer. Closes the loop for metrics |
| `norte.wait` | Long-poll one card. `timeout_s`, optional `until_state` |
| `norte.state` | Non-blocking status of one card |
| `norte.reply` | Add a round to the conversation (follow-up) |
| `norte.withdraw` | Agent resolved it itself. No zombie cards |
| `norte.resolve` | Agent confirms resume + outcome |
| `norte.assume` | "I proceeded; here is what I assumed" |
| `norte.budget` | How many asks remain. Enables merge-and-decide behaviour |
| `norte.decline_reason` | Read why a card was declined, so the agent can adapt |

Plus a REST mirror for non-MCP integrations.

### 5.1 Transports

- **stdio** — Claude Code, Codex, OpenCode. Zero config.
- **HTTP/SSE** — anything remote, plus a thin CLI (`norte pending`) for harnesses that only
  run shell commands.
- **Skill + `AGENTS.md`** — see §6. This is the real integration, and it works even where
  there is no MCP.

### 5.2 Budget

Default 3 open `ask` cards per project. A fourth fails and names the oldest. Consequences:

- agents merge duplicates instead of asking three times
- agents answer their own easy questions instead of escalating
- a blocked agent cannot silently flood the deck

Budget protects **the deck**, not the agents. Its real purpose is to keep the deck small
enough that Miguel still swipes through it on a bad day. `offer` cards are budget-exempt but
rate-limited by project, because offers are cheap to decline and cheap to ignore.

### 5.3 Notification policy

| Event | Push? |
|---|---|
| `blocking` card created | Yes, always |
| `blocking` card ageing past 4h | Yes, once |
| Anything else | No. Batched into one morning digest |
| Answer delivered / agent resumed | No |

Default to batch, interrupt only by exception. If Norte pushes everything it becomes a
notification stream and gets muted, and then it is dead.

---

## 6. The skill: how agents get disciplined

This is the piece that replaces webhooks, and it is cheap.

Ship a skill (`norte`) plus an `AGENTS.md` stanza that agents load. It says, in effect:

> **You are coordinating.** Before planning the next unit of work, before spawning subagents,
> before writing a long plan, and at least every N minutes of work: run `norte.pending` for
> this project. If anything is answered, apply the answer before doing anything else. If an
> offer was accepted, work on it first. If a card was declined, do not re-ask it.
>
> If you are blocked on a decision only the human can make: `norte.ask` once, with one
> sentence, context, and options. Then either `norte.wait` (if you can block) or `norte.assume`
> with your best guess and keep going. Never ask twice. Never ask what you could decide.

Three properties that matter:

- It works **without** MCP, via a `norte pending` CLI call.
- It is **checkable**: agents already have `AGENTS.md`, skills, and coordination habits.
- It scales to harnesses Norte has never heard of.

The skill is a deliverable, not documentation. It is the difference between a database of
questions and a system agents actually consult.

---

## 7. The UI

The actual requirement is **feel**: something casual you open because you want to, that meets
you in the mood you are already in, and that never feels like a chore. Four screens. The first
one asks how you are, not what is due.

### Screen 1 — Entry ("what do you feel like?")

Not a feed. Not a badge count.

```
┌──────────────────────────────┐
│                              │
│  ┌────────────────────────┐  │
│  │  2 things are stuck    │  │   ← only when > 0
│  └────────────────────────┘  │
│                              │
│  In the mood for             │
│  ( design )  architecture    │
│  product     code            │
│  ops         writing         │
│                              │
│  Projects                    │
│  norte        · a few        │
│  omatinta     · something    │
│                              │
└──────────────────────────────┘
```

- **Needs you** — rendered only when non-zero, and only for `blocking`. When zero, it is absent,
  not a cheerful "0".
- **In the mood for** — the `flavor` lanes. Each carries a soft quantity ("a few", "some"),
  never a number.
- **Projects** — the two or three with something waiting, ordered by *his* recent engagement,
  not by count. The one he is motivated about floats up by itself.
- **It remembers.** If he always opens Design at 23:00, Design leads at 23:00. Not a
  recommendation engine — a shortcut that stops asking the same question twice.
- One tap in, one tap out. No streaks, no "cleared 0 today", no guilt copy anywhere.

### Screen 2 — Deck

- Cards in the chosen lane, one at a time, phone-width.
- Swipe is an accelerator; buttons are the honest interface. Never swipe-only.
- `effort: deep` cards are **not swipeable** — open and read before any action enables.
- Card shows: project, flavour, effort dot, urgency edge, title, 2–4 lines of context, asker
  line (`Claude Code · feat/auth · 2h`).
- Answering: the card leaves in the direction thrown, the next slides in. No toast, no
  confirmation, no "saved".
- Fewer than three cards in a lane: show them all, say so plainly — "that's all of Design" —
  and offer another lane. Never invent content to fill the screen.
- The deck never displays a total like "14 pending". It shows what is in front of you.

### Screen 3 — Card

- Full context, links, `resume_hint` (the "get back to this" line).
- Options as large tap targets, consequences spelled out.
- Voice: hold to talk, waveform, transcript live, edit before sending.
- Text, "You decide", Defer, Decline.

### Screen 4 — Chat

- The conversation as rounds, WhatsApp-shaped.
- Voice notes as bubbles with transcript underneath.
- Header: project · thread link · open in T3.
- Reachable from a card, and from the project lane. This is where "call back later" lives.

### Feel rules

Concrete, because "frictionless" is otherwise unfalsifiable:

| Rule | Why |
|---|---|
| No red. Urgency is a border weight and a dot | Alarm colours turn a pleasant thing into a chore |
| Counts are words: *nothing, a few, some* | Numbers of unread things are guilt with a font |
| Every screen is one tap from the deck | No nesting, no back-stack archaeology |
| Nothing to configure before first use | Config is a chore wearing a settings icon |
| First card in under 400 ms from cold | The whole interaction budget is ~40 seconds |
| No dialogs, ever. Destructive = undoable | Dialogs are interruptions; undo is freedom |
| Card motion 180–220 ms, no bounce | Fast enough to feel effortless, slow enough to read as intent |
| Empty is a win, phrased as one | "Nothing needs you." Full stop |

### The anti-chore test

Every design review answers three questions:

1. Would he open this on a Sunday, with nothing pressing?
2. Does opening it *answer* work, or merely *reveal* work?
3. Can he get in and out in 40 seconds without feeling behind?

If any answer is no, the screen is wrong, regardless of what it displays.

---

## 8. Triage

| Axis | Values | Question it answers | Changes what? |
|---|---|---|---|
| **Project** | repo / area | *What is this about?* | Which lane he might pick |
| **Flavor** | design, architecture, product, code, ops, writing, research | *What kind of thinking is this?* | **Whether he opens the deck at all** |
| **Effort** | instant / quick / deep | *Do I have the energy?* | Which deck, and whether swipe is allowed |
| **Urgency** | blocking, today, whenever | *Does it have to be now?* | Whether it interrupts |
| **Nature** | ask, offer | *Is someone stuck?* | The action set on the card |

**The test for any axis: does it change an action?** v0 had `kind` (decision / approval /
review / …). It fails that test — it never changed what Miguel did, only how a card was
labelled. Dropped.

`flavor` passes the test in the strongest way: it is the entry filter, so it decides whether
the app gets opened. That is worth a field on every card.

### 8.1 Flavor is inferred, not declared

Asking agents to tag accurately will produce noise. So:

- The agent may propose `flavor`.
- Norte re-infers it from the evidence it already has: project, files touched, diff, links,
  and the words in the title.
- His behaviour overrides everything: which lane he opens, which cards he answers, which he
  defers. A card repeatedly deferred in Code and answered in Architecture is mis-flavoured.

Mis-tags get fixed by behaviour, not by a settings screen. Same pattern as effort and urgency.

---

## 9. Thread linking (the "call back later" feature)

Answered by design rather than by integration:

- `asker.session_ref` stores the opaque handle (Claude session id, T3 thread id, Codex id).
- `resume_hint` stores the human-readable way back: `` `claude --resume abc123` `` or a T3
  thread link.
- `links` stores the PR / issue / file.

From the card, "call back" means: open the conversation, or copy the resume hint.

**What this is not (yet):** Norte restarting agents. Two reasons to defer:

1. Threads are not processes. There is nothing to restart — a T3 thread is a conversation
   history, not a running worker. "Resume in T3" realistically means **launching a new thread
   with the decision as its first message**, not resurrecting the old one.
2. That is an agent-side action. An agent can call T3's own MCP to open a follow-up thread
   carrying `{decision, context, links}`. Norte just has to hand it over, which it already
   does via `norte.pending`.

Research question for later: *does resuming as a fresh thread with a decision preamble produce
better work than continuing the old session?* Probably sometimes yes — the old context is
often contaminated by the wrong path. Worth measuring before building.

---

## 10. Access, auth, privacy

| Concern | v0 |
|---|---|
| Client | **PWA**, not native. One codebase, installable, works on his Linux/Android/iOS |
| Notifications | Web Push (VAPID); digest by email. Optional, per class of card |
| Voice | MediaRecorder → upload → transcribe → structure. Never blocking |
| Offline | Queue answers locally, flush on reconnect. Recording works with no signal |
| Auth | Single-user: passkey or magic link, long-lived session. Per-agent tokens, revocable |
| Exposure | Self-hosted, behind a tunnel. Card endpoints require an agent token; the UI requires the human session |
| Privacy | Audio and `state_blob` stay on his machine. No third-party inference beyond transcription |

### 10.1 Private → public seams

Private first, public only once it is good. Keep these three seams clean so shipping later is
not a rewrite:

1. **Auth abstraction** — one `Principal`, not "Miguel's session" wired through handlers.
2. **Per-user data shape** — `workspace_id` on every row from day one, defaulted.
3. **No personal assumptions in the schema** — no hardcoded kind lists, no Miguel-specific
   project names in code.

Everything else (single process, SQLite, local audio) can stay personal and be replaced later.

---

## 11. Anti-death mechanics

| Risk | Mechanic |
|---|---|
| Deck explodes | Per-project ask budget; deck size is a product metric, not an accident |
| Duplicate cards | `norte.pending` + conversation grouping + near-duplicate detection at ask time |
| Stale cards rot silently | Age on every card; old `blocking` escalates to the top of the deck |
| Miguel becomes the bottleneck he feared | "You decide" + digest of assumed decisions |
| Answers arrive, nothing resumes | `ack` is mandatory; answered-but-not-acked is a first-class alert |
| Checking is the only way to know | Push for `blocking` only; one morning digest for everything else |
| Reflex approvals | `deep` cards are not swipeable |
| Guilt | Decline is one gesture, reason optional, never nagged |
| **Feels like a chore** | No red, no hard counts, no streaks, no dialogs, one tap in and out (§7 feel rules). Measured by *voluntary* opens, not by cards cleared |

---

## 12. v0 scope

**In:**

1. MCP server (stdio + HTTP): `ask`, `offer`, `pending`, `ack`, `wait`, `state`, `reply`,
   `withdraw`, `resolve`, `assume`, `budget`
2. PWA: entry (lanes), deck, card, chat, voice + transcription, push for `blocking`
3. Projects, flavor, effort, urgency, nature. No kind taxonomy
4. SQLite — resumable, inspectable, backupable
5. **The `norte` skill + `AGENTS.md` stanza** — treated as a product deliverable
6. Proven on Claude Code + Codex + OpenCode + T3 threads

**Out:**

- Webhooks, schedulers, autonomous agent execution
- GitHub issue sync (import later, never bidirectional)
- Multi-user, teams, sharing
- Native apps
- Restarting agents (see §9)
- Any metrics UI beyond the compass strip

**Success signal:** a real card created by an agent on one machine, answered by voice on a
phone on another, and acted on by that agent at its next checkpoint — with no human memory
involved.

**The harder signal, and the one that actually matters:** he opens Norte on a Sunday with
nothing pressing, because he felt like UI work, and clears four cards in five minutes without
opening a single link. If that never happens, nothing else counts.

---

## 13. Risks

| Risk | Note |
|---|---|
| **The deck becomes the bottleneck** | The honest risk. Budget, "you decide", and cheap decline are the answers. This is a behaviour bet, not a technical one |
| **Push fatigue** | Default to batch. One noisy week and the feature is permanently muted |
| **Transcription on technical vocabulary** | Branch names and API names transcribe badly. Pass card context as a recognition prompt; always keep raw audio |
| **Checkpoint discipline decays** | Agents drift from the skill as sessions get long. Mitigation: the skill is short, and `norte.pending` is one call. Measure: cards answered vs acted on |
| **Swipe decks encourage shallow calls** | Real. Mitigated by unswipeable `deep` cards, but this needs testing, not asserting |
| **Wrong flavour lanes** | An agent-tagged `flavor` will sometimes be wrong, and a wrong lane means the card is never seen. Mitigation: infer from evidence, allow a one-tap "not this flavour" that corrects it permanently. If flavour proves unreliable, fall back to project lanes only |
| **Lanes fragment the deck** | Six lanes × a handful of cards each can mean every lane looks empty and he bounces. Mitigation: the entry screen shows *total availability* first, and a lane is never shown empty without an alternative |
| **Pleasantness mistaken for success** | A frictionless app that nobody uses is still a failure. The voluntary-open signal matters more than any interaction metric |
| **Cold start** | One line to install, and valuable on the first ask |
| **Why not a Slack bot?** | Must be answerable: typed answers, resume path, effort batching, durable state, deck feel. If a bot gets 80%, be a bot instead |
| Open | Does voice beat typing for decisions, or only for reasoning-heavy ones? |
| Open | Do `offer` cards help him choose, or become a second guilt backlog? |

---

## 14. Name

Chosen 2026-12-12 after screening ~25 candidates (`Visto`, `Turno`, `Batuta`, `Silbo`,
`Chasqui`, `Antesala`, `Tanda`, `Pulso`, `Voz y Voto`, …). Every common Spanish noun is
already somebody's product; survivors were judged on meaning, namespace readability and
pronounceability rather than domain purity.

**Norte** names the pain — *perder el norte* — rather than the mechanism. Five letters, no
accent, `norte.ask()` reads cleanly, and the compass screen is the name made literal.

Known cost: common brand word, weak search term. Fine for a private instrument; needs a
qualifier if it ships.
