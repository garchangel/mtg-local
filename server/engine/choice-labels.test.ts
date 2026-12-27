import { test } from "node:test";
import assert from "node:assert/strict";
import { choiceLabel, choicePrompt, freeCastPrompt, modalFaceLabel, namedChoicePrompt, searchRule, type ChoiceContext } from "./choice-labels.ts";

const names: Record<number, string> = { 16: "Chain Reaction", 34: "Twinflame", 72: "Creative Technique", 5: "Elemental", 9: "Jace", 11: "Hero's Heirloom", 12: "Cloud" };
const ctx: ChoiceContext = {
  name: (id) => names[id] ?? `#${id}`,
  seat: (s) => ["You", "AI 2", "AI 3", "AI 4"][s]!,
  controller: (id) => (id === 9 ? 2 : undefined),
  mana: (c) => String(c),
};

test("a creature entering attacking asks who it attacks, one button per player or planeswalker", () => {
  assert.equal(choicePrompt("EntryAttackTargetChoice", { object_id: 5, valid_targets: [] }, ctx), "Elemental enters the battlefield attacking. Choose who it attacks.");
  assert.equal(choicePrompt("EntryAttackTargetChoice", { object_id: 5, purpose: "Reselect" }, ctx), "Elemental is attacking. Choose who it attacks now.");
  assert.equal(choiceLabel("ChooseEntryAttackTarget", { target: { type: "Player", data: 1 } }, {}, ctx), "Attack AI 2");
  assert.equal(choiceLabel("ChooseEntryAttackTarget", { target: { type: "Planeswalker", data: 9 } }, {}, ctx), "Attack Jace (AI 3's planeswalker)");
});

test("free cast window names each card and the way out", () => {
  assert.equal(choiceLabel("FreeCastWindowChoice", { selection: 34 }, {}, ctx), "Cast Twinflame for free");
  assert.equal(choiceLabel("FreeCastWindowChoice", {}, {}, ctx), "Done: cast nothing more");
  assert.equal(freeCastPrompt({ remaining_casts: 2, remaining_mv_budget: 6 }), "Cast up to 2 more of these spells for free, total mana value 6 or less, one at a time. Choose Done when finished.");
  assert.equal(freeCastPrompt({}), "Cast any number of these spells for free, one at a time. Choose Done when finished.");
  assert.equal(freeCastPrompt({ candidates: [9] }, ["AI 2's Ambition's Cost"]),
    "Cast any number of these spells for free, one at a time: AI 2's Ambition's Cost. Choose Done when finished.");
});

test("yes/no actions say what each answer does", () => {
  assert.equal(choiceLabel("PayUnlessCost", { pay: false }, {}, ctx), "Don't pay");
  assert.equal(choiceLabel("PayCombatTax", { accept: true }, { total_cost: "{4}" }, ctx), "Pay {4} and attack");
  assert.equal(choiceLabel("ChooseTopOrBottom", { top: false }, {}, ctx), "Put it on the bottom");
  assert.equal(choiceLabel("Equip", { equipment_id: 11, target_id: 12 }, {}, ctx), "Equip Hero's Heirloom to Cloud");
  assert.equal(choiceLabel("SubmitVoteCandidate", { candidate_index: 1 }, { option_labels: ["Grace", "Condemnation"] }, ctx), "Vote for Condemnation");
  assert.equal(choiceLabel("SomethingNew", {}, {}, ctx), null);
});

test("unless payments quote the card's own effect", () => {
  assert.equal(choicePrompt("UnlessPayment", { effect_description: "Counter that spell unless its controller pays {3}." }, ctx), "Pay to prevent it? (Counter that spell unless its controller pays {3})");
  assert.equal(choicePrompt("Priority", {}, ctx), null);
});

