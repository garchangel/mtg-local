import { test } from "node:test";
import assert from "node:assert/strict";
import { GameAdvisor, type AdvisorConfig, type DecisionRequest, type LlmAdvisor } from "./index.ts";
import { decisionKey, pickOptions, sideSwap, worthAsking } from "../engine/phase.ts";
import type { ActionOption } from "../engine/adapter.ts";
import { decisionSchema, systemPrompt } from "./advisor.ts";

const cfg: AdvisorConfig = { timeoutMs: 50, maxCallsPerGame: 2 };
const req: DecisionRequest = {
  seat: 1,
  persona: "Aggressive.",
  kind: "attack",
  situation: "board",
  options: [{ id: "a0", label: "No attack" }, { id: "a1", label: "Attack with Worf" }],
  heuristicChoice: "a0",
};
const fake = (decide: LlmAdvisor["decide"]): LlmAdvisor => ({ name: "fake", decide });

test("uses a valid LLM choice", async () => {
  const d = await new GameAdvisor(fake(async () => ({ choice: "a1", reason: "go" })), cfg).decide(req);
  assert.equal(d.source, "llm");
  assert.equal(d.choice, "a1");
});

test("falls back to the heuristic when the advisor throws", async () => {
  const d = await new GameAdvisor(fake(async () => { throw new Error("boom"); }), cfg).decide(req);
  assert.deepEqual([d.source, d.choice, d.error], ["heuristic", "a0", "boom"]);
});

test("falls back when the advisor times out", async () => {
  const slow = fake((_r, signal) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("timed out")))));
  // AbortSignal.timeout uses an unref'd timer; on Node 22 the test process would exit before it fires.
  const keepAlive = setTimeout(() => undefined, 5000);
  const d = await new GameAdvisor(slow, cfg).decide(req).finally(() => clearTimeout(keepAlive));
  assert.equal(d.source, "heuristic");
  assert.equal(d.choice, "a0");
});

test("rejects a choice that was not offered", async () => {
  const d = await new GameAdvisor(fake(async () => ({ choice: "a9", reason: "?" })), cfg).decide(req);
  assert.equal(d.source, "heuristic");
  assert.equal(d.choice, "a0");
});

test("stops calling once the per-game budget is spent", async () => {
  let calls = 0;
  const advisor = new GameAdvisor(fake(async () => { calls++; return { choice: "a1", reason: "go" }; }), cfg);
  for (let i = 0; i < 4; i++) await advisor.decide(req);
  assert.equal(calls, 2);
  assert.equal((await advisor.decide(req)).error, "call budget exhausted");
});

test("no advisor means heuristic without an error", async () => {
  const d = await new GameAdvisor(null, cfg).decide(req);
  assert.deepEqual([d.source, d.choice, d.error], ["heuristic", "a0", undefined]);
});

const opt = (i: number, kind = "CastSpell"): ActionOption => ({ id: `a${i}`, label: `opt ${i}`, kind });

test("pickOptions keeps the heuristic pick when trimming", () => {
  const options = Array.from({ length: 20 }, (_, i) => opt(i));
  const picked = pickOptions(options, "a17");
  assert.equal(picked.length, 12);
  assert.ok(picked.some((o) => o.id === "a17"));
});

test("sideSwap spots a model target on the other side from the engine's", () => {
  assert.equal(sideSwap("Target AI 3's T'Challa", "Target your Worf"), true);
  assert.equal(sideSwap("Target your Ghalta", "Target AI 2's Aboleth Spawn"), true);
  assert.equal(sideSwap("Target AI 3", "Target yourself"), true);
  assert.equal(sideSwap("Target Gyome in AI 4's graveyard", "Target Okoye in your graveyard"), true);
  assert.equal(sideSwap("Target your Ghalta", "Target your Rhonas"), false);
  assert.equal(sideSwap("Target AI 3's Aeon Engine", "Target AI 4's Gorma"), false);
  assert.equal(sideSwap("Cast Ghalta", "Target your Ghalta"), false);
});

test("worthAsking skips priority decisions without a choice between plays", () => {
  assert.equal(worthAsking("Priority", [opt(0, "PassPriority"), opt(1, "PlayLand")]), false);
  assert.equal(worthAsking("Priority", [opt(0, "PassPriority"), opt(1, "CastSpell"), opt(2, "PlayLand")]), false, "one spell: cast or pass is the engine's");
  assert.equal(worthAsking("Priority", [opt(0, "PassPriority"), opt(1, "CastSpell"), opt(2, "ActivateAbility")]), true);
  assert.equal(worthAsking("DeclareAttackers", [opt(0, "DeclareAttackers")]), false);
});

test("worthAsking skips instant-speed windows on an opponent's turn unless there is something to answer", () => {
  const cast = [opt(0, "PassPriority"), opt(1, "CastSpell"), opt(2, "CastSpell")];
  const ctx = { ownTurn: false, stack: 0, phase: "Upkeep", turn: 5 };
  assert.equal(worthAsking("Priority", cast, ctx), false);
  assert.equal(worthAsking("Priority", cast, { ...ctx, phase: "End" }), true);
  assert.equal(worthAsking("Priority", cast, { ...ctx, stack: 1 }), true);
  assert.equal(worthAsking("Priority", cast, { ...ctx, ownTurn: true }), true);
  // Blocks on an opponent's turn are always worth asking.
  assert.equal(worthAsking("DeclareBlockers", [opt(0, "DeclareBlockers"), opt(1, "DeclareBlockers")], ctx), true);
});

test("decisionKey ignores option order but not the step", () => {
  const ctx = { ownTurn: true, stack: 0, phase: "PreCombatMain", turn: 3 };
  const a = [opt(0, "PassPriority"), opt(1, "CastSpell")];
  assert.equal(decisionKey(ctx, a), decisionKey(ctx, [...a].reverse()));
  assert.notEqual(decisionKey(ctx, a), decisionKey({ ...ctx, phase: "PostCombatMain" }, a));
});

test("independent mode hides the engine's pick from the model but still falls back to it", async () => {
  let seen: DecisionRequest | undefined;
  const blind = { ...cfg, hideHeuristic: true };
  await new GameAdvisor(fake(async (r) => ((seen = r), { choice: "a1", reason: "own call" })), blind).decide(req);
  assert.equal(seen?.heuristicChoice, undefined);
  const d = await new GameAdvisor(fake(async () => { throw new Error("down"); }), blind).decide(req);
  assert.deepEqual([d.source, d.choice], ["heuristic", "a0"]);
});

test("the reason is asked for only when someone at the table shows AI reasoning", () => {
  const p = { system: "Pick one.\n{{reason}}\nSay little.", user: "", reason: "Give a reason." };
  assert.equal(systemPrompt(p, req), "Pick one.\n\nSay little.");
  assert.equal(systemPrompt(p, { ...req, reasons: true }), "Pick one.\nGive a reason.\nSay little.");
  assert.deepEqual(decisionSchema(req).required, ["choice"]);
  assert.deepEqual(decisionSchema({ ...req, reasons: true }).required, ["choice", "reason"]);
  // A seat that already spoke this round gets no "say" (the server would drop it).
  assert.ok("say" in (decisionSchema(req).properties as object));
  assert.ok(!("say" in (decisionSchema({ ...req, quiet: true }).properties as object)));
});
