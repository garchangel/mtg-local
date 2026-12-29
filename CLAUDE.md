# MTG Commander Sim

Local project: play Commander against AI opponents with my own decks, free, no microtransactions.
Unofficial fan project, free and open source. Card data/images from Scryfall.

## Goals
1. Deck storage (SQLite, import from pasted text; Archidekt public API optional)
2. Card suggestions (EDHREC unofficial JSON + Commander Spellbook API, cached)
3. Card art (Scryfall bulk data, images cached locally)
4. Play UI in the spirit of MTG Arena's match screen, with cosmetic physics

## Architecture rules
- Do NOT write a rules engine. Use an existing one behind a thin adapter (docs/adr/0001, 0002).
- Engine state is the source of truth. Physics (springs, tilt, settle) is cosmetic only.
- Render with PixiJS sprites, not DOM nodes (hundreds of permanents on a 4-player board).
- Scryfall: send User-Agent + Accept headers, prefer bulk files, never crop or watermark card images,
  cache for 24h+, card endpoints limited to ~2 req/s.
- EDHREC has no official API: wrap in one module, cache hard, expect breakage.

## Commands (full list in README.md)
- `bash scripts/install.sh [--dry-run]` new macOS/Linux machine: installs prerequisites per OS, clone, setup, optional Ollama (attached to releases)
- `scripts/install.ps1 [-DryRun]` new Windows machine (`irm .../install.ps1 | iex`): Node and Git via winget, clone, setup, optional Ollama, Desktop shortcut (attached to releases; docs/adr/0018)
- `./commander` play (macOS: Commander.command, Windows: Commander.cmd; all run scripts/launch.mjs): offers git pull, runs setup (skips what is current), starts live, opens the browser
- `npm run setup` (scripts/setup.mjs, Node built-ins only) first-time setup on a fresh clone (prereq check, packages, card data, prebuilt engine download, else source build; never on Windows)
- `npm start` live server: frozen copy in .live/, built and served on http://commander.localhost:5174 (127.0.0.1 only unless LAN=1); edits never touch it
- `npm run dev:all` dev API server (127.0.0.1:5176, restarts on edits) and Vite (localhost:5173)
- `npm run dev` / `npm run dev:server` start either one
- Live and dev share data/ (one SQLite file); a dev restart ends dev games only. Workflow: README "Live and dev servers"
- `npm run typecheck` client + server; `npm test` unit tests (node:test via tsx; engine test skips if not built)
- `npm run fetch:scryfall [oracle_cards|default_cards]` then `npm run import:cards` load card data into data/app.sqlite (setup defaults to oracle_cards)
- `npm run build:engine` clone/build phase.rs (commit in engine.version) to engine/build; see docs/engine-phase.md
- `bash scripts/package-engine.sh` then `gh release create engine-<commit>`: publish the prebuilt engine
- `bash scripts/release.sh X.Y.Z`: tag and publish an app release (needs a CHANGELOG.md section naming the engine build)
- `node --stack-size=60000 --import tsx scripts/spike-run.mts [seed] [difficulty]` all-AI engine smoke test
- `npm run replay:crash [-- <report>]` engine crash reports (data/crashes/, written on a panic): load the saved state, repeat the call (docs/engine-phase.md)
- `npm run check:patches [-- --latest]` our fixes for misparsed engine cards (server/engine/card-patches.ts, docs/adr/0020): still needed upstream?

## Layout
- server/: HTTP + WebSocket (index.ts, games.ts), SQLite (db.ts), cards/, decks/, ai/ (LLM advisor), engine/ (adapter.ts neutral model, phase.ts + phase-worker.ts)
- src/: Pixi board (render/), DOM menus (ui/), API + socket (net/)

