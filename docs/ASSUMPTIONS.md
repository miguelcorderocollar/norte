# Assumptions and calls I made

Things I decided myself because they're cheap to undo, and things I assumed because I couldn't ask. Overrule any of them with one line, or answer the matching card in the app.

*Updated 2026-12-13 after round 1. Struck-through rows were overruled or replaced.*

## Calls I made (easy to undo)

| Call | Why | To undo |
|---|---|---|
| Card has **7 fields**: ask, why, project, choices + agent's pick, if no answer (only where the project goes ahead without an answer, #264), reply-to, links | Smallest set that lets a card be answered without opening links and acted on by a different agent. | Drop or add a field in the tool schema. |
| **Kinds: 6.** direction · architecture · design & UI · review · ideas · only you | Miguel asked me to be critical. Added *direction* (what/why/scope: most of what agents should ask) and *review* (check something done). Left out "bug" (agents fix, not ask) and "urgent" (that's the blocking flag). On 2026-12-13 he folded *code* into *architecture*, and *practical* became *only you* (#12). | `KINDS` in `app/shared/model.ts`. Also a card in the app. |
| **Effort** has three levels: tap · a minute · real thinking | Enough for a "something quick" door. | Edit the list. |
| **Default expiry: 7 days** unless the agent sets a date, only in projects that go ahead without an answer (off by default, #264) | Long enough for a weekend; short enough that the pile clears. | One setting. |
| **No limit on open cards** (was 5 per project) | Miguel, 2026-12-13: "if you need 50 cards, we can have 50 cards." A limit made agents withdraw cards and keep things in chat. The limit is gone from the code and the app, so every card reaches Miguel. | Add it back in `askCard`. |
| **Digests at 09:00 and 19:00**, Europe/Madrid, quiet 23:00–08:00 | Miguel chose digests by default. Every card, hourly, off and free windows are all in Settings. | Settings. |
| **Offers** ("I could do X") are cards too, not a separate system | VISION.md asks for "work being offered to me"; same object, one more kind. | Split later if needed. |
| **Two levels of context**, plus "Ask for more" as often as needed | Miguel asked for it (voice note, 2026-12-13). Each question and answer is a follow-up on the card, not a chat thread. | — |
| ~~Voice audio kept 30 days~~ **Audio not kept**; only the text | Miguel's answer. Transcription via OpenRouter, `whisper-large-v3-turbo` (≈ $0.0002/min). | Settings → model. |
| **"No" is remembered per project**, matched by project + similar title | Cheap version of "an agent that learns". | Smarter matching in Phase 4. |
| **16 MCP tools** (see ARCHITECTURE.md). Offers are `ask` with `type: offer`, not a separate tool | Miguel: "we don't need to limit ourselves". One `ask` keeps the dedupe rules in one place. | Add tools freely. |
| Every record has a **`person`** field | Multi-user later without a migration. | Ignore it. |
| **TypeScript** for server, MCP and PWA | One language; MCP SDK, Workers and the web app all use it. | Before Phase 0 only. |
| UI in **English**; voice in English or Spanish | Docs are in English; Whisper handles both. | Setting. |
| ~~Probe with an ugly page~~ **A complete v0** | Miguel's answer to Decision 3. | — |
| **Snooze presets:** tonight 19:00, tomorrow 9:00, Saturday 10:00, Monday 9:00 | Matches the default digest times. | `app/src/lib/time.ts`. Also a card. |
| **No unread counts** anywhere; words like "a few waiting" | VISION.md: no counts, no streaks, nothing that feels like a chore. | `softCount` in `shared/model.ts`. |
| **"Ask for more" pauses the default**, then gives at least a day once context arrives | Asking means he's engaged; the default shouldn't fire while the agent owes an answer. | `addContext` in `worker/cards.ts`. |
| **Agents can add feedback items**, marked as theirs | Lets an agent ask for feedback on something specific. | Also a card. |
| **Sign-in: Better Auth, GitHub + magic link**, allow-listed (GitHub login `miguelcorderocollar`; emails in a secret). Open in local dev | Miguel chose A+B (2026-12-13). Cloudflare Access was dropped because its free plan needs a card on file. | `worker/auth.ts`. |
| **Magic links are sent from `norte@cancha.miguelcorderocollar.com`** | It's the only domain verified in Resend. A send-only key limited to that domain | Verify a `norte.` subdomain in Resend and change `EMAIL_FROM`. |
| **workers.dev subdomain `mcc-apps`** | Neutral, doesn't expose the email handle. Applies to all Workers on the account | Change it in the dashboard. |
| **Seed data**: round 1 as answered cards, round 2 as open cards, 3 labelled examples, one feedback thread | So every area has something real in it on day one. | `seed?reset=1`. |
| Agents **never block** on Norte | If Norte is down or silent, carry on with other work and note what waits. | Don't undo this one. |
| GitHub repo created **private**, as the brief said | — | `gh repo edit` |

## Assumptions (couldn't check, matter if wrong)

| Assumption | Based on | If wrong |
|---|---|---|
| Miguel is the only user for now | VISION.md, brief | Auth and privacy get more work. |
| ~~Phone OS unknown~~ **Android** (Miguel, round 1) | — | Push in Chrome works without installing; installing gives the app icon. |
| He's in **Spain / the EU** | Spanish phrasing in VISION.md, name | One unverified 2026 source says iOS PWA push doesn't work in the EU. Check on his phone in Phase 0. |
| Agents run on a **laptop that sleeps** and sometimes on an **always-on box** | VISION.md ("sleeping laptops and always-on servers" in brief) | If everything runs on one always-on box, push adapters get easier. |
| **T3 Code** is the main host, then Claude Code and Codex | Brief, global AGENTS.md | Hook support differs per host; check each in Phase 0. |
| **Volume: roughly 5–30 cards a day** across all projects | Guess from "many projects, many threads" | Much higher: budgets and merging matter more, sooner. |
| He'll create a **Cloudflare account** when we deploy | Miguel, round 1 | Steps in RUNNING.md. |
| Cards don't need to hold **code or secrets** | Summaries + links are enough | If they do, encryption at rest and stricter auth. |

## What I verified, assumed, and couldn't check

- **Verified** (read on the source): Happy's 25.1k stars and MIT licence; `agent-inbox` archived 2026-09-20; Conductor–Meta (2026-11-04); Vibe Kanban shutdown (2026-04-10); Visto's "agents draft, humans approve" model; MCP Tasks `input_required` and durable task IDs; Linear's `elicitation` activity; Cloudflare `waitForEvent` up to 365 days; Codex mobile approvals (2026-05-14); Claude elicitation GA (2026-11-24); Fitz et al. batching results.
- **From secondary sources only:** HumanLayer's pivot to CodeLayer; Claude Code MCP Tasks beta and the "elicitation only in interactive terminal" limit; Omnara's current direction; the approval-fatigue paper; Mark's 23-minute figure.
- **Not checked:** iOS PWA push in the EU on iOS 26; whether Codex mobile now pushes approvals; which hosts besides Claude Code have usable start hooks (T3, Codex, OpenCode).
