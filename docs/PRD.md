# Norte — PRD v0

| | |
|---|---|
| **Status** | Draft v0 — for review |
| **Date** | 2026-12-12 |
| **Owner** | Miguel |
| **Name** | Norte (*north*; *perder el norte* = to lose one's bearings) |
| **One-liner** | A durable decision queue where agents stop, ask, and wait — and where you answer from anywhere, in seconds, by voice or by text. |

---

## 1. The need, in Miguel's words

> "I have many threads, many projects. Many of them depend on me. In the issues there are
> projects where I have a board on GitHub where I can see the tasks that are waiting for
> me. … The idea is that agents need stuff from me, and we are managing a lot of topics in
> parallel. Sometimes it's not clear. There should be a way for the agents to call to my
> attention, and a place where I can always review — async. Many times I'm not on my
> computer. … Then I can be like, okay, let me answer some things, and the agents will be
> able to access all of this via MCP."

### 1.1 Decomposed

| # | Need | Today |
|---|---|---|
| N1 | An agent has a question and no one to ask | It writes prose into a chat thread and hopes |
| N2 | The question must reach Miguel, wherever he is | He has to go looking. Nothing calls him |
| N3 | The question must survive him not answering for hours or days | The session is killed, the question is lost |
| N4 | Answering must be faster than ignoring | He has to switch machine, find the thread, read context, type |
| N5 | Answers must be findable across ~dozens of projects | Scattered across GitHub boards, chat threads, terminals |
| N6 | He needs to batch: "I have 10 minutes" vs "I have an hour" | No notion of how much effort a decision costs |
| N7 | Every harness must be able to participate | Each has its own surface; nothing is shared |

### 1.2 The real job to be done

> When one of my agents is blocked on a decision only I can make, put it in front of me at
> the right moment, in the shape that is fastest for me to answer, and give the answer back
> to the agent so the work continues without me having to remember anything.

The unit of value is **one unblocked agent**. Everything else is packaging.

---

## 2. Why the current tools don't solve it

Three existing camps, each solving a neighbouring problem. Researched 2026-12-12.

| Camp | Examples | What they get right | The gap |
|---|---|---|---|
| **HITL infrastructure** | HumanLayer (YC F24), agent-inbox (LangChain, MIT), LangGraph `interrupt()` | The pause primitive, typed requests, resume-with-feedback, audit trail | Built for *an application's* approvals. No personal inbox, no cross-project model, no MCP, no voice. Miguel is "a channel", not "a person" |
| **Session mirrors** | Happy (24k★, MIT), Conductor, Vibe Kanban (sunsetting) | Phone + push + "answer its questions" + "start a task by voice" — very close | They mirror a **live session**. Agent dies → question dies. Bound to specific harnesses. No decision model, no effort triage, no cross-project queue |
| **Vertical AI + approval** | Visto | "AI works, human approves" | Single vertical, not a general bus |

### 2.1 The wedge

> Every tool above ties a question to a **live process**: a mirrored session, a webhook into a
> running server, a checkpoint in one app's database.

Norte makes the **question itself the durable object**. It carries enough state — who asked,
in which project, on which branch, with what context and what attempt already failed — to be
answered three days later, on a phone, by voice, and resumed by a *different process*, in a
*different harness*, on a *different machine*.

That property is not a feature. It is the product. It is also the hardest part, and the
reason this can't just be a Slack bot.

### 2.2 Non-competitors (deliberately)

- **GitHub Issues / Linear / Jira** — a backlog is a list of *intended work*. Norte is a list
  of *blocked work*. Different object, different urgency, different UI.
- **Slack / WhatsApp** — a message is not a question with a typed answer and a resume path.
- **T3 Code / Conductor** — those run agents. Norte is the switchboard the agents call.

Long term Norte should *integrate* with all of them rather than replace any.

---

## 3. Core concept

```
Workspace ─┬─ Project (repo / area)  ─┬─ Conversation ─┬─ Request ─┬─ Answer
           │                          │                │           └─ Resolution
           │                          │                └─ (round 1..n, each with context)
           │                          └─ AskBudget
           └─ Person (Miguel)  ── Channel (push / email / digest)
```

### 3.1 Request — the central object

| Field | Type | Notes |
|---|---|---|
| `id` | stable id | Human-referenceable, e.g. `norte-7f3a` |
| `project_id` | ref | Which project this belongs to |
| `conversation_id` | ref | Groups rounds of the same topic |
| `question` | text | One sentence. Enforced. If it needs a paragraph, it is a `context` problem, not a question |
| `context` | markdown | The minimum a human needs to answer without opening anything else |
| `kind` | enum | `decision`, `approval`, `input`, `review`, `prioritise`, `unblock` |
| `options` | array | Optional. Each `{label, consequence, recommended}`. Enables one-tap answers |
| `answer_schema` | schema | What a valid answer looks like. Typed I/O, not a string |
| `effort` | enum | `instant` (< 10s), `quick` (< 2 min), `deep` (needs thinking) |
| `urgency` | enum | `blocking`, `today`, `whenever` |
| `state` | enum | `open`, `answered`, `expired`, `withdrawn`, `assumed` |
| `resume_hint` | text | What the agent will do with the answer — so Miguel can judge consequences |
| `asker` | object | Harness, agent name, model, session/thread id, machine |
| `links` | array | PR, issue, file path, commit, T3 thread URL |
| `state_blob` | opaque | Whatever the agent needs to resume. Opaque to Norte |
| `waiters` | array | Live long-poll subscriptions |
| `deadline` | datetime? | Optional. After this, the agent must proceed or fail loudly |

### 3.2 Answer

Voice or text, plus the derived structure. A voice note is transcribed, then a structured
answer is extracted against `answer_schema`, and **both** are stored — the raw audio and the
text, because the transcript will sometimes be wrong.

### 3.3 Resolution

After an answer, the request is not "done" until the agent confirms it resumed. Three
terminal states:

- **resumed** — the agent picked the work back up (the happy path, and the one to measure)
- **assumed** — Miguel said "you decide"; the agent records the assumption and proceeds
- **abandoned** — the agent died and never came back; surfaces as decay, not silence

---

## 4. Core loops

### L1 — Ask

Tool call from any harness → Norte validates the request (is it one sentence? does it have
context? is there a valid `answer_schema`?) → persists → notifies.

Rejections are the design: an agent that can't state its question in one sentence has not
done the thinking, and Norte should say so.

### L2 — Wait

The agent blocks (or checkpoints) on `wait_for_answer`. Two transports:

1. **Long-poll over MCP** (default). Holds for up to ~10 min, returns the instant an answer
   exists. Works in *every* harness with no inbound network.
2. **Checkpoint + webhook** (opt-in). Agent persists state, exits, and Norte POSTs to a
   callback URL when answered. For always-on orchestrators that can be woken.

Long-poll first, webhook second. A webhook-only design works in two of Miguel's five
environments; a long-poll design works in all of them.

### L3 — Answer

One card, one screen, thumb-reachable. Four ways out:

| Mode | Use |
|---|---|
| **Tap an option** | When `options` exist. Two seconds |
| **Voice note** | Default for anything with reasoning. Speak for 20s, get a structured answer |
| **Text** | Laptop, or when precision matters |
| **"You decide"** | Unblocks the agent immediately, records the assumption, reports back in the digest |

### L4 — Resume

Answer lands → all waiters on that request return with the typed answer → agent continues.
Idempotent: replaying an answer never re-runs a side effect twice.

### L5 — Batch (the daily ritual)

The home screen is not a list. It is **two buckets**:

- **Quick** — `instant` + `quick` effort. Target: clear in under five minutes, anywhere
- **Deep** — needs real attention. Grouped by project, opened when he has the hour

Rationale: he answers when he has the *shape* of time, not when he thinks of a specific
project. Sorting by project first forces him to context-switch, which is what he's trying to
avoid.

### L6 — Direction (why the name)

A single screen that answers *"where am I, across everything?"* — open requests, blocked
agents, projects that have gone quiet, decisions assumed on his behalf, SLA breaches. Not a
dashboard of metrics; a compass. This is the `perder el norte` fix.

---

## 5. MCP surface

Namespaced `norte`. Every tool returns typed JSON, never prose.

| Tool | Purpose |
|---|---|
| `norte.ask` | Create a request. Returns `id` + validation errors. |
| `norte.wait` | Long-poll for an answer. `timeout_s`, optional `until_state`. |
| `norte.answer_state` | Non-blocking check. For agents that can't block. |
| `norte.reply` | Add a round to an existing conversation (follow-up question). |
| `norte.withdraw` | Agent resolved it itself. Cleanly closes, so no zombie requests. |
| `norte.resolve` | Agent confirms it resumed, with the outcome. Closes the loop for metrics. |
| `norte.assume` | Record "I proceeded without an answer, here's what I assumed." |
| `norte.list` | "What else is open on my project?" — lets an agent avoid duplicate asks. |
| `norte.budget` | How many asks do I have left? Forces merge-and-decide behaviour. |

Plus a **REST mirror** and **webhooks** (`request.answered`, `request.expired`) for
non-MCP integrations: GitHub, Rockbot, T3, email.

### 5.1 Ask budget

Each project gets a budget (default 3 open requests). Creating a fourth fails with a
message naming the oldest open request. Consequences:

- agents merge duplicates instead of asking three times
- agents answer their own easy questions instead of escalating
- a blocked agent can't silently flood the queue

Budget is visible via `norte.budget` so a well-behaved agent can plan.

---

## 6. Triage model

Four independent axes, because they answer different questions.

| Axis | Values | Question it answers |
|---|---|---|
| **Project** | repo / area | *What is this about?* |
| **Kind** | decision, approval, input, review, prioritise, unblock | *What am I being asked to do?* |
| **Effort** | instant, quick, deep | *Do I have the energy right now?* |
| **Urgency** | blocking, today, whenever | *Does it have to be now?* |

Deliberately **not** a taxonomy Miguel assigns. The agent proposes `kind`/`effort`/`urgency`;
Norte learns from how long he actually takes and re-infers. Mis-tagged requests get fixed by
behaviour, not by a settings screen.

Urgency is separate from effort on purpose: a one-word answer can still be critical.

---

## 7. Access model

| Concern | v0 decision |
|---|---|
| Client | **PWA**, not native. Installable, one codebase, works on Linux/Android/iOS |
| Notifications | Web Push (VAPID) + email fallback + optional Telegram/Signal bridge |
| Voice | MediaRecorder in the browser → upload → transcribe → structure. Never blocking |
| Offline | Queue answers locally, flush on reconnect. Recording works with no signal |
| Auth | Single-user, passkey or magic link, long-lived session. Not multi-tenant |
| Privacy | Self-hosted. State blobs and audio stay on Miguel's machine |

Single-user is a v0 simplification that can be a permanent design choice — multi-tenant
turns a personal instrument into a SaaS and kills the latency budget.

---

## 8. Anti-death mechanics

The failure mode of every inbox is that it becomes a second job. Designed against, up front:

| Risk | Mechanic |
|---|---|
| Queue explodes | Ask budget per project; `norte.budget` is visible |
| Duplicate asks | `norte.list` + conversation grouping; near-duplicate detection at ask time |
| Stale requests rot silently | Age shown on every card; `blocking` + old = escalate to the top, expire loudly |
| Miguel becomes the bottleneck he feared | "You decide" answer mode + a digest of assumed decisions |
| Answers arrive but nothing resumes | `resolve` is mandatory; unresolved-after-answer is a first-class alert |
| Checking the app is the only way to know | Push on `blocking`; a single morning digest for everything else. Batch by default, interrupt by exception |

---

## 9. v0 scope

**In:**

1. `norte.ask` / `wait` / `answer_state` / `resolve` / `assume` over MCP (stdio + HTTP)
2. Web app: one-screen quick bucket, request card, text answer, voice answer + transcription
3. Projects + kinds + effort + urgency, agent-proposed
4. Durable persistence (SQLite first — resumable, inspectable, backupable)
5. Web Push for `blocking` and the daily digest
6. A single Claude Code + Codex adapter to prove two harnesses

**Out (explicitly):**

- Multi-user, teams, sharing, permissions
- GitHub issue sync (import later; don't start by mirroring the workaround)
- Native apps, offline-first sync engines
- Any autonomous agent execution — Norte never runs an agent
- Dashboards, charts, metrics UI beyond the compass screen

**Success signal for v0:** a real request is created by an agent on one machine, answered by
voice on a phone on another, and the agent resumes — with zero human memory involved.

---

## 10. Risks and open questions

| Risk | Note |
|---|---|
| **Long-poll vs agent timeouts** | Harnesses cap tool-call duration. May need `checkpoint + poll` as the primary path rather than true long-poll. **Must be tested in each harness first.** |
| **Transcription quality on technical vocabulary** | Branch names, file paths and API names will transcribe badly. Mitigation: pass the request context to the recognizer as a prompt; always keep the raw audio |
| **The queue becomes the bottleneck** | The honest risk. Budget + "you decide" are the answers, but this is a product-behaviour bet, not a technical one |
| **Cold start** | Requires agents to adopt it. The MCP tool must be one line to add and valuable on the first ask |
| **Why not just Slack?** | Needs an answer that survives contact with reality: typed answers, resume path, effort batching, durable state. If Slack + a bot can do 80%, the product should be a bot |
| Open | Is `kind` useful or noise? Test with 20 real requests before building a taxonomy |
| Open | Does voice actually beat typing for decisions, or only for reasoning-heavy ones? |

---

## 11. Naming

Chosen 2026-12-12 after screening ~25 candidates (`Visto`, `Turno`, `Batuta`, `Silbo`,
`Chasqui`, `Antesala`, `Tanda`, `Pulso`, `Voz y Voto`, …). Every common Spanish noun is
already someone's product; the survivors were judged on meaning, namespace readability, and
pronounceability rather than domain purity.

**Norte** wins because it names the actual pain — *perder el norte* — rather than the
mechanism. It is five letters, has no accent, works as `norte.ask()`, and reads as
"direction" to a Spanish speaker and as a proper noun to everyone else. The compass screen
(L6) is the name made literal, which is the cheapest possible brand consistency.

Known cost: "Norte" is a common brand word and a weak search term. Acceptable for a private
instrument; would need a qualifier if this ever ships publicly.
