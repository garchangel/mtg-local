import { test } from "node:test";
import assert from "node:assert/strict";
import { bedrockProblem, openaiProblem, usableDefault } from "./availability.ts";
import { isLocalBackend } from "./config.ts";
import type { BrainSpec } from "./config.ts";

const spec = (id: string, backend: BrainSpec["backend"], baseUrl?: string) => ({ id, backend, baseUrl }) as BrainSpec;
const brains = [spec("openai", "openai", "https://api.openai.com/v1"), spec("haiku", "cli"), spec("qwen", "ollama"), spec("local", "openai"), spec("engine", "off")];

test("a fresh install falls back to a local brain that works here, never a hosted one", () => {
  const ok = { openai: null, haiku: null, qwen: null, local: null, engine: null };
  assert.equal(usableDefault("haiku", brains, ok), "haiku");
  assert.equal(usableDefault("qwen", brains, { ...ok, qwen: "not running" }), "local");
  assert.equal(usableDefault("qwen", brains, { ...ok, qwen: "not running", local: "no server" }), "engine");
});

test("only Ollama and OpenAI-compatible servers on this machine count as local", () => {
  assert.equal(isLocalBackend(spec("q", "ollama")), true);
  assert.equal(isLocalBackend(spec("l", "openai")), true); // default OPENAI_BASE_URL is localhost
  assert.equal(isLocalBackend(spec("l", "openai", "http://localhost:8080/v1")), true);
  assert.equal(isLocalBackend(spec("o", "openai", "https://openrouter.ai/api/v1")), false);
  assert.equal(isLocalBackend(spec("b", "bedrock")), false);
});

test("Bedrock needs a region and a Bedrock API key or AWS credentials", () => {
  assert.match(bedrockProblem({ AWS_BEARER_TOKEN_BEDROCK: "k" })!, /AWS_REGION/);
  assert.match(bedrockProblem({ AWS_REGION: "us-east-1" })!, /AWS_BEARER_TOKEN_BEDROCK/);
  assert.equal(bedrockProblem({ AWS_REGION: "us-east-1", AWS_BEARER_TOKEN_BEDROCK: "k" }), null);
  assert.equal(bedrockProblem({ AWS_DEFAULT_REGION: "eu-west-1", AWS_PROFILE: "dev" }), null);
});

test("an OpenAI-compatible brain needs a reachable server with its model loaded", () => {
  const url = "http://127.0.0.1:1234/v1";
  assert.match(openaiProblem("qwen", null, url)!, /no OpenAI-compatible server/);
  assert.match(openaiProblem(undefined, [], url)!, /load a model/);
  assert.equal(openaiProblem(undefined, ["anything"], url), null);
  assert.equal(openaiProblem("qwen", ["qwen", "llama"], url), null);
  assert.match(openaiProblem("qwen", ["llama"], url)!, /load qwen/);
});
