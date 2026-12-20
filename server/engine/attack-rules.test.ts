import { test } from "node:test";
import assert from "node:assert/strict";
import { attackProblem, mustAttackNote } from "./attack-rules.ts";

const names: Record<number, string> = { 1: "Emet-Selch", 2: "Psychosis Crawler", 3: "Wizard", 4: "Wizard", 5: "Trance Kuja", 9: "AI 3's Kardur, Doomscourge" };
const name = (id: number) => names[id] ?? `#${id}`;
const ai = (seat: number) => ({ type: "Player", data: seat });
const target = (t: { data: number }) => `AI ${t.data + 1}`;
// Kardur, Doomscourge: every creature that can attack must, and at a player other than AI 3 (seat 2).
const kardur = { kind: "MustAttack", defenders: [ai(1), ai(3)], sources: [9] };
const hints = { attacker_constraints: { 1: kardur, 2: kardur, 3: kardur, 4: kardur, 5: kardur } };

test("names every creature that must attack but was left out, and why", () => {
  assert.equal(attackProblem(hints, [[1, ai(1)]], name, target),
    "Psychosis Crawler, 2 Wizards and Trance Kuja must attack this combat if able (AI 3's Kardur, Doomscourge).");
});

test("a required attack at the wrong player names the allowed ones", () => {
  const all = [1, 2, 3, 4, 5].map((id): [number, unknown] => [id, ai(1)]);
  all[0] = [1, ai(2)];
  assert.equal(attackProblem(hints, all, name, target), "Emet-Selch must attack AI 2 or AI 4 if able (AI 3's Kardur, Doomscourge).");
  assert.equal(attackProblem(hints, [1, 2, 3, 4, 5].map((id) => [id, ai(3)]), name, target), null);
});

test("can't attack, goad without a source, and no hints", () => {
  assert.equal(attackProblem({ attacker_constraints: { 2: { kind: "CantAttack", sources: [9] } } }, [[2, ai(1)]], name, target),
    "Psychosis Crawler can't attack (AI 3's Kardur, Doomscourge).");
  assert.equal(attackProblem({ attacker_constraints: { 5: { kind: "MustAttack", defenders: [] } } }, [], name, target),
    "Trance Kuja must attack this combat if able (goaded).");
  assert.equal(attackProblem(undefined, [[1, ai(1)]], name, target), null);
});

test("the note shown before confirming: what must attack and why", () => {
  assert.equal(mustAttackNote(hints, name), "Must attack if able (AI 3's Kardur, Doomscourge)");
  assert.equal(mustAttackNote({ attacker_constraints: { 2: { kind: "CantAttack" } } }, name), undefined);
});
