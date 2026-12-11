import { test } from "node:test";
import assert from "node:assert/strict";
import type { CardView } from "../shared/game-types";
import { pileUp } from "./piles";

let next = 1;
const card = (name: string, types: string[], extra: Partial<CardView> = {}): CardView =>
  ({ id: next++, name, owner: 0, controller: 0, zone: "battlefield", tapped: false, faceDown: false, types, counters: {}, ...extra });

test("identical lands pile up, other permanents come first, tapped and untapped stay apart", () => {
  const f1 = card("Forest", ["Land"]), s1 = card("Swamp", ["Land"]), f2 = card("Forest", ["Land"]);
  const f3 = card("Forest", ["Land"], { tapped: true }), roil = card("Zendikar's Roil", ["Enchantment"]);
  const names = pileUp([f1, s1, f2, f3, roil]).map((p) => p.map((c) => c.id));
  assert.deepEqual(names, [[roil.id], [f1.id, f2.id], [f3.id], [s1.id]]);
});

test("tokens with different stats, counters or a possible action are not hidden in a pile", () => {
  const a = card("Elemental", ["Creature"], { power: 2, toughness: 2 });
  const b = card("Elemental", ["Creature"], { power: 2, toughness: 2 });
  const c = card("Elemental", ["Creature"], { power: 2, toughness: 2, counters: { P1P1: 1 } });
  const d = card("Elemental", ["Creature"], { power: 2, toughness: 2 });
  assert.deepEqual(pileUp([a, b, c, d]).map((p) => p.length), [3, 1]);
  assert.deepEqual(pileUp([a, b, d], new Set([b.id])).map((p) => p.length), [2, 1]);
});
