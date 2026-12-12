import { test } from "node:test";
import assert from "node:assert/strict";
import { reminderChip, reminderLines } from "./reminders";
import type { CardView } from "../shared/game-types";

const card = (extra: Partial<CardView>): CardView =>
  ({ id: 1, name: "Face-down", owner: 0, controller: 0, zone: "battlefield", tapped: false, faceDown: true, types: ["Creature"], counters: {}, ...extra });

test("face-down and foretold cards get a reminder; the real name shows only when the viewer may look", () => {
  assert.equal(reminderChip(card({ faceDownCause: "Morph" })), "MORPH");
  assert.equal(reminderChip(card({})), "FACE DOWN");
  assert.equal(reminderChip(card({ faceDown: false })), null);
  assert.equal(reminderChip(card({ zone: "exile", foretold: true })), "FORETOLD");
  assert.ok(reminderLines(card({ faceDownCause: "Morph", hiddenName: "Hidden Dragonslayer" })).includes("Underneath: Hidden Dragonslayer"));
  assert.ok(!reminderLines(card({ faceDownCause: "Morph" })).some((l) => l.startsWith("Underneath")));
});
