import { test } from "node:test";
import assert from "node:assert/strict";
import { pickFate, pickPrompt } from "./pick-fate.ts";

const name = (id: number | undefined) => (id === 7 ? "Impulse" : "An effect");

test("scry and surveil say picked cards stay on top and where the rest go", () => {
  assert.deepEqual(pickFate({ type: "ScryChoice", data: { cards: [1, 2] } }), { chosen: "Top", rest: "Bottom" });
  assert.deepEqual(pickFate({ type: "SurveilChoice", data: { cards: [1] } }), { chosen: "Top", rest: "Graveyard" });
  assert.equal(pickPrompt({ type: "ScryChoice", data: { cards: [1, 2] } }, name),
    "Scry 2: pick the cards to keep on top of your library. The rest go to the bottom.");
});

test("look-at-the-top choices name both destinations from the engine's zones", () => {
  const impulse = { type: "DigChoice", data: { source_id: 7, cards: [1, 2, 3, 4], keep_count: 1, kept_destination: "Hand", rest_destination: "Library" } };
  assert.deepEqual(pickFate(impulse), { chosen: "Hand", rest: "Library" });
  assert.equal(pickPrompt(impulse, name), "Impulse: pick 1 card to put into your hand. The rest go back into your library.");
  // No destinations: the picked cards stay for a follow-up effect, the rest default to the graveyard.
  const bare = { type: "DigChoice", data: { cards: [1, 2], keep_count: 2, up_to: true } };
  assert.deepEqual(pickFate(bare), { chosen: "Chosen", rest: "Graveyard" });
  assert.equal(pickPrompt(bare, name), "An effect: pick up to 2 cards. The rest go into your graveyard.");
});

test("discards label kept cards; unknown prompts keep the generic text", () => {
  assert.deepEqual(pickFate({ type: "DiscardToHandSize", data: { count: 1 } }), { chosen: "Discard", rest: "Keep" });
  assert.deepEqual(pickFate({ type: "EffectZoneChoice", data: { destination: { type: "Exile" } } }), { chosen: "Exile", rest: "Stays" });
  assert.equal(pickFate({ type: "EffectZoneChoice", data: {} }), null);
  assert.equal(pickPrompt({ type: "DiscardChoice", data: {} }, name), null);
});
