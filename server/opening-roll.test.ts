import { test } from "node:test";
import assert from "node:assert/strict";
import { rollForFirst } from "./opening-roll.ts";

const dice = (...rolls: number[]) => () => rolls.shift() ?? assert.fail("ran out of rolls");

test("highest roll goes first", () => {
  const r = rollForFirst([0, 1, 2], dice(4, 17, 9));
  assert.equal(r.winner, 1);
  assert.equal(r.rounds.length, 1);
});

test("a tie for highest rerolls only the tied seats", () => {
  const r = rollForFirst([0, 1, 2, 3], dice(18, 3, 18, 5, 7, 12));
  assert.deepEqual(r.rounds[1]!.map((x) => x.seat), [0, 2]);
  assert.equal(r.winner, 2);
});

test("real rolls are 1 to 20", () => {
  for (let i = 0; i < 200; i++) {
    for (const { roll } of rollForFirst([0, 1, 2, 3]).rounds.flat()) assert.ok(roll >= 1 && roll <= 20);
  }
});
