# Running Norte

## Locally (no accounts needed)

```bash
cd app
npm install
cp .dev.vars.example .dev.vars
npm run vapid            # paste the two lines into .dev.vars (for push)
npm run dev              # http://localhost:5173
npm run seed             # in another terminal: round-2 questions, examples, a feedback thread
```

- The database is local SQLite under `app/.cloudflare/` or `app/.wrangler/`. Migrations run by themselves on the first request.
- `curl -X POST "localhost:5173/api/dev/seed?reset=1"` wipes cards, projects and feedback and seeds again. Keys and settings stay.
- `npm run tick` runs the scheduler once: defaults that expired, then any digest due. In production it runs every 15 minutes.
- `npm run typecheck`, `npm run build`.

**Voice notes:** put an OpenRouter key in `.dev.vars` as `OPENROUTER_API_KEY=…` and restart. Until then the mic button explains that it's missing, and typing works.

**Agents, locally:** the MCP endpoint is `http://localhost:5173/mcp` with the token `norte-dev-token` (dev only).

```bash
scripts/install-agent-setup.sh http://localhost:5173 norte-dev-token           # shows what it would do
scripts/install-agent-setup.sh http://localhost:5173 norte-dev-token --apply   # does it
```

It adds the MCP server to Claude Code (user scope) and Codex (`~/.codex/config.toml`), and links `skills/norte` into `~/.claude/skills` and `~/.agents/skills`. Run it from the permanent clone (`~/dev/projects/norte`), not a worktree, because the skill is linked, not copied.

## On your phone, before deploying

Push and the installable app need HTTPS. A quick tunnel gives you one without an account:

```bash
cloudflared tunnel --url http://localhost:5173    # prints https://<random>.trycloudflare.com
```

Open that URL on the Android phone in Chrome, then **Add to Home screen**, then Settings → **Notify this device**. The tunnel URL changes every time, and anyone with it can open the app while it runs, because dev mode has no login. Use it for short tests only.

## Deploying to Cloudflare

**Current deployment (2026-12-13):** https://norte.mcc-apps.workers.dev. The database is empty, and it's locked: every API route returns 401 until Cloudflare Access is set up, and `/mcp` only accepts keys created in the deployed app. The account's workers.dev subdomain is `mcc-apps` (changeable in the dashboard).

Redeploy: `cd app && npx cf deploy --provision --secrets-file <file>`. Secrets persist between deploys, so the file is only needed when a secret changes. The first deploy has to run in a terminal, because `cf` registers the workers.dev subdomain through an interactive prompt.

First deploy (done 2026-12-13):
1. A Cloudflare account (free plan) and `npx cf login` (Miguel).
2. `npx cf deploy --provision --secrets-file <file>` creates the D1 database and uploads the secrets. The file holds `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_JWK` (fresh keys from `npm run vapid`), `OPENROUTER_API_KEY`, `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` (empty until step 3), `DEV_MODE=false`, and a random `DEV_MCP_TOKEN`. Both dev secrets have to exist because they're declared, but they do nothing unless `DEV_MODE` is `"true"`. **Never set it to true in production.** Delete the file afterwards.

Still to do:

3. **Cloudflare Access.** Miguel opens Zero Trust once in the dashboard (team name, free plan). Then: **Cloudflare Access** (Zero Trust, free up to 50 users): one self-hosted application for the Worker's hostname, allowing Miguel's email. Add a **bypass** policy for the path `/mcp`, because agents authenticate with their own tokens. Copy the team domain (`https://<team>.cloudflareaccess.com`) and the application's AUD tag into the two secrets.
4. Settings → Agents → **Create key** for each machine, then run the install script with the production URL and that key.

The `cf` CLI and `cloudflare.config.ts` are new (late 2026) and replace `wrangler.jsonc`. If a step above has drifted, `npx cf --help` is the source of truth.

## What's where

| Path | What |
|---|---|
| `app/worker/` | The Worker: API (`index.ts`), MCP server (`mcp.ts`), cards, feedback, notifications, transcription, scheduler. |
| `app/migrations/` | SQL migrations, applied automatically. |
| `app/shared/model.ts` | Types and lists shared by the app and the Worker: kinds, efforts, statuses, settings. |
| `app/src/` | The React app: pages, components (shadcn/ui on Base UI), API hooks. |
| `app/public/sw.js` | Service worker: shows a push by fetching what to say from `/api/notifications/latest`. |
| `skills/norte/SKILL.md` | The skill agents follow: when to ask, how to write a card, when to check. |
| `scripts/install-agent-setup.sh` | Connects a machine's agents to Norte. |
