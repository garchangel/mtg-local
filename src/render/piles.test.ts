import { test } from "node:test";
import assert from "node:assert/strict";
import type { CardView } from "../shared/game-types";
import { attachmentsByHost, pileUp } from "./piles";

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

test("attachments dock on a battlefield host; player curses, departed hosts and chains stay put", () => {
  const bear = card("Grizzly Bears", ["Creature"]), twin = card("Grizzly Bears", ["Creature"]);
  const theirs = card("Hill Giant", ["Creature"], { controller: 1 });
  const sword = card("Bonesplitter", ["Artifact"], { attachedTo: { card: bear.id } });
  const boots = card("Swiftfoot Boots", ["Artifact"], { attachedTo: { card: bear.id } });
  const pacifism = card("Pacifism", ["Enchantment"], { attachedTo: { card: theirs.id } });
  const curse = card("Curse of Opulence", ["Enchantment"], { attachedTo: { seat: 1 } });
  const gone = card("Dead Creature", ["Creature"], { zone: "graveyard" });
  const orphan = card("Rancor", ["Enchantment"], { attachedTo: { card: gone.id } });
  const onSword = card("Ensoul Artifact", ["Enchantment"], { attachedTo: { card: sword.id } });
  const docked = attachmentsByHost([bear, twin, theirs, sword, boots, pacifism, curse, gone, orphan, onSword]);
  assert.deepEqual([...docked].map(([h, g]) => [h, g.map((c) => c.id)]), [
    [bear.id, [sword.id, boots.id]],
    [theirs.id, [pacifism.id]],
  ]);
  // An equipped creature never shares a pile with its unequipped twin once the board marks it solo.
  assert.deepEqual(pileUp([bear, twin], new Set(docked.keys())).map((p) => p.length), [1, 1]);
});
