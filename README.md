<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="design/brand/logo-dark.svg">
    <img src="design/brand/logo-light.svg" alt="Norte" height="64">
  </picture>
</h1>

<p align="center"><strong>Agents get lost. This is the direction.</strong></p>

<p align="center">
  A phone-first inbox where your AI agents' questions wait for you.<br>
  You answer in seconds, and the answer goes back to the agent through MCP.
</p>

<p align="center">
  <a href="https://github.com/miguelcorderocollar/norte/actions/workflows/ci.yml"><img src="https://github.com/miguelcorderocollar/norte/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-0B6A8C" alt="MIT license"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.webp">
    <img src="docs/readme/hero-light.webp" alt="Three Norte screens: the list of cards, one question with the agent's pick ready to tap, and Home showing what is blocking" width="800">
  </picture>
</p>

Coding agents stop to ask things. The question sits in a terminal, a thread or a board until you find it, and the work waits. Norte gives those questions one place, with enough context to answer from your phone, and gets the answer back to whatever asked.

Nothing has to stay running. The agent asks and carries on with other work. Every card says what the agent will do if you don't answer, so an unanswered question never stops anything for good.

> **Want to use it?** Norte is open source, and you [run your own](#self-host-on-cloudflare) on Cloudflare. The one I run is personal, and access is by invite. If you'd like to try it before setting up yours, [get in touch](https://miguelcorderocollar.com/#contact).

## What it does

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/focus-dark.webp"><img src="docs/readme/focus-light.webp" alt="One card: a question, three choices and the agent's pick" width="24%"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/cards-dark.webp"><img src="docs/readme/cards-light.webp" alt="The list of cards, grouped by project" width="24%"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/home-dark.webp"><img src="docs/readme/home-light.webp" alt="Home, starting with what is blocking" width="24%"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/notes-dark.webp"><img src="docs/readme/notes-light.webp" alt="A thread of notes with their statuses" width="24%"></picture>
</p>

- **Answer with one tap.** A card has the question, why it matters, the choices and the agent's pick. Tap to agree, choose another, type, or talk.
- **Everything that waits, in one list.** Cards are grouped by project, with what's blocking first. Snooze what can wait. Decline what isn't worth your time.
- **See what is holding work up.** Home starts with what's blocking, then each project and how many decisions wait.
- **Notes go the other way.** Noticed something? Leave a note. Agents read it, reply, and mark it done.
- **Quiet by default.** A push for what blocks work. The rest arrives as a digest, at the times you choose.

Also: voice notes that Norte writes down, voice calls to go through your cards out loud, shared projects and search. Audio is never kept.

## How it works

```mermaid
sequenceDiagram
    participant A as Agent
    participant N as Norte
    participant Y as You
    A->>N: ask (over MCP): question, choices, pick, default
    Note over A: carries on with other work
    N->>Y: a card, and a push if it blocks work
    Y->>N: tap, type or talk
    A->>N: check (over MCP)
    N->>A: your answer
    Note over A: acts on it, then ack
```

1. **An agent asks.** It sends a card through the MCP server: the question, why it matters, what it would choose, and what it will do if you don't answer.
2. **You answer.** On your phone or at your desk, when it suits you.
3. **The work carries on.** The agent picks up your answer at its next check. If you never answer, the card's default applies.

The MCP server has a few tools: `ask`, `check`, `ack`, `get_card`, `list_cards`, `search`, `decisions`, and a set for notes. The [norte skill](skills/norte/SKILL.md) teaches agents when to ask, how to write a card you can answer in seconds, and when to check for answers.

## Connect your agent

Use the address of your own Norte (see [Self-host](#self-host-on-cloudflare)). Agents connect by sign-in (OAuth), and you choose what each one may do: read, write, notes.

### Claude Code: install the plugin

The plugin has two parts. The **MCP server** connects the agent to your Norte. The **`norte` skill** teaches it when to ask you and when to check for answers.

Run these in your terminal, with your own address (no `/` at the end):

```bash
claude plugin install norte --marketplace miguelcorderocollar/norte --config url=https://<your-norte>
claude mcp login plugin:norte:norte
```

The second command opens Norte in your browser: sign in and allow access. Then start a new Claude Code session and say "check Norte".

- **Inside Claude Code instead:** `/plugin install norte --marketplace miguelcorderocollar/norte`. It asks for the address. Then `/mcp` → `plugin:norte:norte` → Authenticate.
- **Images:** agents can only upload screenshots with a key, because the upload helper can't use the sign-in. Everything else works without one. [How to add a key](docs/RUNNING.md#images-with-the-plugin).
- **Already set Norte up another way?** [Move over](docs/RUNNING.md#moving-to-the-plugin) so you don't end up with it twice.

### Codex

Codex plugins can't ask for your address, so the server and the skill are added separately. The first command opens Norte's sign-in; the rest copy the skill.

```bash
codex mcp add norte --url https://<your-norte>/mcp
git clone --depth 1 https://github.com/miguelcorderocollar/norte.git
mkdir -p ~/.agents/skills && cp -r norte/skills/norte ~/.agents/skills/
```

### Other agents

**Claude, ChatGPT and any other MCP client:** add a custom connector with the URL `https://<your-norte>/mcp`. The client finds the rest and opens Norte's sign-in.

**Agents that can't sign in** use a key: create one in Settings → Agents and send it as an `Authorization: Bearer <key>` header. To set up Claude Code and Codex with a key and the skill in one go, run `scripts/install-agent-setup.sh https://<your-norte> <key>` from a clone. It only prints what it would do until you add `--apply`. Don't use it together with the plugin.

More detail: [the plugin](docs/RUNNING.md#the-claude-code-plugin-260) and [connecting MCP clients](docs/RUNNING.md#connecting-claudeai-chatgpt-and-other-remote-mcp-clients-oauth-85).

## Self-host on Cloudflare

Norte is one Cloudflare Worker with a D1 database and an R2 bucket for images. It is built to stay within Cloudflare's free plan. Each person or team runs their own, with their own data and keys.

1. **Make the config yours.** In [`app/cloudflare.config.ts`](app/cloudflare.config.ts):
   - `ALLOWED_GITHUB`: your GitHub login. It has mine, so change it, or you can't sign in and I can.
   - `EMAIL_FROM`: a sender on your own domain, if you want sign-in by email.
   - `ATTACHMENTS`: images need R2, and Cloudflare asks for a payment method to turn it on, even for free use. To skip images, delete this line.
2. **Create a GitHub OAuth app** (GitHub → Settings → Developer settings → OAuth Apps). Its callback is `https://<your-norte>/api/auth/callback/github`. Your address is `norte.<your-subdomain>.workers.dev`; the subdomain is in the Cloudflare dashboard, under Workers.
3. **Collect the secrets** in a JSON file that you keep out of git:

   | Secret | What it is |
   | --- | --- |
   | `BETTER_AUTH_SECRET` | `openssl rand -base64 32` |
   | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | From the OAuth app |
   | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_JWK` | Push keys: `npm run vapid` |
   | `DEV_MODE` | `false`. Never `true` in production: it turns sign-in off |
   | `DEV_MCP_TOKEN` | Any random string. It does nothing unless `DEV_MODE` is `true` |
   | `ALLOWED_EMAILS`, `RESEND_API_KEY` | Sign-in by email link, with [Resend](https://resend.com) |
   | `OPENROUTER_API_KEY` | Voice notes, and titles and tags for notes |
   | `OPENAI_API_KEY` | Voice calls |

   The last three rows are for optional features, and the model keys are the only part that can cost money. The Worker declares every secret, so keep them all in the file and leave the ones you don't use empty.

4. **Deploy.**

   ```bash
   cd app
   npm install
   npm run build
   npx cf deploy --provision --secrets-file <your-secrets.json>
   ```

   The first deploy asks a question or two, so run it in a terminal. It creates the database, and migrations apply themselves.

5. **Sign in** at your Worker's address, add it to your phone's home screen, and [connect your agent](#connect-your-agent).

Every step in full, with sign-in, people and shared projects, backups and the health check: [docs/RUNNING.md](docs/RUNNING.md#deploying-to-cloudflare).

## Run locally

No accounts or keys needed, only a recent Node (CI runs on 26).

```bash
git clone https://github.com/miguelcorderocollar/norte.git
cd norte/app
npm install
npm run dev     # http://localhost:5173, with a local database and no sign-in
npm run seed    # in another terminal: demo data for every screen
```

`npm run dev` creates `app/.dev.vars` from [`.dev.vars.example`](app/.dev.vars.example) the first time. To try the MCP server against it:

```bash
claude mcp add --transport http norte-dev http://localhost:5173/mcp --header "Authorization: Bearer norte-dev-token"
```

`npm run check` runs types, lint and tests. `npm run gate` adds the build.

## Tech stack

React 19, Vite, Tailwind 4 and shadcn/ui on Base UI for the app, which installs as a PWA. Hono on a Cloudflare Worker with D1, Better Auth and the MCP TypeScript SDK behind it.

## Project status

Norte is in its building stage: it works and is used every day, and it changes fast. Expect rough edges and breaking changes. There are no releases yet, so `main` is the version.

It is built in the open, mostly by agents, and with Norte itself. The agents working on this repo ask their questions through Norte cards, pick up the answers, and work through the notes left for them. [AGENTS.md](AGENTS.md) is the guide they follow.

Ideas and bug reports are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).

## How it was built

- [docs/VISION.md](docs/VISION.md): what Norte is for, and how it should feel.
- [docs/DECISIONS.md](docs/DECISIONS.md): what's decided and what's built.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the parts fit, with diagrams in [docs/diagrams/](docs/diagrams/).
- [docs/RUNNING.md](docs/RUNNING.md): running, deploying, and the toolkit agents use for checks and screenshots.
- [docs/brand.md](docs/brand.md): the logo, colours, type and layout rules.
- Background: [research](docs/RESEARCH.md), [options](docs/OPTIONS.md), [plan](docs/PLAN.md), [assumptions](docs/ASSUMPTIONS.md).

The name comes from the Spanish *perder el norte*: to lose your bearings.

## License

[MIT](LICENSE)
