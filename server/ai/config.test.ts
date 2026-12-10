import { test } from "node:test";
import assert from "node:assert/strict";
import { fill, loadAiConfig } from "./config.ts";
import { userPrompt } from "./advisor.ts";

test("the shipped config/ai loads with prompts for every model brain", () => {
  const c = loadAiConfig({});
  assert.ok(c.brains[c.defaultBrain]);
  for (const b of Object.values(c.brains)) if (b.backend !== "off") assert.ok(b.prompts.system && b.prompts.user.includes("{{options}}"), b.id);
  assert.ok(Object.keys(c.styles).length > 0);
});

test("LLM_BACKEND=off forces engine-only seats", () => {
  assert.equal(loadAiConfig({ LLM_BACKEND: "off" }).defaultBrain, "engine");
});

test("templates fill placeholders and drop the engine line when it is hidden", () => {
  assert.equal(fill("a {{x}} b {{missing}}", { x: 1 }), "a 1 b");
  const req = { seat: 2, persona: "P", kind: "attack" as const, situation: "S", options: [{ id: "a0", label: "No attack" }] };
  const tpl = "{{persona}} {{seat}}\n{{options}}\n{{engineChoice}}";
  assert.equal(userPrompt(tpl, req), "P 2\na0: No attack");
  assert.match(userPrompt(tpl, { ...req, heuristicChoice: "a0" }), /prefers: a0$/);
});
