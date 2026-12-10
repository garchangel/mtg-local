// Advisor backend for any local server that speaks the OpenAI chat API: LM Studio, llama.cpp
// (llama-server), vLLM, LocalAI. Structured output via response_format json_schema.
//
//   OPENAI_BASE_URL (default http://127.0.0.1:1234/v1, LM Studio's default; llama-server uses :8080/v1)
//   OPENAI_API_KEY  (optional; local servers usually ignore it)
// A brain's own "baseUrl" in brains.json wins over OPENAI_BASE_URL.
import { decisionSchema, isValidDecision, userPrompt, type Decision, type LlmAdvisor } from "./advisor.ts";
import type { Prompts } from "./config.ts";

export const OPENAI_BASE_URL = (process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:1234/v1").replace(/\/$/, "");

function headers(): Record<string, string> {
  const key = process.env.OPENAI_API_KEY;
  return { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) };
}

interface ChatReply {
  choices?: { message?: { content?: string } }[];
  error?: { message?: string } | string;
}

/** One chat call whose reply must match `schema`. `options` (temperature, max_tokens, ...) go into the body as is. */
export async function openaiJson(baseUrl: string, model: string | undefined, options: Record<string, unknown>, system: string, user: string, schema: object, signal: AbortSignal): Promise<unknown> {
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    signal,
    headers: headers(),
    body: JSON.stringify({
      ...options,
      ...(model ? { model } : {}),
      stream: false,
      response_format: { type: "json_schema", json_schema: { name: "reply", strict: true, schema } },
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
    }),
  });
  const body = (await res.json().catch(() => ({}))) as ChatReply;
  if (!res.ok || body.error) {
    const msg = typeof body.error === "string" ? body.error : body.error?.message;
    throw new Error(`openai-compatible ${res.status}: ${msg ?? "request failed"}`);
  }
  try {
    return JSON.parse(body.choices?.[0]?.message?.content ?? "");
  } catch {
    throw new Error("openai-compatible server returned non-JSON");
  }
}

/** Model ids the server has loaded, or null when it is not reachable. */
export async function openaiModels(baseUrl: string): Promise<string[] | null> {
  try {
    const r = await fetch(`${baseUrl}/models`, { headers: headers(), signal: AbortSignal.timeout(1500) });
    const body = (await r.json()) as { data?: { id: string }[] };
    return (body.data ?? []).map((m) => m.id);
  } catch {
    return null;
  }
}

export function createOpenAiAdvisor(prompts: Prompts, baseUrl: string, model?: string, options: Record<string, unknown> = {}): LlmAdvisor {
  return {
    name: `openai:${model ?? "default"}`,
    async decide(req, signal) {
      const d = await openaiJson(baseUrl, model, options, prompts.system, userPrompt(prompts.user, req), decisionSchema(req.options.map((o) => o.id)), signal);
      if (!isValidDecision(d, req)) throw new Error("openai-compatible server returned an invalid decision");
      return d as Decision;
    },
  };
}
