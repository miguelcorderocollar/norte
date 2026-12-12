# Research: what already exists

Researched 2026-12-12. Each entry says what is **verified** (read on the source page or in official docs) and what is **inferred** (my reading, or only seen in secondary sources).

## Bottom line

**The wedge holds, but it needs one correction.**

- **Confirmed.** Nothing found is *the one place where everything waiting on one person lands, across all their agents, built to be answered from a sofa*. Every product ties the question to one runtime: a mirrored session (Happy, Remote Control, Codex mobile), a workflow engine (LangGraph, Cloudflare, DBOS), or one app's ticket model (Linear, GitHub).
- **Correction.** "Nothing treats the question as a durable object" is **no longer true at the plumbing level**. The MCP Tasks extension has an `input_required` state and task IDs that survive disconnects. Cloudflare Workflows can wait up to 365 days for an event. Linear Agent Sessions keep an `elicitation` open until you reply. Durability exists, but each kind lives inside one runtime and needs that runtime (or a webhook server) to stay alive.
- **So the real gap is:** durable *and* cross-tool *and* addressed to the person, not the process, *and* pleasant. Norte should use the durable primitives where they exist, not compete with them.

Two more findings change the design:

1. **MCP elicitation is the wrong direction for Norte.** In Claude Code it is served only in an interactive terminal session; a non-interactive session cancels a task that asks for input. It asks *the person at the keyboard, now*. Norte is for the person who isn't there.
2. **Attention research argues for batching, not pinging.** Batched notifications (3 times a day) improved mood, attention and sense of control. Hourly batches did little. Turning notifications off entirely raised anxiety. That is close to a spec for "not a chore".

---

## 1. Human-approval APIs

