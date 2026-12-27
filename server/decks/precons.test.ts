import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fillMissingCards, filterPrecons, mtgjsonToRows, type MtgjsonDeck } from "./precons.ts";
import { openDb } from "../db.ts";

const fixture = JSON.parse(
  readFileSync(new URL("./fixtures/mtgjson-CallingAllAngels_FDC.json", import.meta.url), "utf8"),
) as { data: MtgjsonDeck };

test("MTGJSON precon maps to a 100-card deck with one commander", () => {
  const { rows, missing } = mtgjsonToRows(fixture.data);
  assert.deepEqual(missing, []);
  const cmdr = rows.filter((r) => r.board === "commander");
  assert.deepEqual(cmdr.map((r) => r.name), ["Giada, Font of Hope"]);
  assert.equal(rows.reduce((n, r) => n + r.qty, 0), 100);
  assert.ok(rows.every((r) => r.oracleId && r.printing));
});

test("filterPrecons keeps every released Commander deck, newest first", () => {
  const entries = [
    { code: "A", fileName: "Old_A", name: "Old", releaseDate: "2025-01-01", type: "Commander Deck" },
    { code: "B", fileName: "New_B", name: "New", releaseDate: "2026-11-13", type: "Commander Deck" },
    { code: "C", fileName: "Mid_C", name: "Mid", releaseDate: "2026-04-24", type: "Commander Deck" },
    { code: "D", fileName: "Theme_D", name: "Theme", releaseDate: "2026-06-01", type: "Theme Deck" },
    { code: "E", fileName: "Future_E", name: "Future", releaseDate: "2027-02-01", type: "Commander Deck" },
  ];
  const r = filterPrecons(entries, new Date("2026-12-09T00:00:00Z"));
  assert.deepEqual(r.map((p) => p.fileName), ["New_B", "Mid_C", "Old_A"]);
});

test("fillMissingCards fetches only cards the local data lacks, by printing, in batches of 75", async () => {
  const db = openDb(":memory:");
  const oracle = (i: number) => `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`;
  const card = (i: number) => ({ id: `p${i}`, oracle_id: oracle(i), name: `Card ${i}`, layout: "normal", set: "tst", collector_number: String(i) });
  db.prepare("INSERT INTO cards (scryfall_id, oracle_id, name, face_name, set_code, collector_no, raw) VALUES ('p0', ?, 'Card 0', 'Card 0', 'tst', '0', '{}')").run(oracle(0));
  const rows = Array.from({ length: 81 }, (_, i) => ({ oracleId: oracle(i), name: `Card ${i}`, printing: `p${i}`, board: "main" as const, qty: 1 }));
  const asked: string[][] = [];
  const added = await fillMissingCards(db, rows, async (body) => {
    const ids = (body as { identifiers: { id: string }[] }).identifiers.map((x) => x.id);
    asked.push(ids);
    return { data: ids.map((id) => card(Number(id.slice(1)))) as never };
  });
  assert.equal(added, 80);
  assert.deepEqual(asked.map((b) => b.length), [75, 5]);
  assert.ok(!asked.flat().includes("p0"));
  assert.equal((db.prepare("SELECT count(*) n FROM cards").get() as { n: number }).n, 81);
});
