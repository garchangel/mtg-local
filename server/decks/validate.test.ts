import { test } from "node:test";
import assert from "node:assert/strict";
import { inferCommander, validateDeck, type DeckCard } from "./validate.ts";
import type { CardInfo } from "../cards/types.ts";
import { card } from "../test/fake-lookup.ts";

const giada = card("Giada, Font of Hope", "Legendary Creature — Angel", ["W"]);
const plains = card("Plains", "Basic Land — Plains");
const solRing = card("Sol Ring", "Artifact");

function deck(extra: DeckCard[] = [], plainsN = 98): DeckCard[] {
  return [
    { card: giada, qty: 1, board: "commander" },
    { card: solRing, qty: 1, board: "main" },
    { card: plains, qty: plainsN, board: "main" },
    ...extra,
  ];
}

test("legal 100-card deck passes", () => {
  const v = validateDeck(deck());
  assert.deepEqual(v.errors, []);
  assert.equal(v.total, 100);
  assert.deepEqual(v.colorIdentity, ["W"]);
});

test("wrong size, singleton, identity and bans are errors", () => {
  const bolt = card("Lightning Bolt", "Instant", ["R"]);
  const crypt = card("Mana Crypt", "Artifact", [], "", "banned");
  const v = validateDeck(deck([
    { card: solRing, qty: 1, board: "main" },
    { card: bolt, qty: 1, board: "main" },
    { card: crypt, qty: 1, board: "main" },
  ]));
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes("103 cards")));
  assert.ok(v.errors.some((e) => e.includes("Sol Ring x2")));
  assert.ok(v.errors.some((e) => e.includes("Lightning Bolt is outside")));
  assert.ok(v.errors.some((e) => e.includes("Mana Crypt is banned")));
});

test("any-number cards and maybeboard are allowed", () => {
  const rats = card("Relentless Rats", "Creature — Rat", ["B"], "A deck can have any number of cards named Relentless Rats.");
  const v = validateDeck([
    { card: card("Ayara", "Legendary Creature — Elf", ["B"]), qty: 1, board: "commander" },
    { card: rats, qty: 99, board: "main" },
    { card: solRing, qty: 1, board: "maybe" },
  ]);
  assert.deepEqual(v.errors, []);
});

test("non-legendary commander is rejected", () => {
  const v = validateDeck([{ card: solRing, qty: 1, board: "commander" }, { card: plains, qty: 99, board: "main" }]);
  assert.ok(v.errors.some((e) => e.includes("can't be a commander")));
});

test("an 'up to nine' card is limited to nine copies", () => {
  const nazgul = card("Nazgûl", "Creature — Wraith Knight", ["B"], "A deck can have up to nine cards named Nazgûl.");
  const gisa = card("Ghoulcaller Gisa", "Legendary Creature — Human Wizard", ["B"]);
  const swamp = card("Swamp", "Basic Land — Swamp");
  const build = (n: number): DeckCard[] => [
    { card: gisa, qty: 1, board: "commander" },
    { card: nazgul, qty: n, board: "main" },
    { card: swamp, qty: 99 - n, board: "main" },
  ];
  assert.deepEqual(validateDeck(build(9)).errors, []);
  assert.deepEqual(validateDeck(build(10)).errors, ["Nazgûl x10: a deck can have at most 9."]);
});

test("a flat list (Moxfield plain text) gets its commander from the first line, a pair, or the only fit", () => {
  const cap = card("Captain America, Team Leader", "Legendary Creature — Human Soldier Hero", ["W", "U"]);
  const antMan = card("Ant-Man, Elusive Avenger", "Legendary Creature — Human Hero", ["U"]);
  const denial = card("Arcane Denial", "Instant", ["U"]);
  const flat = (...cs: CardInfo[]): DeckCard[] => cs.map((c) => ({ card: c, qty: 1, board: "main" }));
  const commanders = (d: DeckCard[]) => d.filter((c) => c.board === "commander").map((c) => c.card.name);

  // The example list: Captain America first.
  const moxfield = flat(cap, antMan, denial, solRing);
  assert.equal(inferCommander(moxfield), true);
  assert.deepEqual(commanders(moxfield), ["Captain America, Team Leader"]);

  // Two partners at the top are a pair.
  const a = card("Thrasios, Triton Hero", "Legendary Creature — Merfolk Wizard", ["G", "U"], "Partner");
  const b = card("Tymna the Weaver", "Legendary Creature — Human Cleric", ["W", "B"], "Partner");
  const pair = flat(a, b, denial);
  inferCommander(pair);
  assert.deepEqual(commanders(pair), ["Thrasios, Triton Hero", "Tymna the Weaver"]);

  // First card can't lead (Sol Ring): the only legendary that covers the colors does.
  const lower = flat(solRing, denial, cap, plains);
  inferCommander(lower);
  assert.deepEqual(commanders(lower), ["Captain America, Team Leader"]);

  // First card doesn't cover the deck's colors, and two others could: no guess.
  const twoFit = flat(antMan, card("Lightning Bolt", "Instant", ["R"]), card("Boros Charm Lord", "Legendary Creature — Human", ["U", "R"]), card("Izzet Twin", "Legendary Creature — Weird", ["U", "R"]));
  assert.equal(inferCommander(twoFit), false);
  assert.deepEqual(commanders(twoFit), []);

  // An explicit commander always wins.
  const marked: DeckCard[] = [{ card: antMan, qty: 1, board: "main" }, { card: cap, qty: 1, board: "commander" }];
  assert.equal(inferCommander(marked), false);
  assert.deepEqual(commanders(marked), ["Captain America, Team Leader"]);
});
