import { test } from "node:test";
import assert from "node:assert/strict";
import { validateDeck, type DeckCard } from "./validate.ts";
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
