import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../db.ts";
import { HARD_TO_READ, hardToRead } from "./lookup.ts";
import { listPrintings } from "./printings.ts";

const RAWS: Record<string, object> = {
  plain: { artist: "Someone", border_color: "black", lang: "en" },
  mschf: { artist: "MSCHF" },
  poster: { promo_types: ["poster"] },
  borderless: { border_color: "borderless" },
  textless: { textless: true },
  extended: { frame_effects: ["legendary", "extendedart"] },
  fullart: { full_art: true },
  spanish: { lang: "es" },
  nolang: {},
};

test("hardToRead agrees with the SQL skip rules", () => {
  const db = openDb(":memory:");
  const add = db.prepare("INSERT INTO cards (scryfall_id, oracle_id, name, raw) VALUES (?, 'o', 'X', ?)");
  for (const [id, raw] of Object.entries(RAWS)) add.run(id, JSON.stringify(raw));
  const sql = new Set((db.prepare(`SELECT scryfall_id FROM cards WHERE ${HARD_TO_READ}`).all() as { scryfall_id: string }[]).map((r) => r.scryfall_id));
  for (const [id, raw] of Object.entries(RAWS)) assert.equal(hardToRead(raw), sql.has(id), id);
});

test("printings come from Scryfall pages, readable first, and are kept for images", async () => {
  const db = openDb(":memory:");
  const oracle = "11111111-2222-3333-4444-555555555555";
  const card = (id: string, set: string, released: string, extra: object = {}) =>
    ({ id, oracle_id: oracle, name: "Sol Ring", set, set_name: set.toUpperCase(), collector_number: "1", released_at: released, ...extra });
  const pages: Record<string, unknown> = {
    first: { data: [card("b", "sld", "2025-01-01", { border_color: "borderless" }), card("n", "c21", "2021-04-23")], has_more: true, next_page: "second" },
    second: { data: [card("o", "lea", "1993-08-05")], has_more: false },
  };
  const fetched: string[] = [];
  const list = await listPrintings(db, oracle, async (url) => {
    fetched.push(url);
    return pages[url.includes("oracleid") ? "first" : url]!;
  });
  assert.equal(fetched.length, 2);
  assert.deepEqual(list.map((p) => [p.id, p.hardToRead]), [["n", false], ["o", false], ["b", true]]);
  assert.equal(list[0]!.setName, "C21");
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM card_prints").get() as { n: number }).n, 3);
});
