// Integration test against the real engine. Skipped until `npm run build:engine` has run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ENGINE_DIR } from "../config.ts";
import { createPhaseAdapter } from "./phase.ts";
import type { SeatConfig } from "./adapter.ts";
import { GameAdvisor, type DecisionRequest } from "../ai/index.ts";

const built = existsSync(join(ENGINE_DIR, "build", "engine_wasm.js"));
// CI sets REQUIRE_ENGINE so a missing engine fails instead of skipping quietly.
if (process.env.REQUIRE_ENGINE && !built) throw new Error(`REQUIRE_ENGINE set but no engine in ${ENGINE_DIR}`);

const seat = (name: string, commander: string, land: string): SeatConfig => ({
  name,
  deckName: name,
  commander: [commander],
  mainDeck: Array(99).fill(land),
  printings: {},
  controller: "human",
});

test("an outdated action id is refused instead of applying a different action", { skip: !built && "engine not built", timeout: 120_000 }, async () => {
  const adapter = await createPhaseAdapter({
    brainFor: () => null,
    onLog: () => undefined,
  });
  try {
    await adapter.newGame({
      gameId: "test",
      seed: 7,
      seats: [
        seat("You", "Giada, Font of Hope", "Plains"),
        seat("P2", "Sai, Master Thopterist", "Island"),
      ],
    });
    // Play the first choices until someone is deciding on a mulligan.
    let v = await adapter.view(null);
    for (let i = 0; i < 5 && v.waiting.kind !== "MulliganDecision"; i++) {
      const s = v.waiting.seat!;
      await adapter.submit(s, (await adapter.legalActions(s))[0]!.id);
      v = await adapter.view(null);
    }
    assert.equal(v.waiting.kind, "MulliganDecision");
    const who = v.waiting.seat!;
    const mulligan = (await adapter.legalActions(who)).find((o) => /^Mulligan/.test(o.label))!;
    await adapter.submit(who, mulligan.id);
    // Same player decides again on a new hand, so the old id still points at a real
    // option index. Only the revision in the id stops it from being replayed.
    assert.equal((await adapter.view(null)).waiting.seat, who);
    await assert.rejects(adapter.submit(who, mulligan.id), /stale action/);
  } finally {
    await adapter.dispose();
  }
});

test("the model is told the engine's preferred option", { skip: !built && "engine not built", timeout: 120_000 }, async () => {
  // Regression: the engine's proposal and its legal list order keys differently, and a plain
  // string compare never matched, so models were silently never shown the engine's move.
  const asked: DecisionRequest[] = [];
  const advisor = new GameAdvisor(
    { name: "recorder", decide: async (r) => (asked.push(r), { choice: r.options[0]!.id, reason: "test" }) },
    { timeoutMs: 5000, maxCallsPerGame: 100 },
  );
  const adapter = await createPhaseAdapter({
    brainFor: () => ({ label: "Test", advisor, askOn: ["cast", "attack", "block", "target"] }),
    onLog: () => undefined,
  });
  try {
    const ai = (s: SeatConfig): SeatConfig => ({ ...s, controller: "ai" });
    await adapter.newGame({
      gameId: "hint",
      seed: 3,
      seats: [ai(seat("A", "Giada, Font of Hope", "Plains")), ai(seat("B", "Sai, Master Thopterist", "Island"))],
    });
    // Two-mana commanders: casting one is the first contested decision.
    for (let i = 0; i < 400 && asked.length === 0; i++) {
      const v = await adapter.view(null);
      if (v.over || v.waiting.seat === null) break;
      if (v.waiting.kind === "ChooseStartingPlayer") await adapter.chooseStartingPlayer(0);
      else assert.ok(await adapter.stepAi(v.waiting.seat));
    }
    assert.ok(asked.length > 0, "no contested decision reached");
    for (const r of asked) assert.ok(r.heuristicChoice && r.options.some((o) => o.id === r.heuristicChoice), `no engine pick for ${r.kind}`);
  } finally {
    await adapter.dispose();
  }
});
