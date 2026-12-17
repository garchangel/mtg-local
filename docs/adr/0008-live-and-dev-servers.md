# 0008: Separate live and dev servers

Date: 2026-12-12. Status: Accepted.

## Context
Games live in memory, and the dev server restarts on every server edit. Working on the code ended the game
being played.

## Decision
- `npm start` copies the app to `.live/`, builds it there and serves app and API on port 5174. Edits never
  touch it.
- `npm run dev:all` runs the working tree: API on 5176 (restarts on edits) and Vite on 5173.
- Both share `data/` (one SQLite file). A test server can point `DB_PATH` at a copy.

## Consequences
- Live picks up changes only when restarted.
- AI config is read at game start from each server's own copy.
- The engine build (`engine/build`, `card-data.json`) is copied into `.live/` as well (a copy-on-write clone
  where the disk supports it), so rebuilding or reinstalling the engine does not change the live server.
