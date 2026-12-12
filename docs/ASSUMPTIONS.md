# Assumptions and calls I made

Things I decided myself because they're cheap to undo, and things I assumed because I couldn't ask. Overrule any of them with one line.

## Calls I made (easy to undo)

| Call | Why | To undo |
|---|---|---|
| Card has **7 required fields**: ask, why, project, choices + agent's pick, if no answer, reply-to, links | Smallest set that lets a card be answered without opening links and acted on by a different agent. | Drop or add a field in the tool schema. |
| **Kinds** are the five from VISION.md: architecture · design & UI · ideas · code · practical | Use Miguel's own words, no new taxonomy. | Edit the list. |
| **Effort** has three levels: tap · a minute · real thinking | Enough for a "something quick" door. | Edit the list. |
| **Default expiry: 7 days** unless the agent sets a date | Long enough for a weekend; short enough that the pile clears. | One setting. |
| **Budget: 5 open cards per project** | Start strict; easier to loosen than tighten. | One setting. |
| **Digests at 09:00 and 19:00**, Europe/Madrid | Fitz et al. found 3 a day helped; 2 is calmer. Evening fits "on the sofa". | One setting. |
| **Offers** ("I could do X") are cards too, not a separate system | VISION.md asks for "work being offered to me"; same object, one more kind. | Split later if needed. |
| **One follow-up per card**, no threads | Keeps it from becoming chat. | Allow more. |
| **Voice audio kept 30 days**, transcript forever | Replay a recent note; don't hoard audio. | One setting. |
| **"No" is remembered per project**, matched by project + similar title | Cheap version of "an agent that learns". | Smarter matching in Phase 4. |
| Tool names: `ask`, `offer`, `check`, `ack`, `withdraw` | Short and plain. | Rename before Phase 1. |
| Every record has a **`person`** field | Multi-user later without a migration. | Ignore it. |
| **TypeScript** for server, MCP and PWA | One language; MCP SDK, Workers and the web app all use it. | Before Phase 0 only. |
| UI in **English**; voice in English or Spanish | Docs are in English; Whisper handles both. | Setting. |
| The probe uses an **ugly web page**, not Telegram | It becomes the v0 app; no throwaway bot or new account. | Use a bot instead. |
| Agents **never block** on Norte | If Norte is down or silent, use the default and note it. | Don't undo this one. |
| GitHub repo created **private**, as the brief said | — | `gh repo edit` |

## Assumptions (couldn't check, matter if wrong)

| Assumption | Based on | If wrong |
|---|---|---|
| Miguel is the only user for now | VISION.md, brief | Auth and privacy get more work. |
| His phone OS is **unknown**. The PWA works on both. | Nothing in the repo says | iPhone: he must "Add to Home Screen" for push. If push is unreliable there, consider a native app. |
| He's in **Spain / the EU** | Spanish phrasing in VISION.md, name | One unverified 2026 source says iOS PWA push doesn't work in the EU. Check on his phone in Phase 0. |
| Agents run on a **laptop that sleeps** and sometimes on an **always-on box** | VISION.md ("sleeping laptops and always-on servers" in brief) | If everything runs on one always-on box, push adapters get easier. |
| **T3 Code** is the main host, then Claude Code and Codex | Brief, global AGENTS.md | Hook support differs per host; check each in Phase 0. |
| **Volume: roughly 5–30 cards a day** across all projects | Guess from "many projects, many threads" | Much higher: budgets and merging matter more, sooner. |
| He has or will create a **Cloudflare account** | Not known | Use a VPS instead (Decision 4B). |
| Cards don't need to hold **code or secrets** | Summaries + links are enough | If they do, encryption at rest and stricter auth. |

## What I verified, assumed, and couldn't check

- **Verified** (read on the source): Happy's 25.1k stars and MIT licence; `agent-inbox` archived 2026-09-20; Conductor–Meta (2026-11-04); Vibe Kanban shutdown (2026-04-10); Visto's "agents draft, humans approve" model; MCP Tasks `input_required` and durable task IDs; Linear's `elicitation` activity; Cloudflare `waitForEvent` up to 365 days; Codex mobile approvals (2026-05-14); Claude elicitation GA (2026-11-24); Fitz et al. batching results.
- **From secondary sources only:** HumanLayer's pivot to CodeLayer; Claude Code MCP Tasks beta and the "elicitation only in interactive terminal" limit; Omnara's current direction; the approval-fatigue paper; Mark's 23-minute figure.
- **Not checked:** iOS PWA push in the EU on iOS 26; whether Codex mobile now pushes approvals; which hosts besides Claude Code have usable start hooks (T3, Codex, OpenCode).
