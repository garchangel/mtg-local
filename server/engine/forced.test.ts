import { test } from "node:test";
import assert from "node:assert/strict";
import { forcedChoice } from "./forced.ts";

const o = (id: string, label: string, kind = "ChooseTarget") => ({ id, label, kind });
const cancel = o("c", "Cancel casting", "CancelCast");

test("a cost or target with one possibility is taken; Cancel does not count", () => {
  assert.equal(forcedChoice("PayCost", [o("a", "Sacrifice Priest of Forgotten Gods", "SelectCards"), cancel]), "a");
  assert.equal(forcedChoice("TargetSelection", [cancel, o("t", "Target Nell's Grizzly Bears")]), "t");
});

test("two possibilities, your own only target, or another prompt still ask", () => {
  assert.equal(forcedChoice("TargetSelection", [cancel, o("a", "Target Nell's Bears"), o("b", "Target Uri's Elf")]), null);
  assert.equal(forcedChoice("TargetSelection", [cancel, o("a", "Target your Priest of Forgotten Gods")]), null);
  assert.equal(forcedChoice("TargetSelection", [cancel, o("a", "Target you")]), null);
  assert.equal(forcedChoice("Priority", [o("a", "Pass priority", "PassPriority")]), null);
});

test("combat damage division goes to the engine", () => {
  assert.equal(forcedChoice("AssignCombatDamage", [o("x", "3 to A, 1 to B", "AssignCombatDamage"), o("y", "4 to A", "AssignCombatDamage")]), "ai");
  assert.equal(forcedChoice("AssignCombatDamage", [o("x", "4 to A", "AssignCombatDamage")]), "x");
});