## AI opponents
phase.rs heuristic AI plays every seat. Per seat: brain (engine only, the default | any local Ollama model | any OpenAI-compatible local server |
Claude via the Anthropic API, falling back to Claude Code | Claude Code | hosted: Bedrock (global inference profile), OpenAI, Gemini, OpenRouter),
style (also changes play: server/engine/styles.ts, docs/adr/0014), skill, plus a table-wide Fair fight. Brains, prompts and inference settings live in config/ai/ (brains.json + prompts/*.md),
never hardcoded in server/ai. Models only pick among the engine's legal options; failures fall back to the engine.
Env: AI_DEFAULT_BRAIN, LLM_BACKEND=off, TABLE_TALK=off, OLLAMA_HOST, OLLAMA_MODEL, OPENAI_BASE_URL, LOCAL_API_KEY, provider keys
(ANTHROPIC_API_KEY, AWS_BEARER_TOKEN_BEDROCK + AWS_REGION, OPENAI_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY), AI_CONFIG_DIR, AI_DIFFICULTY (Medium),
AI_STEP_MS (250), GAME_IDLE_MS (600000), OTEL_LOGS_EXPORTER (server logs, silent by default: console | otlp, via server/log.ts), ALLOWED_ORIGINS (also sets the accepted Host names), LAN=1 + HOST_KEY (LAN play, server/lan.ts), PORT, DB_PATH. Findings: docs/llm-local.md.

## Current step
1.11.0 released: mode picker for several-mode choices, knockout reasons on nameplates, Incubator token art.
1.10.1 released: hotfix, attacks start with nothing selected (no last-attack offer), art picker scrolls tokens.
1.10.0 released: coin flips shown like dice, searches state their shared-quality rule, optional replacement
effects name their card and text.
1.9.0 released: fewer clicks (target-first attacks with arrows, forced choices and combat
damage answered, default trigger order, Fewer stops default).
1.8.1 released: hotfix, live games start again (1.8.0 read engine.version at startup, absent from .live/).
1.8.0 released: engine crash reports and replay (data/crashes/, npm run replay:crash), Witherbloom Command patch,
precon imports fetch cards newer than the local card data, improvise/delve and miracle labels.
1.7.0 released: token art picks, card-data patches for misparsed engine cards (docs/adr/0020: SOLDIER Military
Program, Meatsqueak), theme cards no longer replace real cards.
1.6.0 released: trigger order list, X number field, free search picks, extended and full art skipped, faster
local-model turns (reason only when shown), thinking spinner on AI name plates.
1.5.0 released: random AI names, players talk in the table talk, free discard picks (the engine lists only 64
combinations), Room second halves show their art.
1.4.0 released: choose each card's art in the deck editor (beats the skip rules, docs/adr/0019), manual mana payment
offers lands again, graveyard casts name what allows them, textless promos skipped.
1.3.0 released: AIs spread attacks instead of piling on one player, Very Easy and Easy attack less, hand abilities
(cycling, channel) ask first and say what they do, refused attacks say why, escape costs pay from a picker,
English bordered printings only, scrolling card picker.
1.2.0 released: choices say what they do (about 60 engine prompts), deck search and sort, attack target follows
picked creatures, AI attack/block loop guard, poster printings skipped, modal faces named, empty-graveyard log notes.
1.1.2 released: Windows installer no longer overflows installing Node.js or Git.
1.1.1 released: installers number their steps (no early "installed").
1.1.0 released: native Windows (no WSL: install.ps1, Commander.cmd, Node launcher and setup, docs/adr/0018), Engine default brain,
AI "may" answers in the play log, every precon listed, hand-drawn Cavolo printings skipped.
1.0.0 released: public repo (no GitHub account needed to install), SECURITY.md, code of conduct, issue and PR templates, Vite 8.
0.10.0 released: ./commander launcher (updates by git pull, no npm needed to play), faster local-model AI turns,
AI loop guard and model log fixes.
0.9.0 released: AI play styles change play (Grudge, Defender, Battlecruiser plus the original four), Fair fight table option.
0.8.0 released: Auras and Equipment tucked behind their host, card choices say where each card goes,
mana payment names source and color, stack and visible library top show their card, Dec 2026 bracket names,
one table-talk line per seat per round with no hidden-card leaks, truthful log lines, prompts name their card.
0.7.1 released: guest lobby over plain http, double-faced cards show the side in play.
0.7.0: LAN lobby (server/lobby.ts, src/ui/lobby.ts): guests pick their own deck and say ready before the host starts.
0.6.0: LAN multiplayer (docs/adr/0013: LAN=1, shared host key, several human seats, Join screen), 2 to 4 players.
0.5.0: one Skip turn control, explainability pass (src/ui/explain.ts,
server/engine/log-lines.ts), OTel server logs (server/log.ts), scripts/install.sh.
0.4.0: any Ollama model, Claude API with Claude Code fallback, face-down reminder art, choice windows,
game-aware table talk (server/ai/table-context.ts), commander.localhost.
0.3.0: live/dev servers, persona play-test fixes, hosted AI brains.
0.2.0: undo, card picker, hotkeys, combat and target arrows, settings, rematch and history,
deck editing, Archidekt links, bracket estimate, suggestions (server/suggest/: EDHREC + Commander Spellbook).
Distribution: public repo, docs/adr/0016 (supersedes the invite-only part of 0009; no Docker). Contributor guide: CONTRIBUTING.md.
Done: passing (docs/adr/0010), optional sound cues (src/ui/sound.ts).
Engine contract for other rules engines: docs/engine-adapter.md. Decisions: docs/adr/ (add one when a decision changes).

## Style
Direct, no filler. TypeScript strict. Small modules. No emoji or em dashes in docs or comments.
