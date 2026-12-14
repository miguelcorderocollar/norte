# Contributing

Thanks for looking. Norte is in its building stage: it changes fast, and most of the code is written by agents working from GitHub issues. That shapes how to help.

## Start with an issue

- **Found a bug or have an idea?** [Open an issue](https://github.com/miguelcorderocollar/norte/issues/new/choose). Short is fine.
- **Want to change code?** Open or pick an issue first and say what you plan. Work moves quickly here, and an issue is how we avoid two people (or a person and an agent) building the same thing.
- **Security problems** go through [SECURITY.md](SECURITY.md), not a public issue.

## Run it and check it

```bash
cd app
npm install
npm run dev     # http://localhost:5173, local database, no sign-in
npm run seed    # in another terminal: demo data for every screen
npm run gate    # types, lint, tests and the build. Run it before a pull request
```

`npm run check` is the same without the build, and takes a few seconds. More in [docs/RUNNING.md](docs/RUNNING.md).

## Pull requests

- One issue, one branch, one pull request. Branch names look like `feat/12-tracker-links`.
- Say what changed and how you checked it. For anything you can see, add a screenshot at phone width (390 px), light and dark: `npm run shot -- /cards` takes them.
- Keep it small. A small pull request gets merged; a large one waits.
- Use demo data in screenshots and tests. No real names, emails or project content.

## How the code should feel

- **Fast.** Every action updates the screen at once and syncs in the background. No spinners for normal actions.
- **Plain.** Short sentences in the UI, docs and issues. No filler words.
- **On brand.** shadcn/ui on Base UI, semantic colour tokens, one thing per screen. The rules are in [docs/brand.md](docs/brand.md).

[AGENTS.md](AGENTS.md) is the full guide that agents follow on this repo. It's worth a read if you use a coding agent to contribute.

## License

By contributing, you agree that your work is released under the [MIT License](LICENSE).
