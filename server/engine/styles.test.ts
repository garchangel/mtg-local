import { test } from "node:test";
import assert from "node:assert/strict";
import { allowsWipe, candidates, favorite, holdBack, onlyUntapsItself, styleAttacks, styleBlocks, styleTarget, type Table } from "./styles.ts";

// Seat 1 is the AI deciding. Seat 0 is weak, seat 2 is the leader, seat 3 hit seat 1 the most.
const table = (over: Partial<Table> = {}): Table => ({
  me: 1,
  round: 5,
  seats: [
    { seat: 0, life: 12, alive: true, power: 2, openMana: 3 },
    { seat: 1, life: 30, alive: true, power: 6, openMana: 2 },
    { seat: 2, life: 40, alive: true, power: 15, openMana: 5 },
    { seat: 3, life: 35, alive: true, power: 4, openMana: 0 },
  ],
  creatures: [
    { id: 10, controller: 1, power: 3, toughness: 3, tapped: false },
    { id: 11, controller: 1, power: 2, toughness: 5, tapped: false },
    { id: 12, controller: 1, power: 4, toughness: 1, tapped: false },
    { id: 20, controller: 2, power: 9, toughness: 9, tapped: false },
    { id: 21, controller: 2, power: 1, toughness: 1, tapped: false },
    { id: 30, controller: 3, power: 4, toughness: 4, tapped: false },
  ],
  hurtBy: { 3: 9, 2: 2 },
  fair: false,
  ...over,
});
const P = (n: number) => ({ type: "Player", data: n });
const everyone = () => [P(0), P(2), P(3)];

test("each style has its own favorite opponent", () => {
  assert.equal(favorite("aggressive", table()), 0, "the weakest");
  assert.equal(favorite("political", table()), 2, "the leader");
  assert.equal(favorite("controlling", table()), 2, "the biggest board");
  assert.equal(favorite("combo", table()), 3, "the one with no open mana");
  assert.equal(favorite("grudge", table()), 3, "whoever hurt it most");
  assert.equal(favorite("grudge", table({ hurtBy: {} })), null, "no grudge: leave it to the engine");
  assert.equal(favorite(undefined, table()), null);
});

test("ties go to the next seat clockwise, not always to seat 0", () => {
  const even = (me: number) => table({ me, seats: [0, 1, 2, 3].map((seat) => ({ seat, life: 40, alive: true, power: 0, openMana: 0 })) });
  assert.deepEqual([1, 2, 3].map((me) => favorite("aggressive", even(me))), [2, 3, 0]);
  assert.deepEqual([1, 2, 3].map((me) => favorite("battlecruiser", even(me))), [2, 3, 0]);
});

test("fair fight stops piling on a player far behind", () => {
  assert.deepEqual(candidates(table({ fair: true })), [2, 3], "12 life is under 60% of 40");
  assert.equal(favorite("aggressive", table({ fair: true })), 3, "the weakest of the rest");
  assert.deepEqual(candidates(table({ fair: true, seats: table().seats.map((s) => ({ ...s, life: 30 })) })), [0, 2, 3]);
});

test("attacks go to the favorite when that target is legal for the attacker", () => {
  const out = styleAttacks("grudge", table(), [[10, P(0)], [12, P(2)]], (id) => (id === 12 ? [P(0), P(2)] : everyone()));
  assert.deepEqual(out, [[10, P(3)], [12, P(2)]], "12 can't reach seat 3, so it keeps its target");
  // Fair fight with no grudge: an attack on the player far behind moves elsewhere.
  const fair = styleAttacks("grudge", table({ fair: true, hurtBy: {} }), [[10, P(0)]], everyone);
  assert.deepEqual(fair, [[10, P(2)]]);
  // Planeswalker attacks are left alone.
  assert.deepEqual(styleAttacks("aggressive", table(), [[10, { type: "Planeswalker", data: 99 }]], everyone), [[10, { type: "Planeswalker", data: 99 }]]);
});

test("attacks spread to the least-hit opponent once one is far ahead", () => {
  const t = (over: Partial<Table> = {}) => table({ hurtBy: {}, dealt: { 0: 20, 2: 5, 3: 5 }, ...over });
  assert.deepEqual(styleAttacks(undefined, t(), [[10, P(0)]], everyone), [[10, P(2)]], "20 dealt to seat 0, 5 to the others: tie goes clockwise");
  assert.deepEqual(styleAttacks(undefined, t({ dealt: { 0: 10, 2: 5, 3: 5 } }), [[10, P(0)]], everyone), [[10, P(0)]], "5 ahead is under the lead");
  const low = t({ seats: table().seats.map((x) => (x.seat === 0 ? { ...x, life: 3 } : x)) });
  assert.deepEqual(styleAttacks(undefined, low, [[10, P(0)]], everyone), [[10, P(0)]], "a lethal swing still goes through");
  assert.deepEqual(styleAttacks(undefined, t({ hurtBy: { 0: 25 } }), [[10, P(0)]], everyone), [[10, P(0)]], "payback for being hurt more");
});

