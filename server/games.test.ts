import { test } from "node:test";
import assert from "node:assert/strict";
import { brainSummary, checkPassing, spokeThisRound, closeLobby, createGame, humanSeatsOf, liveGames, lobbyById, lobbyList, openLobbyFor, shareOnce, startLobby } from "./games.ts";
import { openDb } from "./db.ts";
import { saveDeck } from "./decks/repo.ts";
import { hold } from "./lobby.ts";
import type { SeatConfig } from "./engine/adapter.ts";

test("passing requests are validated and stripped of extra fields", () => {
  assert.deepEqual(checkPassing({ type: "pass-turn", extra: 1 }), { type: "pass-turn" });
  assert.deepEqual(checkPassing({ type: "mode", mode: "FullControl" }), { type: "mode", mode: "FullControl" });
  assert.deepEqual(checkPassing({ type: "stops", stops: [{ phase: "End", scope: "OpponentsTurns", x: 1 }] }), { type: "stops", stops: [{ phase: "End", scope: "OpponentsTurns" }] });
  for (const bad of [null, {}, { type: "mode", mode: "God" }, { type: "stops", stops: [{ phase: "Untap", scope: "AllTurns" }] }, { type: "stops", stops: "End" }]) {
    assert.throws(() => checkPassing(bad), /malformed/);
  }
});

test("humanSeatsOf reads new and old setups", () => {
  assert.deepEqual(humanSeatsOf({ humanSeats: [0, 2] }), [0, 2]);
  assert.deepEqual(humanSeatsOf({ humanSeat: 1 }), [1]);
  assert.deepEqual(humanSeatsOf({ humanSeat: null }), []);
  assert.deepEqual(humanSeatsOf({}), []);
});

const summarySeat = (name: string, human: boolean) => ({ name, controller: human ? "human" : "ai" }) as SeatConfig;
const noAdvice = { asked: 0, llm: 0, overrides: 0, blocks: 0, responses: 0 };

test("brainSummary names the winning human when several play", () => {
  const s = { seats: [summarySeat("Player 1", true), summarySeat("Player 2", true), summarySeat("AI 3", false)], advice: [noAdvice, noAdvice, noAdvice], brainNames: ["you", "you", "Engine"], log: [] };
  assert.match(brainSummary(s, 1), /^Player 2 wins\./);
});

test("brainSummary still says You win! with one human", () => {
  const s = { seats: [summarySeat("You", true), summarySeat("AI 2", false)], advice: [noAdvice, noAdvice], brainNames: ["you", "Engine"], log: [] };
  assert.match(brainSummary(s, 0), /^You win!/);
});

test("liveGames lists running games with which human seats are taken", () => {
  const seat = (name: string, human: boolean) => ({ ...summarySeat(name, human), deckName: `${name} deck` }) as SeatConfig;
  const seats = [seat("Player 1", true), seat("AI 2", false), seat("Player 3", true)];
  const games = liveGames([
    { id: "a", status: "running", seats, clients: new Map([[{}, 0], [{}, null]]) },
    { id: "b", status: "over", seats, clients: new Map() },
  ]);
  assert.deepEqual(games, [{ id: "a", players: [
    { name: "Player 1", deck: "Player 1 deck", human: true, taken: true, host: true },
    { name: "AI 2", deck: "AI 2 deck", human: false, taken: false, host: false },
    { name: "Player 3", deck: "Player 3 deck", human: true, taken: false, host: false },
  ] }]);
});

test("bad game requests are the client's mistake (400), not a server failure", async () => {
  const db = openDb(":memory:");
  const is400 = (e: unknown) => (e as { status?: number }).status === 400;
  await assert.rejects(createGame(db, null as never, { deckIds: [1] }), is400);
  await assert.rejects(createGame(db, null as never, { deckIds: [1, 2], humanSeats: [5] }), is400);
});

test("shareOnce: callers asking for the same key at once get one result, and a failure is not kept", async () => {
  const cache = new Map<string, Promise<string>>();
  let made = 0;
  const make = async () => `game ${++made}`;
  const [a, b] = await Promise.all([shareOnce(cache, "g", make, () => true), shareOnce(cache, "g", make, () => true)]);
  assert.equal(a, "game 1");
  assert.equal(b, "game 1");
  assert.equal(await shareOnce(cache, "g", make, () => false), "game 2", "a result that is no longer good is made again");
  await assert.rejects(shareOnce(cache, "x", async () => { throw new Error("boom"); }, () => true));
  assert.equal(await shareOnce(cache, "x", make, () => true), "game 3");
});

