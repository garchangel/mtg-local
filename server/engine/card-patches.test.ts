import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { CARD_DATA } from "./phase.ts";
import { PATCHES, patchCardData, type CardPatch } from "./card-patches.ts";

const fake: CardPatch = {
  card: "big bird", why: "test",
  broken: (r) => r.power === 1,
  apply: (r) => { r.power = 9; },
};
// A record with a u64 that JSON.parse would round: only the patched record may be re-serialized.
const data = '{"big bird":{"name":"Big Bird","power":1},"other":{"seed":18446744073709551615,"s":"a \\" } {"}}';

test("a patch rewrites only its own record and leaves the rest of the file byte for byte", () => {
  const out = patchCardData(data, [fake]);
  assert.deepEqual(out.applied, ["big bird"]);
  assert.equal(out.text, '{"big bird":{"name":"Big Bird","power":9},"other":{"seed":18446744073709551615,"s":"a \\" } {"}}');
});

test("a patch whose bug is gone upstream is skipped and reported, not applied", () => {
  const fixed = data.replace('"power":1', '"power":2');
  const out = patchCardData(fixed, [fake]);
  assert.equal(out.text, fixed);
  assert.deepEqual([out.applied, out.stale], [[], ["big bird"]]);
});

// Fails when the engine or its card data is updated and a patched card changed: check the upstream issue,
// then drop the patch (fixed) or rewrite it for the new record.
test("every card patch still matches the engine's card data", { skip: !existsSync(CARD_DATA) && "engine not built" }, () => {
  const out = patchCardData(readFileSync(CARD_DATA, "utf8"));
  assert.deepEqual(out.stale, []);
  assert.deepEqual(out.applied, PATCHES.map((p) => p.card));
});
