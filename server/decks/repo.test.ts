import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../db.ts";
import { getDeck, saveDeck, setArt } from "./repo.ts";
import { fillReadablePrintings } from "../cards/printings.ts";

test("a stored printing missing from the card data falls back to the card's default", () => {
  const db = openDb(":memory:");
  db.prepare("INSERT INTO cards (scryfall_id, oracle_id, name, raw) VALUES (?, ?, ?, '{}')").run("known", "o1", "Sol Ring");
  // Precons store MTGJSON's exact printing; oracle_cards data may not have it.
  const id = saveDeck(db, "d", [
    { oracleId: "o1", name: "Sol Ring", printing: "gone", board: "commander", qty: 1 },
  ]);
  const deck = getDeck(db, id)!;
  assert.equal(deck.cards[0]!.printing, null);
  assert.deepEqual(deck.commanderImages, ["known"]);
});

test("a stored hand-drawn printing reads back as the card's default", () => {
  const db = openDb(":memory:");
  const add = db.prepare("INSERT INTO cards (scryfall_id, oracle_id, name, released_at, is_paper, raw) VALUES (?, 'o1', 'Feed the Swarm', ?, 1, ?)");
  add.run("regular", "2024-01-01", JSON.stringify({ artist: "Someone" }));
  add.run("mschf", "2026-09-02", JSON.stringify({ artist: "MSCHF" }));
  const id = saveDeck(db, "d", [{ oracleId: "o1", name: "Feed the Swarm", printing: "mschf", board: "commander", qty: 1 }]);
  const deck = getDeck(db, id)!;
  assert.equal(deck.cards[0]!.printing, null);
  assert.deepEqual(deck.commanderImages, ["regular"]);
});

test("a chosen printing beats the skip rules, survives a list edit, and can be cleared", () => {
  const db = openDb(":memory:");
  const add = db.prepare("INSERT INTO cards (scryfall_id, oracle_id, name, released_at, is_paper, raw) VALUES (?, 'o1', 'Feed the Swarm', ?, 1, ?)");
  add.run("regular", "2024-01-01", JSON.stringify({ artist: "Someone" }));
  add.run("mschf", "2026-09-02", JSON.stringify({ artist: "MSCHF" }));
  const row = { oracleId: "o1", name: "Feed the Swarm", printing: null, board: "commander" as const, qty: 1 };
  const id = saveDeck(db, "d", [row]);
  assert.equal(getDeck(db, id)!.cards[0]!.image, "regular", "the default shows before a pick");
  setArt(db, id, "o1", "mschf");
  let deck = getDeck(db, id)!;
  assert.equal(deck.cards[0]!.printing, "mschf");
  assert.equal(deck.cards[0]!.chosen, true);
  assert.deepEqual(deck.commanderImages, ["mschf"]);
  saveDeck(db, "d2", [row], null, id);
  assert.equal(getDeck(db, id)!.cards[0]!.printing, "mschf", "editing the list keeps the pick");
  setArt(db, id, "o1", null);
  deck = getDeck(db, id)!;
  assert.equal(deck.cards[0]!.printing, null);
  assert.equal(deck.cards[0]!.chosen, false);
});

test("a card printed only borderless locally takes a saved readable printing", async () => {
  const db = openDb(":memory:");
  const oid = "11111111-2222-3333-4444-555555555555";
  db.prepare("INSERT INTO cards (scryfall_id, oracle_id, name, released_at, is_paper, raw) VALUES ('bl', ?, 'Worf', '2025-01-01', 1, ?)")
    .run(oid, JSON.stringify({ border_color: "borderless" }));
  const id = saveDeck(db, "d", [{ oracleId: oid, name: "Worf", printing: "bl", board: "commander", qty: 1 }]);
  assert.deepEqual(getDeck(db, id)!.commanderImages, ["bl"], "nothing readable known yet");
  await fillReadablePrintings(db, async () => ({ data: [
    { id: "bl", oracle_id: oid, border_color: "borderless", released_at: "2025-01-01" },
    { id: "framed", oracle_id: oid, border_color: "black", released_at: "2024-01-01" },
  ] }));
  const deck = getDeck(db, id)!;
  assert.equal(deck.cards[0]!.printing, "framed");
  assert.deepEqual(deck.commanderImages, ["framed"]);
});
