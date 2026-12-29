import { test } from "node:test";
import assert from "node:assert/strict";
import { canAddMode, matchModes, type ModeOption } from "./mode-picker";

// "Choose three. You may choose the same mode more than once" over 4 modes, mode 3 unavailable (no target).
const options: ModeOption[] = [];
for (let a = 0; a < 3; a++) for (let b = a; b < 3; b++) for (let c = b; c < 3; c++) options.push({ id: `${a}${b}${c}`, modes: [a, b, c] });

test("modes add while a listed combination holds them, and Confirm needs an exact listed combination", () => {
  assert.equal(canAddMode(options, [0, 0, 0, 0], 3), false, "a mode no combination uses can't be added");
  assert.equal(canAddMode(options, [2, 0, 0, 0], 0), true, "the same mode a third time");
  assert.equal(canAddMode(options, [3, 0, 0, 0], 1), false, "a fourth pick of a choose-three");
  assert.equal(matchModes(options, [2, 0, 0, 0]), undefined);
  assert.equal(matchModes(options, [2, 0, 1, 0])?.id, "002");
});

test("an up-to choice with no repeats matches the empty choice and single modes", () => {
  const upTo: ModeOption[] = [{ id: "none", modes: [] }, { id: "a", modes: [0] }, { id: "b", modes: [1] }, { id: "ab", modes: [0, 1] }];
  assert.equal(matchModes(upTo, [0, 0])?.id, "none");
  assert.equal(canAddMode(upTo, [1, 0], 0), false, "no repeats");
  assert.equal(matchModes(upTo, [1, 1])?.id, "ab");
});
