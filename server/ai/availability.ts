// Which brains can run on this machine, so a fresh install defaults to one that works.
// Checks are cheap and cached briefly: `claude --version` for the CLI, Ollama's model list for local models.
// Hosted brains are checked for their key, credentials or `ant auth login` profile only (no network call).
import { execFile } from "node:child_process";
import { loadConfig } from "@anthropic-ai/sdk/lib/credentials";
import { isLocalBackend, type BrainSpec } from "./config.ts";
import { OLLAMA_HOST } from "./ollama.ts";
import { OPENAI_BASE_URL, openaiModels } from "./openai-compat.ts";

const TTL_MS = 30_000;
/** An Ollama model as /api/tags lists it; `capabilities` is missing on older Ollama versions. */
export interface OllamaModel {
  name: string;
  capabilities?: string[];
}

let cache: { at: number; cli: string | null; models: OllamaModel[] | null; anthropic: boolean } | undefined;

function cliProblem(): Promise<string | null> {
  return new Promise((res) =>
    execFile("claude", ["--version"], { timeout: 5000 }, (err) => res(err ? "the claude CLI is not installed" : null)));
}

async function ollamaModels(): Promise<OllamaModel[] | null> {
  try {
    const r = await fetch(`${OLLAMA_HOST}/api/tags`, { signal: AbortSignal.timeout(1500) });
    return ((await r.json()) as { models?: OllamaModel[] }).models ?? [];
  } catch {
    return null;
  }
}

/** An `ant auth login` profile the SDK would use; a broken config file counts as none. */
async function anthropicProfile(): Promise<boolean> {
  return !!(await loadConfig().catch(() => null));
}

/**
 * The Ollama model a brain uses: its own `model`, else OLLAMA_MODEL, else the newest pulled chat model
 * (Ollama lists newest first; embedding-only models can't chat). Exported for tests.
 */
export function ollamaChoice(configured: string | undefined, models: OllamaModel[] | null, envModel = process.env.OLLAMA_MODEL): { model: string | null; problem: string | null } {
  if (models === null) return { model: null, problem: "Ollama is not running" };
  const want = configured || envModel;
  if (want) {
    const hit = models.find((m) => m.name === want || m.name === `${want}:latest`);
    return hit ? { model: hit.name, problem: null } : { model: null, problem: `run: ollama pull ${want}` };
  }
  const chat = models.find((m) => (m.capabilities ? m.capabilities.includes("completion") : !/embed/i.test(m.name)));
  return chat ? { model: chat.name, problem: null } : { model: null, problem: "pull a chat model: ollama pull <model>" };
}

/** The resolved Ollama model, as of the last brainProblems check (call that first). */
export function ollamaModel(configured?: string): string | null {
  return ollamaChoice(configured, cache?.models ?? null).model;
}

/** Anthropic API: a key, a token or an `ant auth login` profile. Exported for tests. */
export function anthropicProblem(env: NodeJS.ProcessEnv, profile: boolean): string | null {
  return env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || profile ? null : "set ANTHROPIC_API_KEY or run ant auth login";
}

/** Brain id to null (usable) or a short reason it is not. */
export async function brainProblems(brains: BrainSpec[]): Promise<Record<string, string | null>> {
  if (!cache || Date.now() - cache.at > TTL_MS) {
    const [cli, models, anthropic] = await Promise.all([cliProblem(), ollamaModels(), anthropicProfile()]);
    cache = { at: Date.now(), cli, models, anthropic };
  }
  const { cli, models, anthropic } = cache;
  const out: Record<string, string | null> = {};
  for (const b of brains) {
    if (b.backend === "cli") out[b.id] = cli;
    else if (b.backend === "ollama") out[b.id] = ollamaChoice(b.model, models).problem;
    else if (b.backend === "api") out[b.id] = anthropicProblem(process.env, anthropic);
    else if (b.backend === "openai" && !isLocalBackend(b)) {
      out[b.id] = b.apiKeyEnv && !process.env[b.apiKeyEnv] ? `set ${b.apiKeyEnv}` : null;
    } else if (b.backend === "openai") {
      const url = b.baseUrl ?? OPENAI_BASE_URL;
      out[b.id] = openaiProblem(b.model, await openaiCached(url, b.apiKeyEnv), url);
    } else if (b.backend === "bedrock") out[b.id] = bedrockProblem(process.env);
    else out[b.id] = null;
  }
  return out;
}

const openaiCache = new Map<string, { at: number; models: string[] | null }>();

async function openaiCached(url: string, apiKeyEnv?: string): Promise<string[] | null> {
  const hit = openaiCache.get(url);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.models;
  const models = await openaiModels(url, apiKeyEnv);
  openaiCache.set(url, { at: Date.now(), models });
  return models;
}

/** No model named: any loaded model will do (the server picks). Exported for tests. */
export function openaiProblem(model: string | undefined, models: string[] | null, url: string): string | null {
  if (models === null) return `no OpenAI-compatible server at ${url}`;
  if (!models.length) return "load a model in your local server";
  return !model || models.includes(model) ? null : `load ${model} in your local server`;
}

/** Bedrock needs a region and either a Bedrock API key or AWS credentials. Exported for tests. */
export function bedrockProblem(env: NodeJS.ProcessEnv): string | null {
  if (!env.AWS_REGION && !env.AWS_DEFAULT_REGION) return "set AWS_REGION";
  return env.AWS_BEARER_TOKEN_BEDROCK || env.AWS_ACCESS_KEY_ID || env.AWS_PROFILE ? null : "set AWS_BEARER_TOKEN_BEDROCK (a Bedrock API key)";
}

/** What a chosen brain runs as: itself if it works, else its `fallback` brain if that works, else null. */
export function runnable(b: BrainSpec, brains: Record<string, BrainSpec>, problems: Record<string, string | null>): BrainSpec | null {
  if (problems[b.id] === null) return b;
  const alt = b.fallback !== undefined && Object.hasOwn(brains, b.fallback) ? brains[b.fallback]! : null;
  return alt && problems[alt.id] === null ? alt : null;
}

/**
 * The configured default if it works, else the first working local model brain, else engine only.
 * Never falls back to a hosted brain: that would spend money the player did not choose to spend.
 */
export function usableDefault(preferred: string, brains: BrainSpec[], problems: Record<string, string | null>): string {
  if (problems[preferred] === null) return preferred;
  return brains.find((b) => isLocalBackend(b) && problems[b.id] === null)?.id
    ?? brains.find((b) => b.backend === "off")?.id ?? preferred;
}
