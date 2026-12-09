# MTG Commander Sim

Local project: play Commander against AI opponents with my own decks, free, no microtransactions.
Unofficial fan project; personal use. Card data/images from Scryfall.

## Goals
1. Deck storage (SQLite, import from pasted text; Archidekt public API optional)
2. Card suggestions (EDHREC unofficial JSON + Commander Spellbook API, cached)
3. Card art (Scryfall bulk data, images cached locally)
4. Play UI in the spirit of MTG Arena's match screen, with cosmetic physics

## Architecture rules
- Do NOT write a rules engine. Use an existing one behind a thin adapter (docs/spike-plan.md).
- Engine state is the source of truth. Physics (springs, tilt, settle) is cosmetic only.
- Render with PixiJS sprites, not DOM nodes (hundreds of permanents on a 4-player board).
- Scryfall: send User-Agent + Accept headers, prefer bulk files, never crop or watermark card images,
  cache for 24h+, card endpoints limited to ~2 req/s.
- EDHREC has no official API: wrap in one module, cache hard, expect breakage.

## Commands (full list in README.md)
- `npm run setup` first-time setup on a fresh clone (prereq check, packages, card data, engine build)
- `npm run dev:all` start API server (127.0.0.1:5174) and Vite (localhost:5173)
- `npm run dev` / `npm run dev:server` start either one
- `npm run typecheck` client + server; `npm test` unit tests (node:test via tsx; engine test skips if not built)
- `npm run fetch:scryfall [default_cards|oracle_cards]` then `npm run import:cards` load card data into data/app.sqlite
- `npm run build:engine` clone/build phase.rs (pinned commit) to engine/build; see docs/engine-phase.md
- `node --stack-size=60000 --import tsx scripts/spike-run.mts [seed] [difficulty]` all-AI engine smoke test

## Layout
- server/: HTTP + WebSocket (index.ts, games.ts), SQLite (db.ts), cards/, decks/, ai/ (LLM advisor), engine/ (adapter.ts neutral model, phase.ts + phase-worker.ts)
- src/: Pixi board (render/), DOM menus (ui/), API + socket (net/)

## AI opponents
phase.rs heuristic AI plays every seat; on contested decisions Haiku picks among the engine's legal options.
Env: LLM_BACKEND=cli (default, `claude -p`, uses the Claude subscription) | api (Anthropic API, claude-haiku-5-5) | off;
LLM_MODEL, LLM_MAX_CALLS_PER_GAME (120), LLM_TIMEOUT_MS (15000), AI_DIFFICULTY (Medium), AI_STEP_MS (250),
GAME_IDLE_MS (600000, abandoned games free their engine worker), ALLOWED_ORIGINS (API refuses other browser origins).

## Current step
Engine chosen: phase.rs (docs/decision.md). Initial build done; next: visual check of the board in a browser,
run the user's own decks through scripts/spike-run.mts, then Arena-style interactions (auto-tap preview, stack panel, zoom).

## Style
Direct, no filler. TypeScript strict. Small modules. No emoji or em dashes in docs or comments.
