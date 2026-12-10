import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPassing } from "./games.ts";

test("passing requests are validated and stripped of extra fields", () => {
  assert.deepEqual(checkPassing({ type: "pass-turn", extra: 1 }), { type: "pass-turn" });
  assert.deepEqual(checkPassing({ type: "mode", mode: "FullControl" }), { type: "mode", mode: "FullControl" });
  assert.deepEqual(checkPassing({ type: "stops", stops: [{ phase: "End", scope: "OpponentsTurns", x: 1 }] }), { type: "stops", stops: [{ phase: "End", scope: "OpponentsTurns" }] });
  for (const bad of [null, {}, { type: "mode", mode: "God" }, { type: "stops", stops: [{ phase: "Untap", scope: "AllTurns" }] }, { type: "stops", stops: "End" }]) {
    assert.throws(() => checkPassing(bad), /malformed/);
  }
});
