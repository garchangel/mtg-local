import { test } from "node:test";
import assert from "node:assert/strict";
import { eachGraveyardScope, emptyGraveyardLine } from "./graveyard-notes.ts";

// Kefka, Dancing Mad's end step trigger, as the engine parses it (trimmed).
const kefka = {
  effect: { type: "ChooseFromZone", zone: "Graveyard", zone_owner: { Each: "Opponents" }, random: true },
  sub_ability: { effect: { type: "ChangeZoneAll", origin: "Graveyard", destination: "Exile", target: { type: "TrackedSet", id: 0 } } },
};
// Espers to Magicite: "Exile each opponent's graveyard."
const espers = {
  effect: { type: "ChangeZoneAll", origin: "Graveyard", destination: "Exile",
    target: { type: "Typed", properties: [{ type: "Owned", controller: "Opponent" }, { type: "InZone", zone: "Graveyard" }] } },
};
const seat = (n: number) => (n === 0 ? "You" : `AI ${n + 1}`);
const players = (gy: number[]) => gy.map((n, id) => ({ id, graveyard: Array(n).fill(1) }));

test("finds effects that reach into each opponent's or each player's graveyard", () => {
  assert.equal(eachGraveyardScope(kefka), "Opponents");
  assert.equal(eachGraveyardScope(espers), "Opponents");
  assert.equal(eachGraveyardScope({ effect: { type: "ChooseFromZone", zone: "Graveyard", zone_owner: { Each: "All" } } }), "All");
  assert.equal(eachGraveyardScope({ effect: { type: "Draw" } }), null);
  assert.equal(eachGraveyardScope(undefined), null);
});

test("names the players whose graveyards were empty, so a skipped player doesn't look like a bug", () => {
  const line = emptyGraveyardLine("Kefka, Dancing Mad's trigger", "Opponents", 0, players([5, 0, 0, 0]), new Set([1]), seat);
  assert.equal(line, "AI 3's and AI 4's graveyards were empty, so Kefka, Dancing Mad's trigger found nothing there");
  assert.equal(emptyGraveyardLine("X", "Opponents", 0, players([0, 0, 3, 3]), new Set([1, 2, 3]), seat), null);
  assert.equal(emptyGraveyardLine("X", "All", 1, players([0, 2, 0]), new Set([1]), seat), "Your and AI 3's graveyards were empty, so X found nothing there");
  // An eliminated player is not in the game any more.
  assert.equal(emptyGraveyardLine("X", "Opponents", 0, [{ id: 0, graveyard: [] }, { id: 1, graveyard: [], is_eliminated: true }], new Set(), seat), null);
});
