# LAN Multiplayer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Friends on the same network join a game hosted on one machine, each in their own browser, with AI filling the other seats.

**Architecture:** The host runs the live server with `LAN=1`. It then listens on all interfaces and requires a shared host key from any non-loopback client: a guest opens `http://<host-ip>:5174/?key=<key>` once, the server sets an HttpOnly cookie and redirects, and every later HTTP and WebSocket request carries the cookie. Games take several human seats; a socket claims a free human seat first come, and the seat frees when that socket closes. Guests find games on a new Join screen. Everyone uses the host's deck library.

**Tech Stack:** Node `http` + `ws`, `node:crypto`, `node:os`, TypeScript strict, node:test via tsx, DOM UI in `src/ui/`.

**Spec:** This plan. Decisions came from chat on 2026-12-13: a host, plus one simple shared host key.

## Global Constraints

- LAN mode is off by default. Without `LAN=1`, behavior is unchanged: bind `127.0.0.1`, no key checks.
- Key: `HOST_KEY` env if set, else `randomBytes(16).toString("base64url")` per server start. Compare with `timingSafeEqual`.
- Cookie: `hostKey=<key>; HttpOnly; SameSite=Strict; Path=/`.
- Loopback clients (`127.0.0.1`, `::1`, `::ffff:127.0.0.1`) never need the key.
- The existing Host and Origin checks stay. LAN mode adds `http://<ipv4>:<PORT>` for each non-internal IPv4 interface to the allowed origins.
- LAN is for the live server (`npm start`), which serves the built client from one origin. Vite dev stays localhost only.
- Style: TypeScript strict, small modules, no emoji or em dashes in docs or comments (CLAUDE.md).
- Server edits restart dev games (memory: server-edits-kill-games). Batch server changes and say so before restarting a dev server.

## Review Focus

1. A guest reloads the page: the old socket closes, and the new one must get the same seat back. Test in Task 3: after `release(ws1)`, `claimSeat(ws2, seat)` succeeds.
2. A second socket tries to take a seat someone already holds: refuse with "seat taken"; don't steal it. Test in Task 3.
3. A wrong or missing key from a LAN address: 403 on HTTP and the WebSocket upgrade, and no key or path details in the error. Test in Task 1.
4. A LAN guest opens `#game/<id>/watch`, or a game with no free seat. Guests never spectate (spectator state is unfiltered); show a descriptive error instead. Test in Task 3.
5. Old `games.setup` rows hold `humanSeat`, not `humanSeats`: rematch of an old game must still work. Test in Task 2.

---

### Task 1: Host key and LAN listen

**Files:**
- Create: `server/lan.ts`, `server/lan.test.ts`
- Modify: `server/config.ts` (LAN origins), `server/index.ts:179-212` (request guard, key redirect, listen address, `/api/lan`)

**Interfaces:**
- Produces (`server/lan.ts`):
  - `LAN: boolean` (from `process.env.LAN === "1"`)
  - `HOST_KEY: string`
  - `isLoopback(addr: string | undefined): boolean`
  - `keyMatches(cookieHeader: string | undefined, key: string): boolean` parses `hostKey` from a Cookie header
  - `lanOrigins(port: number, ifaces: ReturnType<typeof os.networkInterfaces>): string[]` returns `http://<ipv4>:<port>` for non-internal IPv4 only
  - `lanAllowed(req: IncomingMessage): boolean` is true when not LAN, or loopback, or the key matches
- Produces (HTTP): `GET /api/lan` returns `{ urls: string[] }` (each `http://<ip>:<port>/?key=<key>`, empty when LAN is off). Loopback only, 403 otherwise.

- [ ] **Step 1: Write failing tests in `server/lan.test.ts`**

