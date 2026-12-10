import { test } from "node:test";
import assert from "node:assert/strict";
import { usableDefault } from "./availability.ts";
import type { BrainSpec } from "./config.ts";

const spec = (id: string, backend: BrainSpec["backend"]) => ({ id, backend }) as BrainSpec;
const brains = [spec("haiku", "cli"), spec("qwen", "ollama"), spec("engine", "off")];

test("a fresh install falls back to a brain that works here", () => {
  assert.equal(usableDefault("haiku", brains, { haiku: null, qwen: null, engine: null }), "haiku");
  assert.equal(usableDefault("haiku", brains, { haiku: "no cli", qwen: null, engine: null }), "qwen");
  assert.equal(usableDefault("haiku", brains, { haiku: "no cli", qwen: "not running", engine: null }), "engine");
});
