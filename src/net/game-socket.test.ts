import { test } from "node:test";
import assert from "node:assert/strict";
import { retakeSeat } from "./game-socket";

test("a seat refused as taken after the game was showing is retried; a first refusal is not", () => {
  const taken = { type: "error", message: "Seat 2 is taken by another player." } as const;
  assert.equal(retakeSeat(taken, true), true);
  assert.equal(retakeSeat(taken, false), false);
  assert.equal(retakeSeat({ type: "error", message: "Undo is off with several players." }, true), false);
});
