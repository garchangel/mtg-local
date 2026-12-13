// Integration test against the real engine. Skipped until `npm run build:engine` has run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ENGINE_DIR } from "../config.ts";
import { createPhaseAdapter } from "./phase.ts";
import type { GameView, SeatConfig } from "./adapter.ts";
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

// Relentless Rats may be run in any number, so the decks are legal and full of creatures.
const rats = (name: string): SeatConfig => ({
  ...seat(name, "Sheoldred, Whispering One", "Swamp"),
  mainDeck: [...Array(50).fill("Swamp"), ...Array(49).fill("Relentless Rats")],
});

/** Plays 2-player rats games with the engine AI until `stop` returns true for seat 0's view.
 *  The engine AI is not fully deterministic per seed, so a few seeds are tried. */
async function playUntil(stop: (v: GameView) => boolean) {
  for (const seed of [3, 5, 7, 11, 13]) {
    const adapter = await createPhaseAdapter({ brainFor: () => null, onLog: () => undefined });
    await adapter.newGame({ gameId: "combat", seed, seats: [rats("You"), rats("P2")] });
    for (let i = 0; i < 4000; i++) {
      const v = await adapter.view(0);
      if (v.over) break;
      if (stop(v)) return { adapter, v };
      const s = v.waiting.seat;
      if (s === null || !(await adapter.stepAi(s))) break;
    }
    await adapter.dispose();
  }
  throw new Error("no game reached the wanted combat step");
}

test("a built attack declaration sends several attackers at once", { skip: !built && "engine not built", timeout: 600_000 }, async () => {
  const { adapter, v } = await playUntil((v) => v.waiting.seat === 0 && (v.waiting.attack?.attackers.length ?? 0) >= 2);
  try {
    const atk = v.waiting.attack!;
    assert.equal(atk.targets[0]?.seat, 1);
    const picks = atk.attackers.slice(0, 2).map((a): [number, number] => [a.id, 0]);
    await assert.rejects(adapter.declareAttacks(0, atk.revision - 1, picks), /stale action/);
    await adapter.declareAttacks(0, atk.revision, picks);
    const after = await adapter.view(0);
    assert.deepEqual(after.cards.filter((c) => c.attacking).map((c) => c.id).sort(), picks.map(([id]) => id).sort());
  } finally {
    await adapter.dispose();
  }
});

test("a built block declaration assigns several blockers at once", { skip: !built && "engine not built", timeout: 600_000 }, async () => {
  const able = (v: GameView) => v.waiting.block?.blockers.filter((b) => b.attackers.length) ?? [];
  const { adapter, v } = await playUntil((v) => v.waiting.seat === 0 && able(v).length >= 2);
  try {
    const picks = able(v).slice(0, 2).map((b): [number, number] => [b.id, b.attackers[0]!]);
    // A refused declaration names the cards, not engine object ids.
    const land = v.cards.find((c) => c.zone === "battlefield" && c.controller === 0 && c.types.includes("Land"))!.id;
    await assert.rejects(adapter.declareBlocks(0, v.waiting.block!.revision, [[land, picks[0]![1]]]), (e: Error) => {
      assert.match(e.message, /^Not allowed: That action is not valid/);
      assert.doesNotMatch(e.message, /ObjectId/);
      return true;
    });
    await adapter.declareBlocks(0, v.waiting.block!.revision, picks);
    assert.notEqual((await adapter.view(0)).waiting.kind, "DeclareBlockers");
  } finally {
    await adapter.dispose();
  }
});

test("pass to my turn skips the opponent's turn without asking", { skip: !built && "engine not built", timeout: 300_000 }, async () => {
  const adapter = await createPhaseAdapter({ brainFor: () => null, onLog: () => undefined });
  try {
    await adapter.newGame({
      gameId: "pass",
      seed: 5,
      seats: [seat("You", "Giada, Font of Hope", "Plains"), { ...seat("AI", "Sai, Master Thopterist", "Island"), controller: "ai" }],
    });
    let armedTurn = 0;
    for (let i = 0; i < 3000; i++) {
      const v = await adapter.view(0);
      if (v.over || v.waiting.seat === null) break;
      const s = v.waiting.seat;
      if (s === 1) {
        assert.ok(await adapter.stepAi(1));
        continue;
      }
      if (await adapter.autoPass(0)) continue;
      if (armedTurn && v.waiting.kind === "Priority") {
        // Back to us only on our own next turn, even past opponent spells.
        assert.ok(v.activePlayer === 0 && v.turn > armedTurn + 1, `asked on turn ${v.turn} ${v.phase}`);
        assert.equal(v.passing?.until, null);
        return;
      }
      if (!armedTurn && v.waiting.kind === "Priority" && v.activePlayer === 0 && v.turn >= 2) {
        await adapter.setPassing(0, { type: "stops", stops: [] });
        await adapter.setPassing(0, { type: "pass-to-my-turn" });
        armedTurn = v.turn;
        continue;
      }
      const opts = await adapter.legalActions(0);
      await adapter.submit(0, (opts.find((o) => o.kind === "PassPriority") ?? opts[0]!).id);
    }
    assert.fail("never got priority back");
  } finally {
    await adapter.dispose();
  }
});