test("very easy and easy hold attackers back", () => {
  const veryEasy = table({ skill: "VeryEasy" });
  assert.deepEqual(holdBack(veryEasy, [[10, P(2)], [11, P(2)], [12, P(3)]]), [], "none survive seat 2's 9/9 or seat 3's 4/4");
  assert.deepEqual(holdBack(veryEasy, [[11, P(0)], [10, P(0)], [12, P(0)]]), [[11, P(0)], [10, P(0)]], "seat 0 has no blockers: at most half (rounded up)");
  const easy = table({ skill: "Easy" });
  assert.deepEqual(holdBack(easy, [[10, P(0)], [11, P(0)], [12, P(0)]]), [[10, P(0)], [12, P(0)]], "the sturdiest stays home");
  assert.deepEqual(holdBack(easy, [[10, P(0)], [12, P(0)]]), [[10, P(0)], [12, P(0)]], "one is already home");
  assert.deepEqual(holdBack(table({ skill: "Medium" }), [[10, P(0)]]), [[10, P(0)]]);
});

test("battlecruiser builds for two rounds; defender keeps its sturdiest creatures home", () => {
  assert.deepEqual(styleAttacks("battlecruiser", table({ round: 2 }), [[10, P(2)]], everyone), []);
  assert.deepEqual(styleAttacks("battlecruiser", table({ round: 3 }), [[10, P(0)]], everyone), [[10, P(2)]]);
  // Three untapped creatures: two stay home (toughness 5 and 3), the 4/1 may attack.
  assert.deepEqual(styleAttacks("defender", table({ hurtBy: {} }), [[10, P(2)], [11, P(2)], [12, P(2)]], everyone), [[12, P(2)]]);
});

test("defender blocks to survive or trade, and chumps only when the attack is lethal", () => {
  const canBlock = { 10: [21, 30], 11: [20, 30], 12: [20, 21, 30] };
  // 30 (4/4) attacks: 11 (2/5) survives it. 21 (1/1): 10 (3/3) survives it too.
  assert.deepEqual(styleBlocks("defender", table(), [], [30, 21], canBlock), [[11, 30], [10, 21]]);
  // 20 (9/9) is not lethal at 30 life, and nothing survives or trades: no block.
  assert.deepEqual(styleBlocks("defender", table(), [], [20], { 12: [20] }), []);
  // At 8 life the 9/9 is lethal: chump with the cheapest blocker.
  const low = table({ seats: table().seats.map((s) => (s.seat === 1 ? { ...s, life: 8 } : s)) });
  assert.deepEqual(styleBlocks("defender", low, [], [20], { 12: [20], 11: [20] }), [[12, 20]]);
  assert.deepEqual(styleBlocks("aggressive", table(), [], [30], canBlock), [], "other styles keep the engine's blocks");
});

test("harmful targets go to the favorite's biggest creature; controlling takes the biggest anywhere", () => {
  const options = [{ card: 21 }, { card: 30 }, { card: 20 }, { card: 10 }, { seat: 0 }];
  assert.equal(styleTarget("grudge", table(), options, 0), 1, "seat 3's 4/4 instead of seat 2's 1/1");
  assert.equal(styleTarget("controlling", table(), options, 1), 2, "the 9/9");
  assert.equal(styleTarget("grudge", table(), options, 3), 3, "a pick on its own creature is the engine's call");
  assert.equal(styleTarget("political", table(), options, 4), 4, "no other player option: keep it");
});

test("battlecruiser wipes the board only when it is losing", () => {
  const even = table({ seats: table().seats.map((s) => (s.seat === 2 ? { ...s, power: 10 } : s)) });
  assert.equal(allowsWipe("battlecruiser", even), false, "30 life and 6 power against at most 10: not losing");
  assert.equal(allowsWipe("battlecruiser", table()), true, "6 power is under half of 15");
  assert.equal(allowsWipe("battlecruiser", table({ seats: table().seats.map((s) => (s.seat === 1 ? { ...s, power: 1 } : s)) })), true);
  assert.equal(allowsWipe("controlling", table()), true);
});

test("a paid ability that only untaps its own source is spotted", () => {
  assert.equal(onlyUntapsItself("{3}: Untap ~."), true);
  assert.equal(onlyUntapsItself("{4}: Untap ~."), true);
  assert.equal(onlyUntapsItself("{T}: Add {C}{C}{C}."), false);
  assert.equal(onlyUntapsItself("{2}{G}: Untap target creature."), false);
  assert.equal(onlyUntapsItself("{1}, {T}: Untap ~ and draw a card."), false);
});
