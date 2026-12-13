# 0003: A local Node server owns games and data

Date: 2026-12-09. Status: Accepted, amended by [0013](0013-lan-multiplayer.md) (opt-in LAN play).

## Context
The app needs a database, a card image cache, calls to outside services and a long-running engine. A
browser alone can't hold all of that, and it must run free on one machine.

## Decision
- A Node server (`server/`) runs the engine workers, the HTTP API and one WebSocket per game.
- Storage is SQLite through Node's built-in `node:sqlite`. No native module to build. The schema is
  `db/schema.sql`, applied at startup.
- The browser client (Vite, TypeScript) renders state and sends actions; it holds no game state.
- The server listens on 127.0.0.1 only and refuses requests from origins and Host names outside
  `ALLOWED_ORIGINS`.

## Consequences
- Node 22.13 or newer is required for `node:sqlite`.
- Games live in memory: a server restart ends them. Finished games are kept in SQLite as history.
- No accounts and no remote play; the machine's user is the player.
