import { test } from "node:test";
import assert from "node:assert/strict";
import { alternativeCastLabel, handAbilityLabel } from "./cast-labels.ts";

const cost = (c: unknown) => String(c);

test("alternative cast choices say how the card is cast and for what", () => {
  const morph = { keyword: "FaceDown", normal_cost: "{1}{B}", alternative_cost: "{3}" };
  assert.equal(alternativeCastLabel("Normal", morph, cost), "Cast normally for {1}{B}");
  assert.equal(alternativeCastLabel("Alternative", morph, cost), "Cast face down as a 2/2 (turn it face up later for its morph or disguise cost) for {3}");
  // A non-mana alternative cost (Solitude's evoke) has no price to show.
  assert.equal(alternativeCastLabel("Alternative", { keyword: { type: "Evoke" }, normal_cost: "{3}{W}{W}" }, cost), "Cast with evoke: it is sacrificed when it enters");
  assert.equal(alternativeCastLabel("Alternative", { keyword: "NewThing", alternative_cost: "{2}" }, cost), "Cast with new thing for {2}");
});

test("abilities used from hand name the keyword, cost and effect", () => {
  const draw = { ability_tag: { type: "Cycling" }, effect: { type: "Draw", count: { type: "Fixed", value: 1 } } };
  assert.equal(handAbilityLabel("Gempalm Incinerator", draw, "{1}{R}, discard"), "Cycle Gempalm Incinerator ({1}{R}, discard): draw a card");
  const basic = { ability_tag: { type: "Cycling" }, effect: { type: "SearchLibrary", filter: { type: "Typed", type_filters: ["Land"], properties: [{ type: "HasSupertype", value: "Basic" }] } } };
  assert.equal(handAbilityLabel("Ash Barrens", basic, "{1}, discard"), "Cycle Ash Barrens ({1}, discard): search your library for a basic land");
  const island = { ability_tag: { type: "Cycling" }, effect: { type: "SearchLibrary", filter: { type: "Typed", type_filters: ["Card", { Subtype: "Island" }], properties: [] } } };
  assert.equal(handAbilityLabel("Lórien Revealed", island, "{1}, discard"), "Cycle Lórien Revealed ({1}, discard): search your library for an Island card");
  assert.equal(handAbilityLabel("Boseiju, Who Endures", { ability_tag: { type: "Channel" }, effect: { type: "Destroy" } }, "{1}{G}, discard"), "Channel Boseiju, Who Endures ({1}{G}, discard)");
});
