import { test } from "node:test";
import assert from "node:assert/strict";
import { creatureList } from "./board-text.ts";

const c = (name: string, power: number, toughness: number, tapped = false) => ({ name, power, toughness, tapped });

test("creatureList names identical creatures once, with a count and how many are tapped", () => {
  const tokens = [...Array<number>(45)].map((_, i) => c("Vampire", 5, 5, i < 12));
  assert.equal(creatureList([c("Horse", 6, 6), ...tokens, c("Horse", 6, 6, true)]), "Horse 6/6 x2 (1 tapped), Vampire 5/5 x45 (12 tapped)");
  assert.equal(creatureList([c("Bear", 2, 2, true), c("Bear", 3, 3)]), "Bear 2/2 (tapped), Bear 3/3", "different P/T are different kinds");
  assert.equal(creatureList([c("Soldier", 1, 1, true), c("Soldier", 1, 1, true)]), "Soldier 1/1 x2 (all tapped)");
  assert.equal(creatureList([]), "");
});

test("creatureList caps the kinds it names", () => {
  const many = [...Array<number>(18)].map((_, i) => c(`Beast ${i}`, i, i));
  const text = creatureList(many);
  assert.match(text, /Beast 14 14\/14, 3 more kinds$/);
  assert.doesNotMatch(text, /Beast 15 /);
});
