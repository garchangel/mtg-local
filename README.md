# MTG Commander Sim

Play Magic: The Gathering Commander on your own machine, 2 to 4 players, against AI opponents and friends on
your network, with your own decks. Free, local, and unofficial.

- Paste a decklist (Moxfield, Arena, MTGO or Archidekt text), fetch one by Archidekt link, or import a Commander
  precon (every Commander precon released so far). Edit decks later; a Maybeboard section is kept but not played.
- Per deck: the engine's Commander bracket estimate, popular cards for the commander (EDHREC) and combos the deck
  has or is one card away from (Commander Spellbook). Both sources are unofficial and cached for a week.
- The table is drawn with PixiJS in the spirit of MTG Arena's match screen. Drag cards to play them and hover to zoom.
- Rules are enforced by the [phase.rs](https://github.com/phase-rs/phase) engine. This project does not
  implement its own rules.
- Each AI seat gets its own brain (engine only, the default; a local model through Ollama or an
  OpenAI-compatible server; Claude through Claude Code; or a hosted API: Anthropic, Amazon Bedrock, OpenAI, Gemini,
  OpenRouter), play style and skill level. Brains and prompts are plain files in `config/ai/`.

## Getting started

The installer sets up everything the game needs, then puts an **MTG Commander** icon on your Desktop. It explains
each step and asks before installing anything: type `y` and press Enter to say yes (pressing Enter alone means
no). It also offers Ollama, an optional local AI model for chattier opponents: `n` is fine, the game plays
without it. The first setup downloads card data and takes a few minutes. Running it again later is safe: it
skips what is already there.

### Windows 10 or 11

1. Press Start, type **PowerShell** and open it.
2. Paste this line and press Enter:

   ```powershell
   irm https://github.com/garchangel/mtg-local/releases/latest/download/install.ps1 | iex
   ```

3. Answer `y` to installing Node.js and Git (the two tools the game needs). Windows asks for permission for each:
   click **Yes**.
4. When it says **Installed**, answer `y` to "Start the game now?". The browser opens on the game.
5. From then on, double-click **MTG Commander** on the Desktop to play. A black window opens next to the
   browser: leave it open while you play, and close it to stop the game.

The game goes in the `mtg-commander-sim` folder in your user folder (`C:\Users\<you>\mtg-commander-sim`).

### macOS

1. Press Cmd+Space, type **Terminal** and press Enter.
2. Paste this line and press Enter:

   ```sh
   curl -fsSL https://github.com/garchangel/mtg-local/releases/latest/download/install.sh | bash
   ```

3. Answer `y` to each install. On a Mac without [Homebrew](https://brew.sh) it installs that first, which asks
   for your Mac password (nothing shows while you type it; press Enter when done) and may install Apple's
   command line tools, which can take several minutes.
4. Answer `y` to "Put a shortcut on the Desktop that starts the game?".
5. Double-click **MTG Commander** on the Desktop to play; the browser opens on the game. A Terminal window opens
   next to it: leave it open while you play, and close it to stop the game.

The game goes in the `mtg-commander-sim` folder in your home folder.

### Linux

The same line as macOS works in a terminal (apt, dnf, pacman or zypper). It offers an applications menu entry
instead of a Desktop icon.

### Installer options

`install.sh`: `--dry-run` prints the plan without changing anything, `--yes` answers yes to every install,
`--dir PATH` picks where to put the game, `--no-ollama` skips the optional local model step. Pass them after
`bash -s --`, as in `curl -fsSL .../install.sh | bash -s -- --dry-run`. `install.ps1` has the same options as
`-DryRun`, `-Yes`, `-Dir PATH` and `-NoOllama` when run from a downloaded copy
(`powershell -ExecutionPolicy Bypass -File install.ps1 -DryRun`).

### By hand (developers)

With the [requirements](#requirements) installed:

```sh
git clone https://github.com/garchangel/mtg-local.git mtg-commander-sim
cd mtg-commander-sim
./commander                    # sets up on the first run, then starts the game and opens the browser
```

On Windows, run `Commander.cmd` instead of `./commander`.

## Requirements

| Tool | Why |
|---|---|
| Node.js 22.13 or newer | server, client, built-in `node:sqlite` |
| git | repository and updates (card data and the prebuilt rules engine, about 60 MB, download over HTTPS) |
| ~1 GB free disk | card database (~230 MB), engine (~400 MB), image cache |

It runs on macOS, Linux and Windows 10 or 11 (no WSL needed).

If the engine download fails, setup builds it from source instead (macOS and Linux; on Windows it asks you to
retry the download). That needs
[rustup](https://rustup.rs) and `jq`, 20 minutes or more, and ~15 GB of disk. `BUILD_ENGINE=1 npm run setup`
forces it.

Optional, for model-assisted opponents. AI seats play with the engine alone by default; a brain shows up in the
**New game** menu once what it needs is set up:
- [Ollama](https://ollama.com) with any chat model you have pulled: the *Local (Ollama)* brain and
  table talk. Free and offline. See [Local model setup](#local-model-setup-optional) for picking a model. A seat
  whose brain stops working falls back to engine only, never to a paid service.
- Or any local server with the OpenAI chat API ([LM Studio](https://lmstudio.ai), llama.cpp `llama-server`): the *Local* brain,
  using whatever model the server has loaded. Set `OPENAI_BASE_URL` if it is not LM Studio's default port.
- Claude, through the Anthropic API (the *Claude* brain): set `ANTHROPIC_API_KEY`, or sign in once with
  `ant auth login` (a Claude Console account; you pay per call). Without either, the *Claude* brain runs through
  [Claude Code](https://claude.com/claude-code) instead when it is installed and signed in, using your Claude
  subscription. You can also pick *Claude Code* directly.
- Other hosted model APIs, each enabled by its key in the environment (you pay the provider per call; each game
  is capped at 120 calls per brain):

  | Brain | Provider | Set |
  |---|---|---|
  | Claude (Bedrock) | Amazon Bedrock | `AWS_BEARER_TOKEN_BEDROCK` (a Bedrock API key) or AWS credentials (`AWS_ACCESS_KEY_ID`..., `AWS_PROFILE`), and `AWS_REGION` |
  | OpenAI | OpenAI | `OPENAI_API_KEY` |
  | Gemini | Google AI Studio | `GEMINI_API_KEY` |
  | OpenRouter | OpenRouter (any model it routes) | `OPENROUTER_API_KEY` |

  Models: `claude-haiku-5-5` (Anthropic API), `global.anthropic.claude-haiku-5-5` (Bedrock), `gpt-6-luna`,
  `gemini-3.8-flash` and `openai/gpt-6-luna`. Change one with `model` in `config/ai/brains.local.json`.
  Bedrock uses the global cross-region inference profile by default (no price premium). For data residency,
  use a regional profile instead, such as `us.anthropic.claude-haiku-5-5` (also `eu.`, `jp.`, `au.`; about 10%
  more). Current Claude models need no access request in the Bedrock console; the calling identity needs the
  `aws-marketplace:Subscribe` permission the first time. See
  [Claude on Amazon Bedrock](https://platform.claude.com/docs/en/build-with-claude/claude-on-amazon-bedrock) and
  [Bedrock model access](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html).

## Playing and updating

Double-click **MTG Commander** on the Desktop (the installer's shortcut; on Linux, the applications menu entry).
Without the shortcut, open the game folder and double-click `Commander.command` (macOS) or `Commander.cmd`
(Windows), or run `./commander` in a terminal there. Each time, it:

1. checks GitHub for new changes, lists them and asks `Update now? [Y/n]` (a plain `git pull --ff-only`;
   local edits or another branch are left alone and the current version starts),
2. catches up what the update needs and skips the rest: packages when `package-lock.json` changed, card data
   when missing, the engine when `engine.version` changed (this is `npm run setup`),
3. starts the live server and opens http://commander.localhost:5174 once it answers.

Closing the game's window (Terminal on macOS, the black console window on Windows) or `Ctrl+C` stops the game. Run it while the game is already running and it only
opens the browser. `./commander --update` updates without asking, `--no-update` skips the check. A plain
`git pull` works too: the next start catches up.

The first run takes a few minutes, mostly the card data download and import. `npm run setup -- --check` checks
the prerequisites only. `npm start` starts the same live server without the update check and the browser; to
work on the code without ending your game, see [Live and dev servers](#live-and-dev-servers).

Card data defaults to Scryfall's `oracle_cards` (one printing per card). For the exact printing art of precons
and pasted set codes, use every printing instead: `CARD_DATA=default_cards REFRESH=1 npm run setup`
(81 MB download, ~750 MB database).

In the app:

1. **Precons**: import a few recent Commander precons, or go to **Decks** and paste your own list.
2. **New game**: choose 2, 3 or 4 players, pick a deck for each seat, and choose *Play seat 1* or *Watch N AIs*.
3. Play. Glowing cards can be played: drag one onto the battlefield or click it. Hover over any card
   to read it. Keys: `Space` passes priority or takes the highlighted choice, `Enter` skips the rest of
   the turn, opponents' spells included (where there is nothing to pass, it takes the highlighted choice like
   `Space`); press it again, or `Shift+Enter`, to skip to your next turn. To attack, pick a target (its button,
   nameplate or planeswalker), then click creatures to send them at it; last turn's attack is offered again.
   Choices with only one possibility (a single creature to sacrifice, one legal target that isn't yours) and
   combat damage split among blockers are made for you. Stops and required choices still stop a skip. `Esc` closes menus or
   clears a half-built attack, `1`-`9` pick the nth button or menu entry, `Z` takes back your last action
   (until another player acts), `F` toggles full control, `?` turns the explain notes on or off. **Fast** skips
   the pause between AI moves. Click a step in the tracker to stop there while passing; **Settings** holds the
   explain notes, stops, sound, card size and AI pace.
4. New to Commander? Leave the explain notes on: a short rules note under the hint line covers what the game
   is asking (blocking, targets, the stack, mulligans), and hovering a commander explains commander tax. The
   play log names who did what to whom and why life changed; the hint line says why nothing in your hand can
   be played. Nameplates show life, cards in hand, untapped lands (`Open`) and commander damage; hover one
   for the details.
5. To play with friends on your network, see [Play on your network](#play-on-your-network).
6. If you are knocked out, a panel shows what hit you, with Watch fast, Rematch or Leave. When the game ends,
   **Rematch** starts the same decks and seats again. Past games are listed on **New game**.

## AI opponents

The new-game screen sets three things per AI seat:

- **Brain**: who makes the contested decisions (casting, attacking, blocking, targeting).
  - *Engine only*, the default: the phase.rs heuristic AI. Fastest, no model calls, nothing to set up. A local model writes occasional
    table talk in the background if Ollama is running; the moves never wait for it.
  - *Local (Ollama)*: a model on your machine decides without seeing the engine's pick. The menu
    shows which model it will use. Free and offline; speed depends on the model and your hardware.
  - *Local model server*: the same, through LM Studio, llama.cpp or another OpenAI-compatible server.
  - *Claude*, *Claude Code*, *Claude (Bedrock)*, *OpenAI*, *Gemini*, *OpenRouter*: a hosted model sees the engine's
    preferred move and may agree or override. *Claude* uses the Anthropic API and falls back to *Claude Code*
    when no API key or sign-in is set; the menu says when it will.
- **Style**: how the seat plays (aggressive, political, controlling, combo, grudge, defender, battlecruiser).
  It changes the seat's attacks and targets with any brain, and is the persona a model plays to.
- **Skill**: the engine AI level, from Very easy to cEDH.

A model can only choose among the engine's legal options. A bad, late or missing answer falls back to the
engine's move, so AI seats never play illegally. When the game ends, the log sums up how often each brain was
asked and how often it overrode the engine.

### Customizing brains and prompts

Everything about how AI seats think lives in `config/ai/` (see `config/ai/README.md`):

- `brains.json`: each brain's backend (`cli`, `api`, `bedrock`, `ollama`, `openai`, `off`), model, timeout, call budget,
  sampling options, whether it sees the engine's pick, which decision kinds it is asked about
  (`askOn`; fewer kinds means faster games and fewer tokens), and a `fallback` brain to run when it can't.
- `prompts/*.md`: the system and user prompt templates, with `{{placeholders}}`.

Edits apply to the next game without restarting the server. Add a brain by adding an entry; it shows up
in the menu. Keep your own changes in `config/ai/brains.local.json` and `config/ai/prompts/local/`: they are
git-ignored and merged over the shipped files, so updates never conflict with them.

### Local model setup (optional)

1. Install Ollama for your system: [download](https://ollama.com/download), or the
   [macOS](https://docs.ollama.com/macos), [Linux](https://docs.ollama.com/linux) and
   [Windows](https://docs.ollama.com/windows) guides (the Windows installer offers it). The [quickstart](https://docs.ollama.com/quickstart) covers
   the first run. On macOS with Homebrew: `brew install ollama && brew services start ollama`.
2. Pull a chat model that fits your machine. Browse the [model library](https://ollama.com/search); each model's
   page lists its sizes, and a model needs roughly its download size in free memory to run well. Models with
   structured output support work best, since every decision is answered as JSON
   ([structured outputs](https://docs.ollama.com/capabilities/structured-outputs)). For example:

   ```sh
   ollama pull qwen3.5:9b    # the model this project's prompts were tuned on
   ollama pull qwen3.5:4b    # a smaller size of the same model, if the larger one is slow
   ```

3. Test it. `ollama list` shows what is pulled; `ollama run <model> "Say hi"` checks it answers. To check JSON
   answers the way the game asks for them:

   ```sh
   curl -s http://127.0.0.1:11434/api/chat -d '{"model":"<model>","stream":false,"think":false,
     "format":{"type":"object","properties":{"choice":{"type":"string","enum":["a1","a2"]}},"required":["choice"]},
     "messages":[{"role":"user","content":"Pick a1 or a2."}]}'
   ```

   If `message.content` in the reply is a JSON object whose `choice` is `a1` or `a2`, the model will work.
   The [API reference](https://docs.ollama.com/api) and [troubleshooting](https://docs.ollama.com/troubleshooting)
   pages help when it doesn't; [GPU support](https://docs.ollama.com/gpu) lists what Ollama can accelerate.
4. Open **New game**. The *Local (Ollama)* entry shows the model it found.

Which model plays: the brain's `model` in `config/ai/brains.local.json` if you set one, else `OLLAMA_MODEL`, else
the most recently pulled chat model (embedding-only models are skipped). Table talk uses the same rule. Leave
thinking off (`"think": false` in the brain's `options`): with it on, one decision took minutes. Benchmarks from
this project are in `docs/llm-local.md`; settings such as `OLLAMA_HOST` are in the [Ollama FAQ](https://docs.ollama.com/faq).

### Environment

| Variable | Default | Meaning |
|---|---|---|
| `AI_DEFAULT_BRAIN` | `defaultBrain` in brains.json | brain for seats the request leaves unset |
| `LLM_BACKEND=off` | | force every AI seat to engine only |
| `TABLE_TALK=off` | | no background table talk |
| `OLLAMA_HOST` | `http://127.0.0.1:11434` | Ollama server |
| `OLLAMA_MODEL` | the newest pulled chat model | Ollama model for the local brain and table talk, e.g. `gemma3:12b` |
| `OPENAI_BASE_URL` | `http://127.0.0.1:1234/v1` | OpenAI-compatible local server (LM Studio; llama-server uses `:8080/v1`) |
| `LOCAL_API_KEY` | | bearer token for the local OpenAI-compatible server, if it needs one |
| `ANTHROPIC_API_KEY` (or `ant auth login`), `AWS_BEARER_TOKEN_BEDROCK` + `AWS_REGION`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY` | | enable the hosted brains (see above); each key is sent only to its own provider |
| `AI_CONFIG_DIR` | `config/ai` | alternative brains and prompts folder |
| `AI_DIFFICULTY` | `Medium` | engine AI level when a seat has none |
| `AI_STEP_MS` | `250` | pause between AI actions while someone is watching |
| `GAME_IDLE_MS` | `600000` | how long an abandoned game is kept before its engine is freed |
| `PORT` | `5174` (`npm start`), `5176` (dev scripts) | API port (Vite proxies `/api` and `/ws` to it) |
| `ALLOWED_ORIGINS` | `commander.localhost`, `localhost` and `127.0.0.1` on :5173 and on `PORT`; with `LAN=1`, also this machine's network addresses on `PORT` | browser origins allowed to call the API; requests for any other host name are refused too |
| `LAN=1` | off | play on your network: listen on every interface, other machines need the host key (see [Play on your network](#play-on-your-network)) |
| `HOST_KEY` | random per start | fixed host key for LAN mode, so invite links survive a restart; letters, digits, `-` and `_` only |
| `DB_PATH` | `data/app.sqlite` | SQLite file (decks, card data, caches, game history); point a test server at a copy |
| `OTEL_LOGS_EXPORTER` | none (silent) | server logs as OpenTelemetry log records: `console` (JSON lines on stdout), `otlp` (OTLP/HTTP JSON to `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`, else `OTEL_EXPORTER_OTLP_ENDPOINT` + `/v1/logs`, default `http://localhost:4318`; `OTEL_EXPORTER_OTLP_HEADERS` for auth), or `console,otlp`. `OTEL_SERVICE_NAME` defaults to `mtg-commander-sim` |

Example: `LLM_BACKEND=off npm run dev:all`.

## Live and dev servers

Two servers can run side by side, so changing the code never ends a game you are playing.

| | Live (play) | Dev (work on the code) |
|---|---|---|
| Start | `./commander` or `npm start` | `npm run dev:all` |
| Open | http://commander.localhost:5174 | http://commander.localhost:5173 |
| Code it runs | a frozen copy in `.live/`, built once at start | the working tree; the API restarts on every server edit, the client hot-reloads |
| Ports | 5174 (app and API) | 5173 (Vite), 5176 (API) |
| Picks up changes | when you stop it (`Ctrl+C`) and start it again | at once |

- `npm start` copies `server/`, `src/`, `config/`, `db/` and the build files to `.live/`, builds the client
  there and serves it. The engine build is copied too; `node_modules/` and `data/` are linked. It refuses to start
  while port 5174 is in use, so stop the old live server first.
- A dev restart ends any game running on the dev server (games live in memory). Play on live while you edit.
- Both servers use the same `data/`: decks, card database, image cache and game history. A deck saved in one
  shows up in the other after a reload. To test against throwaway data, start the dev API with
  `DB_PATH=/path/to/copy.sqlite npm run dev:all`.
- AI config (`config/ai/`) is read when a game starts. On dev, edits apply to the next game; on live, only
  after `npm start` runs again, because live reads its own copy.
- Rebuilding the engine (`npm run build:engine`) changes it for dev's next game, and for live after it starts again.

Typical loop: start live once and play there; run `npm run dev:all` in a second terminal while you change
code; when a change is ready, stop live and start it again.

## Play on your network

Up to four people on the same home network (Wi-Fi or wired) can play one game together, each in their own
browser, with AI filling the other seats. Only the host installs anything: the other players need only a
browser on a computer on the same network. No internet play, no accounts.

### Host: start a game for friends

1. Stop the live server if it is running (`Ctrl+C`), then start it in LAN mode:

   ```sh
   LAN=1 npm start
   ```

   It prints one invite link per network address of your machine, such as
   `LAN invite: http://192.168.1.20:5174/?key=...`. On macOS, allow incoming connections for Node if the
   firewall asks; on Linux, open port 5174 if a firewall is on. On Windows, Windows Firewall asks the first
   time: allow Node.js on private networks. On Windows, start it from PowerShell in the game folder with
   `$env:LAN=1; npm start`.
2. Open http://commander.localhost:5174 on your own machine as usual. The **Join** tab shows the same invite
   links with a **Copy** button. Send one to each friend (chat, message, email). Pick the address on the
   network your friends use, usually the one starting `192.168.` or `10.`.
3. In **New game**, choose the number of players, your deck and the AI seats. Keep *Play seat 1*: seat 1
   is you, and only your machine can take it. Each other seat now has an **AI** / **Player** switch: set it
   to **Player** for each friend. The deck you leave on a friend's seat is only a suggestion; they pick their own.
4. Press **Open lobby**. The lobby shows each seat: waiting for a player, choosing a deck, or ready. If you
   leave it, **Join** has an **Open lobby** button to get back.
5. When every friend is ready, press **Start game**. Everyone moves into the game. **Close lobby** cancels it.

The **Player** switch only shows when the server runs with `LAN=1`, and not in *Watch* mode.

### Friends: join

1. Open the invite link from the host. It opens the **Join** screen; the browser keeps the key, so later
   visits to `http://<host address>:5174` work without the link until the host restarts the server.
2. Under **Waiting to start**, press **Take seat N**. The lobby opens on that seat.
3. Pick your deck from the host's library. To use one that isn't there, press **Add a deck**: it opens the
   **Decks** screen in a new tab, where you paste a list or an Archidekt link and save it; it then appears
   in the lobby's deck menu. Then press **Ready**. The game opens by itself when the host starts it.
4. Reloading the page keeps your seat, in the lobby and in the game (in the lobby, press **Ready** again).
   Switching to another app or tab keeps it too, for up to 2 minutes. Going to another screen of the app
   (such as **Decks**) gives the lobby seat up; take it again from **Join**. A seat whose player closed the tab
   frees itself (at once in a lobby, within about 30 seconds in a game), so the same or another friend can
   take it from **Join**.

### Keep the same link across restarts

The host key is random at each start, so old links stop working after a restart. To keep one, set your own
key (letters, digits, `-` and `_` only):

```sh
LAN=1 HOST_KEY=friday-night-magic npm start
```

### What changes with several players

- Undo is off, since it would let a player see a result and take it back.
- Nobody watches as a spectator from another machine; every guest takes a seat. Watch mode is for the host only.
- Only the host sets the AI pace (the **Fast** button and Settings) and starts new games.
- At the end, **Rematch** from any player starts one new game for the whole table; the others press
  **Rematch** too to join it.
- A player who leaves holds up the game until they come back; their seat does not pass to the AI.
- Anyone with the key can use the rest of the app: edit or delete your decks, and rematch a shared game,
  which runs your AI brains again, hosted paid ones included. Share the link only with the people you play with.

Decision record: [docs/adr/0013](docs/adr/0013-lan-multiplayer.md).

## Commands

| Command | What it does |
|---|---|
| `./commander` | play: offers updates, catches up setup, starts the live server and opens the browser (macOS: `Commander.command`, Windows: `Commander.cmd`; all run `scripts/launch.mjs`) |
| `npm run setup` | first-time setup and catch-up after a pull (see above) |
| `npm start` | live server: copies the app to `.live/`, builds it and serves it on http://commander.localhost:5174 |
| `npm run dev:all` | development: API server on :5176 (restarts on edits) and Vite with hot reload on :5173 |
| `npm run dev` / `npm run dev:server` | either one alone |
| `npm run typecheck` | TypeScript checks for client and server |
| `npm test` | unit tests; the engine integration test runs once the engine is built |
| `npm run build` | production build of the client into `dist/` |
| `npm run fetch:scryfall` / `npm run import:cards` | refresh card data (`REFRESH=1 npm run setup` does both; `CARD_DATA=default_cards` for every printing) |
| `npm run build:engine` | clone and build phase.rs at the commit in `engine.version` (`PHASE_COMMIT` to override) |
| `bash scripts/package-engine.sh` | package the local engine build for a GitHub Release (maintainers) |
| `node --stack-size=60000 --import tsx scripts/spike-run.mts [seed] [difficulty]` | headless all-AI game, an engine smoke test |
| `bash scripts/release.sh X.Y.Z` | tag and publish an app release with `install.sh` and `install.ps1` attached (maintainers; needs a `## X.Y.Z` section in `CHANGELOG.md` naming the engine build) |

## Project layout

```
server/            Node API + WebSocket server
  index.ts         HTTP routes
  games.ts         game sessions, AI turn loop, sockets
  lan.ts, seats.ts LAN mode (host key, invite links) and seat claiming
  engine/          engine-neutral adapter (adapter.ts) and the phase.rs worker
  ai/              model backends (Claude Code CLI, Anthropic API and Bedrock, Ollama, OpenAI-compatible for
                   local servers, OpenAI, Gemini and OpenRouter), availability checks, the config loader
  cards/           Scryfall bulk import, name lookup, image cache
  decks/           decklist parser, Commander validation, storage, MTGJSON precons, Archidekt
  suggest/         EDHREC suggestions and Commander Spellbook combos
src/               browser client
  render/          PixiJS board, card sprites, cosmetic physics
  ui/              DOM screens (decks, precons, new game, join, game panel)
config/ai/         AI brains, play styles, prompt templates (editable)
db/schema.sql      SQLite schema (applied on startup)
scripts/           setup, live server (live.mjs), dev runner, data download, engine build and package, release, smoke test
engine.version     the phase.rs commit this project is pinned to
docs/              architecture decisions (adr/), engine adapter contract, phase.rs and local model notes
data/, engine/     created by setup; not committed
.live/             the live server's frozen copy (npm start); not committed
```

Why it is built this way: [architecture decision records](docs/adr/README.md). In short, no home-grown rules
engine, engine state is the source of truth, physics is cosmetic only.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md): setup for development, checks to run, ground rules and how to report
a bug. Report security problems privately, as [SECURITY.md](SECURITY.md) describes. Everyone follows the
[code of conduct](CODE_OF_CONDUCT.md).

## Troubleshooting

- **The browser didn't open, or the page won't load**: go to http://commander.localhost:5174 yourself while the
  game's window is open. If that address doesn't load in your browser, use http://localhost:5174.
- **Installer on Windows says winget is missing**: install **App Installer** from the Microsoft Store, then paste
  the install line again.
- **"Rules engine not installed"**: double-click **MTG Commander** again (or run `npm run setup`). If the download
  fails, check that https://github.com/garchangel/mtg-local/releases opens; on macOS and Linux setup then builds
  the engine from source if it can.
- **Precons list is empty or fails**: it comes from MTGJSON and is cached for a day. Offline, the last
  cached copy is used.
- **A brain is missing from the New game menu**: it isn't set up on this machine. For *Claude*, set
  `ANTHROPIC_API_KEY` or run `ant auth login`; for *Claude Code*, check `claude -p "hi"` works in a terminal. For
  *Local (Ollama)*, check `ollama list` shows a chat model and run the test in
  [Local model setup](#local-model-setup-optional). The Table talk tab shows "LLM unavailable" when a call fails.
- **"origin not allowed"**: you opened the app from a host or port that isn't in `ALLOWED_ORIGINS`. Use
  http://commander.localhost:5174 (live) or http://commander.localhost:5173 (dev); 127.0.0.1 and localhost work too.
  Any other address goes in `ALLOWED_ORIGINS`.
- **A friend's browser can't reach the invite link**: check the server was started with `LAN=1`, that both
  machines are on the same network (guest Wi-Fi often blocks devices from seeing each other), that the
  firewall allows Node or port 5174, and try another of the printed addresses.
- **"Seat N is taken by another player"**: someone else is in that seat, or it has not been freed yet after a
  dropped connection (up to about 30 seconds). Go back to **Join** and take an open seat.
- **"No open seat to join in this game"**: the host started the game with no **Player** seats free. The host
  starts a new game with a seat set to **Player**.
- **"None has no commander" (or "deck N not found") on Open lobby**: your deck or an AI seat's deck can't be
  played. Pick another on New game; friends can only change their own seat's deck.
- **Start game stays greyed out in the lobby**: a friend's seat is still waiting for a player or choosing a
  deck. Pressing it anyway says which seat ("Seat 3 is not ready.").
- **"The host closed this lobby"**: the host closed it, the server restarted, or the host left the lobby
  unattended for 10 minutes. Ask the host to open a new one.
- **"host key needed"**: another machine opened the app without the invite link. Open the link from the
  host's Join screen once; the browser keeps the key in a cookie. A new random key at each start means old
  links stop working: set `HOST_KEY` to keep one.
- **`npm start` says the port is in use**: a live server is already running. Stop it (`Ctrl+C` in its
  terminal), then run `npm start` again.
- **A game ended while I edited code**: it was on the dev server, which restarts on edits. Play on live.
- **Live doesn't show my change**: live runs a copy made at start. Stop it and run `npm start` again.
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
