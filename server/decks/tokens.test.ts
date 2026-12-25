import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../db.ts";
import { saveDeck, setArt } from "./repo.ts";
import { deckTokens, pickFor, tokenKey, tokenPicks } from "./tokens.ts";

function fixture() {
  const db = openDb(":memory:");
  const add = db.prepare("INSERT INTO cards (scryfall_id, oracle_id, name, type_line, released_at, is_paper, raw) VALUES (?, ?, ?, ?, ?, 1, ?)");
  const spider = { id: "spider-1", component: "token", name: "Spider" };
  add.run("wall", "o-wall", "Wall Crawl", "Enchantment", "2025-01-01",
    JSON.stringify({ all_parts: [{ id: "wall", component: "combo_piece", name: "Wall Crawl" }, spider] }));
  add.run("spider-1", "o-spider", "Spider", "Token Creature — Spider", "2025-01-01",
    JSON.stringify({ name: "Spider", layout: "token", power: "2", toughness: "1", colors: ["G"] }));
  add.run("spider-2", "o-spider", "Spider", "Token Creature — Spider", "2026-01-01",
    JSON.stringify({ name: "Spider", layout: "token", power: "2", toughness: "1", colors: ["G"] }));
  add.run("ring", "o-ring", "Sol Ring", "Artifact", "2020-01-01", "{}");
  const id = saveDeck(db, "d", [
    { oracleId: "o-wall", name: "Wall Crawl", printing: null, board: "main", qty: 1 },
    { oracleId: "o-ring", name: "Sol Ring", printing: null, board: "commander", qty: 1 },
  ]);
  return { db, id };
}

test("a deck lists the tokens its cards make, once each, with the default art", () => {
  const { db, id } = fixture();
  assert.deepEqual(deckTokens(db, id), [{ oracleId: "o-spider", name: "Spider", detail: "2/1 G", image: "spider-2", chosen: false }]);
});

test("a token art pick shows in the list and applies to that token in a game", () => {
  const { db, id } = fixture();
  setArt(db, id, "o-spider", "spider-1");
  assert.equal(deckTokens(db, id)[0]!.image, "spider-1");
  assert.equal(deckTokens(db, id)[0]!.chosen, true);
  const picks = tokenPicks(db, id);
  assert.equal(picks.get(tokenKey({ name: "Spider", power: 2, toughness: 1, colors: ["G"] })), "spider-1");
  // A different Spider token (another size) keeps its own default art.
  assert.equal(picks.get(tokenKey({ name: "Spider", power: 1, toughness: 1, colors: ["G"] })), undefined);
});

test("a pick for a token printed without power and toughness (Food) matches the engine's 0/0 artifact", () => {
  const picks = new Map([[tokenKey({ name: "Food", colors: [] }), "food-art"]]);
  assert.equal(pickFor(picks, { name: "Food", power: 0, toughness: 0, colors: [] }), "food-art");
  assert.equal(pickFor(picks, { name: "Food", colors: [] }), "food-art");
});
