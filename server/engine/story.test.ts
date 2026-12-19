import { test } from "node:test";
import assert from "node:assert/strict";
import { storyLines } from "./story.ts";

const ctx = (stack: { id: number; name: string }[] = []) => ({
  name: (id: number) => ({ 7: "Awakening Zone", 9: "Sakura-Tribe Elder" } as Record<number, string>)[id] ?? `#${id}`,
  seatName: (s: number) => ["You", "AI 2"][s] ?? "?",
  stack,
});
const L = (...t: string[]) => t.map((text) => ({ seat: null, text }));

test("a cast comes before the lines saying what it targets", () => {
  const out = storyLines(L("Soldier is targeted by Gollum's Bite", "You cast Gollum's Bite"), [], undefined, ctx());
  assert.deepEqual(out.map((l) => l.text), ["You cast Gollum's Bite", "Soldier is targeted by Gollum's Bite"]);
});

test("an activation comes before the lines saying what it targets", () => {
  const out = storyLines(L("AI 3 is targeted by Loran of the Third Path", "AI 4 activates ability: Loran of the Third Path"), [], undefined, ctx());
  assert.deepEqual(out.map((l) => l.text), ["AI 4 activates ability: Loran of the Third Path", "AI 3 is targeted by Loran of the Third Path"]);
});

test("tokens name their source, Ring temptations are logged", () => {
  const out = storyLines(L("Eldrazi Spawn token is created"), [
    { type: "TokenCreated", data: { object_id: 50, name: "Eldrazi Spawn", source_id: 7 } },
    { type: "RingTemptsYou", data: { player_id: 0, chosen_bearer: 9 } },
  ], undefined, ctx());
  assert.deepEqual(out.map((l) => l.text), ["Eldrazi Spawn token is created by Awakening Zone", "You are tempted by the Ring; Ring-bearer: Sakura-Tribe Elder"]);
});

test("responses and resolutions are marked only when the stack is in play", () => {
  const stack = [{ id: 1, name: "Bombadil's Song" }, { id: 2, name: "Disallow" }];
  assert.deepEqual(storyLines(L("AI 2 casts Disallow"), [], { type: "CastSpell" }, ctx([stack[0]!])).map((l) => l.text), ["AI 2 casts Disallow in response to Bombadil's Song"]);
  assert.deepEqual(storyLines([], [{ type: "StackResolved", data: { object_id: 2 } }], { type: "PassPriority" }, ctx(stack)).map((l) => l.text), ["Disallow resolves"]);
  assert.deepEqual(storyLines([], [{ type: "StackResolved", data: { object_id: 1 } }], { type: "PassPriority" }, ctx([stack[0]!])), []);
});

test("poison counters and extra draws are logged; the draw step's card is not", () => {
  const out = storyLines([], [
    { type: "PlayerCounterChanged", data: { player: 1, counter_kind: "Poison", delta: 3 } },
    { type: "CardDrawn", data: { player_id: 1 } }, { type: "CardDrawn", data: { player_id: 1 } },
  ], undefined, ctx());
  assert.deepEqual(out.map((l) => l.text), ["AI 2 gets 3 poison counters", "AI 2 draws 2 cards"]);
  const step = storyLines([], [{ type: "PhaseChanged", data: { phase: "Draw" } }, { type: "CardDrawn", data: { player_id: 1 } }], undefined, ctx());
  assert.deepEqual(step, []);
});
