# Working on Norte

Norte is a phone-first place where agents' questions wait for Miguel and his answers get back to the work. Start with [docs/DECISIONS.md](docs/DECISIONS.md) for what's decided and built, and [docs/RUNNING.md](docs/RUNNING.md) for how to run and deploy it.

## Layout

- `app/`: the whole product. React + Vite front end in `app/src`, Cloudflare Worker (Hono, D1, MCP) in `app/worker`, shared types in `app/shared`, migrations in `app/migrations` (they apply themselves, in name order).
- `skills/norte/`: the agent skill, and the folder the Claude Code plugin installs. The plugin has no version number: every push to `main` counts as a new version. Copies made by `scripts/install-agent-setup.sh` live in `~/.agents/skills/norte`; re-run it after changing the skill.
- `.claude-plugin/marketplace.json`: the plugin (MCP server and skill). Check it with `claude plugin validate .`.
- `docs/`: decisions, architecture, assumptions, running notes. `docs/brand.md` once branding lands.

## Commands (from `app/`)

```bash
npm run dev          # http://localhost:5173, local D1, dev mode (no sign-in)
npm run dev:up       # or: this checkout's server in the background, on a free port (dev:down stops it)
npm run seed         # demo data for every screen; -- --reset wipes first
npm run check        # types (app + worker), lint, tests: a few seconds
npm run gate         # check + build: run before any PR
npm run shot -- /cards --width 390,1280   # screenshots, light and dark
```

**Use the [agent toolkit](docs/RUNNING.md#agent-toolkit)** for checks, the dev server, demo data and screenshots (fake keyboard, mic, slow network, click steps) instead of writing your own scripts. It cleans up its browser and server.

## Fast, always

Norte must feel instant. Every action (answer, add, comment, status change) updates the screen at once with an optimistic update and syncs in the background; on failure, roll back and say what happened. No spinners for actions under normal conditions. A one- or two-second wait after a tap is a bug.

UI is shadcn on Base UI (`render`, not `asChild`), hugeicons, Tailwind 4 tokens. Use semantic tokens, never raw colours. Check pages at phone width (390px) in light and dark before calling UI work done. Aim for the polish of apps like Linear or Things, not a plain component demo. The look and the layout rules are in [docs/brand.md](docs/brand.md): one thing per screen, extra detail on tap, and no filler words (no greetings, page subtitles or text that explains what is already on screen).

## Dogfooding: we use Norte to build Norte

Agents on this repo use Norte through its MCP server (`norte`) and the `norte` skill: ask Miguel through cards instead of stopping, check for answers at coordination points, and add to feedback threads.

While you use it, notice what would make the MCP or the app better for an agent.

- **Small things: just do them.** A clearer tool description, a missing field, a better error, an extra filter, a sharper `check` summary. Open an issue, make the change in a PR, and mention it in the PR. No need to ask first.
- **Norte is in the Building stage: decide what's easy to change.** If a choice can be changed later in an hour or so (how many priority levels, a label, a default, a layout detail), make it, say why in the PR, and move on. Don't ask. Cards are for money, secrets, deleting data, taste and direction, and choices that are hard to undo. (Miguel, 2026-12-13.)
- **Bigger things: suggest them.** A new feature, a new concept, a change to how Miguel answers, anything that changes what he sees or costs money. Create a Norte card (type `offer`, kind `ideas` or `direction`) with your recommendation, and an issue labelled `idea`. Build it once he says yes.

Using Norte through the MCP (asking, checking, answering, feedback) is normal use. Deploying, changing secrets or writing to the production database by hand is not: those need Miguel's yes for that action (a Norte card is a fine way to ask).

## GitHub is the source of truth for work

- **Issues** for every piece of work, idea and bug, labelled by type (`type:feature`, `type:chore`, `type:research`, `bug`), area (`area:*`) and state (`needs-triage`, `ready-for-agent`, `ready-for-human`, `idea`).
- **Project board:** "Norte Roadmap" (Todo, In Progress, Done). Add every issue to it and keep the status current.
- **Dependencies:** when an issue can't start until another lands, mark it with GitHub's native "blocked by" (`gh api -X POST repos/miguelcorderocollar/norte/issues/<n>/dependencies/blocked_by -F issue_id=<blocking issue's id>`; get the id with `gh api repos/miguelcorderocollar/norte/issues/<blocking#> --jq .id`). The coordinator picks only unblocked `ready-for-agent` issues.
- **One issue = one branch = one PR.** Branch names: `<type>/<issue#>-<slug>`, for example `feat/12-tracker-links`. PR bodies say what changed, how it was checked (one evidence row per acceptance criterion), and `Closes #n` only when every criterion is proven (otherwise `Refs #n`).
- **Iterate fast.** Shipping a working app matters more than polish right now (Miguel, 2026-12-13). One light review by a fresh agent (not the author) for anything non-trivial, focused on security, money, data loss and broken core flows; skip edge-case hunting. Small, obvious changes can merge on the coordinator's own read. Medium leftovers become follow-up issues, not more review rounds.
- **Merging and deploying.** The coordinator merges reviewed PRs into `main` (by SHA, after the gate) and deploys `main` to production after each merge (`cd app && npm run deploy`), then notes the deploy on the PR and runs `scripts/health.sh` (Worker errors, CPU and D1 use for 24 hours; exit 2 means "Needs attention", so card Miguel with the numbers). Changing secrets, deleting data or anything that costs money still needs Miguel's yes.
- **Cards and issues.** The issue holds the long context; the card is where Miguel decides. A card that decides or starts work links its issue (the `links` field), and its `details` still carry enough to decide on the phone without opening GitHub. After he answers, the agent posts his answer on the issue (quote it, with the card number), updates labels or closes it, and acks the card with the issue number. There's no limit on open cards: ask whenever Miguel should decide, and never hold something back in chat because Norte is "full". Quick cards that start no work (a yes/no on an approval already tracked elsewhere, an owner step on an existing issue) link that issue instead of creating a new one; don't create issues just to have one.
- **Link the work.** Cards and feedback items that lead to an issue or PR should link to it (see the tracker-links issue). Keep the link model provider-agnostic: GitHub now, Linear possible later.

Parallel work with subagents follows Miguel's agent-coordination skill (`agent-workflows:agent-coordination`, installed with his personal skills): one coordinator, worktrees per ticket, review then gate then merge by SHA. Run as many tickets in parallel as don't clash (about five; Miguel, 2026-12-13), and keep tickets that touch the same files apart or sequenced.

## Rules

- Never commit `app/.dev.vars`, `.env` files or a `--secrets-file` JSON, and never print secrets. Secrets go in Cloudflare (`cf workers secrets`) and `.dev.vars` only.
- Treat the repo as public. Never put Miguel's email or personal details in the repo, issues, PRs, commits or external requests. Never name his employer. No home paths (`/home/...`, `~/dev/...`), private repo names, or real cards and notes from other projects: seed data, tests and screenshots use made-up projects (`npm run seed`).
- Ask before installing software on Miguel's machine (npm packages inside `app/` for the feature you're building are fine).
- Kill only processes you started, by PID. Never `pkill` by a broad name.
- Keep memory low: several agents share one machine, and it has run out of RAM before. Use one browser at a time (preview tools or Playwright) and close it as soon as you have what you need. Run one dev server and reuse it. Run typecheck, lint, tests and build one after another, never at the same time. Before you finish, check with `ps` that no browser, vite, workerd or node process you started is still running, and kill any by PID.
- Write docs, issues and UI copy in plain, short sentences.
