import { test } from "node:test";
import assert from "node:assert/strict";
import { openaiProblem, usableDefault } from "./availability.ts";
import type { BrainSpec } from "./config.ts";

const spec = (id: string, backend: BrainSpec["backend"]) => ({ id, backend }) as BrainSpec;
const brains = [spec("haiku", "cli"), spec("qwen", "ollama"), spec("engine", "off")];

test("a fresh install falls back to a brain that works here", () => {
  assert.equal(usableDefault("haiku", brains, { haiku: null, qwen: null, engine: null }), "haiku");
  assert.equal(usableDefault("haiku", brains, { haiku: "no cli", qwen: null, engine: null }), "qwen");
  assert.equal(usableDefault("haiku", brains, { haiku: "no cli", qwen: "not running", engine: null }), "engine");
});

test("an OpenAI-compatible brain needs a reachable server with its model loaded", () => {
  const url = "http://127.0.0.1:1234/v1";
  assert.match(openaiProblem("qwen", null, url)!, /no OpenAI-compatible server/);
  assert.match(openaiProblem(undefined, [], url)!, /load a model/);
  assert.equal(openaiProblem(undefined, ["anything"], url), null);
  assert.equal(openaiProblem("qwen", ["qwen", "llama"], url), null);
  assert.match(openaiProblem("qwen", ["llama"], url)!, /load qwen/);
});
