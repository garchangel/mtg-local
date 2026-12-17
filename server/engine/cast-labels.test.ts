import { test } from "node:test";
import assert from "node:assert/strict";
import { alternativeCastLabel } from "./cast-labels.ts";

const cost = (c: unknown) => String(c);

test("alternative cast choices say how the card is cast and for what", () => {
  const morph = { keyword: "FaceDown", normal_cost: "{1}{B}", alternative_cost: "{3}" };
  assert.equal(alternativeCastLabel("Normal", morph, cost), "Cast normally for {1}{B}");
  assert.equal(alternativeCastLabel("Alternative", morph, cost), "Cast face down as a 2/2 (turn it face up later for its morph or disguise cost) for {3}");
  // A non-mana alternative cost (Solitude's evoke) has no price to show.
  assert.equal(alternativeCastLabel("Alternative", { keyword: { type: "Evoke" }, normal_cost: "{3}{W}{W}" }, cost), "Cast with evoke: it is sacrificed when it enters");
  assert.equal(alternativeCastLabel("Alternative", { keyword: "NewThing", alternative_cost: "{2}" }, cost), "Cast with new thing for {2}");
});
