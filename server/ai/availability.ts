// Which brains can run on this machine, so a fresh install defaults to one that works.
// Checks are cheap and cached briefly: `claude --version` for the CLI, Ollama's model list for local models.
// The API backend has no reliable offline check (key or `ant auth login` profile), so it is not gated.
import { execFile } from "node:child_process";
import type { BrainSpec } from "./config.ts";
import { OLLAMA_HOST } from "./ollama.ts";
import { OPENAI_BASE_URL, openaiModels } from "./openai-compat.ts";

const TTL_MS = 30_000;
let cache: { at: number; cli: string | null; models: string[] | null } | undefined;

function cliProblem(): Promise<string | null> {
  return new Promise((res) =>
    execFile("claude", ["--version"], { timeout: 5000 }, (err) => res(err ? "the claude CLI is not installed" : null)));
}

async function ollamaModels(): Promise<string[] | null> {
  try {
    const r = await fetch(`${OLLAMA_HOST}/api/tags`, { signal: AbortSignal.timeout(1500) });
    const body = (await r.json()) as { models?: { name: string }[] };
    return (body.models ?? []).map((m) => m.name);
  } catch {
    return null;
  }
}

/** Brain id to null (usable) or a short reason it is not. */
export async function brainProblems(brains: BrainSpec[]): Promise<Record<string, string | null>> {
  if (!cache || Date.now() - cache.at > TTL_MS) {
    const [cli, models] = await Promise.all([cliProblem(), ollamaModels()]);
    cache = { at: Date.now(), cli, models };
  }
  const { cli, models } = cache;
  const out: Record<string, string | null> = {};
  for (const b of brains) {
    if (b.backend === "cli") out[b.id] = cli;
    else if (b.backend === "ollama") {
      const want = b.model ?? "qwen3.5:9b";
      out[b.id] = models === null ? "Ollama is not running"
        : models.some((m) => m === want || m === `${want}:latest`) ? null : `run: ollama pull ${want}`;
    } else if (b.backend === "openai") {
      const url = b.baseUrl ?? OPENAI_BASE_URL;
      out[b.id] = openaiProblem(b.model, await openaiCached(url), url);
    } else out[b.id] = null;
  }
  return out;
}

const openaiCache = new Map<string, { at: number; models: string[] | null }>();

async function openaiCached(url: string): Promise<string[] | null> {
  const hit = openaiCache.get(url);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.models;
  const models = await openaiModels(url);
  openaiCache.set(url, { at: Date.now(), models });
  return models;
}

/** No model named: any loaded model will do (the server picks). Exported for tests. */
export function openaiProblem(model: string | undefined, models: string[] | null, url: string): string | null {
  if (models === null) return `no OpenAI-compatible server at ${url}`;
  if (!models.length) return "load a model in your local server";
  return !model || models.includes(model) ? null : `load ${model} in your local server`;
}

/** The configured default if it works, else the first working model brain, else engine only. */
export function usableDefault(preferred: string, brains: BrainSpec[], problems: Record<string, string | null>): string {
  if (problems[preferred] === null) return preferred;
  return brains.find((b) => b.backend !== "off" && problems[b.id] === null)?.id
    ?? brains.find((b) => b.backend === "off")?.id ?? preferred;
}
