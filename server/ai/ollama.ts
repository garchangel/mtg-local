// Advisor backend for a local model served by Ollama. Free and offline.
// Any chat model works; availability.ts picks which (brains.json `model`, OLLAMA_MODEL, else the newest pulled).
// Sampling options and prompts come from config/ai/brains.json.
//
//   OLLAMA_HOST (default http://127.0.0.1:11434)
import { decisionSchema, isValidDecision, systemPrompt, userPrompt, type Decision, type LlmAdvisor } from "./advisor.ts";
import { fill, type Prompts, type TalkSpec } from "./config.ts";
import type { TableContext } from "./table-context.ts";

export const OLLAMA_HOST = process.env.OLLAMA_HOST ?? "http://127.0.0.1:11434";

interface ChatReply {
  message?: { content?: string };
  error?: string;
}

/**
 * One structured chat call; `format` is a JSON schema the reply must match.
 * `think` is a top-level Ollama field; every other option goes under `options`.
 */
export async function ollamaJson(model: string, options: Record<string, unknown>, system: string, user: string, format: object, signal: AbortSignal): Promise<unknown> {
  const { think = false, ...sampling } = options;
  const res = await fetch(`${OLLAMA_HOST}/api/chat`, {
    method: "POST",
    signal,
    body: JSON.stringify({
      model,
      stream: false,
      think,
      keep_alive: "30m",
      format,
      options: sampling,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
    }),
  });
  const body = (await res.json()) as ChatReply;
  if (!res.ok || body.error) throw new Error(`ollama ${res.status}: ${body.error ?? "request failed"}`);
  try {
    return JSON.parse(body.message?.content ?? "");
  } catch {
    throw new Error("ollama returned non-JSON");
  }
}

/** Loads the model into memory ahead of the first call (that call otherwise takes ~10s longer). */
export function warmOllama(model: string): void {
  void fetch(`${OLLAMA_HOST}/api/generate`, { method: "POST", body: JSON.stringify({ model, keep_alive: "30m" }) }).catch(() => undefined);
}

export function createOllamaAdvisor(prompts: Prompts, model: string, options: Record<string, unknown> = {}): LlmAdvisor {
  return {
    name: `ollama:${model}`,
    async decide(req, signal) {
      const d = await ollamaJson(model, options, systemPrompt(prompts, req), userPrompt(prompts.user, req), decisionSchema(req), signal);
      if (!isValidDecision(d, req)) throw new Error("ollama returned an invalid decision");
      return d as Decision;
    },
  };
}

const TALK_SCHEMA = { type: "object", properties: { say: { type: "string" } }, required: ["say"], additionalProperties: false };

/** One line of table talk about a move the engine already made. */
export async function ollamaTalk(spec: TalkSpec, vars: { persona: string; situation: string; move: string } & TableContext, signal: AbortSignal): Promise<string> {
  const r = (await ollamaJson(spec.model ?? "", spec.options, spec.prompts.system, fill(spec.prompts.user, { ...vars }), TALK_SCHEMA, signal)) as { say?: unknown };
  if (typeof r.say !== "string" || !r.say.trim()) throw new Error("ollama returned no line");
  return r.say.trim().replace(/^"|"$/g, "");
}
