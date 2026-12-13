# Plan

> **Status, 2026-12-13.** Miguel chose a complete v0 instead of the probe (Decision 3). Phases 1 and 2 below are built as one v0 that runs locally; Phase 0's pickup question is now watched during real use instead of a separate probe. Next:
> 1. Miguel uses v0 and leaves feedback in the app.
> 2. Install the skill on his machines, so real cards arrive.
> 3. Deploy to Cloudflare once the phone flow feels right.
> 4. Phase 3 (T3 adapter, start hook) if pickup is slow.
>
> The rest of this page is the original plan, kept for reference.

## The riskiest assumption

> **An agent that did *not* ask the question (a later session, maybe on another machine) will find the answer at the right moment and act on it correctly, using only what's on the card.**

Everything else (the phone app, mood doors, voice) is pleasant to build and fairly predictable. If this fails, Norte is a nice inbox whose answers go nowhere, which is exactly what VISION.md says it must not be.

It's risky because:
- VISION.md relies on agent "discipline". Models skip instructions, especially late in long sessions and after context compaction.
- The new session has none of the original reasoning. The card must carry enough.
- Nobody has shown this works across hosts. Every product in [RESEARCH.md](RESEARCH.md) avoids it by keeping the process alive.

## The cheapest experiment: a one-week probe

**Build (about 1 day):** the MCP server with `ask`, `check`, `ack`; a store on an always-on box; the skill text; a Claude Code start hook; and the ugliest possible answer page (a list of cards, a text box). No mood, no voice, no push.

**Run (5 working days):** on 2 real projects, with Claude Code and Codex (and T3 if the hook works there). On purpose: end sessions after asking, and answer from the phone hours later.

**Measure:**

| Measure | Pass | Kill or rethink |
|---|---|---|
| Answers picked up by an agent within one working session | ≥ 80% without nudging | < 50% |
| Picked-up answers acted on correctly (Miguel judges) | ≥ 90% | < 70% |
| Cards Miguel thinks the agent should have decided itself | ≤ 30% | > 50% |
| Miguel's median time to answer one card | < 30 s | > 2 min |

**If it fails:** pull isn't enough. Before building the app, make push adapters (T3 thread wake, hooks) the main path. That's a different architecture, and finding out costs a week instead of a month.

**Second riskiest assumption:** that Miguel will open it when nothing is pushing him. Tested in Phase 2 by counting opens that didn't come from a notification.

## Phases

| # | Phase | What it proves | Size | Gate to go on |
|---|---|---|---|---|
| 0 | **Probe** (above) | Answers get back to the work without the original process. | ~1 week | Pickup ≥ 80% |
| 1 | **The card, done right** | Agents write good cards: the 7 fields, defaults, budgets, no-list. Tune the skill on real cards. | ~1 week | ≥ 70% of cards answerable without opening a link |
| 2 | **The place** (v0) | Answering is a pleasure: PWA, mood doors, one card at a time, "go with yours", voice notes, 2 digests a day. | ~2 weeks | Miguel opens it unprompted at least 3 times a week for 2 weeks |
| 3 | **Closing the loop harder** | Answers reach live agents fast: T3 thread adapter, then GitHub PR comments, MCP Tasks where supported. | ~1 week | Median time from answer to pickup halves |
| 4 | **Learning "no"** | Agents ask less over time: smarter duplicate detection, per-project preferences returned to agents. | ongoing | Cards per week fall while pickup stays high |
| 5 | **Maybe: more people** | Only if someone asks. The `person` field is already there. | later | A second real user |

## Why this order

1. **Probe first**, because it tests the one thing that could change the architecture. Everything after it assumes pull works.
2. **The card before the app**, because a pretty app showing bad cards is still a chore. Good cards make even the ugly page fast.
3. **The app before push adapters**, because the app is how Miguel feels the value. Adapters only shave time off pickup.
4. **Learning last**, because it needs a few weeks of real declines to learn from.

## What I'd do first tomorrow morning

Answer the decisions in [DECISIONS.md](DECISIONS.md), then start the Phase 0 probe. If the hosting decision isn't made, the probe can run on whatever always-on box exists. It's throwaway.
