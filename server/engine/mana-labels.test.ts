import { test } from "node:test";
import assert from "node:assert/strict";
import { manaLabel, manaPrompt, withManaActions } from "./mana-labels.ts";

const name = (id: number) => ({ 5: "Treasure", 6: "Forest", 7: "City of Brass" })[id] ?? "?";
const source = (id: number, extra: object) => ({ type: "ActivateManaSource", data: { selection: { source: { object_id: id, incarnation: 0 }, penalty: "None", ...extra } } });

test("mana sources name the card, the mana and the cost, and point at the card", () => {
  assert.deepEqual(manaLabel(source(5, { mana_type: "Red", penalty: "Sacrifices" }), "ManaSourceSelection", name),
    { label: "Sacrifice Treasure: add {R} (red)", cardId: 5 });
  assert.equal(manaLabel({ ...source(6, { mana_type: "Green" }), type: "TapLandForMana" }, "ManaPayment", name)?.label, "Tap Forest: add {G} (green)");
  assert.equal(manaLabel(source(7, { mana_type: "Blue", penalty: { DealsDamageOnResolution: { fixed_amount: 1 } } }), "ManaPayment", name)?.label,
    "Tap City of Brass: add {U} (blue) (deals 1 damage to you)");
});

test("color choices say which mana; passing in a payment finishes it, elsewhere it is untouched", () => {
  assert.equal(manaLabel({ type: "ChooseManaColor", data: { choice: { type: "SingleColor", data: "Black" }, count: 1 } }, "ChooseManaColor", name)?.label, "Add {B} (black)");
  assert.equal(manaLabel({ type: "ChooseManaColor", data: { choice: { type: "SingleColor", data: "Red" }, count: 3 } }, "ChooseManaColor", name)?.label, "Add {R}{R}{R} (red, from 3 sources)");
  assert.equal(manaLabel({ type: "ChooseManaColor", data: { choice: { type: "Combination", data: ["Red", "Green"] } } }, "ChooseManaColor", name)?.label, "Add {R}{G}");
  assert.match(manaLabel({ type: "PassPriority" }, "ManaPayment", name)!.label, /^Finish paying/);
  assert.equal(manaLabel({ type: "PassPriority" }, "Priority", name), null);
  assert.equal(manaPrompt({ type: "ChooseManaColor", data: { context: { type: "ManaAbility", data: { source_id: 5 } } } }, name), "Treasure: choose the mana to add");
});

test("while paying, per-card mana actions become choices, sources first when picking one", () => {
  const sac = source(5, { mana_type: "Red", penalty: "Sacrifices" });
  const back = { type: "BackToManaPayment" };
  const byObject = { 5: [{ action: sac }, { action: { type: "ActivateAbility", data: { source_id: 5 } } }] };
  assert.deepEqual(withManaActions("ManaSourceSelection", [back], byObject), [sac, back]);
  // The flat "Activate Treasure" says less than the mana action for the same card.
  const pass = { type: "PassPriority" };
  assert.deepEqual(withManaActions("ManaPayment", [pass, { type: "ActivateAbility", data: { source_id: 5 } }], byObject), [pass, sac]);
  assert.deepEqual(withManaActions("Priority", [pass], byObject), [pass]);
});

test("the engine's camelCase by-object list (bare actions with an interaction id) adds the land taps", () => {
  const tap = { type: "TapLandForMana", data: { selection: { source: { object_id: 6, incarnation: 0 }, mana_type: "Green", penalty: "None" } } };
  const pass = { type: "PassPriority" };
  assert.deepEqual(withManaActions("ManaPayment", [pass], { 6: [{ ...tap, interactionActionId: "x" }] }), [pass, tap]);
});
