# Security

## Reporting a problem

Please report security problems privately, not in a public issue.

Use GitHub's private vulnerability reporting: open the repository's **Security** tab and choose **Report a vulnerability**, or go straight to [the form](https://github.com/miguelcorderocollar/norte/security/advisories/new). Only the maintainer sees the report.

Say what you found, how to reproduce it, and what someone could do with it. You'll get a reply there. Please give us time to fix it before you share it.

## What counts

Norte holds people's questions, answers and notes, and lets agents act for them through keys and OAuth. Reports are most useful about:

- Sign-in, sessions, invites and shared projects: seeing or answering what isn't yours.
- The MCP endpoint, agent keys and OAuth scopes.
- Anything that leaks secrets or lets one person's data reach another.

## Versions

There are no releases yet. Fixes land on `main`. If you host your own Norte, pull and redeploy to get them.

## If you host your own

- Never set `DEV_MODE` to `true` in production. It turns sign-in off.
- Keep `app/.dev.vars` and your secrets file out of git.
- Changing `BETTER_AUTH_SECRET` signs everyone out. See [docs/RUNNING.md](docs/RUNNING.md).
