# Contributing

Thanks for helping. This is an unofficial fan project; contributions come through pull requests. Everyone
taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

## Getting set up

Follow [Getting started](README.md#getting-started), then run the dev servers:

```sh
npm run dev:all      # API on :5176 (restarts on edits), client on http://commander.localhost:5173
```

Play on the live server (`npm start`) and change code on dev; a dev restart ends dev games
([Live and dev servers](README.md#live-and-dev-servers)).

## Making a change

1. Open an issue first for anything larger than a small fix, so we agree on the approach.
2. Branch from `main`. Keep each pull request to one change.
3. Before you push:

   ```sh
   npm run typecheck
   npm test
   ```

   CI runs the same checks on Node 22 and 24, with the prebuilt engine, and builds the client, and again on
   Windows with a live-server smoke test and an installer dry run. Changes to the launcher, setup or
   `install.ps1` also get a run through [docs/windows-test.md](docs/windows-test.md) on a Windows PC before release.
4. Add a line under `## Unreleased` in [CHANGELOG.md](CHANGELOG.md) for anything a player or maintainer
   would notice.
5. Open a pull request that says what changed and how you checked it. Screenshots help for UI changes.

## Ground rules

These come from [CLAUDE.md](CLAUDE.md) and the [architecture decisions](docs/adr/README.md):

- Never implement game rules. The engine decides what is legal; the app shows engine state and sends actions.
- Physics on the board is cosmetic. It never changes game state.
- Draw the board with PixiJS sprites; use DOM only for menus and panels.
- Scryfall: send a User-Agent and Accept header, prefer bulk files, cache 24 hours or more, keep card
  endpoints to about 2 requests per second, never crop or watermark card images.
- AI brains, prompts and inference settings live in `config/ai/`, not in code. Models only pick among the
  engine's legal options.
- Do not edit the vendored engine under `engine/`. Engine changes go upstream to phase.rs; a new engine
  build is pinned in `engine.version`.
- Never commit secrets, `.env` files, `data/` or SQLite files.

## Code style

- TypeScript strict. Small modules with one job each.
- Comments say why, not what. No emoji or em dashes in docs or comments.
- New logic with branches (parsers, log shaping, AI fallbacks) gets a unit test next to it
  (`*.test.ts`, run by `node:test` through `tsx`).

## Architecture decisions

A change that alters one of the decisions in [docs/adr/](docs/adr/README.md) adds a new ADR (or marks the
old one superseded) in the same pull request.

## Reporting bugs

Open an issue with the bug report form: what you did, what you expected and what happened. Include the app version (the
release tag or `git rev-parse --short HEAD`), the engine build (`engine.version`), your OS, and the seed or
deck list if a game misbehaved. Server logs can be captured with `OTEL_LOGS_EXPORTER=console npm start`.

## License

By contributing you agree that your contribution is released under the repository's
[MIT-0 license](LICENSE).
