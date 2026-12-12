import { test } from "node:test";
import assert from "node:assert/strict";
import { stepIndex, turnsUntil } from "./turns";

test("every engine step lights a tracker box", () => {
  assert.equal(stepIndex("Untap"), 0);
  assert.equal(stepIndex("Pre Combat Main"), 2);
  assert.equal(stepIndex("Declare Blockers"), 5);
  assert.equal(stepIndex("End Combat"), 6);
  assert.equal(stepIndex("Cleanup"), 8);
});

test("turns until yours skip players who are out", () => {
  const p = (lost: boolean[]) => lost.map((l, seat) => ({ seat, lost: l }));
  assert.equal(turnsUntil(p([false, false, false, false]), 1, 0), 3);
  assert.equal(turnsUntil(p([false, false, true, false]), 1, 0), 2);
  assert.equal(turnsUntil(p([false, false, false, false]), 3, 0), 1);
  assert.equal(turnsUntil(p([false, false, false, false]), 0, 0), null);
});
