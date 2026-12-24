// Loads config/ai/brains.json and its prompt templates. Read fresh for each new game,
// so edits apply to the next game without a server restart. See config/ai/README.md.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const AI_CONFIG_DIR = resolve(process.env.AI_CONFIG_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "..", "..", "config", "ai"));

export type Backend = "cli" | "api" | "bedrock" | "ollama" | "openai" | "off";
const BACKENDS: Backend[] = ["cli", "api", "bedrock", "ollama", "openai", "off"];

/** The OpenAI-compatible server a brain talks to when it names none (LM Studio's default). */
export const OPENAI_BASE_URL = (process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:1234/v1").replace(/\/$/, "");

/** Brains running on this machine: one request at a time, so each seat gets its own advisor. */
export function isLocalBackend(b: Pick<BrainSpec, "backend" | "baseUrl"> | null | undefined): boolean {
  if (b?.backend === "ollama") return true;
  if (b?.backend !== "openai") return false;
  return /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/.test(b.baseUrl ?? OPENAI_BASE_URL);
}

/** Prompt templates; `{{name}}` placeholders are filled per call. */
export interface Prompts {
  system: string;
  user: string;
  /** Optional: fills the system prompt's {{reason}} when someone at the table shows AI reasoning. */
  reason?: string;
}

export interface BrainSpec {
  id: string;
  label: string;
  description: string;
  backend: Backend;
  model?: string;
  /** openai backend: server URL, e.g. http://127.0.0.1:1234/v1. Defaults to OPENAI_BASE_URL. */
  baseUrl?: string;
  /** openai backend: the environment variable holding the API key, sent as a bearer token. None: no key sent. */
  apiKeyEnv?: string;
  /** Brain id to run instead when this one can't run here (the Anthropic API brain falls back to Claude Code). */
  fallback?: string;
  showEngineChoice: boolean;
  timeoutMs: number;
  maxCallsPerGame: number;
  /** Passed through to the backend (Ollama: temperature, num_ctx, think, ...). */
  options: Record<string, unknown>;
  prompts: Prompts;
  /** Decision kinds the model is asked about; the engine decides everything else alone. */
  askOn: DecisionKind[];
}

export type DecisionKind = "cast" | "attack" | "block" | "target";
const KINDS: DecisionKind[] = ["cast", "attack", "block", "target"];

export interface TalkSpec {
  enabled: boolean;
  backend: Backend;
  model?: string;
  cooldownMs: number;
  timeoutMs: number;
  options: Record<string, unknown>;
  prompts: Prompts;
}

export interface AiConfig {
  defaultBrain: string;
  brains: Record<string, BrainSpec>;
  styles: Record<string, { label: string; persona: string }>;
  tableTalk: TalkSpec;
}

type Raw = Record<string, unknown>;

function prompts(raw: unknown, where: string): Prompts {
  const p = (raw ?? {}) as Raw;
  const read = (k: "system" | "user" | "reason") => {
    if (typeof p[k] !== "string") throw new Error(`${where}: prompts.${k} must name a template file`);
    return readFileSync(join(AI_CONFIG_DIR, p[k] as string), "utf8").trim();
  };
  return { system: read("system"), user: read("user"), ...(p.reason === undefined ? {} : { reason: read("reason") }) };
}

function backend(v: unknown, where: string): Backend {
  if (!BACKENDS.includes(v as Backend)) throw new Error(`${where}: backend must be one of ${BACKENDS.join(", ")}`);
  return v as Backend;
}

/**
 * Your own settings in brains.local.json (git-ignored) win over brains.json, entry by entry:
 * a brain, style or tableTalk field you set replaces the shipped one; the rest is kept.
 */
export function mergeConfig(base: Raw, local: Raw): Raw {
  const out: Raw = { ...base, ...local };
  for (const k of ["brains", "styles"]) {
    const b = (base[k] ?? {}) as Record<string, Raw>;
    const l = (local[k] ?? {}) as Record<string, Raw>;
    out[k] = Object.fromEntries([...new Set([...Object.keys(b), ...Object.keys(l)])].map((id) => [id, { ...b[id], ...l[id] }]));
  }
  out.tableTalk = { ...(base.tableTalk as Raw), ...(local.tableTalk as Raw) };
  return out;
}

function readJson(file: string): Raw {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Raw;
  } catch (e) {
    throw new Error(`${file}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

export function loadAiConfig(env = process.env): AiConfig {
  const localFile = join(AI_CONFIG_DIR, "brains.local.json");
  const shipped = readJson(join(AI_CONFIG_DIR, "brains.json"));
  const raw = existsSync(localFile) ? mergeConfig(shipped, readJson(localFile)) : shipped;
  const brains: Record<string, BrainSpec> = {};
  for (const [id, v] of Object.entries((raw.brains ?? {}) as Record<string, Raw>)) {
    const where = `brains.${id}`;
    const b = backend(v.backend, where);
    brains[id] = {
      id,
      label: String(v.label ?? id),
      description: String(v.description ?? v.label ?? id),
      backend: b,
      ...(typeof v.model === "string" ? { model: v.model } : {}),
      ...(typeof v.baseUrl === "string" ? { baseUrl: v.baseUrl.replace(/\/$/, "") } : {}),
      ...(typeof v.apiKeyEnv === "string" ? { apiKeyEnv: v.apiKeyEnv } : {}),
      ...(typeof v.fallback === "string" ? { fallback: v.fallback } : {}),
      showEngineChoice: v.showEngineChoice !== false,
      timeoutMs: Number(v.timeoutMs ?? 15000),
      maxCallsPerGame: Number(v.maxCallsPerGame ?? 120),
      options: (v.options ?? {}) as Record<string, unknown>,
      prompts: b === "off" ? { system: "", user: "" } : prompts(v.prompts, where),
      askOn: Array.isArray(v.askOn) ? KINDS.filter((k) => (v.askOn as unknown[]).includes(k)) : KINDS,
    };
  }
  const t = (raw.tableTalk ?? {}) as Raw;
  const talkOn = t.enabled !== false && env.TABLE_TALK !== "off";
  const defaultBrain = env.LLM_BACKEND === "off" ? "engine" : String(env.AI_DEFAULT_BRAIN ?? raw.defaultBrain ?? "engine");
  return {
    defaultBrain: Object.hasOwn(brains, defaultBrain) ? defaultBrain : Object.keys(brains)[0] ?? "engine",
    brains,
    styles: (raw.styles ?? {}) as AiConfig["styles"],
    tableTalk: {
      enabled: talkOn,
      backend: backend(t.backend ?? "ollama", "tableTalk"),
      ...(typeof t.model === "string" ? { model: t.model } : {}),
      cooldownMs: Number(t.cooldownMs ?? 20000),
      timeoutMs: Number(t.timeoutMs ?? 20000),
      options: (t.options ?? {}) as Record<string, unknown>,
      prompts: talkOn ? prompts(t.prompts, "tableTalk") : { system: "", user: "" },
    },
  };
}

/** Fills `{{name}}` placeholders; unknown names become empty. */
export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(vars[k] ?? "")).replace(/\n{3,}/g, "\n\n").trim();
}
