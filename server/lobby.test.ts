import { test } from "node:test";
import assert from "node:assert/strict";
import { expire, hold, leave, LEASE_MS, LOBBY_IDLE_MS, lobbyView, openLobby, stale, startProblem } from "./lobby.ts";

const setup = (humans: number[]) => ({ deckIds: [1, 2, 3, 4], humanSeats: humans });
const name = (id: number) => `Deck ${id}`;

test("a Player seat is held by the first token, renewed by polling, freed after the lease", () => {
  const l = openLobby("L", setup([0, 2]), 0);
  hold(l, 2, "a", 0);
  assert.throws(() => hold(l, 2, "b", 1000), /Seat 3 is taken by another player/);
  hold(l, 2, "a", 10_000);
  expire(l, 10_000 + LEASE_MS - 1);
  assert.equal(lobbyView(l, name).seats[2]!.taken, true);
  expire(l, 10_000 + LEASE_MS + 1);
  assert.equal(lobbyView(l, name).seats[2]!.taken, false);
  hold(l, 2, "b", 30_000);
});

test("only Player seats can be held: not the host's seat 1, not an AI seat", () => {
  const l = openLobby("L", setup([0, 2]), 0);
  assert.throws(() => hold(l, 0, "a", 0), /Seat 1 is the host's seat/);
  assert.throws(() => hold(l, 1, "a", 0), /Seat 2 is played by AI/);
  assert.throws(() => openLobby("M", setup([0]), 0), /a lobby needs a Player seat/);
});

test("the holder picks a deck and marks ready; a new deck clears ready", () => {
  const l = openLobby("L", setup([0, 2]), 0);
  hold(l, 2, "a", 0, { deckId: 7, ready: true });
  assert.equal(l.setup.deckIds[2], 7);
  assert.equal(lobbyView(l, name).seats[2]!.ready, true);
  hold(l, 2, "a", 1, { deckId: 8 });
  assert.equal(lobbyView(l, name).seats[2]!.ready, false);
});

test("after the start, holding changes nothing, so a late poll only learns the game", () => {
  const l = openLobby("L", setup([0, 2]), 0);
  l.gameId = "g";
  hold(l, 2, "b", 0, { deckId: 9, ready: true });
  assert.equal(lobbyView(l, name).seats[2]!.taken, false);
  assert.equal(l.setup.deckIds[2], 3);
  assert.equal(lobbyView(l, name).gameId, "g");
});

test("startProblem names the seat that holds up the start", () => {
  const l = openLobby("L", setup([0, 2, 3]), 0);
  assert.equal(startProblem(l), "Seat 3 has no player yet.");
  hold(l, 2, "a", 0, { ready: true });
  hold(l, 3, "b", 0);
  assert.equal(startProblem(l), "Seat 4 is not ready.");
  hold(l, 3, "b", 0, { ready: true });
  assert.equal(startProblem(l), null);
});

test("views never carry tokens; mine marks the caller's seat; leave frees it", () => {
  const l = openLobby("L", setup([0, 2]), 0);
  hold(l, 2, "secret", 0);
  const v = lobbyView(l, name, "secret");
  assert.equal(JSON.stringify(v).includes("secret"), false);
  assert.equal(v.seats[2]!.mine, true);
  leave(l, "secret");
  assert.equal(lobbyView(l, name).seats[2]!.taken, false);
});

test("a lobby goes stale when the host stops polling; a started one lasts as long, for guests coming back late", () => {
  const l = openLobby("L", setup([0, 2]), 0);
  assert.equal(stale(l, LOBBY_IDLE_MS - 1), false);
  assert.equal(stale(l, LOBBY_IDLE_MS + 1), true);
  l.startedAt = 5 * 60_000; l.gameId = "g";
  assert.equal(stale(l, 5 * 60_000 + 2 * 60_000), false, "a guest back after two minutes still finds the game");
  assert.equal(stale(l, 5 * 60_000 + LOBBY_IDLE_MS + 1), true);
});

test("while the game is being created, guest changes are refused, not silently dropped", () => {
  const l = openLobby("L", setup([0, 2]), 0);
  hold(l, 2, "a", 0, { deckId: 7, ready: true });
  l.startedAt = 1;
  assert.throws(() => hold(l, 2, "a", 2, { deckId: 8 }), /The game is starting/);
  assert.equal(l.setup.deckIds[2], 7);
  hold(l, 2, "a", 3);
  leave(l, "a");
  assert.equal(lobbyView(l, name).seats[2]!.taken, true, "leaving during the start keeps the seat for the game");
});
