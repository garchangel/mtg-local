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
