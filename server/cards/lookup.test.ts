import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../db.ts";
import { createLookup } from "./lookup.ts";

test("a card named without a set gets its newest high-res paper printing, not a newer low-res preview", () => {
  const db = openDb(":memory:");
  const add = db.prepare("INSERT INTO cards (scryfall_id, oracle_id, name, type_line, released_at, is_paper, raw) VALUES (?, 'o1', 'Sol Ring', 'Artifact', ?, ?, ?)");
  const status = (s: string) => JSON.stringify({ image_status: s });
  add.run("old-scan", "2020-01-01", 1, status("highres_scan"));
  add.run("scan", "2024-01-01", 1, status("highres_scan"));
  add.run("preview", "2026-12-01", 1, status("lowres"));
  add.run("online", "2026-12-10", 0, status("highres_scan"));
  const look = createLookup(db);
  assert.equal(look.byName("Sol Ring")?.scryfallId, "scan");
  // A printing named in the decklist is kept as written, low-res or not.
  db.prepare("UPDATE cards SET set_code = 'new', collector_no = '1' WHERE scryfall_id = 'preview'").run();
  assert.equal(look.byName("Sol Ring", "new", "1")?.scryfallId, "preview");
});

test("hand-drawn, poster, borderless and non-English printings are never the default while another exists", () => {
  const db = openDb(":memory:");
  const add = db.prepare("INSERT INTO cards (scryfall_id, oracle_id, name, type_line, released_at, is_paper, raw) VALUES (?, ?, ?, 'Sorcery', ?, 1, ?)");
  const art = (artist: string) => JSON.stringify({ image_status: "highres_scan", artist });
  add.run("regular", "o1", "Feed the Swarm", "2024-01-01", art("Someone"));
  add.run("mschf", "o1", "Feed the Swarm", "2026-09-02", art("MSCHF"));
  add.run("only", "o2", "Lone Card", "2026-09-02", art("MSCHF"));
  add.run("plain", "o3", "Sol Ring", "2020-01-01", art("Mike Bierek"));
  add.run("cavolo", "o3", "Sol Ring", "2025-10-01", art("Ricardo Cavolo"));
  // Poster printings (Secret Lair, LTR): title and rules text are drawn into the art.
  add.run("clb", "o4", "Displacer Kitten", "2022-06-10", art("Campbell White"));
  add.run("poster", "o4", "Displacer Kitten", "2026-02-09", JSON.stringify({ image_status: "highres_scan", artist: "Josh Freydkis", promo_types: ["poster"] }));
  add.run("black", "o5", "Saw in Half", "2022-04-29", art("Mathias Kollros"));
  add.run("borderless", "o5", "Saw in Half", "2025-09-26", JSON.stringify({ image_status: "highres_scan", artist: "John Romita Jr.", border_color: "borderless" }));
  add.run("m11", "o6", "Megrim", "2010-07-16", art("Nick Percival"));
  add.run("spanish", "o6", "Megrim", "2011-01-01", JSON.stringify({ image_status: "highres_scan", artist: "Nick Percival", lang: "es" }));
  add.run("c19", "o7", "Farseek", "2019-08-23", art("Martina Pilcerova"));
  add.run("pf27", "o7", "Farseek", "2027-01-01", JSON.stringify({ image_status: "highres_scan", artist: "Flavio Greco Paglia", textless: true }));
  const look = createLookup(db);
  assert.equal(look.byName("Farseek")?.scryfallId, "c19");
  assert.equal(look.byName("Megrim")?.scryfallId, "m11");
  assert.equal(look.byName("Saw in Half")?.scryfallId, "black");
  assert.equal(look.byName("Displacer Kitten")?.scryfallId, "clb");
  assert.equal(look.byName("Feed the Swarm")?.scryfallId, "regular");
  assert.equal(look.byName("Sol Ring")?.scryfallId, "plain");
  assert.equal(look.byName("Lone Card")?.scryfallId, "only");
});
