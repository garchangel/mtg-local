import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../db.ts";
import { tokenArtResolver } from "./tokens.ts";

test("a transformed Incubator, named \"Phyrexian Token\" by the engine, finds the Incubator // Phyrexian token", () => {
  const db = openDb(":memory:");
  const add = db.prepare("INSERT INTO cards (scryfall_id, oracle_id, name, face_name, type_line, released_at, is_paper, raw) VALUES (?, ?, ?, ?, 'Token', ?, 1, ?)");
  add.run("zhalfir", "o1", "Phyrexian", "Phyrexian", "2023-02-03",
    JSON.stringify({ layout: "token", power: "2", toughness: "2", colors: ["B"] }));
  add.run("incubator", "o2", "Incubator // Phyrexian", "Incubator", "2023-04-21",
    JSON.stringify({ layout: "double_faced_token", card_faces: [{ name: "Incubator" }, { name: "Phyrexian", power: "0", toughness: "0", colors: [] }] }));
  const r = tokenArtResolver(db);
  assert.equal(r.find({ name: "Phyrexian Token", power: 0, toughness: 0, colors: [] }), "incubator");
  assert.equal(r.find({ name: "Phyrexian", power: 2, toughness: 2, colors: ["B"] }), "zhalfir");
});
