import { test } from "node:test";
import assert from "node:assert/strict";
import { AI_NAMES, aiNames } from "./names.ts";

test("aiNames gives distinct names and skips taken ones", () => {
  const names = aiNames(3, ["Ada"]);
  assert.equal(names.length, 3);
  assert.equal(new Set(names).size, 3);
  assert.ok(names.every((n) => AI_NAMES.includes(n) && n !== "Ada"));
});