test("skip to my turn passes opponent spells the player could answer", { skip: !built && "engine not built", timeout: 300_000 }, async () => {
  let cast = 0;
  const adapter = await createPhaseAdapter({ brainFor: () => null, onLog: (s, t) => { if (s === 1 && /casts Relentless Rats/.test(t)) cast++; } });
  const instants = ["Swords to Plowshares", "Path to Exile", "Condemn", "Raise the Alarm", "Disenchant", "Holy Day", "Dawn Charm",
    "Gods Willing", "Brave the Elements", "Valorous Stance", "Generous Gift", "Mana Tithe", "Swift Justice", "Righteousness", "Moment of Heroism"];
  try {
    await adapter.newGame({
      gameId: "skip",
      seed: 7,
      seats: [{ ...seat("You", "Giada, Font of Hope", "Plains"), mainDeck: [...instants, ...Array(99 - instants.length).fill("Plains")] },
        { ...seat("AI", "Sheoldred, the Apocalypse", "Swamp"), mainDeck: [...Array(40).fill("Relentless Rats"), ...Array(59).fill("Swamp")], controller: "ai" }],
    });
    await adapter.setPassing(0, { type: "stops", stops: [] });
    let armedTurn = 0;
    for (let i = 0; i < 4000; i++) {
      const v = await adapter.view(0);
      if (v.over || v.turn > 14 || v.waiting.seat === null) break;
      if (v.waiting.seat === 1) {
        assert.ok(await adapter.stepAi(1));
        continue;
      }
      if (await adapter.autoPass(0)) continue;
      if (armedTurn && v.waiting.kind === "Priority" && v.activePlayer === 0 && v.turn > armedTurn) armedTurn = 0;
      if (armedTurn) assert.ok(v.waiting.kind !== "Priority", `asked on turn ${v.turn} ${v.phase} with ${v.stack.length} on the stack`);
      if (!armedTurn && v.waiting.kind === "Priority" && v.activePlayer === 0 && v.turn >= 3) {
        await adapter.setPassing(0, { type: "pass-to-my-turn" });
        armedTurn = v.turn;
        continue;
      }
      const opts = await adapter.legalActions(0);
      const o = opts.find((o) => /^Keep|^Play /.test(o.label)) ?? opts.find((o) => o.kind === "PassPriority") ?? opts[0]!;
      await adapter.submit(0, o.id);
    }
    assert.ok(cast >= 2, `the AI cast ${cast} Relentless Rats`);
  } finally {
    await adapter.dispose();
  }
});

test("a Declare Blockers stop with nothing able to block does not ask for blockers", { skip: !built && "engine not built", timeout: 300_000 }, async () => {
  let attacked = 0;
  const adapter = await createPhaseAdapter({ brainFor: () => null, onLog: (_s, t) => { if (/attack You$/.test(t)) attacked++; } });
  try {
    await adapter.newGame({
      gameId: "noblock",
      seed: 3,
      seats: [seat("You", "Giada, Font of Hope", "Plains"),
        { ...seat("AI", "Sheoldred, the Apocalypse", "Swamp"), mainDeck: [...Array(40).fill("Relentless Rats"), ...Array(59).fill("Swamp")], controller: "ai" }],
    });
    await adapter.setPassing(0, { type: "stops", stops: [{ phase: "DeclareBlockers", scope: "OpponentsTurns" }] });
    for (let i = 0; i < 4000 && attacked < 2; i++) {
      const v = await adapter.view(0);
      if (v.over || v.turn > 16 || v.waiting.seat === null) break;
      if (v.waiting.seat === 1) {
        assert.ok(await adapter.stepAi(1));
        continue;
      }
      if (await adapter.autoPass(0)) continue;
      assert.notEqual(v.waiting.kind, "DeclareBlockers", `asked to block with no creatures on turn ${v.turn}`);
      const opts = await adapter.legalActions(0);
      const o = opts.find((o) => /^Keep|^Play /.test(o.label)) ?? opts.find((o) => o.kind === "PassPriority") ?? opts[0]!;
      await adapter.submit(0, o.id);
    }
    assert.ok(attacked >= 2, `the AI attacked ${attacked} times`);
  } finally {
    await adapter.dispose();
  }
});

