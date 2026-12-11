import { test } from "node:test";
import assert from "node:assert/strict";
import { blockProblem } from "./blocks.ts";

const name = (id: number) => `#${id}`;

test("menace: one blocker on an attacker that needs two is explained", () => {
  const hints = { block_requirements: { "9": { count: 2, sources: [9] } } };
  assert.equal(blockProblem(hints, [[1, 9]], name), "#9 can't be blocked except by 2 or more creatures.");
  assert.equal(blockProblem(hints, [[1, 9], [2, 9]], name), null);
  assert.equal(blockProblem(hints, [], name), null);
});

test("a creature that must block, and an attacker that must be blocked", () => {
  assert.equal(blockProblem({ blocker_constraints: { "3": { kind: "MustBlock" } } }, [[1, 9]], name), "#3 must block this combat if able.");
  assert.equal(blockProblem({ blocker_constraints: { "3": { kind: "CantBlock" } } }, [[1, 9]], name), null);
  assert.equal(blockProblem({ must_be_blocked_targets: { "1": [8] } }, [[1, 9]], name), "#8 must be blocked if able.");
});
