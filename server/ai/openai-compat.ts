// Advisor backend for anything that speaks the OpenAI chat API: local servers (LM Studio, llama.cpp
// llama-server, vLLM) and hosted ones (OpenAI, Google Gemini, OpenRouter). Structured output via
// response_format json_schema.
//
//   OPENAI_BASE_URL (default http://127.0.0.1:1234/v1, LM Studio's default; llama-server uses :8080/v1)
// A brain's own "baseUrl" in brains.json wins over OPENAI_BASE_URL. Its "apiKeyEnv" names the
// environment variable holding its key, so a hosted key is never sent to a different server.
import { decisionSchema, isValidDecision, systemPrompt, userPrompt, type Decision, type LlmAdvisor } from "./advisor.ts";
import { OPENAI_BASE_URL, type Prompts } from "./config.ts";

export { OPENAI_BASE_URL };

function headers(apiKeyEnv?: string): Record<string, string> {
  const key = apiKeyEnv ? process.env[apiKeyEnv] : undefined;
  return { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) };
}

interface ChatReply {
  choices?: { message?: { content?: string } }[];
  error?: { message?: string } | string;
}

/** One chat call whose reply must match `schema`. `options` (temperature, max_tokens, ...) go into the body as is. */
export async function openaiJson(baseUrl: string, model: string | undefined, options: Record<string, unknown>, system: string, user: string, schema: { properties?: object; required?: string[] }, signal: AbortSignal, apiKeyEnv?: string): Promise<unknown> {
  // Strict mode (OpenAI) rejects schemas with optional properties; the reply is validated here anyway.
  const strict = Object.keys(schema.properties ?? {}).every((k) => schema.required?.includes(k));
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    signal,
    headers: headers(apiKeyEnv),
    body: JSON.stringify({
      ...options,
      ...(model ? { model } : {}),
      stream: false,
      response_format: { type: "json_schema", json_schema: { name: "reply", strict, schema } },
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
export async function openaiModels(baseUrl: string, apiKeyEnv?: string): Promise<string[] | null> {
  try {
    const r = await fetch(`${baseUrl}/models`, { headers: headers(apiKeyEnv), signal: AbortSignal.timeout(1500) });
    const body = (await r.json()) as { data?: { id: string }[] };
    return (body.data ?? []).map((m) => m.id);
  } catch {
    return null;
  }
}

export function createOpenAiAdvisor(prompts: Prompts, baseUrl: string, model?: string, options: Record<string, unknown> = {}, apiKeyEnv?: string): LlmAdvisor {
  return {
    name: `openai:${model ?? "default"}`,
    async decide(req, signal) {
      const d = await openaiJson(baseUrl, model, options, systemPrompt(prompts, req), userPrompt(prompts.user, req), decisionSchema(req), signal, apiKeyEnv);
      if (!isValidDecision(d, req)) throw new Error("openai-compatible server returned an invalid decision");
      return d as Decision;
    },
  };
}
