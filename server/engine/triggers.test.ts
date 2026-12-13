import { test } from "node:test";
import assert from "node:assert/strict";
import { effectText, thirdPerson, triggerOrderLabel } from "./triggers.ts";

const squad = { source_name: "Wasteland Raider", description: "CR 702.157a + CR 702.157b: When this permanent enters, create a token" };
const sac = { source_name: "Wasteland Raider", description: "When ~ enters, each player sacrifices a creature." };
const counter = { source_name: "Securitron Squadron", description: "Whenever a creature token you control enters, put a +1/+1 counter on it." };

test("trigger order labels read in resolution order, without rule citations", () => {
  // order[0] goes on the stack first, so it resolves last.
  assert.equal(triggerOrderLabel([squad, sac], [0, 1]),
    "Resolve first: Wasteland Raider (each player sacrifices a creature.), then Wasteland Raider (create a token)");
});

test("repeated triggers collapse into a count", () => {
  assert.equal(triggerOrderLabel([counter, counter, counter, sac], [3, 0, 1, 2]),
    "Resolve first: 3x Securitron Squadron (put a +1/+1 counter on it.), then Wasteland Raider (each player sacrifices a creature.)");
});

test("~ inside a granted ability's quotes is the token, not the source", () => {
  assert.equal(effectText('At the beginning of your upkeep, you may create a 0/1 colorless Eldrazi Spawn creature token. It has "Sacrifice ~: Add {C}."', "Awakening Zone", 200),
    'create a 0/1 colorless Eldrazi Spawn creature token. It has "Sacrifice this token: Add {C}."');
  assert.equal(effectText("~ deals 2 damage to any target.", "Shock"), "Shock deals 2 damage to any target.");
});

test("an opponent's card text reads in the third person", () => {
  assert.equal(thirdPerson("you lose 1 life and amass Zombies 1.", "AI 2"), "AI 2 loses 1 life and amasses Zombies 1.");
  assert.equal(thirdPerson("Return target creature you control to your hand.", "AI 2"), "Return target creature AI 2 controls to AI 2's hand.");
  assert.equal(thirdPerson("If you don't, you draw a card.", "AI 3"), "If AI 3 doesn't, AI 3 draws a card.");
});
