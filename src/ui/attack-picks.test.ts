import { test } from "node:test";
import assert from "node:assert/strict";
import { AttackPicks } from "./attack-picks";

// Targets: 0 = AI 2, 1 = AI 3, 2 = AI 4. Every creature may attack any of them unless noted.
const any = [0, 1, 2];
const allowed = new Map([[10, any], [11, any], [12, [0]]]);
const make = () => new AttackPicks((id) => allowed.get(id) ?? []);

test("creatures picked first follow the target chosen after them", () => {
  const p = make();
  p.toggle(10);
  p.toggle(11);
  p.setTarget(1);
  assert.deepEqual([...p.picked], [[10, 1], [11, 1]]);
});

test("target first, then creatures, still works", () => {
  const p = make();
  p.setTarget(2);
  p.toggle(10);
  assert.deepEqual([...p.picked], [[10, 2]]);
});

test("split attacks: a target change only moves the creatures picked since the last split", () => {
  const p = make();
  p.toggle(10);
  p.setTarget(1); // 10 -> AI 3
  p.toggle(11); // starts a new group, at AI 3
  p.setTarget(2); // 11 -> AI 4; 10 stays on AI 3
  assert.deepEqual([...p.picked], [[10, 1], [11, 2]]);
  p.setTarget(0); // changing your mind again moves only the newest group
  assert.deepEqual([...p.picked], [[10, 1], [11, 0]]);
});

test("a creature that cannot attack the new target keeps its target", () => {
  const p = make();
  p.toggle(12);
  p.toggle(10);
  p.setTarget(1);
  assert.deepEqual([...p.picked], [[12, 0], [10, 1]]);
});

test("clicking a picked creature removes it; all and clear", () => {
  const p = make();
  p.toggle(10);
  p.toggle(10);
  assert.equal(p.picked.size, 0);
  p.setTarget(1);
  p.all([10, 11, 12]);
  assert.deepEqual([...p.picked], [[10, 1], [11, 1]]);
  p.setTarget(2);
  assert.deepEqual([...p.picked], [[10, 2], [11, 2]]);
  p.clear();
  assert.equal(p.picked.size, 0);
});