/** Saves a deck: with a commander unless `commander` is false. */
function deck(db: ReturnType<typeof openDb>, name: string, commander = true): number {
  return saveDeck(db, name, [
    ...(commander ? [{ oracleId: `${name}-c`, name: `${name} Commander`, printing: null, board: "commander" as const, qty: 1 }] : []),
    { oracleId: `${name}-m`, name: `${name} Card`, printing: null, board: "main", qty: 1 },
  ]);
}

test("a lobby is opened only for a setup with a Player seat, and checked like a game", () => {
  const db = openDb(":memory:");
  const [a, b, c] = [deck(db, "A"), deck(db, "B"), deck(db, "C")];
  assert.throws(() => openLobbyFor(db, { deckIds: [a], humanSeats: [0] }), /choose 2 to 4 decks/);
  assert.throws(() => openLobbyFor(db, { deckIds: [a, b], humanSeats: [0] }), /a lobby needs a Player seat/);
  const { id } = openLobbyFor(db, { deckIds: [a, b, c], humanSeats: [0, 2] });
  assert.equal(lobbyList(db).some((l) => l.id === id), true);
  closeLobby(id);
  assert.throws(() => lobbyById(id), /The host closed this lobby/);
});

test("a bad deck on the host's or an AI seat is refused when the lobby opens, not at Start", () => {
  const db = openDb(":memory:");
  const [ok, none] = [deck(db, "Ok"), deck(db, "None", false)];
  assert.throws(() => openLobbyFor(db, { deckIds: [none, ok, ok], humanSeats: [0, 1] }), /None has no commander/);
  assert.throws(() => openLobbyFor(db, { deckIds: [ok, ok, 9999], humanSeats: [0, 1] }), /deck 9999 not found/);
});

test("two Start presses share one attempt: a failure reaches both, with no second try on unfrozen seats", async () => {
  const db = openDb(":memory:");
  const [a, b] = [deck(db, "A"), deck(db, "B")];
  const { id } = openLobbyFor(db, { deckIds: [a, b], humanSeats: [0, 1] });
  hold(lobbyById(id), 1, "guest-token-0123456789", Date.now(), { ready: true });
  db.prepare("DELETE FROM decks WHERE id = ?").run(b);
  const [x, y] = await Promise.allSettled([startLobby(db, null as never, id), startLobby(db, null as never, id)]);
  assert.equal(x.status, "rejected");
  assert.equal(y.status, "rejected");
  assert.equal((x as PromiseRejectedResult).reason, (y as PromiseRejectedResult).reason, "one attempt, one error");
  assert.equal(lobbyById(id).startedAt, null, "after a failure the seats unfreeze for another try");
  closeLobby(id);
});

test("startLobby refuses while a seat is not ready, with the reason", async () => {
  const db = openDb(":memory:");
  const { id } = openLobbyFor(db, { deckIds: [deck(db, "A"), deck(db, "B")], humanSeats: [0, 1] });
  await assert.rejects(startLobby(db, undefined as never, id), /Seat 2 has no player yet/);
  closeLobby(id);
});

test("each AI seat gets one line of table talk per round, counted from its own turn", () => {
  let seq = 0;
  const e = (seat: number | null, text: string, source: "engine" | "llm" = "engine") => ({ seq: seq++, seat, text, source });
  const log = [e(1, "Turn 1 — AI 2"), e(1, "AI 2 casts Sol Ring")];
  assert.equal(spokeThisRound(log, 1), false);
  log.push(e(1, '"Mana first, problems later."', "llm"), e(2, "Turn 2 — AI 3"));
  assert.equal(spokeThisRound(log, 1), true, "silent for the rest of the round");
  assert.equal(spokeThisRound(log, 2), false, "another seat still may speak");
  log.push(e(1, "AI 2 agrees: Attack. Lethal soon.", "llm"));
  assert.equal(spokeThisRound(log, 1), true, "an advisor reason is not talk and does not reset it");
  log.push(e(1, "Turn 5 — AI 2"));
  assert.equal(spokeThisRound(log, 1), false, "its next turn opens a new round");
});
