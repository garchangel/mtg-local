// Integration test against the real engine. Skipped until `npm run build:engine` has run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ENGINE_DIR } from "../config.ts";
import { GameAdvisor } from "../ai/index.ts";
import { createPhaseAdapter } from "./phase.ts";
import type { SeatConfig } from "./adapter.ts";

const built = existsSync(join(ENGINE_DIR, "build", "engine_wasm.js"));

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
    advisor: new GameAdvisor(null, { backend: "off", timeoutMs: 1000, maxCallsPerGame: 0 }),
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
