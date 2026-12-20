import { test } from "node:test";
import assert from "node:assert/strict";
import { listDecks, type DeckSort } from "./deck-list";

const deck = (id: number, name: string, commanders: string[], colors: string[], updatedAt: string, notes: string | null = null) =>
  ({ id, name, notes, commanders, colors, updatedAt, cardCount: 100, commanderImages: [] });
const decks = [
  deck(1, "Zombie Horde", ["Wilhelt, the Rotcleaver"], ["U", "B"], "2026-12-01"),
  deck(2, "Atraxa Superfriends", ["Atraxa, Praetors' Voice"], ["W", "U", "B", "G"], "2026-12-10"),
  deck(3, "Klingon Fury", ["Worf"], ["R", "W"], "2026-12-05", "precon:TRC"),
];
const ids = (q: string, sort: DeckSort) => listDecks(decks, q, sort).map((d) => d.id);

test("search matches deck name, commander and precon, ignoring case", () => {
  assert.deepEqual(ids("zombie", "recent"), [1]);
  assert.deepEqual(ids("ATRAXA", "recent"), [2]);
  assert.deepEqual(ids("precon", "recent"), [3]);
  assert.deepEqual(ids("  ", "recent"), [2, 3, 1]);
  assert.deepEqual(ids("nothing like it", "recent"), []);
});

test("search by colors: every letter given must be in the deck's colors", () => {
  assert.deepEqual(ids("ub", "name"), [2, 1]);
  assert.deepEqual(ids("r", "name"), [3]);
});

test("sorts by recent change, name, commander or number of colors", () => {
  assert.deepEqual(ids("", "recent"), [2, 3, 1]);
  assert.deepEqual(ids("", "name"), [2, 3, 1]);
  assert.deepEqual(ids("", "commander"), [2, 1, 3]);
  assert.deepEqual(ids("", "colors"), [2, 3, 1]);
});