test("copies, damage splits and free casts say what happens", () => {
  assert.equal(choiceLabel("RetargetSpell", { new_targets: [{ Player: 2 }, null] }, {}, ctx), "New targets: AI 3, unchanged");
  assert.equal(choiceLabel("KeepAllCopyTargets", {}, {}, ctx), "Keep the same targets");
  assert.equal(choiceLabel("DistributeAmong", { distribution: [[{ Object: 5 }, 2], [{ Player: 1 }, 1]] }, {}, ctx), "2 to Elemental, 1 to AI 2");
  assert.equal(choiceLabel("AssignCombatDamage", { assignments: [[5, 3], [12, 0]], trample_damage: 2, controller_damage: 0 }, {}, ctx), "Deal 3 to Elemental, 2 to the player (trample)");
  assert.equal(choiceLabel("CascadeChoice", { choice: "Decline" }, {}, ctx), "Don't cast it (it goes to the bottom of your library)");
  assert.equal(choiceLabel("ChooseBranch", { index: 1 }, { branch_descriptions: ["Draw a card", "Create a Treasure"] }, ctx), "Create a Treasure");
  assert.equal(choicePrompt("DistributeAmong", { total: 3, unit: "Damage" }, ctx), "Divide 3 damage among the targets");
  assert.equal(choicePrompt("OpponentMayChoice", { source_id: 11, description: "An opponent may pay {2}." }, ctx), "Hero's Heirloom: pay {2}?");
  assert.equal(choicePrompt("MultiTargetSelection", { min_targets: 0, max_targets: 2 }, ctx), "Choose 0 to 2 targets");
});

test("named choices read the engine's choice type in either form, never [object Object]", () => {
  assert.equal(namedChoicePrompt({ choice_type: { NumberRange: { min: 1, max: 3 } }, options: ["1", "2", "3"] }), "Choose a number from 1 to 3");
  assert.equal(namedChoicePrompt({ choice_type: "CreatureType", source: { prompt: { display_name: "Kindred Discovery" } } }), "Kindred Discovery: choose a creature type");
  assert.equal(namedChoicePrompt({ choice_type: { CardType: { options: ["Creature"] } } }), "Choose a card type");
  assert.equal(namedChoicePrompt({ choice_type: "OddOrEven" }), "Choose odd or even");
  assert.equal(namedChoicePrompt({ choice_type: { Opponent: { distinctness: "Any" } } }), "Choose an opponent");
  assert.equal(namedChoicePrompt({ choice_type: { CardName: { options: [] } } }), "Name a card");
  assert.equal(choicePrompt("CostTypeChoice", { choice_type: { Color: { excluded: [] } } }, ctx), "Choose a color for the cost");
});

test("modal double-faced cards name each face and its cost", () => {
  const tergrid = { name: "Tergrid, God of Fright", mana_cost: "3BB", back_face: { name: "Tergrid's Lantern", mana_cost: "4B" } };
  const mana = (c: unknown) => (c ? `{${String(c)}}` : "");
  assert.equal(modalFaceLabel(tergrid, false, mana), "Cast Tergrid, God of Fright ({3BB})");
  assert.equal(modalFaceLabel(tergrid, true, mana), "Cast Tergrid's Lantern ({4B}), the back face");
  assert.equal(modalFaceLabel({ name: "Valakut Awakening", back_face: { name: "Valakut Stoneforge" } }, true, mana), "Cast Valakut Stoneforge, the back face");
  assert.equal(modalFaceLabel(undefined, true, mana), "Cast the back face");
});

test("tap-to-pay names the keyword the spell has (one engine action for all of them)", () => {
  const d = { object_id: 1 };
  assert.match(choiceLabel("TapForConvoke", d, { convoke_mode: "Improvise" }, ctx)!, /improvise, pays \{1\}/);
  assert.match(choiceLabel("TapForConvoke", d, { convoke_mode: "Convoke" }, ctx)!, /convoke/);
  assert.match(choiceLabel("TapForConvoke", d, { convoke_mode: "Delve" }, ctx)!, /^Exile .*\(delve/);
  assert.match(choiceLabel("TapForConvoke", d, {}, ctx)!, /convoke/);
});

test("a search states its rule across the chosen cards", () => {
  assert.equal(searchRule({ type: "SharesQualities", qualities: ["LandType"], relation: "Shares" }), "that share a land type");
  assert.equal(searchRule({ type: "SharesQualities", qualities: ["Name"], relation: "DoesNotShare" }), "that don't share a name");
  assert.equal(searchRule({ type: "TotalManaValue", comparator: "LE", value: 4 }), "with total mana value 4 or less");
  assert.equal(searchRule({ type: "None" }), "");
  assert.equal(searchRule(undefined), "");
});
