# MTG Commander Sim

Play four-player Magic: The Gathering Commander on your own machine, against AI opponents, with your own
decks. Free, local, and unofficial.

- Paste a decklist (Moxfield, Arena, MTGO or Archidekt text) or import a Commander precon from the last 12 months.
- The table is drawn with PixiJS in the spirit of MTG Arena's match screen. Drag cards to play them and hover to zoom.
- Rules are enforced by the [phase.rs](https://github.com/phase-rs/phase) engine. This project does not
  implement its own rules.
- AI seats use the engine's heuristic AI. On big decisions they can ask Claude Haiku to pick among the
  engine's legal options.

## Requirements

| Tool | Why |
|---|---|
| Node.js 22.13 or newer | server, client, built-in `node:sqlite` |
| git, curl, jq | engine checkout and card-data download |
| [rustup](https://rustup.rs) | builds the rules engine; its pinned nightly toolchain installs itself |
| ~16 GB free disk | engine build (~15 GB) plus card data (~1.4 GB) |

It runs on macOS and Linux. On Windows, use WSL.

Optional, for LLM-assisted opponents:
- [Claude Code](https://claude.com/claude-code), signed in. This is the default backend and uses your Claude subscription.
- Or an Anthropic API account (`ant auth login`, or set `ANTHROPIC_API_KEY`).

## Getting started

```sh
git clone <this repo> mtg-commander-sim
cd mtg-commander-sim
npm run setup      # checks tools, installs packages, downloads card data, builds the engine
npm run dev:all    # API on 127.0.0.1:5174, app on http://localhost:5173
```

The first `npm run setup` takes a while. Most of the time goes into compiling the engine, which takes
20 minutes or more depending on the machine. Rerunning it skips the steps that are already done.
Run `npm run setup -- --check` to check the prerequisites only.

In the app:

1. **Precons**: import a few recent Commander precons, or go to **Decks** and paste your own list.
2. **New game**: pick a deck for each of the four seats and choose *Play seat 1* or *Watch 4 AIs*.
3. Play. Glowing cards can be played: drag one onto the battlefield or click it. Hover over any card
   to read it. `Space` passes priority.

## AI opponents

The engine's AI plays every AI seat. For casting, attacking, blocking and targeting decisions it can
also ask Claude, which may only choose among the engine's legal options. If Claude is unavailable or
slow, the engine's choice is used.

| Variable | Default | Meaning |
|---|---|---|
| `LLM_BACKEND` | `cli` | `cli` uses the local `claude` CLI (subscription), `api` uses the Anthropic API, `off` uses the engine AI only |
| `LLM_MODEL` | `haiku` / `claude-haiku-5-5` | model for the chosen backend |
| `LLM_MAX_CALLS_PER_GAME` | `120` | budget per game; after that the engine decides alone |
| `LLM_TIMEOUT_MS` | `15000` | per-decision timeout |
| `AI_DIFFICULTY` | `Medium` | phase.rs AI level |
| `AI_STEP_MS` | `250` | pause between AI actions while someone is watching |
| `GAME_IDLE_MS` | `600000` | how long an abandoned game is kept before its engine is freed |
| `PORT` | `5174` | API port (Vite proxies `/api` and `/ws` to it) |
| `ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | browser origins allowed to call the API |

Example: `LLM_BACKEND=off npm run dev:all`.

## Commands

| Command | What it does |
|---|---|
| `npm run setup` | first-time setup (see above) |
| `npm run dev:all` | API server and Vite dev server together |
| `npm run dev` / `npm run dev:server` | either one alone |
| `npm run typecheck` | TypeScript checks for client and server |
| `npm test` | unit tests; the engine integration test runs once the engine is built |
| `npm run build` | production build of the client into `dist/` |
| `npm run fetch:scryfall` / `npm run import:cards` | refresh card data (`REFRESH=1 npm run setup` does both) |
| `npm run build:engine` | clone and build phase.rs at the pinned commit (`PHASE_COMMIT` to override) |
| `node --stack-size=60000 --import tsx scripts/spike-run.mts [seed]` | headless all-AI game, an engine smoke test |

## Project layout

```
server/            Node API + WebSocket server
  index.ts         HTTP routes
  games.ts         game sessions, AI turn loop, sockets
  engine/          engine-neutral adapter (adapter.ts) and the phase.rs worker
  ai/              LLM advisor backends (Claude Code CLI, Anthropic API)
  cards/           Scryfall bulk import, name lookup, image cache
  decks/           decklist parser, Commander validation, storage, MTGJSON precons
src/               browser client
  render/          PixiJS board, card sprites, cosmetic physics
  ui/              DOM screens (decks, precons, new game, game panel)
db/schema.sql      SQLite schema (applied on startup)
scripts/           setup, data download, engine build, smoke test
docs/              research notes and the engine decision record
data/, engine/     created by setup; not committed
```

`CLAUDE.md` lists the architecture rules: no home-grown rules engine, engine state is the source of truth,
physics is cosmetic only.

## Troubleshooting

- **"phase.rs engine not built"**: run `npm run build:engine`.
- **Precons list is empty or fails**: it comes from MTGJSON and is cached for a day. Offline, the last
  cached copy is used.
- **Opponents never consult the LLM**: check `claude -p "hi"` works in a terminal, or use
  `LLM_BACKEND=api`. The game log shows "LLM unavailable" when a call fails.
- **"origin not allowed"**: you opened the app from a host or port that isn't in `ALLOWED_ORIGINS`.
- **Engine build fails on wasm-bindgen**: the script installs the exact `wasm-bindgen-cli` version
  from the engine's `Cargo.lock`. Make sure `~/.cargo/bin` is on your `PATH`.

## Data sources and credits

- Card data and images come from [Scryfall](https://scryfall.com). Images are cached locally and shown
  unmodified.
- Precon decklists come from [MTGJSON](https://mtgjson.com).
- The rules engine is [phase.rs](https://github.com/phase-rs/phase) (MIT OR Apache-2.0).

This is unofficial Fan Content permitted under the Wizards of the Coast Fan Content Policy. It is not
approved or endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast.
©Wizards of the Coast LLC. Magic: The Gathering is a trademark of Wizards of the Coast.

## License

The code in this repository is released under [MIT-0](LICENSE) (MIT No Attribution). That covers this
project's source only. Card data, card images and Magic: The Gathering names and symbols belong to
their owners and are not licensed by this repository.
