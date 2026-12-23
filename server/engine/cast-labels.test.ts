import { test } from "node:test";
import assert from "node:assert/strict";
import { alternativeCastLabel, graveyardCastSources, handAbilityLabel } from "./cast-labels.ts";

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

test("a graveyard cast names the permanent that allows it", () => {
  const permission = (types: string[]) => ({ mode: { GraveyardCastPermission: { play_mode: "Cast" } }, affected: { type: "Typed", type_filters: types } });
  const st = {
    battlefield: [1, 2, 3],
    objects: {
      1: { id: 1, name: "Exploration Broodship", controller: 0, static_definitions: [permission(["Permanent"])] },
      2: { id: 2, name: "Llanowar Elves", controller: 0, static_definitions: [] },
      3: { id: 3, name: "Opposing Broodship", controller: 1, static_definitions: [permission(["Permanent"])] },
      10: { id: 10, owner: 0, zone: "Graveyard", card_types: { core_types: ["Creature"] } },
      11: { id: 11, owner: 0, zone: "Graveyard", card_types: { core_types: ["Sorcery"] } },
    },
  };
  assert.deepEqual(graveyardCastSources(st, st.objects[10]).map((o) => o.id), [1]);
  // A flashback sorcery is not a permanent spell: Broodship does not allow it.
  assert.deepEqual(graveyardCastSources(st, st.objects[11]), []);
});