test("an auto-pass that loses a race with the player's own click re-reads the state instead of failing", { skip: !built && "engine not built", timeout: 300_000 }, async () => {
  const adapter = await createPhaseAdapter({ brainFor: () => null, onLog: () => undefined });
  try {
    await adapter.newGame({
      gameId: "race",
      seed: 5,
      seats: [seat("You", "Giada, Font of Hope", "Plains"), { ...seat("AI", "Sai, Master Thopterist", "Island"), controller: "ai" }],
    });
    for (let i = 0; i < 3000; i++) {
      const v = await adapter.view(0);
      assert.ok(!v.over && v.waiting.seat !== null, "game ended before the race was set up");
      if (v.waiting.seat === 1) {
        assert.ok(await adapter.stepAi(1));
        continue;
      }
      const opts = await adapter.legalActions(0);
      if (v.waiting.kind === "Priority" && v.activePlayer === 1 && opts.length === 1 && opts[0]!.kind === "PassPriority") {
        // Only a pass is possible, so autoPass submits one; the player's own pass lands first.
        const [auto] = await Promise.all([adapter.autoPass(0), adapter.submit(0, opts[0]!.id)]);
        assert.equal(auto, true);
        return;
      }
      if (await adapter.autoPass(0)) continue;
      await adapter.submit(0, (opts.find((o) => /^Keep/.test(o.label)) ?? opts.find((o) => o.kind === "PassPriority") ?? opts[0]!).id);
    }
    assert.fail("never reached a pass-only priority on the opponent's turn");
  } finally {
    await adapter.dispose();
  }
});

test("a player can take back their own land drop until someone else acts", { skip: !built && "engine not built", timeout: 120_000 }, async () => {
  const adapter = await createPhaseAdapter({ brainFor: () => null, onLog: () => undefined });
  try {
    await adapter.newGame({ gameId: "undo", seed: 3, seats: [seat("You", "Giada, Font of Hope", "Plains"), seat("P2", "Sai, Master Thopterist", "Island")] });
    const lands = (v: GameView) => v.cards.filter((c) => c.zone === "battlefield").length;
    for (let i = 0; i < 200; i++) {
      const v = await adapter.view(0);
      const s = v.waiting.seat!;
      const acts = await adapter.legalActions(s);
      const land = s === 0 ? acts.find((x) => x.kind === "PlayLand") : undefined;
      if (land) {
        const before = lands(v);
        await adapter.submit(0, land.id);
        const after = await adapter.view(0);
        assert.equal(lands(after), before + 1);
        assert.equal(after.canUndo, true);
        assert.equal((await adapter.view(1)).canUndo, undefined, "only the acting player sees undo");
        await adapter.undo(0);
        const back = await adapter.view(0);
        assert.equal(lands(back), before);
        assert.equal(back.canUndo, undefined);
        await assert.rejects(adapter.undo(0), /Nothing to take back/);
        return;
      }
      await adapter.submit(s, (acts.find((x) => /keep/i.test(x.label)) ?? acts.find((x) => x.kind === "PassPriority") ?? acts[0]!).id);
    }
    assert.fail("never reached a land drop");
  } finally {
    await adapter.dispose();
  }
});

test("a three-player game runs to turn 4 with every seat on the engine AI", { skip: !built && "engine not built", timeout: 300_000 }, async () => {
  const adapter = await createPhaseAdapter({ brainFor: () => null, onLog: () => undefined });
  try {
    await adapter.newGame({ gameId: "three", seed: 5, seats: [rats("A"), rats("B"), rats("C")] });
    let v = await adapter.view(null);
    assert.equal(v.players.length, 3);
    for (let i = 0; i < 6000 && !v.over && v.turn < 4; i++) {
      if (v.waiting.kind === "ChooseStartingPlayer") await adapter.chooseStartingPlayer(0);
      else assert.ok(await adapter.stepAi(v.waiting.seat!), `AI stuck on ${v.waiting.kind}`);
      v = await adapter.view(null);
    }
    assert.ok(v.over || v.turn >= 4, `stopped on turn ${v.turn}`);
  } finally {
    await adapter.dispose();
  }
});