```ts
test("isLoopback accepts v4, v6 and mapped loopback only", () => {
  for (const a of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) assert.equal(isLoopback(a), true, a);
  for (const a of ["192.168.1.5", "::ffff:192.168.1.5", undefined]) assert.equal(isLoopback(a), false, String(a));
});
test("keyMatches reads hostKey from a cookie header", () => {
  assert.equal(keyMatches("a=1; hostKey=abc", "abc"), true);
  assert.equal(keyMatches("hostKey=abd", "abc"), false);
  assert.equal(keyMatches("hostKey=ab", "abc"), false); // length differs: no throw from timingSafeEqual
  assert.equal(keyMatches(undefined, "abc"), false);
});
test("lanOrigins lists external IPv4 only", () => {
  const ifaces = { lo0: [{ address: "127.0.0.1", family: "IPv4", internal: true }], en0: [
    { address: "192.168.1.5", family: "IPv4", internal: false }, { address: "fe80::1", family: "IPv6", internal: false }] };
  assert.deepEqual(lanOrigins(5174, ifaces as never), ["http://192.168.1.5:5174"]);
});
```

- [ ] **Step 2: Run and confirm they fail**

Run: `npx tsx --test server/lan.test.ts`
Expected: FAIL, module `./lan.ts` not found.

- [ ] **Step 3: Implement `server/lan.ts`.** Then wire it in:
  - `config.ts`: when `LAN`, add `lanOrigins(PORT, networkInterfaces())` to `ALLOWED_ORIGINS`. Allowed hosts derive from that set already.
  - `index.ts`: `requestAllowed(req)` also requires `lanAllowed(req)`. This covers HTTP and `verifyClient` for `/ws`.
  - `index.ts`: before the guard, a GET with `?key=` equal to `HOST_KEY` (and an allowed Host) answers 302 to `/#join` with the cookie set. A wrong key falls through to the guard and gets 403.
  - `index.ts`: route `GET /api/lan` (loopback only).
  - `index.ts`: `server.listen(PORT, LAN ? "0.0.0.0" : "127.0.0.1")`. When LAN is on, log each invite URL.
  - Update the "Bind to loopback only" comment.

- [ ] **Step 4: Run tests and typecheck**

Run: `npx tsx --test server/lan.test.ts && npm run typecheck`
Expected: PASS, no type errors.

- [ ] **Step 5: Manual check.** Run `LAN=1 npm start`. On the same machine, curl the host's LAN IP without the cookie (`curl -s -o /dev/null -w '%{http_code}' http://<lan-ip>:5174/api/decks`): expect `403`. With `-H 'Cookie: hostKey=<key>'`: expect `200`. `http://commander.localhost:5174` still works with no key.

- [ ] **Step 6: Commit** `git commit -m "LAN mode: listen on all interfaces behind a shared host key"`

### Task 2: Several human seats per game

**Files:**
- Modify: `server/games.ts` (`createGame`, `seatFromDeck`, `brainSummary`, `rematch`, "Game started" log line), `src/net/api.ts:61-69`, `src/ui/new-game.ts`
- Test: `server/games.test.ts`

**Interfaces:**
- Produces:
  - `humanSeatsOf(setup: { humanSeats?: number[]; humanSeat?: number | null }): number[]` in `server/games.ts`, exported. It reads new and old stored setups.
  - `createGame` body becomes `{ deckIds: number[]; humanSeats?: number[]; ai?: (SeatAi | null)[] }`. Validate: integers, unique, each `< deckIds.length`.
  - `rematch` returns `{ id: string; humanSeats: number[] }`.
  - Seat names: if exactly one human, that seat is `"You"` (unchanged). If more than one, humans are `"Player <i+1>"`.
  - `api.newGame(deckIds: number[], humanSeats: number[], ai: SeatAi[])`, `api.rematch(id) -> { id; humanSeats }`, `api.lan() -> { urls: string[] }`.

- [ ] **Step 1: Write failing tests in `server/games.test.ts`**

```ts
test("humanSeatsOf reads new and old setups", () => {
  assert.deepEqual(humanSeatsOf({ humanSeats: [0, 2] }), [0, 2]);
  assert.deepEqual(humanSeatsOf({ humanSeat: 1 }), [1]);
  assert.deepEqual(humanSeatsOf({ humanSeat: null }), []);
  assert.deepEqual(humanSeatsOf({}), []);
});
test("brainSummary names the winning human when several play", () => {
  // seats: Player 1 and Player 2 human, AI 3; winner 1
  assert.match(brainSummary(fixture, 1), /^Player 2 wins\./);
});
```
Build `fixture` from the existing `brainSummary` call shape (`seats`, `advice`, `brainNames`, `log`). The one-human case keeps "You win!".

