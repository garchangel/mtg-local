import { test } from "node:test";
import assert from "node:assert/strict";
import { GameAdvisor, type AdvisorConfig, type DecisionRequest, type LlmAdvisor } from "./index.ts";
import { pickOptions, worthAsking } from "../engine/phase.ts";
import type { ActionOption } from "../engine/adapter.ts";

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

test("worthAsking skips priority decisions with only land drops", () => {
  assert.equal(worthAsking("Priority", [opt(0, "PassPriority"), opt(1, "PlayLand")]), false);
  assert.equal(worthAsking("Priority", [opt(0, "PassPriority"), opt(1, "CastSpell")]), true);
  assert.equal(worthAsking("DeclareAttackers", [opt(0, "DeclareAttackers")]), false);
});

test("independent mode hides the engine's pick from the model but still falls back to it", async () => {
  let seen: DecisionRequest | undefined;
  const blind = { ...cfg, hideHeuristic: true };
  await new GameAdvisor(fake(async (r) => ((seen = r), { choice: "a1", reason: "own call" })), blind).decide(req);
  assert.equal(seen?.heuristicChoice, undefined);
  const d = await new GameAdvisor(fake(async () => { throw new Error("down"); }), blind).decide(req);
  assert.deepEqual([d.source, d.choice], ["heuristic", "a0"]);
});
