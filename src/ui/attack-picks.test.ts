import { test } from "node:test";
import assert from "node:assert/strict";
import { AttackPicks } from "./attack-picks";

// Targets: 0 = AI 2, 1 = AI 3, 2 = AI 4. Every creature may attack any of them unless noted.
const any = [0, 1, 2];
const allowed = new Map([[10, any], [11, any], [12, [0]]]);
const make = () => new AttackPicks((id) => allowed.get(id) ?? []);

test("creatures attack the selected target; changing the target never moves them", () => {
  const p = make();
  p.toggle(10);
  p.setTarget(1);
  p.toggle(11);
  assert.deepEqual([...p.picked], [[10, 0], [11, 1]]);
});

test("clicking a creature at the selected target takes it out; one sent elsewhere moves here", () => {
  const p = make();
  p.toggle(10);
  p.setTarget(2);
  assert.equal(p.toggle(10), true);
  assert.deepEqual([...p.picked], [[10, 2]]);
  p.toggle(10);
  assert.equal(p.picked.size, 0);
});

test("a creature that cannot attack the selected target is refused, not sent elsewhere", () => {
  const p = make();
  p.setTarget(1);
  assert.equal(p.toggle(12), false);
  assert.equal(p.picked.size, 0);
});

test("all sends every creature able to attack the selected target; clear empties", () => {
  const p = make();
  p.toggle(12);
  p.setTarget(1);
  p.all([10, 11, 12]);
  assert.deepEqual([...p.picked], [[12, 0], [10, 1], [11, 1]]);
  p.clear();
  assert.equal(p.picked.size, 0);
});