- [ ] **Step 2: Run and confirm they fail.** `npx tsx --test server/games.test.ts`. Expected: FAIL, `humanSeatsOf` is not exported.

- [ ] **Step 3: Implement.**
  - Store `humanSeats` in `games.setup`.
  - `brainSummary` says "You win!" only when the game has a single human.
  - New-game screen: each seat card except seat 1 gets a segmented "AI | Player" toggle, shown only when `GET /api/lan` returns URLs. A Player seat hides its AI profile box and reads "Open seat". Send `humanSeats` (seat 0 plus Player seats, or `[]` when watching).
  - Rematch starts the host on `humanSeats[0] ?? null`.

- [ ] **Step 4: Run all tests and typecheck.** `npm test && npm run typecheck`. Expected: all pass.

- [ ] **Step 5: Commit** `git commit -m "Games take several human seats"`

### Task 3: Seat claiming, spectators, undo and pace

**Files:**
- Create: `server/seats.ts`, `server/seats.test.ts`
- Modify: `server/games.ts` (join, close, undo, pace handlers in `attachGameSockets`; `sendState` masks `canUndo`), `src/ui/game.ts:157-166` (refused join)

**Interfaces:**
- Consumes: `Session.clients: Map<WebSocket, number | null>`, `SeatConfig.controller`
- Produces (`server/seats.ts`, generic over the socket type so tests use plain objects):
  - `claimSeat<W>(clients: Map<W, number | null>, humans: number[], ws: W, seat: number | null, local: boolean): number | null`. It returns the claimed seat, or `null` for a spectator. It throws `"Seat <n+1> is taken by another player."` when another socket holds the seat. A non-local socket must claim a human seat: anything else (null, an AI seat) throws `"No open seat to join in this game. Ask the host to start one with a Player seat."` A local socket asking for null or an AI seat spectates only when `humans.length <= 1` (the host's existing Watch mode); with more humans it gets the same no-open-seat error.
  - `undoAllowed(humans: number[]): boolean` is `humans.length <= 1`.
- The connection handler gets `req` (`wss.on("connection", (ws, req) => ...)`); `local = isLoopback(req.socket.remoteAddress)`.
- Pace: only `local` sockets may set it; others get an error.

- [ ] **Step 1: Write failing tests in `server/seats.test.ts`**

```ts
test("a free human seat is claimed, a held one is refused, a released one is reclaimed", () => {
  const c = new Map<string, number | null>();
  assert.equal(claimSeat(c, [0, 2], "a", 2, false), 2);
  c.set("a", 2);
  assert.throws(() => claimSeat(c, [0, 2], "b", 2, false), /Seat 3 is taken/);
  c.delete("a");
  assert.equal(claimSeat(c, [0, 2], "b", 2, false), 2);
});
test("guests never spectate; the host keeps Watch for games with at most one human", () => {
  assert.throws(() => claimSeat(new Map(), [0, 2], "a", 1, false), /No open seat/);
  assert.throws(() => claimSeat(new Map(), [], "a", null, false), /No open seat/);
  assert.equal(claimSeat(new Map(), [], "a", null, true), null);
  assert.equal(claimSeat(new Map(), [0], "a", null, true), null);
  assert.throws(() => claimSeat(new Map(), [0, 1], "a", null, true), /No open seat/);
});
test("undo only with a single human", () => {
  assert.equal(undoAllowed([0]), true);
  assert.equal(undoAllowed([0, 1]), false);
});
```

- [ ] **Step 2: Run and confirm they fail.** `npx tsx --test server/seats.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement `server/seats.ts` and use it in the join handler.** It replaces the "Only the human seat can be claimed" line. Assign the handler's `session` variable only after `claimSeat` succeeds: today it is set first, and the catch block then resends state as a spectator view (`session.clients.get(ws) ?? null`), which would hand a refused guest the full unfiltered board. Then:
  - The undo handler throws `"undo is off with several players"` when `!undoAllowed`.
  - `sendState` sends `canUndo: view.canUndo && undoAllowed(...)`.
  - The pace handler requires `local`.
  - The existing close handler already frees the seat.
  - `src/ui/game.ts`: an `error` message that arrives before any state replaces the game screen with the message and a "Back to Join" link (`#join`), instead of a hint over an empty board.

- [ ] **Step 4: Run all tests and typecheck.** `npm test && npm run typecheck`. Expected: all pass.

- [ ] **Step 5: Commit** `git commit -m "Seat claiming for several players; no peeking, undo or pace from guests"`

### Task 4: Join screen and invite link

**Files:**
- Create: `src/ui/join.ts`
- Modify: `server/games.ts` (`liveGames()`), `server/index.ts` (route), `src/net/api.ts`, `src/main.ts` (nav link and `#join` route), `src/style.css` if needed

**Interfaces:**
- Consumes: `api.lan()` (Task 2), `humanSeats` (Task 2), the spectator rule (Task 3)
- Produces:
  - `liveGames(): { id: string; players: { name: string; deck: string; human: boolean; taken: boolean }[] }[]` covering running sessions only. `taken` means some socket holds the seat.
  - `GET /api/games/live` returns it.
  - `api.liveGames()`.
  - `joinScreen(root: HTMLElement): Promise<void>`

- [ ] **Step 1: Implement `liveGames` and the route.** Add a test in `server/games.test.ts` only if `liveGames` gains logic beyond mapping session fields. Otherwise the typecheck covers it.

- [ ] **Step 2: Implement `joinScreen`.**
  - One row per live game: players with deck names.
  - A "Take seat N" button for each human seat that isn't taken, linking to `#game/<id>/<N>`.
  - No Watch button. A game with no free human seat shows "No open seats: every player seat is taken or played by AI."
  - Empty state: "No games running. The host starts one from New game and sets a seat to Player."
  - Host only (when `api.lan()` returns URLs): an "Invite" box above the list with each URL and a Copy button (`navigator.clipboard.writeText`).
  - Refresh every 3 s while the screen is open; return a cleanup that clears the interval (`route()` in `main.ts` holds `cleanup`).

- [ ] **Step 3: Add a "Join" nav link and the `#join` route in `src/main.ts`.**

- [ ] **Step 4: Typecheck and tests.** `npm run typecheck && npm test`. Expected: all pass.

- [ ] **Step 5: Manual end-to-end check.**
  1. Run `LAN=1 npm start`. Open `http://commander.localhost:5174/#new`, set seat 2 to Player, and start.
  2. In a private window, open the invite URL from Join. Expect a redirect to `#join`, the game listed, and "Take seat 2".
  3. Take it. Both windows play their own seat and see only their own hand. AI seats act.
  4. Reload the guest window: it returns to seat 2.
  5. Open a third window on the same invite URL, then try seat 2: expect "Seat 2 is taken by another player." Try `#game/<id>/watch`: expect the no-open-seat error. The game screen shows the server's error text, not a blank board.
  6. Undo is hidden for both players.

- [ ] **Step 6: Commit** `git commit -m "Join screen and LAN invite link"`

### Task 5: Docs

**Files:**
- Create: `docs/adr/0013-lan-multiplayer.md`
- Modify: `docs/adr/0003-local-server.md` (Status: amended by 0013), `docs/adr/README.md` (index), `README.md` (a "Play on your network" section), `CLAUDE.md` (env list: `LAN`, `HOST_KEY`; Current step), `CHANGELOG.md` (Unreleased)

- [ ] **Step 1: Write ADR 0013.** Context: friends on one network. Decision: opt-in `LAN=1`, one shared host key in an HttpOnly cookie, loopback exempt, first-come seat claiming, the host's deck library shared. Consequences:
  - Anyone with the key can use every API, including editing and deleting decks, and creating games on paid AI brains.
  - A dropped player's seat waits until they rejoin.
  - No internet play.
  - Undo is off with several players.
  - Guests can't spectate. The host's Watch mode stays, for games with at most one human.
- [ ] **Step 2: Update the other docs above.** Write no machine-specific details into the docs (memory: no-local-setup-in-docs).
- [ ] **Step 3: Commit** `git commit -m "Docs: LAN multiplayer"`

## Out of scope

Accounts, internet play, per-player deck libraries, timing out an absent player's seat to the AI, a lobby that holds the game until every seat is filled (AI seats act and human seats simply wait), and the Vite dev server on the LAN.
