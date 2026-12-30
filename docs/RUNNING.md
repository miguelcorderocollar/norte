# Running Norte

## Locally (no accounts needed)

```bash
cd app
npm install
npm run vapid            # optional: paste the two lines into .dev.vars (for push)
npm run dev              # http://localhost:5173; creates .dev.vars from the example if it's missing
npm run seed             # in another terminal: demo data for every screen
```

- The database is local SQLite under `app/.cloudflare/` or `app/.wrangler/`. Migrations run by themselves on the first request.
- `npm run seed -- --reset` wipes cards, projects and notes and seeds again. Keys and settings stay.
- `npm run tick` runs the scheduler once: defaults that expired (only in projects with "Go ahead if I don't answer" on), then any digest due. In production it runs every 15 minutes.
- `npm run check` (types, lint, tests) and `npm run gate` (the same plus the build). See the Agent toolkit below.

## Agent toolkit

Use these instead of writing your own scripts. They run one thing at a time and clean up after themselves.

**Checks** (from `app/`):

| Command | What | Time (warm / first run) |
|---|---|---|
| `npm run check` | `tsc -b` (app, configs and Worker), lint (cached), all tests | about 4s / 16s |
| `npm run check -- --quick` | same, but only tests touched by changes since `origin/main` | under 4s |
| `npm run test:quick` | only the tests touched by changes since `origin/main` | 1–3s |
| `npm run gate` | `check` plus the production build. Run before a PR. | about 7s |

Every step runs even when one fails, and failures print their output. Type checks are incremental (`node_modules/.tmp`) and lint is cached (`node_modules/.cache/eslint`).

**Dev server:** `npm run dev:up` starts this checkout's dev server on a free port in the background (or reuses it) and prints its URL; `--seed` or `--reset` seeds it too. `npm run dev:down` stops it, with workerd. One per checkout, so worktrees don't collide. Stop it when you're done.

**Demo data:** `npm run seed` (or `-- --reset` to start over) fills every state the screens show: six projects (image and built-in icons, one live, one archived), cards of every type, kind, priority and status (waiting, answered, picked up, declined, defaulted, withdrawn, asked for more, snoozed, tasks done and not done, blocking, a very long title, a follow-up, Markdown with a table, image and Mermaid diagram, links), note threads with tags, every status, comments and unread replies, a closed thread, an Inbox note, and call history. After a reset the ids are the same every time, and it prints the paths worth opening (for example `cardLongTitle /cards/34`).

**Screenshots:** `npm run shot -- <paths…> [options]` takes PNGs with the system Chromium (headless, nothing to download). It uses the `dev:up` server if there is one, otherwise starts its own and stops it at the end, and it always closes the browser, also on Ctrl-C, errors and timeouts. It prints each file, and flags pages wider than the screen and console errors.

```bash
npm run shot -- /cards /notes/3                               # 390px, light and dark, into $TMPDIR/norte-shots
npm run shot -- /cards/9 --width 390,1280 --dark --out /some/dir
npm run shot -- /notes/3 --keyboard 336 --do "focus:textarea" --do "type:Hello" --do shot:typing
npm run shot -- /notes/3 --mic --do 'click:role=button[name="Record a voice note"]' --do wait:1500 --do shot:recording
npm run shot -- /cards/9 --net offline --do "fill:textarea::Answer offline" --do "click:text=Send"
```

