import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { filterPrecons, mtgjsonToRows, type MtgjsonDeck } from "./precons.ts";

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
