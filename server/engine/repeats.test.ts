import { test } from "node:test";
import assert from "node:assert/strict";
import { numberRepeats, withAllPartitions } from "./repeats.ts";
import { effectText } from "./triggers.ts";

test("repeated labels for different cards are numbered; others are untouched", () => {
  const out = numberRepeats([
    { label: "Target AI 3's Myr", cardId: 1 }, { label: "Target AI 2", }, { label: "Target AI 3's Myr", cardId: 2 },
    { label: "Let the AI decide" }, { label: "Let the AI decide" },
  ]).map((o) => o.label);
  assert.deepEqual(out, ["Target AI 3's Myr (1 of 2)", "Target AI 2", "Target AI 3's Myr (2 of 2)", "Let the AI decide", "Let the AI decide"]);
});

test("effect text cuts at a word and drops the free-cost dashes of mode names", () => {
  assert.equal(effectText("Cross-Slash — {0} — Destroy target tapped creature."), "Cross-Slash: Destroy target tapped creature.");
  assert.equal(effectText("When ~ enters, it deals X damage to any target, where X is the number of Dragons you control.", "Scourge", 50),
    "it deals X damage to any target, where X is...");
});

test("every pile split is offered, the engine's other actions kept", () => {
  const out = withAllPartitions([7, 8, 9], [{ type: "SubmitPilePartition", data: { pile_a: [7] } }, { type: "Concede" }]);
  assert.equal(out.length, 9);
  assert.deepEqual(out.filter((a: { type: string }) => a.type === "SubmitPilePartition").map((a: { data: { pile_a: number[] } }) => a.data.pile_a.join("")).sort(), ["", "7", "78", "789", "79", "8", "89", "9"]);
  assert.equal(out.at(-1).type, "Concede");
});
