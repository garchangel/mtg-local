import { test } from "node:test";
import assert from "node:assert/strict";
import { brainSummary, checkPassing, createGame, humanSeatsOf, liveGames } from "./games.ts";
import { openDb } from "./db.ts";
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
    { name: "Player 1", deck: "Player 1 deck", human: true, taken: true },
    { name: "AI 2", deck: "AI 2 deck", human: false, taken: false },
    { name: "Player 3", deck: "Player 3 deck", human: true, taken: false },
  ] }]);
});

test("bad game requests are the client's mistake (400), not a server failure", async () => {
  const db = openDb(":memory:");
  const is400 = (e: unknown) => (e as { status?: number }).status === 400;
  await assert.rejects(createGame(db, null as never, { deckIds: [1] }), is400);
  await assert.rejects(createGame(db, null as never, { deckIds: [1, 2], humanSeats: [5] }), is400);
});
