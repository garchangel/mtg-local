import { test } from "node:test";
import assert from "node:assert/strict";
import { archidektId, archidektText } from "./archidekt.ts";

test("Archidekt links and decks become pasted-list text", () => {
  assert.equal(archidektId("https://archidekt.com/decks/11669660/smeagol"), 11669660);
  assert.equal(archidektId("archidekt.com/decks/42"), 42);
  assert.equal(archidektId("https://moxfield.com/decks/abc"), null);
  const text = archidektText({
    name: "x",
    categories: [{ name: "Commander", isPremier: true, includedInDeck: true }, { name: "Ramp", includedInDeck: true }, { name: "Maybeboard", includedInDeck: false }],
    cards: [
      { quantity: 1, categories: ["Commander"], card: { oracleCard: { name: "Sméagol, Helpful Guide" } } },
      { quantity: 11, categories: ["Land"], card: { oracleCard: { name: "Swamp" } } },
      { quantity: 1, categories: ["Ramp"], card: { oracleCard: { name: "Sol Ring" } } },
      { quantity: 1, categories: ["Maybeboard"], card: { oracleCard: { name: "Mana Crypt" } } },
      { quantity: 1, categories: ["Ramp"], deletedAt: "2026-01-01", card: { oracleCard: { name: "Gone" } } },
    ],
  });
  assert.equal(text, "Commander\n1 Sméagol, Helpful Guide\n\nDeck\n11 Swamp\n1 Sol Ring\n\nMaybeboard\n1 Mana Crypt");
});
