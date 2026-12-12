import { test } from "node:test";
import assert from "node:assert/strict";
import { anthropicProblem, bedrockProblem, ollamaChoice, openaiProblem, runnable, usableDefault } from "./availability.ts";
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

test("the Ollama brain plays whatever chat model is pulled, unless one is named", () => {
  const pulled = [{ name: "nomic-embed-text:latest", capabilities: ["embedding"] }, { name: "gemma3:12b", capabilities: ["completion"] }, { name: "llama3.2:latest" }];
  assert.deepEqual(ollamaChoice(undefined, pulled, undefined), { model: "gemma3:12b", problem: null });
  assert.deepEqual(ollamaChoice(undefined, pulled, "llama3.2"), { model: "llama3.2:latest", problem: null });
  assert.deepEqual(ollamaChoice("mistral", pulled, "llama3.2"), { model: null, problem: "run: ollama pull mistral" });
  assert.match(ollamaChoice(undefined, [pulled[0]!], undefined).problem!, /pull a chat model/);
  assert.match(ollamaChoice(undefined, null, undefined).problem!, /not running/);
});

test("the Claude API brain falls back to Claude Code without a key", () => {
  assert.match(anthropicProblem({}, false)!, /ANTHROPIC_API_KEY/);
  assert.equal(anthropicProblem({ ANTHROPIC_API_KEY: "k" }, false), null);
  assert.equal(anthropicProblem({}, true), null);
  const table = { api: { ...spec("api", "api"), fallback: "cli" }, cli: spec("cli", "cli") } as Record<string, BrainSpec>;
  assert.equal(runnable(table.api!, table, { api: null, cli: null }), table.api);
  assert.equal(runnable(table.api!, table, { api: "no key", cli: null }), table.cli);
  assert.equal(runnable(table.api!, table, { api: "no key", cli: "not installed" }), null);
});
