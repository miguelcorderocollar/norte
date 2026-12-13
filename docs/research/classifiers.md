# Small models for classifying notes and cards

Research for [#89](https://github.com/miguelcorderocollar/norte/issues/89). Prices are from OpenRouter's public catalogue on 2026-12-13, per million tokens (input / output).

## The short answer

- **The model Norte already uses is cheap.** `anthropic/claude-haiku-5.5` costs $0.10 / $0.50. Titles and routing run on it today (`app/worker/titles.ts`, `app/worker/routing.ts`).
- **Going cheaper saves almost nothing.** One classification is about 400 input tokens. On Haiku that is about **$0.05 per 1,000 notes**. The cheapest decent model is about $0.01. At Miguel's volume (tens of notes a day) the difference is under a cent a month.
- **So pick for accuracy and for fewer moving parts, not price.** Keep one model constant (`TITLE_MODEL`, `ROUTE_MODEL`, and one new `CLASSIFY_MODEL` pointing at the same id) and switch it later if a cheaper one proves as good.
- **Do it in one call.** Tag, kind and priority can come back in the same JSON as the title. That makes the extra cost close to zero.

## Candidates

| Model | In / out ($ per M) | Cost per 1,000 notes* | Structured output | Notes |
|---|---|---|---|---|
| `anthropic/claude-haiku-5.5` (today) | 0.10 / 0.50 | ~$0.05 | yes | Already wired. Best at rambling voice notes and at following a label list. **Recommended.** |
| `google/gemini-2.5-flash-lite` | 0.10 / 0.40 | ~$0.05 | yes | Same price as Haiku, so no reason to add a second vendor. |
| `meta-llama/llama-3.1-8b-instruct` | 0.05 / 0.08 | ~$0.02 | yes | Cheap and fast on Groq. Weaker on mixed Spanish and English notes (to check). |
| `qwen/qwen3.7-flash` | 0.03 / 0.13 | ~$0.015 | JSON mode only | Cheapest I would trust. Worth testing as the "switch later" option. |
| `mistralai/mistral-nemo` | 0.029 / 0.03 | ~$0.012 | yes | Cheapest overall. Small, so expect more wrong tags. |

\* About 400 input tokens (prompt plus a typical note) and 15 output tokens for a tag-only call.

OpenRouter's public API gives no latency numbers without a key, so latency below is an estimate: **0.4–1.5 s for small models, 1–2 s for Haiku**. All of it runs in the background after the note is saved, so it never blocks a tap.

**Not run:** the local eval. This worktree has no `app/.dev.vars`, so there was no key to use. The eval plan is at the end.

## Opportunities

| # | Opportunity | Value | Cost per 1,000 | Latency | Model | Verdict |
|---|---|---|---|---|---|---|
| 1 | **Auto-tag notes** (bug / idea / UI / task for agents / question). Fits the Notes rename and its small type tag. | High. Miguel taps less, agents can filter "bugs first". | ~$0.05 alone, ~$0 extra if folded into the title call | 1–2 s, background | Haiku 5.5 | **Build first** |
| 2 | **Suggest kind, priority and effort for cards.** Agents already set these; this would catch missing or off ones and fill them when an agent leaves them out. | Medium. The agent usually knows better. Useful as a default, not a gate. | ~$0.06 | 1–2 s, background | Haiku 5.5 | **Build second**, as a default only |
| 3 | **Routing quick notes to projects** (#58). | Already shipped. | ~$0.10 (long prompt: project list plus threads) | 1–2 s | Haiku 5.5 | Keep. Try Qwen 3.7 Flash only if it ever matters. |
| 4 | **Duplicate detection** for cards and notes. A classifier is the wrong tool here. | Medium. Stops two agents asking the same thing. | Embeddings: ~$0.003 (nvidia nemotron embed 1b, $0.015/M; free variants exist) | 0.2–0.5 s | An embedding model, not a chat model | **Later.** Needs a vector store or an in-Worker cosine scan over a few hundred rows, which is fine at this size. |
| 5 | **Summarise long voice notes** to a line for the list. | Medium. Titles already do most of this. | ~$0.10 (longer output) | 2–3 s | Haiku 5.5 | **Skip.** The title already covers it. |
| 6 | **Is this note about Norte itself?** (self-feedback vs. other projects). | Low. Routing's null project already means this. | n/a | n/a | n/a | Skip, covered by #58. |
| 7 | **Spot secrets in notes before they are stored** (key patterns). | Medium for safety. | ~$0 with a regex; a model adds nothing | instant | None, use a regex | **Cheap safety win**, not a model job. |
| 8 | **Urgent-sounding notes** ("this is broken right now") to push as a priority. | Low until there are many notes. | folded into #1 | n/a | Haiku 5.5 | Add as one more tag value later. |

## Recommendation

1. **Use Haiku 5.5 for everything for now.** Prices are close enough that splitting models adds code and no savings.
2. **Do not chase the cheapest model.** Revisit only if volume grows a hundredfold.
3. **Never let a tag block or override Miguel.** Tags are suggestions. A manual tag always wins, the same rule titles follow (`title_source = 'manual'`).

### First two things to build

1. **Note auto-tags.** Add a `type_tag` column to notes (bug, idea, ui, task, question) and a `tag_source` (`auto` or `manual`), with the same optimistic UI rules as titles. Fold the tag into the existing title call so it is one request returning `{"title": "...", "tag": "...", "confidence": 0.8}`. Below a confidence of 0.6 leave it untagged. Show it as the small type tag from the Notes rename. Changing it by tap sets `manual`. Add an MCP filter so agents can ask for "bugs only".
2. **Default kind and priority for cards.** When an agent creates a card without a kind or priority, fill both with one small call, and mark them as suggested so the card detail can show "set by Norte". Never override values the agent sent.

Duplicate detection (embeddings) is the third thing, once there are enough notes for it to matter.

## Eval plan (for whoever builds #1)

Run once with a key in `app/.dev.vars`, from a script outside the repo or under `scripts/`, never printing the key.

- 20 real-looking notes: a mix of rambling voice transcripts, short typed notes, and Spanish and English. Hand-label each with one tag.
- Run Haiku 5.5, Qwen 3.7 Flash and Llama 3.1 8B with the same prompt and `response_format` JSON.
- Record accuracy (right tag), valid-JSON rate, and median latency (wall clock from the Worker).
- Ship Haiku unless a cheaper model scores within one note of it **and** is no slower.
