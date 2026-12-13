import { test } from "node:test";
import assert from "node:assert/strict";
import { retakeSeat } from "./game-socket";

const taken = { type: "error", message: "Seat 2 is taken by another player." } as const;

test("a seat refused as taken after the game was showing is retried; a first refusal is not", () => {
  assert.equal(retakeSeat(taken, true, 0), true);
  assert.equal(retakeSeat(taken, false, 0), false);
  assert.equal(retakeSeat({ type: "error", message: "Undo is off with several players." }, true, 0), false);
});

test("retries stop once the heartbeat would have freed a dead seat, so the refusal shows", () => {
  assert.equal(retakeSeat(taken, true, 2), true);
  assert.equal(retakeSeat(taken, true, 20), false);
});
