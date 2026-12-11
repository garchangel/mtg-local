# MTG Commander Sim

Play four-player Magic: The Gathering Commander on your own machine, against AI opponents, with your own
decks. Free, local, and unofficial.

- Paste a decklist (Moxfield, Arena, MTGO or Archidekt text), fetch one by Archidekt link, or import a Commander
  precon from the last 12 months. Edit decks later; a Maybeboard section is kept but not played.
- Per deck: the engine's Commander bracket estimate, popular cards for the commander (EDHREC) and combos the deck
  has or is one card away from (Commander Spellbook). Both sources are unofficial and cached for a week.
- The table is drawn with PixiJS in the spirit of MTG Arena's match screen. Drag cards to play them and hover to zoom.
- Rules are enforced by the [phase.rs](https://github.com/phase-rs/phase) engine. This project does not
  implement its own rules.
- Each AI seat gets its own brain (engine only, engine + Claude Haiku, or a local Qwen model through
  Ollama), play style and skill level. Brains and prompts are plain files in `config/ai/`.

## Requirements

| Tool | Why |
|---|---|
| Node.js 22.13 or newer | server, client, built-in `node:sqlite` |
| git, curl | repository and card-data download |
| [GitHub CLI](https://cli.github.com), signed in (`gh auth login`) | downloads the prebuilt rules engine (about 60 MB) from this invite-only repo |
| ~1 GB free disk | card database (~230 MB), engine (~400 MB), image cache |

It runs on macOS and Linux. On Windows, use WSL.

Without the GitHub CLI, setup builds the engine from source instead. That needs
[rustup](https://rustup.rs) and `jq`, 20 minutes or more, and ~15 GB of disk. `BUILD_ENGINE=1 npm run setup`
forces it.

Optional, for model-assisted opponents (setup works without them; the menu disables what's missing):
- [Claude Code](https://claude.com/claude-code), signed in: the *Engine + Haiku* brain, using your Claude subscription.
- [Ollama](https://ollama.com) with `ollama pull qwen3.5:9b`: the local *Qwen* brain and table talk. Free and offline.
- Or any local server with the OpenAI chat API ([LM Studio](https://lmstudio.ai), llama.cpp `llama-server`): the *Local* brain,
  using whatever model the server has loaded. Set `OPENAI_BASE_URL` if it is not LM Studio's default port.

## Getting started

You need access to the repository on GitHub first (it is invite-only).

```sh
gh auth login                  # once, if you haven't
gh repo clone garchangel/mtg-local mtg-commander-sim
cd mtg-commander-sim
npm run setup                  # checks tools, installs packages, downloads card data and the engine
npm start                      # then open http://127.0.0.1:5174
```

The first `npm run setup` takes a few minutes, mostly the card data download and import. Rerunning it skips
steps that are already done. `npm run setup -- --check` checks the prerequisites only. To update later:
`git pull && npm run setup`.

Card data defaults to Scryfall's `oracle_cards` (one printing per card). For the exact printing art of precons
and pasted set codes, use every printing instead: `CARD_DATA=default_cards REFRESH=1 npm run setup`
(81 MB download, ~750 MB database).

In the app:

1. **Precons**: import a few recent Commander precons, or go to **Decks** and paste your own list.
2. **New game**: pick a deck for each of the four seats and choose *Play seat 1* or *Watch 4 AIs*.
3. Play. Glowing cards can be played: drag one onto the battlefield or click it. Hover over any card
   to read it. Keys: `Space` passes priority or takes the highlighted choice, `Enter` passes the turn
   (or confirms attackers and blockers), `Shift+Enter` passes to your next turn, `Esc` closes menus or
   clears a half-built attack, `1`-`9` pick the nth button or menu entry, `Z` takes back your last action
   (until another player acts), `F` toggles full control.
4. When the game ends, **Rematch** starts the same decks and seats again. Past games are listed on **New game**.

## AI opponents

The new-game screen sets three things per AI seat:

- **Brain**: who makes the contested decisions (casting, attacking, blocking, targeting).
  - *Engine only*: the phase.rs heuristic AI. Fastest, no model calls. A local model writes occasional
    table talk in the background if Ollama is running; the moves never wait for it.
  - *Engine + Haiku*: Claude Haiku sees the engine's preferred move and may agree or override.
  - *Qwen (local, independent)*: `qwen3.5:9b` through Ollama decides without seeing the engine's pick.
    Free and offline, about 5 s per decision on an Apple M-series laptop.
  - *Local model server*: the same, through LM Studio, llama.cpp or another OpenAI-compatible server.
- **Style**: the persona the model plays to (aggressive, political, controlling, combo).
- **Skill**: the engine AI level, from Very easy to cEDH.

A model can only choose among the engine's legal options. A bad, late or missing answer falls back to the
engine's move, so AI seats never play illegally. When the game ends, the log sums up how often each brain was
asked and how often it overrode the engine.

### Customizing brains and prompts

Everything about how AI seats think lives in `config/ai/` (see `config/ai/README.md`):

- `brains.json`: each brain's backend (`cli`, `api`, `ollama`, `off`), model, timeout, call budget,
  sampling options, whether it sees the engine's pick, and which decision kinds it is asked about
  (`askOn`). Fewer kinds means faster games and fewer tokens.
- `prompts/*.md`: the system and user prompt templates, with `{{placeholders}}`.

Edits apply to the next game without restarting the server. Add a brain by adding an entry; it shows up
in the menu. Keep your own changes in `config/ai/brains.local.json` and `config/ai/prompts/local/`: they are
git-ignored and merged over the shipped files, so updates never conflict with them.

### Local model setup (optional)

```
brew install ollama
brew services start ollama
ollama pull qwen3.5:9b
```

`qwen3.5:9b` is the default; `qwen3.5:4b` is a faster fallback (set `model` in
`brains.json`). Leave thinking off (`"think": false`): with it on, one decision took minutes.

### Environment

| Variable | Default | Meaning |
|---|---|---|
| `AI_DEFAULT_BRAIN` | `defaultBrain` in brains.json | brain for seats the request leaves unset |
| `LLM_BACKEND=off` | | force every AI seat to engine only |
| `TABLE_TALK=off` | | no background table talk |
| `OLLAMA_HOST` | `http://127.0.0.1:11434` | Ollama server |
| `OPENAI_BASE_URL` | `http://127.0.0.1:1234/v1` | OpenAI-compatible local server (LM Studio; llama-server uses `:8080/v1`) |
| `OPENAI_API_KEY` | | sent as a bearer token if set; local servers usually ignore it |
| `AI_CONFIG_DIR` | `config/ai` | alternative brains and prompts folder |
| `AI_DIFFICULTY` | `Medium` | engine AI level when a seat has none |
| `AI_STEP_MS` | `250` | pause between AI actions while someone is watching |
| `GAME_IDLE_MS` | `600000` | how long an abandoned game is kept before its engine is freed |
| `PORT` | `5174` | API port (Vite proxies `/api` and `/ws` to it) |
| `ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | browser origins allowed to call the API |

Example: `LLM_BACKEND=off npm run dev:all`.

## Commands

| Command | What it does |
|---|---|
| `npm run setup` | first-time setup (see above) |
| `npm start` | build the app and serve it with the API on http://127.0.0.1:5174 |
| `npm run dev:all` | development: API server (restarts on edits) and Vite with hot reload on :5173 |
| `npm run dev` / `npm run dev:server` | either one alone |
| `npm run typecheck` | TypeScript checks for client and server |
| `npm test` | unit tests; the engine integration test runs once the engine is built |
| `npm run build` | production build of the client into `dist/` |
| `npm run fetch:scryfall` / `npm run import:cards` | refresh card data (`REFRESH=1 npm run setup` does both; `CARD_DATA=default_cards` for every printing) |
| `npm run build:engine` | clone and build phase.rs at the commit in `engine.version` (`PHASE_COMMIT` to override) |
| `bash scripts/package-engine.sh` | package the local engine build for a GitHub Release (maintainers) |
| `node --stack-size=60000 --import tsx scripts/spike-run.mts [seed]` | headless all-AI game, an engine smoke test |

## Project layout

```
server/            Node API + WebSocket server
  index.ts         HTTP routes
  games.ts         game sessions, AI turn loop, sockets
  engine/          engine-neutral adapter (adapter.ts) and the phase.rs worker
  ai/              model backends (Claude Code CLI, Anthropic API, Ollama, OpenAI-compatible) and the config loader
  cards/           Scryfall bulk import, name lookup, image cache
  decks/           decklist parser, Commander validation, storage, MTGJSON precons
src/               browser client
  render/          PixiJS board, card sprites, cosmetic physics
  ui/              DOM screens (decks, precons, new game, game panel)
config/ai/         AI brains, play styles, prompt templates (editable)
db/schema.sql      SQLite schema (applied on startup)
scripts/           setup, data download, engine build, package and fetch, smoke test
engine.version     the phase.rs commit this project is pinned to
docs/              research notes and the engine decision record
data/, engine/     created by setup; not committed
```

`CLAUDE.md` lists the architecture rules: no home-grown rules engine, engine state is the source of truth,
physics is cosmetic only.

## Troubleshooting

- **"Rules engine not installed"**: run `npm run setup`. If the download fails, check `gh auth status`
  and that you can see the repository's Releases page.
- **Precons list is empty or fails**: it comes from MTGJSON and is cached for a day. Offline, the last
  cached copy is used.
- **Opponents never consult the LLM**: for Haiku, check `claude -p "hi"` works in a terminal, or set
  `"backend": "api"` in `config/ai/brains.json`. For Qwen, check `ollama list` shows the model. The Table
  talk tab shows "LLM unavailable" when a call fails.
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

## Maintainers: publishing a new engine build

After changing `engine.version` and running `npm run build:engine` and the tests:

```sh
bash scripts/package-engine.sh
gh release create "engine-$(cat engine.version)" dist-engine/* \
  --title "phase.rs engine $(cat engine.version)" --notes "Prebuilt phase.rs (MIT OR Apache-2.0)."
```

Setup downloads the release named `engine-<commit>` and checks its SHA-256.

## License

The code in this repository is released under [MIT-0](LICENSE) (MIT No Attribution). That covers this
project's source only. Card data, card images and Magic: The Gathering names and symbols belong to
their owners and are not licensed by this repository.
