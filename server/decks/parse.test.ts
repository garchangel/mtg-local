import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDeckText, resolve } from "./parse.ts";
import { card, fakeLookup } from "../test/fake-lookup.ts";

test("Moxfield export with set codes and *CMDR* marker", () => {
  const r = parseDeckText(`1 Giada, Font of Hope (FDC) 1 *CMDR*
1 Sol Ring (CMR) 472
1x Arcane Signet (ELD) 331 *F*
10 Plains`);
  assert.deepEqual(r.entries.map((e) => [e.qty, e.name, e.board, e.set, e.collectorNo]), [
    [1, "Giada, Font of Hope", "commander", "fdc", "1"],
    [1, "Sol Ring", "main", "cmr", "472"],
    [1, "Arcane Signet", "main", "eld", "331"],
    [10, "Plains", "main", undefined, undefined],
  ]);
});

test("Arena sections", () => {
  const r = parseDeckText(`Commander
1 Giada, Font of Hope

Deck
1 Sol Ring
99 Plains

Sideboard
1 Swords to Plowshares`);
  assert.equal(r.entries.find((e) => e.name === "Giada, Font of Hope")?.board, "commander");
  assert.equal(r.entries.find((e) => e.name === "Sol Ring")?.board, "main");
  assert.equal(r.entries.find((e) => e.name === "Swords to Plowshares")?.board, "maybe");
  assert.equal(r.inferredCommander, false);
});

test("MTGO: trailing block after blank line is the commander", () => {
  const r = parseDeckText(`1 Sol Ring
98 Plains

1 Giada, Font of Hope`);
  assert.equal(r.inferredCommander, true);
  assert.equal(r.entries.find((e) => e.name === "Giada, Font of Hope")?.board, "commander");
});

test("Archidekt categories and comments", () => {
  const r = parseDeckText(`// my deck
1x Giada, Font of Hope (fdc) 1 [Commander{top}]
1x Sol Ring (cmr) 472 [Ramp]
Maybeboard
1x Mana Crypt`);
  assert.equal(r.entries[0]?.board, "commander");
  assert.equal(r.entries[1]?.name, "Sol Ring");
  assert.equal(r.entries[2]?.board, "maybe");
});

test("resolve handles DFC front names and reports unknown cards", () => {
  const lookup = fakeLookup([card("Delver of Secrets // Insectile Aberration", "Creature — Human Wizard // Creature — Human Insect", ["U"])]);
  const parsed = parseDeckText("1 Delver of Secrets\n1 Delver of Secrets/Insectile Aberration\n1 Not A Real Card");
  const { resolved, unresolved } = resolve(parsed, lookup);
  assert.equal(resolved.length, 2);
  assert.deepEqual(unresolved.map((u) => u.name), ["Not A Real Card"]);
});

test("a quantity over 100 is refused, not saved", () => {
  const lookup = fakeLookup([card("Island", "Basic Land — Island", [])]);
  const { resolved, unresolved } = resolve(parseDeckText("999999999 Island\n100 Island"), lookup);
  assert.deepEqual(resolved.map((r) => r.qty), [100]);
  assert.equal(unresolved.length, 1);
  assert.match(unresolved[0]!.problem ?? "", /quantity 999999999 is too large/);
});
