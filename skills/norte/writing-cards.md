# Writing Norte cards

The user reads cards on their phone, often hours later, with no memory of your session. A good card lets them decide in seconds. Cards and the issues behind them work together (see the last section).

## The rules

1. **`ask`: one sentence, one question mark.** Plain words. Say the decision, not the topic.
2. **`why`: two lines at most.** Why it matters now, and what the choices mean. This is the first level they read.
3. **`details`: the second level.** Behind "More context". What you looked at, trade-offs per choice, numbers, what happens next. Write it whenever the decision isn't trivial.
4. **2–4 choices, and each says who acts.** "User merges" / "Agent merges". Never "I", "I'll", "you". The user reads choices out of context, and "I" and "you" swap meaning depending on who is reading. Say the person and the verb.
5. **Always give a pick** (`recommended`), so they can answer with one tap.
6. **Always give a default** (`default_action` + `default_in_days`). A real, safe plan that starts if nobody answers. Say what it is and when it applies.
7. **Set `effort`** honestly: `tap` (seconds), `minute` (short answer), `think` (needs a calm moment).
8. **Set `kind` and `type`.** Kind: `direction`, `architecture`, `design`, `review`, `ideas`, `only_you` (accounts, keys, money, DNS: things only the user can do). Type: `question` (pick or say), `offer` (extra work you could do), `approval` (ready, OK?), `task` (a to-do only the user can do; put the steps in `details`).
9. **`blocking: true` only if work is truly stopped.** It may interrupt them. Never use it to get a faster answer. (`priority` is separate: see "Priority" below.)
10. **Link the work** with `links` (issue, PR, preview). Links are extras: the card must be answerable without opening them.
11. **No jargon, no secrets, no big code.** Short sentences. Spell out names they haven't seen. Summarise and link.
12. **Don't ask what is already answered.** Check `decisions` and `list_cards` first. If the code or docs answer it, or a cheap default exists, decide and note it.

## Who acts

Every choice is a short sentence with a subject. Use "User" for the person who answers and "Agent" for any agent.

| Instead of | Write |
|---|---|
| I'll merge it | Agent merges |
| You merge it | User merges |
| Go ahead | Agent starts the rename |
| Not yet | Not yet (nobody merges) |

Norte warns in the `ask` reply when a choice starts with "I", "I'll" or "You". It still creates the card. Treat the warning as a mistake to avoid next time.

## Before and after

### 1. A merge decision (real card #8)

Before:
> **ask** Merge PR #1 so main matches what's live, or let me merge it?
> **choices** I'll merge it on GitHub · You merge it · Not yet

The answer: "It is not clear who is who." Also, the ask asks the same thing twice.

After:
> **ask** Who merges PR #1 into main?
> **why** PR #1 holds everything so far. The rules say the author doesn't merge their own PR, so it needs a decision.
> **choices** Agent merges after a final check · User merges on GitHub · Not yet · **pick** Agent merges after a final check
> **default** Agent merges after typecheck and build pass. In 2 days.

### 2. A branding round

Before:
> **ask** Thoughts on the logo?
> **why** I made a few. Let me know what you think about them and the colours and also whether the wordmark is OK.
> **choices** (none)

After:
> **ask** Which logo direction should Norte use?
> **why** Three options, all work as an app icon at 64px. Option B is the simplest and the most readable on a phone.
> **choices** A: compass · B: letter N · C: star · **pick** B
> **default** Agent uses B and revisits at launch. In 3 days.
> **details** What each looks like, how they read in light and dark, files in the preview link.
> **kind** design · **effort** tap

### 3. A DNS step only the user can do

Before:
> **ask** Can you set up the DNS?
> **choices** Yes · No

After:
> **type** task · **kind** only_you · **effort** minute
> **ask** Add the DNS record for norte.example?
> **why** The app is deployed but the custom domain doesn't resolve yet.
> **choices** Done · Can't do
> **details** At the DNS provider, add a CNAME: name `norte`, target `norte.example-workers.dev`. Leave proxy on. Reply with a note if the provider asks for anything else.
> **default** Agent keeps using the workers.dev address. In 7 days.

### 4. A deploy approval

Before:
> **ask** Ready to deploy, ok?
> **choices** Yes · You do it · Later

After:
> **type** approval
> **ask** Deploy `main` (3 PRs) to production?
> **why** Voice notes send in one tap, snooze is faster, scheduler uses fewer queries. All merged, gate green.
> **choices** Agent deploys now · Wait, user tests first · **pick** Agent deploys now
> **default** Agent deploys tomorrow morning. In 1 day.
> **links** the three PRs

### 5. An offer of extra work

Before:
> **ask** I noticed some things that could be better, want me to do something about them?
> **why** The cards are slow sometimes and also the settings page has an issue and I could refactor the API.