### HumanLayer (YC F24)
- **What it does.** An SDK for agents to ask people for approval: a `require_approval()` decorator and a `human_as_tool()` call, routed to Slack, email or Discord. *Verified:* [PyPI](https://pypi.org/project/humanlayer/), [YC launch](https://www.ycombinator.com/launches/M8e-humanlayer-human-in-the-loop-for-ai-agents-and-beyond).
- **What changed.** The team pivoted to **CodeLayer**, an open-source desktop IDE for orchestrating Claude Code. The SDK is now documented as legacy in the repo. *Verified via repo descriptions in secondary listings:* [deepwiki](https://deepwiki.com/humanlayer/humanlayer), [jimmysong.io](https://jimmysong.io/ai/humanlayer). *Inferred:* the approval-API business alone was not enough.
- **Who uses it.** Teams building agents into their own backend.
- **Gets right.** "Human as a tool" is the right shape: asking a person is just another tool call. Multi-channel routing.
- **Misses vs Norte.** The agent must be code you wrote with their SDK. The answer goes back through a webhook or a live wait, so the process has to be alive. Slack and email are where answers get lost.
- **Lesson.** The founders of the closest API product moved to orchestration. Being "only the approval layer" may be a weak business. That doesn't matter for a personal tool, but it is a warning against becoming a generic HITL API.

### LangChain `agent-inbox` + LangGraph `interrupt()`
- **What it does.** `interrupt()` pauses a LangGraph graph at a checkpoint. Agent Inbox is a UI listing those interrupts with accept / edit / respond / ignore. *Verified:* [LangGraph HITL docs](https://docs.langchain.com/oss/python/langgraph/human-in-the-loop), [interrupt blog post](https://blog.langchain.com/making-it-easier-to-build-human-in-the-loop-agents-with-interrupt).
- **Status.** **The `agent-inbox` repo was archived on 2026-09-20** (read-only, 1.1k stars, MIT). *Verified on* [GitHub](https://github.com/langchain-ai/agent-inbox). The brief listed it as active: corrected.
- **Gets right.** The question is durable: the graph state is checkpointed, so the process can die and resume. A small, fixed set of response types (accept, edit, respond, ignore).
- **Misses.** Only LangGraph graphs. Not Claude Code, Codex or T3. A developer UI, not something you open on a Sunday.
- **Lesson.** A fixed response vocabulary works. An inbox UI as a side project of a framework gets abandoned.

### Smaller "ask a human" MCP servers
- [KOBA789/human-in-the-loop](https://mcpservers.org/servers/KOBA789/human-in-the-loop): an `ask_human` MCP tool that posts to a Discord thread and **blocks until reply**. [AskOnSlackMCP](https://mcpservers.org/servers/trtd56/AskOnSlackMCP): same over Slack, **60-second timeout**. *Verified from listings, not from repos.*
- **Lesson.** People already wire "ask me" into MCP. They all block the agent and die with the session. That is exactly the failure Norte is for.

### Omnara (YC S25)
- **What it does.** Mobile and web "command center" for Claude Code and Codex. Agents call an `ask_question`-style tool over MCP. You get push, email or SMS and reply from the phone. For local Claude Code it detects idle prompts in the terminal. *Verified from* [PyPI descriptions](https://pypi.org/project/omnara/) and [YC page](https://www.ycombinator.com/companies/omnara).
- **Status.** Active per YC. Headlines suggest a shift to open-source agent infrastructure. *Not verified.*
- **Gets right.** It is the closest existing product to Norte's agent side: MCP in, phone out.
- **Misses.** The question still belongs to a running session that Omnara wraps or launches. Organised by session, not by what you feel like doing.

## 2. Session mirrors on the phone

### Happy (`slopus/happy`, MIT)
- **What it does.** Mobile and web client that wraps Claude Code, Codex and Grok (Gemini via Antigravity; any ACP agent plugs in). Push via APNs/FCM, end-to-end encryption, real-time voice (ElevenLabs + LiveKit). *Verified:* [GitHub](https://github.com/slopus/happy) shows **25.1k stars**, MIT. Voice: [docs](https://happy.engineering/docs/features/voice-coding-with-claude-code).
- **Who uses it.** Individual developers who want their terminal session on their phone.
- **Gets right.** Push the moment an agent needs you. Voice. Encryption. Reuses your existing subscriptions.
- **Misses.** You run `happy` instead of `claude`. The question lives inside that session. When the laptop sleeps or the session ends, the question is gone. Organised by session; one ping per need, which at 20 parallel agents is 20 pings.

### Claude Code Remote Control and Dispatch (Anthropic)
- **Remote Control** connects the Claude app to a session running on your machine. **Dispatch** (research preview, March 2026) lets you message Claude from your phone and it works on your desktop. *Verified:* [Remote Control docs](https://code.claude.com/docs/en/remote-control), [Dispatch help](https://support.claude.com/en/articles/13947068-assign-tasks-to-claude-from-anywhere).
- **Key limit.** "Your computer needs to be awake and the Claude Desktop app open." Dispatch needs macOS or Windows.
- **Misses.** One vendor. Live session. No cross-agent view.

### Codex in the ChatGPT mobile app (OpenAI)
- Since 2026-05-14 (preview): work runs on your machine, a relay brings updates to the phone, and "if Codex needs clarification or permission to continue, you can answer or approve from your phone". *Verified:* [OpenAI post](https://openai.com/index/work-with-codex-from-anywhere/).
- **No push for approvals yet.** Users ask for it in the [community forum](https://community.openai.com/t/codex-approval-requests-should-trigger-mobile-push-notifications/1381134). *Verified that the request exists; not verified whether it has shipped since.*
- **Lesson.** The vendors are building the live-session phone case themselves. **Norte should not compete there.** Its job starts where the live session ends.

## 3. Parallel-agent workbenches

### Conductor (macOS)
- Runs many coding agents (Claude Code, Codex, Cursor, OpenCode) in parallel, each in its own copy of the repo. **Acquired by Meta, reported 2026-11-04**; the team joins Meta Superintelligence Labs. Conductor Cloud is winding down and the desktop app gets updates only until early 2027 (reports differ on exact dates). *Verified:* [TechCrunch](https://techcrunch.com/2026/11/04/meta-acquires-ai-coding-startup-conductor/), [The Register](https://theregister.com/ai-and-ml/2026/11/05/meta-brings-conductor-on-board-its-model-train/5307711), [InfoWorld](https://www.infoworld.com/article/4245065/meta-acquires-conductor-as-ai-coding-shifts-toward-multi-agent-development.html).
- **Misses.** A desk tool. Nothing for the phone or for waiting.

### Vibe Kanban (BloopAI, Apache-2.0)
- Kanban board that launches coding agents per card. **Bloop announced shutdown 2026-04-10**; the project continues as community-maintained open source. The hosted board was removed. *Verified:* [shutdown post](https://vibekanban.com/blog/shutdown), [GitHub releases](https://github.com/BloopAI/vibe-kanban/releases). Bloop's reason: most users were free and they found no business model.
- **Lesson.** Boards of agent work exist and are hard to sustain. A board shows *work*, not *what waits on you*.

## 4. Boards and trackers

### GitHub Issues
- **Gets right.** Durable, linkable, agents already use it, mobile app exists.
- **Misses.** It's a backlog: things you intend to do. Answering takes a form and markdown. No voice. Notifications are firehose-shaped. It is already one of the places where Miguel's questions get scattered (VISION.md). *Inferred.*

### Linear Agent Interaction (Developer Preview) — the closest thing to Norte
- Agents run "Agent Sessions" on issues. They emit an `elicitation` activity to ask for clarification. The session shows "waiting for input" until you reply, and your reply goes to the agent as a webhook. *Verified:* [Linear docs](https://linear.app/developers/agent-interaction). APIs are a developer preview and may change.
- **Gets right.** The question is durable and visible. It is answered where the work lives, and the phone app exists.
- **Misses.** The agent must be a Linear app with an **always-on server** receiving webhooks. Claude Code in your terminal can't take part directly. It is still a ticket in a project list, organised by team and cycle, not by mood.
- **Lesson.** This is the strongest evidence that the *object* model (a durable, linked, typed question) is right. Norte's difference is that it is for one person and every agent, not one team and Linear-native agents.

## 5. Vertical "AI does it, human approves" products

### Visto (getvisto.com)
- A GEO/SEO platform: "AI agents do the work. Humans approve it." Agents draft site changes, a review queue holds them, and approved changes go live through a CMS integration. *Verified:* [getvisto.com](https://www.getvisto.com/).
- **Gets right.** The review queue is the product. Each item shows exactly what will change before it touches anything.
- **Misses.** One domain. A work queue for a team, not a person.
- **Lesson.** Show the *diff of consequences* on the card ("if yes, I will…"). That's what makes approving fast.

## 6. Durable-wait plumbing (not products, but the building blocks)

| Primitive | What it does | Survives the asker dying? | Source |
|---|---|---|---|
| **MCP Tasks extension** | A tool call returns a task handle. States include `input_required`. "Task IDs survive disconnects"; the client re-polls with `tasks/get`. Host support varies. | Yes on the server side. The client must store the task ID durably. | [MCP docs](https://modelcontextprotocol.io/docs/extensions/tasks) (verified) |
| **MCP elicitation** | The server asks the user for structured input during a tool call. | **No.** Claude Code serves it only in interactive terminal sessions. GA in Claude Code 2026-11-24. | [Spec](https://modelcontextprotocol.io/specification/2025-11-25/client/elicitation), [Claude changelog](https://claude.com/changelog/mcp-elicitation) (verified); terminal-only limit from [secondary report](https://forkast.news/claude-ships-mcp-tasks-and-elicitations-in-claude-code-durable-agent-workflows-narrow-launch/) quoting the docs |
| **Claude Code MCP Tasks** | Public beta in the CLI (reported 2026-10-23). Main conversation only, not subagents. Not in VS Code or desktop. | Not stated. | Same secondary report. **Not verified in official docs.** |
| **Cloudflare Workflows `waitForEvent`** | A workflow pauses up to 365 days for an event, such as an approval. | Yes, inside a Cloudflare workflow. | [Cloudflare docs](https://developers.cloudflare.com/workflows/examples/wait-for-event/) (verified) |
| **LangGraph `interrupt()`** | Checkpointed pause. | Yes, inside LangGraph. | [docs](https://docs.langchain.com/oss/python/langgraph/human-in-the-loop) (verified) |
| **DBOS / n8n wait-for-approval** | Durable workflow waits for a human step. | Yes, inside that engine. | [DBOS agent inbox](https://docs.dbos.dev/python/examples/agent-inbox), [n8n](https://docs.n8n.io/build/integrate-ai/ai-examples/human-in-the-loop-for-tools) |

**What this means for Norte.** Durable waiting is solved *inside* each engine. Miguel's agents (Claude Code, Codex, T3, OpenCode) don't run inside any of these engines. Norte supplies the durable store *outside* the agents. Where a host supports MCP Tasks, Norte can expose `ask` as a task so a live agent can wait cheaply. It must never depend on that.

## 7. Research on attention, interruptions and approvals

| Finding | What it means for Norte | Source |
|---|---|---|
| Randomised field study, n=237. Notifications **batched 3 times a day** improved attention, productivity, mood and sense of control, and lowered stress. **Hourly** batching had few benefits. **No notifications** raised anxiety. | Default to 1–3 digests a day. Don't go fully silent. | Fitz et al. 2019, *Computers in Human Behavior*: [PDF](https://static1.squarespace.com/static/57a40c19414fb54f51f8095f/t/614a55faa7b89e25f4e48ad1/1632261627146/2019+Fitz+Batching.pdf), [Duke record](https://scholars.duke.edu/publication/1402953) (verified via abstract and coverage) |
| Higher notification volume correlates with stress (correlational only). | Volume is the enemy, not any single ping. | Pielot & Rello 2017: [arXiv](https://www.arxiv.org/pdf/1612.02314v1) (abstract only) |
| Interrupted people work faster to compensate, but report more stress, frustration and time pressure. Resuming interrupted work averages ~23 minutes (interview figure). | Never pull Miguel *out* of something for a non-blocking question. | Mark, Gudith & Klocke, CHI 2008 ([PDF](https://www.ics.uci.edu/~gmark/chi08-mark.pdf)); [Gallup interview](https://news.gallup.com/businessjournal/23146/too-many-interruptions-work.aspx). *The 23-minute figure is from the interview, not verified in the paper.* |
| "Approval fatigue": repeated permission requests turn review into habitual approval. Adding a human in the loop can *lower* decision accuracy through automation bias. | Every card must earn its place. Budgets, defaults and "you said no before" checks are features, not polish. | Position paper "AI Agents Push Humans Out of the Loop" as reported by [IEEE Spectrum](https://spectrum.ieee.org/agentic-ai-humans-in-loop), [BankInfoSecurity](https://www.bankinfosecurity.com/ai-agents-make-human-oversight-less-reliable-a-32768). **Paper not read directly.** Classic grounding: Bainbridge, "Ironies of Automation" (1983). |

## 8. Platform facts that constrain design

- **iOS web push** works only for web apps added to the Home Screen, iOS 16.4+, and the permission prompt must follow a tap. No install prompt: the user must use Share → Add to Home Screen. *Verified:* [WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), [OneSignal docs](https://documentation.onesignal.com/docs/en/web-push-for-ios).
- **EU.** In 2024 Apple briefly planned to drop Home Screen web apps in the EU (iOS 17.4), then reversed. One 2026 source claims EU PWA push still doesn't work. *Not verified; matters if Miguel uses an iPhone in Spain.* See ASSUMPTIONS.md.
- **Android** web push works from the browser without install. *Known, not re-verified today.*

## What I couldn't check

- Whether Claude Code's MCP Tasks support is in official docs (only a secondary report).
- Omnara's current product direction.
- The approval-fatigue position paper itself.
- The live state of iOS PWA push in the EU on iOS 26.
- Whether Codex mobile now pushes on approvals.
