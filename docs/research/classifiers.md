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

## Update: decision models (Jev and GPT-6 Luna)

Miguel meant decision models, not plain classifiers: models that weigh a case and choose, such as Jev and GPT-6 Luna. Checked on OpenRouter the same day.

| Model | Price ($ per M, in / out) | What it is | Fit |
|---|---|---|---|
| `openai/gpt-6-luna` | 0.10 / 0.50 (cached input 0.01; batch half price) | OpenAI's fast, cheap GPT-6 tier, built for high-volume work. Has `reasoning_effort` and structured output. | **Best fit.** Same price as Haiku 5.5, but can think a little before it answers, so it suits judgement calls. |
| `openai/gpt-6-luna-pro` | 0.10 / 0.50, but "pro" mode spends far more reasoning tokens | Same model, more thinking. | Real cost is higher and unpredictable. Only for rare, high-stakes calls. |
| `typesafe/jev-1.14` (alias `~typesafe/jev-latest`) | **0.042 in, output free** | TypeSafe's decision model ([OpenRouter guide](https://openrouter.ai/docs/guides/community/jev)). You send state plus typed questions and get typed answers with probabilities, not text. Questions: **Choice** (pick one option), **Noul** (does this hold? probability of yes), **Score** (where on an ordered scale). Called at `POST /api/alpha/decisions` (alpha API, can change). 262K context. | **Best fit for pure decisions.** Cheapest option, and the probabilities replace "parse the model's JSON and trust a made-up confidence". |
| `typesafe/jev-router` | Not fixed (it depends on the model it picks) | A router that uses Jev to pick a chat model and reasoning effort. Not the same as calling Jev directly. | Skip. |
| `openai/gpt-5.6-luna` | 0.20 / 1.20 | Previous generation. | Skip: GPT-6 Luna is cheaper and newer. |

Cost stays tiny. About 800 tokens in per decision: Jev is about **$0.034 per 1,000 decisions** (output is free). GPT-6 Luna with a short answer and a little reasoning is about $0.15–0.30.

Jev does not write text, titles or explanations. Use it for the yes/no, pick-one and rate-it questions below, and keep a chat model (Haiku 5.5 or GPT-6 Luna) for titles and anything that needs words.

### Decisions Norte could hand to a model

| Decision | Value | When it acts | Verdict |
|---|---|---|---|
| Does this note become a card, an issue, or just stay a note? | High: less triage for Miguel | On save, as a suggestion | **Build first** |
| Should an agent's question be asked at all, or does a guideline already answer it? | High: fewer cards | Before a card is shown, with the guideline text | Try next, with a "why" Miguel can see |
| Is this card high, normal or low priority, and which kind? | Medium | On card creation, as a default | Build with the tags |
| Which project and thread (#58) | Shipped | Background | Keep. Try Jev Choice on the same prompt: it gives real probabilities, so the 0.6 confidence cut-off becomes a measured number |
| Can an agent's approval card be answered by itself? (a Noul "is this reversible and in scope?" check, as in TypeSafe's [permission-prompt cookbook](https://openrouter.ai/docs/guides/community/jev)) | High: Miguel sees fewer taps | Only low-risk, reversible approvals, always logged and undoable | Idea for later. Never money, secrets or deletions. |
| Is this a duplicate of a card or note? | Medium | Embeddings first, model confirms close matches | Later |

### Revised recommendation

- **Use Jev (`typesafe/jev-1.14`) for the decisions**: tag (Choice), "is this a bug / blocking / duplicate?" (Noul), priority (Score). It is the cheapest, returns probabilities Norte can threshold, and needs no output parsing. It is on an alpha API, so keep the call behind one small function (like `TITLE_MODEL`) and fall back to no tag if it fails.
- **Use GPT-6 Luna as the backup** and for decisions that need a written reason. Same price as Haiku 5.5, with `reasoning_effort`. Keep Haiku 5.5 for titles.
- Do not use Jev router.
- **A model suggests, Miguel decides.** Show the suggestion and the reason, and make one tap undo it. Money, secrets and deletions are never decided by a model.
- **First two builds:** (1) note auto-tag and triage as Jev Choice and Noul questions, in the same background step as the title; (2) default kind and priority for cards.
- Latency and accuracy are still untested: no OpenRouter key here. Run the eval plan below with GPT-6 Luna at `reasoning_effort` low against Haiku 5.5.

## Eval plan (for whoever builds #1)

Run once with a key in `app/.dev.vars`, from a script outside the repo or under `scripts/`, never printing the key.

- 20 real-looking notes: a mix of rambling voice transcripts, short typed notes, and Spanish and English. Hand-label each with one tag.
- Run Jev 1.14, GPT-6 Luna (low reasoning), Haiku 5.5, Qwen 3.7 Flash and Llama 3.1 8B with the same prompt and `response_format` JSON.
- Record accuracy (right tag), valid-JSON rate, and median latency (wall clock from the Worker).
- Ship Haiku unless a cheaper model scores within one note of it **and** is no slower.
