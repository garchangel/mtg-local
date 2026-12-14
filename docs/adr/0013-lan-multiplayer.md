# 0013: LAN multiplayer behind one shared host key

Date: 2026-12-13. Status: Accepted. Amends [0003](0003-local-server.md).

## Context
Friends on the same network want to play one game together, each in their own browser, with AI filling
the other seats. The server was loopback-only with no accounts (0003).

## Decision
- LAN mode is opt-in: `LAN=1` makes the server listen on every interface. Off, nothing changes.
- One shared host key guards it: `HOST_KEY`, or a random key per start. The server prints invite links
  (`http://<ip>:<port>/?key=<key>`) and the host's Join screen shows them. Opening one sets an HttpOnly,
  SameSite=Lax cookie and drops the key from the address bar. Lax, not Strict: a link clicked in webmail
  or a web chat is a cross-site navigation, and a Strict cookie would be left off the redirect that follows. Every request from another machine, HTTP
  or WebSocket, needs that cookie. The host machine (loopback) never does.
- The Host and Origin checks stay; LAN mode adds the machine's current IPv4 addresses, read per request, so
  an address that changes after start still works.
- A game may have several human seats. A socket claims a free one, first come; it frees when the socket
  closes or misses a heartbeat ping (within about 30 s), so a reload or a dropped connection gets it back.
  The first human seat is the host's: only the host machine can take it, even while the host is on another
  screen. Players use the host's deck library.
- A game with Player seats opens a lobby first (`server/lobby.ts`). A guest holds a seat by polling over
  HTTP with a random per-tab token (closing the tab frees the seat; a tab that stops polling, such as a phone
  switched to another app, keeps it for 2 minutes), picks any deck in the library
  and says ready. The host starts the game once every guest is ready; seats are frozen from then on, and only
  each seat's holder follows into the game.
  Lobbies live in memory, like games, and are dropped 10 minutes after the host stops looking at one.
- Only the host starts new games. A guest can rematch a game with a seat for them; every player who
  presses Rematch joins the same new game.
- Other machines never spectate: a spectator receives unfiltered state. The host's Watch mode stays, for
  games with at most one human.
- Undo is off with more than one human, since it lets a player see a result and take it back. Only the
  host sets the AI pace.

## Consequences
- Anyone with the key can use the rest of the API: edit and delete decks, and rematch a shared game, which
  runs its AI brains again, including paid hosted ones.
- A player who leaves mid-game holds it up until they rejoin; their seat does not pass to the AI. The lobby
  means a game never starts with an empty seat.
- No internet play and no accounts. The Vite dev server stays local; LAN play uses `npm start`.