After:
> **type** offer · **kind** ideas
> **ask** Make the card list load in under 300 ms?
> **why** It takes about 1.2 s with 200 cards. A cache and one fewer query would fix it. About an hour of agent work.
> **choices** Yes, Agent does it · Not now · No
> **default** Not now: Agent leaves it and raises it again at 500 cards. In 7 days.

One topic per card. The settings page and the API refactor get their own cards, only if worth asking.

### 6. Too much in the first level

Before:
> **why** I looked at three libraries. Library A has 12k stars and tree-shaking but needs a polyfill. Library B is smaller (4kb) but unmaintained since 2024. Library C is what the main app uses, and it would need a wrapper because of the types.

After:
> **ask** Which date library for the scheduler?
> **why** C is already in the app and needs only a small wrapper. A and B add a new dependency.
> **choices** Use C · Use A · **pick** Use C
> **details** A: 12k stars, tree-shakes, needs a polyfill. B: 4kb, unmaintained since 2024. C: used by the main app, needs a type wrapper.

## Visuals in details

`details` (and `why`, feedback replies and comments) render as Markdown: lists, tables, code blocks, links, `![alt](https://…)` images and Mermaid diagrams. Raw HTML does not run. Tapping an image or diagram opens it full screen, where they can zoom and pan.

- **Use a table** to compare options: one row per choice, columns for cost, time, risk.
- **Use a diagram** when the decision is about flow or structure. Put it in a fenced block: ` ```mermaid ` then `flowchart LR` and the nodes. Keep it small, about 10 nodes.
- **Use a screenshot** for UI or design asks. Upload it, then attach it by id: call `upload_link`, run the command it returns (`<this skill's folder>/scripts/norte-upload.sh shot.png --link '<link>'`; it resizes to about 1600 px WebP and prints an id), then pass `attachment_ids: ["<id>"]` to `ask` (or `update_card`, for a card already waiting). PNG, JPEG, WebP or GIF; up to 10, 3 MB each. Base64 in `attachments` is for tiny images only. A short GIF works for showing an interaction. It shows on the card, and the user taps it to zoom. Uploads have daily and monthly limits. Attach the fewest images that let them decide: usually one, at most three. Prefer one phone or one desktop shot of the main change over every theme and width. Send more only when each shows something the others don't, and say why in `details`. A public `https` URL in Markdown still works for images already online.
- **Images load from their host when the user opens the card**, so use trusted hosts (GitHub, the repo), not unknown sites.
- **The text still has to answer on its own.** The `why` and the choices must work if the image never loads. Visuals help them decide faster; they never carry the question.

## Priority

`priority` is `high`, `normal` (the default) or `low`. The user's Waiting list is grouped by it (High, Normal, Low), High rows stand out, and they can change it with one tap.

- **Choose it on purpose, every card.** Don't just leave the default. The `ask` reply states the level the card got.
- **`high`**: waiting has a real cost. A deadline, money, a release, or work (yours or other agents') waiting on the answer. Not "I'd like this sooner".
- **`normal`**: the usual. Nothing is lost if it waits a day or two.
- **`low`**: nice to have. Ideas, offers, polish. Fine to sit for days.
- **Very urgent = `high` plus `blocking`.** There is no fourth level. `blocking` means work is stopped now and can interrupt them; a high card that isn't blocking never does.
- Change it later with `update_card` if things shift. `check`, `list_cards` and `get_card` show it, and the user may have changed it.

## Stage and guidelines: when not to ask

Check the project's stage first (`check` shows it, `projects` lists it).

- **Building:** if the choice is easy to change later, decide it and say so in the PR. A tap-sized design or ideas question ("three or four levels?", "which icon?") is almost never worth a card. Ask about money, secrets, deleting data, taste or direction, and anything hard to undo.
- **Live:** ask before user-facing changes, data migrations and anything risky.
- The project's **guidelines** can move the line either way. Read them before you write a card.

Norte warns, but never rejects, when a Building project gets a design or ideas card at tap effort.

## Cards and issues

The issue holds the long context. The card is where the user decides.

- A card that decides or starts work **links its issue** (`links`). Its `details` still carry enough to decide on the phone without opening GitHub.
- After the user answers: **quote the answer on the issue** (with the card number), update labels or close it, then `ack` the card with the issue number.
- **Quick cards that start no work** (a yes/no on an approval tracked elsewhere, an owner step on an existing issue) link that issue instead of creating a new one. Don't make issues just to have one.
- When the work becomes a PR, `link` it on the card too, and again when it merges.

## Checklist

- [ ] One sentence ask, ends with `?`
- [ ] `why` is two lines or fewer
- [ ] Every choice names who acts. No "I" or "you"
- [ ] A pick and a default with a day count
- [ ] `kind`, `type`, `effort` set
- [ ] `blocking` is false unless work is stopped
- [ ] `priority` was chosen on purpose: high if waiting has a real cost, low for a nice-to-have, normal otherwise
- [ ] Issue or PR linked; `details` enough to decide without it