- `--keyboard <px>`: a fake phone keyboard. `visualViewport` shrinks by that much while a text field has focus, and a grey block covers the bottom.
- `--mic`: a fake microphone (Chromium's test tone) with permission granted; `--mic-file <wav>` plays your own audio.
- `--net slow|3g|offline`: applied after the page loads.
- `--do <step>`, repeatable: `click:<sel>`, `fill:<sel>::<text>`, `type:<text>`, `press:<key>`, `focus:<sel>`, `hover:<sel>`, `wait:<ms|sel>`, `goto:<path>`, `scroll:<px|sel>`, `resize:<width>` (the window changes width mid-run, for example across the 1024px desktop switch), `eval:<js>` (prints the result), `freeze:<ms|off>` (holds every animation and transition at that many ms into its run, also ones that start later, so a shot shows the middle of a motion: `freeze:0`, a click, `freeze:120`, `shot:mid`), `shot:<name>`. Selectors are Playwright's (`text=Answer`, `role=button[name="Filters"]`, CSS) and use the first visible match. Without a `shot:` step it takes one shot at the end.
- `--welcome`: let the first-visit welcome tour show. Shots turn it off otherwise (`localStorage["norte.welcome"] = "off"`), and `npm run seed` marks it seen. To see it as a new person does: `curl -X PATCH <dev url>/api/settings -H "content-type: application/json" -d '{"welcomeSeen":false}'`, then shoot with `--welcome`. Settings → Welcome tour opens it any time.
- Also: `--light`/`--dark`, `--height`, `--scale 2`, `--full`, `--seed`/`--reset`, `--url <base>`, `--keep` (leave the server it started running), `--wait <ms|sel>`, `--timeout <s>` (default 120), `--step-timeout <s>` (default 5).

**Signed out, locally:** dev mode has no sign-in. Add `?signed-out` to any address to see the signed-out app in that tab (the promo page on `/`, sign-in elsewhere); `?signed-out=0` turns it off. Dev only. Example: `npm run shot -- "/?signed-out" "/cards/9?signed-out"`. The promo page loads its pictures as you scroll, so a `--full` shot needs them decoded first (see `docs/promo-page.md`).

Widths under 768 are phones (touch, mobile viewport). The script lives in `app/scripts/shot.mjs`; `app/scripts/dev.mjs` has the server helpers.

**Voice notes:** put an OpenRouter key in `.dev.vars` as `OPENROUTER_API_KEY=…` and restart. Until then the mic button explains that it's missing, and typing works. Language is Auto (English or Spanish) by default: Norte sends a hint and retries when the text looks like another language. Pin one in Settings → Voice if you like. Titles and routing use `anthropic/claude-haiku-5.5` with thinking off; with it on, a small `max_tokens` came back empty (#139). Watch failures with `wrangler tail` (no note text is logged).

**Voice calls (#15):** put an OpenAI key in `.dev.vars` as `OPENAI_API_KEY=…` and restart; in production `cf workers secrets` it as `OPENAI_API_KEY`. The Worker only uses it to mint 60-second client secrets (`POST /api/voice/session`); the phone then talks to OpenAI over WebRTC with model `gpt-realtime-2.1-mini`. Open `/call`. Settings has the on/off switch, voice and the daily minute cap (enforced when a call starts, and the phone hangs up at the limit). The call's migration is `0007_voice_calls.sql`.

**Voice samples and the admin (#167):** Settings → Voice plays a short sample of each call voice. They're static files in `app/public/voices/`, made once with OpenAI TTS (`gpt-4o-mini-tts`); after changing `VOICES` in `shared/voice.ts`, run `node scripts/voice-samples.mjs` from `app/` (needs `OPENAI_API_KEY` in `.dev.vars` and ffmpeg; it never prints the key). The Full call model is for the admin only: the server sends Mini for anyone else and refuses to save Full for them (403), and Settings hides the switch. The admin is whoever's email is in the optional `ADMINS` secret (comma-separated); with it unset, the first person who ever signed in. Local dev without sign-in counts as admin.

**Calls with the screen locked (Android):** a locked phone gives Chrome pages a silent mic, so a call can't hear you while locked (see [DECISIONS](DECISIONS.md#voice-calls-with-the-screen-locked-2026-12-14-194)). Use pocket mode (the moon button): the screen stays on, black, and ignores taps until you hold it. The call holds a screen wake lock and a Media Session (title, hang-up and mute), and notices afterwards when the mic was cut.

**Agents, locally:** the MCP endpoint is `http://localhost:5173/mcp` with the token `norte-dev-token` (dev only).

```bash
scripts/install-agent-setup.sh http://localhost:5173 norte-dev-token           # shows what it would do
scripts/install-agent-setup.sh http://localhost:5173 norte-dev-token --apply   # does it
```

It adds the MCP server to Claude Code (user scope) and Codex (`~/.codex/config.toml`, key as a header), copies `skills/norte` (with its image upload helper, `scripts/norte-upload.sh`) to `~/.agents/skills/norte` and links it from `~/.claude/skills`. Re-run it after the skill changes.

**Session-start hook (opt-in, Claude Code):** add `--with-hook` to the install command. It copies `skills/norte/hooks/session-start.sh` to `~/.claude/hooks/` and merges one `SessionStart` entry (`startup|resume`) into `~/.claude/settings.json`, keeping your other hooks (a backup is kept next to it as `settings.json.norte-backup`, or a timestamped name if that exists; running it twice adds nothing; invalid JSON aborts and leaves the file untouched). It is skipped on `clear` and `compact` on purpose: the context was just reset mid-session, and a hook there would repeat itself. When a session starts, the hook calls `check` (`compact`; project = first line of a `.norte` file in the repo root, else the repo name; worktrees use the main checkout's name). It keeps no cursor and writes nothing: a plain `check` lists answered cards until they are acked and notes until they are seen, so nothing is skipped. Anything it prints sits in a block with a random tag, marked as data from Norte, with `<`, `>` and control characters removed, cut to 30 lines with "(more: call check)" when longer; with nothing to act on it prints nothing. It reads the URL and key from the `norte` server in `~/.claude.json` at run time, passes the key to curl on stdin, and never stores it. It gives up after 2 seconds for the call, 4 for the whole script, and always exits 0. Try it by hand: `echo '{"cwd":"'$PWD'"}' | skills/norte/hooks/session-start.sh`. `check` also marks the project's one-time stage block as shown, so the hook prints it when it appears.

## On your phone, before deploying

Push and the installable app need HTTPS. A quick tunnel gives you one without an account:

```bash
cloudflared tunnel --url http://localhost:5173    # prints https://<random>.trycloudflare.com
```

Open that URL on the Android phone in Chrome, then **Add to Home screen**, then Settings → **Notify this device**. The tunnel URL changes every time, and anyone with it can open the app while it runs, because dev mode has no login. Use it for short tests only.

## Sharing into Norte

**Android:** with Norte installed as an app (Add to Home screen), it shows in the share sheet. Share text or a link from any app and Norte opens the quick-note sheet with it filled in. Edit it if you like, tap **File it**, and an AI routes it to a project. Sharing images in isn't supported yet; add them from a thread's note box or a comment (the Photo button). This runs on `share_target` in `public/manifest.webmanifest` (a GET to `/share` with `title`, `text` and `url`). If you're signed out you sign in first and land back on the share. You may need to reinstall the app once for Android to pick up the new manifest.

**iPhone:** Safari has no share targets, so use an Apple Shortcut:
1. Shortcuts → **+** → name it "Send to Norte". Open its settings and turn on **Show in Share Sheet**; set it to accept URLs and Text.
2. Add **URL Encode** (Encode) on *Shortcut Input*.
3. Add **Open URLs** with `https://norte.mcc-apps.workers.dev/share?text=` followed by the **Encoded Text** variable.
4. Share from any app, then pick "Send to Norte". Norte opens with the note ready. (Untested here; no iPhone.)

## Deploying to Cloudflare

**Live (Miguel's own, by invite):** https://norte.mcc-apps.workers.dev. To run yours, start with [Self-host on Cloudflare](../README.md#self-host-on-cloudflare) and use your own address wherever this page has that one. The account's workers.dev subdomain is `mcc-apps` (changeable in the dashboard).

**Sign-in** is Better Auth inside the Worker, with no Cloudflare Access:
- **GitHub:** the logins in `ALLOWED_GITHUB` (in `cloudflare.config.ts`), plus anyone the admin invited by GitHub login. An invite is tied to the GitHub account that first uses it, so a renamed login can't be reused by someone else. GitHub isn't a trusted provider for account linking: a GitHub sign-in joins an existing account only when GitHub says that email is verified. The OAuth app "Norte" lives under GitHub → Settings → Developer settings → OAuth Apps. Its callback is `<origin>/api/auth/callback/github`.
- **Magic link:** addresses in the `ALLOWED_EMAILS` secret, plus anyone the admin invited by email. Sent with Resend, using a send-only key limited to one domain. Anyone else gets the same "check your email" answer, but no email.
- **Sessions** last 90 days and are stored in D1. The Better Auth tables are created by `migrations/0003_auth.sql` (regenerate with `node scripts/auth-schema.mjs`).
- **The API's session check** (`worker/session.ts`) doesn't build Better Auth. On every request it verifies the signed session cookie with `BETTER_AUTH_SECRET` and looks the token up in D1, so signing out or deleting a session row stops it on the next request. Only the imported signing key is kept between requests. Anything unusual (an expired session, the daily refresh, "don't remember me") goes to Better Auth's `getSession`. Better Auth itself is loaded only for sign-in, OAuth and those cases (#83).
- **People (#88):** the admin invites people in Settings → People, by email (Norte sends a sign-in link) or GitHub login. The env allowlists still work and are how the first person gets in. Remove signs a person out everywhere and deletes their agent keys, connected apps and push subscriptions; their projects stay, hidden. Someone still on an env allowlist can sign in again, so take them off the list too.
- **Shared projects:** a project belongs to the person who created it. The owner shares it in the project's Settings tab, by the email of someone who has already signed in. Members see and answer its cards and notes; only the owner changes its settings, icon and archive. Agent keys and connected apps act as the person who made them and see only that person's projects. Settings (voice, notifications, quiet hours) are per person, and the theme is per device. People who aren't the admin get at most 30 call minutes a day, and 100 model uses a day on the OpenRouter key (`MEMBER_AI_DAILY` in `worker/ai-usage.ts`: a transcription, or the titling, tagging and filing of one note). Over that, transcription answers 429 and new notes stay untitled in the Inbox. A member's answers and declines reach agents and the card history with the member's name, not as Miguel's. A member can move a shared project's notes between its threads, not out of it. The original owner (`'me'`) can't be removed.
- **Who owns old rows:** every row from before #88 has `person = 'me'`. Migration `0029_users_roles.sql` gives `'me'` to the oldest user (or the first one to sign in on a fresh database); everyone else's rows use their user id. The `people` table holds that mapping.
- **Locally**, the app stays open when you're not signed in (`DEV_MODE=true`), and magic links are printed to the dev server log when `RESEND_API_KEY` is empty.

**Production secrets:** `BETTER_AUTH_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `ALLOWED_EMAILS`, `RESEND_API_KEY`, `OPENROUTER_API_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_JWK`, plus `DEV_MODE=false` and a random `DEV_MCP_TOKEN`. Both dev secrets must exist because they're declared, but they do nothing unless `DEV_MODE` is `"true"`. **Never set it to true in production.**

**Redeploy:** `cd app && npx cf deploy --provision`. Secrets persist between deploys. To change some, add `--secrets-file <json>` with just those keys; it updates only the keys it contains. Check with `npx cf workers secrets list`. The very first deploy had to run in a terminal, because `cf` registers the workers.dev subdomain through an interactive prompt.

**After signing in:** [connect your agent](../README.md#connect-your-agent). Agents that can't sign in need a key: Settings → Agents → **Create key**, one per machine, then `scripts/install-agent-setup.sh https://<your-worker> <key> --apply`.

The `cf` CLI and `cloudflare.config.ts` are new (late 2026) and replace `wrangler.jsonc`. If a step above has drifted, `npx cf --help` is the source of truth.

## Images (R2, #91)

Images on notes, comments, cards and answers live in the private R2 bucket `norte-attachments` (Standard class, public `r2.dev` access off). The binding is `ATTACHMENTS` in `cloudflare.config.ts` (`bindings.r2({ name: "norte-attachments" })`); locally the dev server simulates the bucket, so nothing needs setting up. The index is the `attachments` table (migration `0030_attachments.sql`); the code is `worker/attachments.ts` and `worker/attachments-quota.ts`.

- **Upload (app):** `POST /api/attachments` with the bytes and their `Content-Type`. The phone resizes first (`src/lib/attachments.ts`). The answer is the image, not yet attached; a note (`POST /api/feedback/:id/items`), comment or answer then passes `attachments: [ids]`. A note can be images only.
- **Upload (agents):** the same `POST /api/attachments` with `Authorization: Bearer <agent key, OAuth access token or one-time link token>` (keys and access tokens as for `/mcp`; an OAuth app needs `write` or `feedback`). Every check above still runs, the `Content-Length` limit before the body is read. The answer is `{ id, url, width, height, size, contentType }`, pending like the app's. Then `ask`, `update_card` or `feedback_reply` take `attachment_ids: [ids]` (only the caller's own pending uploads; checked before anything is created or changed). Base64 `attachments: [{ data, content_type }]` still works, for tiny images.
- **Helper:** `skills/norte/scripts/norte-upload.sh <file>… [--link '<link>'…] [--base <url>] [--json]` (also linked as `scripts/norte-upload.sh`) resizes to about 1600 px WebP with `magick` or `ffmpeg` (else sends the file as is, if under 3 MB), uploads it and prints the id. With `--link` (one per file) it needs no key. Without it, the key comes from `NORTE_KEY`, else the `norte` server's `Authorization` header in `~/.claude.json` or `~/.codex/config.toml`; the address from `--base`, `NORTE_URL`, that config or, with `NORTE_KEY` set, the Claude Code plugin's settings. It never prints the key. `scripts/install-agent-setup.sh --apply` copies the skill, scripts included, to `~/.agents/skills/norte`, so agents in any project run `~/.agents/skills/norte/scripts/norte-upload.sh`. Re-run it after the skill changes.
- **Read:** `GET /api/attachments/:id` with the session cookie, an agent key or an OAuth access token (`Authorization: Bearer …`, the same as `/mcp`). It answers 404 for anything the caller can't see. OAuth apps need `read` for card images and `feedback` for note images. `get_card`, `check` and `feedback_read` list each image's id and absolute URL; `get_attachment` returns it as MCP image content.

### One-time upload links (#262)

An agent that signed in (OAuth) has no key to give to a shell. It calls the MCP tool `upload_link`, which returns links like `https://<your-norte>/api/attachments#nup_…` and the command to run. The code is `worker/upload-links.ts`; the table is `upload_links` (migration `0033`).

- **The part after `#` is the secret** (256 random bits). Programs never send it as part of an address. The helper, or the `curl` line in the reply, sends it as `Authorization: Bearer nup_…`. Norte stores only its SHA-256 and never logs it.
- **One upload, once, within 10 minutes.** One SQL `UPDATE` uses it up before the file is read, so two uploads at once can't both pass, and a refused upload needs a new link. It opens nothing but `POST /api/attachments`.
- **It belongs to the person and the app (or key) that asked.** The image is that person's, and counts on their daily limit, whoever sends it. When the link is used, Norte checks again that the app is still connected, with `write` or `feedback`. Revoking the app or key, or removing the person, deletes their links.
- **Every check in the cost guard still runs** on the upload. `upload_link` also says no early when uploads are off or a cap is reached.
- **Limit:** 60 links an hour per person, across all their agents (`LINKS_PER_HOUR`). The scheduler deletes rows after an hour.
- **What stays possible:** the link is in the agent's transcript and, while the command runs, in the machine's process list. Someone who takes it from there within 10 minutes, before it is used, can add one image to that person's unattached uploads. They can't read or attach anything.
- **Agents in a sandbox** that can't reach Norte from the shell can't use it. Tiny images still fit in the call as base64.
- **Check it for real:** `node scripts/mcp-oauth-check.mjs` (usage at the top of the file) signs in, gets a link, uploads with the helper, attaches the image and reads it back.

### Cost guard (images and R2)

Cloudflare has no hard spending cap for R2, so Norte is the cap. Every number is in `worker/attachments-quota.ts`, has a test in `worker/attachments-quota.test.ts` and `worker/attachments.test.ts`, and is checked on the server before anything is written to R2 (the app's checks are only for quick messages).

| Cap | Value | Why it keeps Norte at $0 |
|---|---|---|
| Storage | 5 GB in all (`SUM(size)` in D1, never an R2 list) | Free tier is 10 GB-month. Half leaves room for objects waiting to be cleaned up. |
| Uploads a month | 20,000 across everyone (UTC calendar month) | One upload is one `put` (Class A). Free is 1M a month: this is 2%. |
| Uploads a day | 200 for the admin, 30 for everyone else | Stops one person or a runaway agent from using the month in a day. |
| File size | 3 MB after resizing | The phone sends about 1600 px WebP (a few hundred KB). |
| Per item | 10 images on a note, comment, card or answer | Keeps a single send small. |
| R2 calls | one `put` per upload, one `get` per read the edge cache misses, `delete` for clean-up | Never `list` or `head` (Class A) or multipart in a request path. Deletes are free. |

- **An upload counts when the `put` is attempted**, even if it fails. Deleting an image never gives an upload back.
- **At a cap, uploads stop on their own** with a clear message in the app and in the MCP error: the monthly cap until the 1st (UTC), storage until images are deleted, the daily cap until tomorrow (UTC). Viewing keeps working.
- **Kill switch:** set `ATTACHMENTS_ENABLED` in `cloudflare.config.ts` to anything but `"true"` and deploy. Uploads are refused at once and the app hides the photo button; images already sent still load.
- **Reads:** the image is sent with `Cache-Control: private, max-age=31536000, immutable` and an `ETag`, so the phone keeps it and never asks twice. After the access check (never before) the Worker looks in the edge cache (`caches.default`, key `https://attachments.internal/<id>`, a host nothing routes to) and reads R2 only on a miss. Cloudflare documents the Cache API as working on custom domains; on `*.workers.dev` it may do nothing, which is fine: reads are already capped below.
- **Why reads can't run up a bill today:** Workers Free allows 100,000 requests a day, so at most about 3M image reads a month, under R2's 10M free Class B reads. **If Workers moves to the Paid plan, that daily limit goes away**, so add a read cap (per person per day, like uploads) before switching.
- **Clean-up:** the scheduler deletes upload links after an hour, uploads never attached after a day, and the images of notes deleted more than 30 days ago (rows and objects).
- **Alerts:** the account has budget alerts at $1 and $10. Settings → Usage (admin) shows storage used ("120 MB of 5 GB") and this month's uploads.

## Usage analytics (PostHog)

Norte can count which features get used, with PostHog (EU cloud, `eu.i.posthog.com`). It is **off until a key is set**: with no key the build never loads PostHog and sends nothing.

- **The key:** the PostHog project's API key (starts `phc_`; it's public by design, not a secret). It is a build-time variable, so set it where the production build runs: `cd app && VITE_POSTHOG_KEY=phc_... npm run deploy`, or put the line `VITE_POSTHOG_KEY=phc_...` in `app/.env.production.local` (git-ignored). Optional: `VITE_POSTHOG_HOST` to change the host.
- **Locally** it stays off unless you put the same variable in `app/.env.local`.
- **Dashboards:** https://eu.posthog.com, project "Norte" (Miguel creates it). Events are `page_view`, `card_answer`, `card_more_info`, `card_snooze` (with `from`: card, swipe or list), `card_decline`, `card_note`, `card_priority`, `swipe`, `quick_note`, `feedback_added`, `search`, `call_start`, `call_end`, `call_action` and `settings_changed`.
- **Privacy:** properties are ids, kinds and counts only. No card or note text, emails or names. Anonymous (no person profiles, no identify), autocapture and session recording are off.
- **Off switch:** Settings → Usage analytics. It is stored on the device (localStorage `norte.analytics`), and when off nothing loads or is sent.
- **Code:** everything goes through `track(event, props)` in `app/src/lib/analytics.ts`. `posthog-js` is a dynamic import, so the main chunk doesn't carry it.

## The Claude Code plugin (#260)

One install adds two things: the MCP server, which connects the agent to Norte, and the `norte` skill, which teaches it when to ask and when to check. The steps are in the [README](../README.md#connect-your-agent).

- **Files:** only `.claude-plugin/marketplace.json`. This repo is the marketplace, and its one entry points at `skills/norte`, so the skill has one source and only that folder is installed. There is no `plugin.json`: inside `skills/norte` it would be copied by the setup script to `~/.claude/skills`, where Claude Code would load it as a second plugin.
- **Address:** the `url` option, with `https://`. It has no default. Claude Code keeps it in `settings.json`. The plugin adds `/../../mcp`, which every URL parser shortens to `/mcp`, so an address pasted with a `/` or `/mcp` at the end works too. `claude mcp list` shows the long form. To change it: `/plugin configure norte@norte` in Claude Code. "URL is unset or invalid" means the `https://` is missing.
- **Sign-in:** OAuth, as [below](#connecting-claudeai-chatgpt-and-other-remote-mcp-clients-oauth-85). The plugin holds no key.
- **Names:** the server is `plugin:norte:norte`, the skill is `norte:norte`, and tools are `mcp__plugin_norte_norte__ask` and so on. Permission rules written for `mcp__norte__…` need the new names.
- **Versions:** none is set, so every commit on `main` counts as a new version. Updates aren't automatic by default. Run `claude plugin update norte@norte` and restart Claude Code (if it says "already at the latest version" just after a change, try again in a few minutes), or turn on auto-update for the marketplace in `/plugin` → Marketplaces.
- **Older Claude Code:** `--marketplace` in the terminal needs 2.1.292. Before that, run `claude plugin marketplace add miguelcorderocollar/norte`, then `claude plugin install norte@norte --config url=https://<your-norte>`.
- **No session-start hook:** the hook calls Norte with a key from `~/.claude.json`, and a sign-in leaves none there. With the plugin, the skill tells the agent to check at the start of a session.
- **Codex** can read this marketplace, but don't install the plugin there: Codex has no way to ask for the address, so the server gets a broken URL, and it doesn't find the skill. Use the README steps.
- **Try a change:** `claude plugin validate .`, then install from your checkout with a throwaway config: `CLAUDE_CONFIG_DIR=$(mktemp -d) claude plugin install norte --marketplace "$PWD" --config url=http://localhost:5173`.

### Images with the plugin

They work with the sign-in: the agent asks for a [one-time upload link](#one-time-upload-links-262) and the helper sends the file with it. No key is needed. If `NORTE_KEY` is set, the helper can still use it, with the address from the plugin.

### Moving to the plugin

For anyone who used `scripts/install-agent-setup.sh` or `claude mcp add`. Remove the old parts first:

```bash
claude mcp remove norte -s user     # the old server, and the key in it
rm ~/.claude/skills/norte           # a link to the skill; the copy in ~/.agents/skills stays for Codex
```

1. If you used `--with-hook`: delete `~/.claude/hooks/norte-session-start.sh` and its `SessionStart` entry in `~/.claude/settings.json`.
2. Install the plugin and sign in ([README](../README.md#connect-your-agent)).
3. Check: `claude mcp list` shows `plugin:norte:norte` and no plain `norte`, and `/skills` shows one Norte skill.
4. Revoke the old key in Settings → Agents, unless Codex or T3 Code still use it. Images don't need it.

If you skip the removal, Claude Code keeps using the old server with its key, hides the plugin's, and lists the skill twice. Codex isn't affected: leave its setup as it is. Don't run the setup script with `--apply` again on that machine, because it adds the Claude Code parts back. To update the skill for Codex, copy `skills/norte` to `~/.agents/skills/` again.

## Connecting Claude.ai, ChatGPT and other remote MCP clients (OAuth, #85)

Sign-in (OAuth) is the main way to connect an agent, and the one the welcome tour and Settings → Agents show first (#210). Claude Code: [the plugin](#the-claude-code-plugin-260), or only the server with `claude mcp add --scope user --transport http norte https://<your-worker>/mcp`, then `/mcp` → norte → Authenticate. Codex: `codex mcp add norte --url https://<your-worker>/mcp`, then `codex mcp login norte`. Bearer keys (Settings → Agents → Keys) still work, for agents that can't sign in.

**Connect:** in the app, add a custom connector with `https://<your-worker>/mcp` (no key). The app discovers the rest, registers itself, and opens Norte's sign-in (the same GitHub or magic-link sign-in, so `ALLOWED_GITHUB` and `ALLOWED_EMAILS` still decide who gets in). Then a consent screen asks which of three scopes to grant:

| Scope | Tools |
|---|---|
| `read` | `check`, `get_card`, `list_cards`, `search`, `decisions`, `projects`, `get_attachment` |
| `write` | `ask`, `ack`, `link`, `update_card`, `add_context`, `withdraw`, `reopen`, `set_project`, `upload_link` |
| `feedback` | `feedback_threads`, `feedback_read`, `feedback_reply`, `feedback_status`, `feedback_update`, `upload_link` |

`upload_link` needs `write` or `feedback`; either is enough. A tool without its scope answers with an error that names the scope. Feedback stays behind `feedback` everywhere: without it, `check`, the 📬 footer, `search` and a card's relations show none, and `link` and `ask` refuse feedback items. The map is `TOOL_SCOPE` in `app/shared/model.ts`; a new tool can't register without an entry.

**Disconnect:** Settings → Connected apps → Revoke. It deletes the app's consent and tokens, and `/mcp` checks the consent on every call, so the app stops at once, not when its access token (1 hour) expires. Each call also uses only the scopes in both the token and the current consent, so reconnecting with fewer scopes narrows tokens issued before. Without `read`, write tools confirm with the card number and don't print the card. Last used is written at most once a minute.

**How it works:** Better Auth's `mcp` plugin (`@better-auth/mcp`, on `@better-auth/oauth-provider` and the `jwt` plugin) in `worker/auth.ts`. OAuth 2.1 with PKCE (S256 only) and open dynamic client registration; tokens are ES256 JWTs bound to `<origin>/mcp`, refresh tokens last 90 days and the app always gets `offline_access` so it doesn't sign in hourly. Discovery: `/.well-known/oauth-protected-resource/mcp` and `/.well-known/oauth-authorization-server/api/auth` (both reach the Worker first: `runWorkerFirst` in `cloudflare.config.ts`). The signing keys live in D1 (`jwks`), encrypted with `BETTER_AUTH_SECRET`, so there's no new secret. Tables are in `migrations/0019_mcp_oauth.sql`. Registration is open because that's how these apps connect; a registered app can do nothing until the signed-in person approves it, and the scheduler deletes clients nobody approved after a day (never one that was approved and later revoked). To keep a script from spending the free plan's daily D1 writes, registration answers 429 once 200 unapproved clients registered in the last 24 hours (`MAX_UNAPPROVED_CLIENTS` in `worker/connections.ts`); an isolate that saw it full refuses for 15 minutes without asking D1 again. If Claude.ai ever can't connect with a 429, that cap is why: it clears as the sweep removes day-old clients. A client name over 200 characters is refused, and names are cut to 60 on screen. Better Auth is built once per isolate (the signing keys are cached with it), so a token check doesn't read D1 for keys. It's a lazy import: bearer-key calls and the app's API never load it.

**Things to know:**
- Removing someone from `ALLOWED_GITHUB` or `ALLOWED_EMAILS` stops new sign-ins but **doesn't cut OAuth connections that already exist**. To cut everything at once, remove them in Settings → People (that revokes their sessions, keys and connected apps).
- Changing `BETTER_AUTH_SECRET` makes the stored signing keys unreadable. Delete the rows in the `jwks` table (`DELETE FROM jwks`) and Better Auth makes a new key on the next token; apps then sign in again. The same secret change also signs everyone out.
- Clickjacking: `app/public/_headers` sets `X-Frame-Options: DENY` and `frame-ancestors 'none'` on every page Workers Assets serves. The dev server doesn't apply it; after a deploy, `curl -sI https://<worker>/oauth/consent` should show both.

**Check it locally:** with `DEV_MODE=false` and `ALLOWED_EMAILS=tester@example.com` in `.dev.vars`, run `npm run dev -- --port 5199 > dev.log 2>&1 &`, then `node scripts/mcp-oauth-check.mjs http://localhost:5199 dev.log tester@example.com`. It walks discovery, registration, sign-in, PKCE authorize, consent, token, a tool call, refresh, revoke and a bearer key, and a reconnect with fewer scopes (26 checks).

## Backups and the search index

Search uses an FTS5 virtual table (`search_index`, migration `0006_search.sql`). D1 can't export a database that has virtual tables (https://developers.cloudflare.com/d1/best-practices/import-export-data/). To export: drop the index and its triggers first, export, then recreate them by re-running the SQL in `0006_search.sql` (it also refills the index from the data). The index holds nothing that isn't in the other tables. Migrations that rebuild a table with search triggers on it must recreate those triggers.

## Health check

`scripts/health.sh` reads the last 24 hours of Worker and D1 use with the `cf` CLI and its existing login (read only, no tokens). Run it at session start and after each deploy.

It prints requests, errors, CPU p50 and p99 against the free plan's 10 ms limit, exceeded-CPU counts, and D1 rows read and written against the free daily limits. It exits 2 and prints "Needs attention" when:

- the error rate is above 1%,
- any request exceeded CPU or resources,
- D1 rows read are above 4.5M a day (free limit 5M),
- D1 rows written are above 90k a day (free limit 100k).

A CPU p99 above 10 ms is only printed as a note. Sign-ins and AI calls run longer than that, and the free plan hasn't cut any off. A request that is cut off shows as "exceeded", which does count (#83, 2026-12-15).

When it exits 2, the coordinator makes a Norte card for Miguel (`only_you`) with the numbers and the options (slim the hot path, or Workers Paid at $5/month). Thresholds live at the top of the script. Numbers come from `cf sql query` (`events.workersInvocations`) and `cf d1 insights`.

## CPU per route (local)

Norte's traffic is light, so most requests land on a new isolate and pay its first-use costs. Two benches measure per-route CPU on the built Worker, cold (first request in a new isolate) and warm. Compare before and after a change; the absolute numbers aren't Cloudflare's.

```bash
cd app && npm run build
node scripts/cpu-bench/workerd.mjs                    # workerd (Miniflare), CPU from a V8 profile, I/O excluded
node scripts/cpu-bench/bench.mjs all                  # Node, D1 time subtracted; faster, less faithful
BENCH_ROUTES="home,mcp check" node scripts/cpu-bench/workerd.mjs   # some routes only
BENCH_PROF=/tmp/prof node scripts/cpu-bench/workerd.mjs            # also save each route's cold profile
```

What keeps it low (#83): the API checks sessions without Better Auth, Better Auth is a lazy import, `/mcp` checks an ordinary OAuth access token itself (`worker/oauth-token.ts`: ES256 with WebCrypto and the `jwks` table, anything unusual goes to Better Auth) and answers the no-token and expired-token 401s and the two `/.well-known` discovery documents without it (`worker/oauth-metadata.ts`; tests compare each answer with Better Auth's, so an upgrade that changes them fails the tests), `initialize` builds the server with one tool, the router has no build step (`LinearRouter`), MCP tool schemas and the `tools/list` answer are built once per isolate and a `tools/call` registers only its tool, `/api/home` and `check` read in one D1 batch, `ask`'s duplicate check reads titles only, and the scheduler reads cards only when a notification is due. Two habits: each D1 query costs Worker CPU too (the binding runs in the isolate), so batch reads; and the first `Intl.DateTimeFormat` in an isolate costs about 5 ms, so only read local time (`localParts`) when the answer matters.

## CI

`.github/workflows/ci.yml` runs on every pull request and on pushes to `main`. In `app/` it runs `npm ci`, `npm run typecheck`, the Worker `tsc`, `npm run lint`, `npm test` and `npm run build`. It needs no secrets. `npm run gate` checks the same things locally.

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
| `skills/norte/scripts/norte-upload.sh` | Uploads an image for an agent and prints its id, for `attachment_ids` (also `scripts/norte-upload.sh`). |

**Feedback titles (#20):** each feedback note gets a short title from `TITLE_MODEL` (`app/worker/titles.ts`) through OpenRouter, in the background; the first words show until it arrives. Without `OPENROUTER_API_KEY` the first words stay. To title notes that have none, run `curl -X POST "localhost:5173/api/dev/backfill-titles?limit=10"` and repeat with `&after=<next>` until `next` is null. The route is dev only. For production it needs `TITLE_BACKFILL=true` set on purpose (Miguel's yes), then unset again.

**Note tags (#107):** each of Miguel's notes gets one tag (bug, idea, ui, task, question) from Jev (`typesafe/jev-1.14`, `app/worker/tags.ts`) on OpenRouter's alpha decisions API, in the background. It uses the same `OPENROUTER_API_KEY` as titles (no separate key). Below 0.6 probability the note stays untagged, and a tag Miguel sets (or clears) is never overwritten. To tag old notes: `curl -X POST "localhost:5173/api/dev/backfill-tags?limit=10"`, repeat with `&after=<next>` until `next` is null. Same gate as the title backfill (`TITLE_BACKFILL=true` in production, on purpose, then unset).
