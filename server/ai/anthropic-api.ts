// Advisor backend using the Anthropic API. Credentials come from the
// environment (ANTHROPIC_API_KEY or an `ant auth login` profile); billed to the
// Console account, not a claude.ai subscription.
import Anthropic from "@anthropic-ai/sdk";
import {
  decisionSchema,
  isValidDecision,
  userPrompt,
  type Decision,
  type LlmAdvisor,
} from "./advisor.ts";
import type { Prompts } from "./config.ts";

export function createApiAdvisor(prompts: Prompts, model = "claude-haiku-5-5"): LlmAdvisor {
  const client = new Anthropic();
  return {
    name: `anthropic-api:${model}`,
    async decide(req, signal): Promise<Decision> {
      const response = await client.messages.create(
        {
          model,
          max_tokens: 2000,
          output_config: {
            effort: "low",
            format: {
              type: "json_schema",
              schema: decisionSchema(req.options.map((o) => o.id)),
            },
          },
          system: [{ type: "text", text: prompts.system, cache_control: { type: "ephemeral" } }],
          messages: [{ role: "user", content: userPrompt(prompts.user, req) }],
        },
        { signal },
      );
      if (response.stop_reason === "refusal") throw new Error("model declined");
      const text = response.content.find((b) => b.type === "text");
      if (!text || text.type !== "text") throw new Error("no text in response");
      const d: unknown = JSON.parse(text.text);
      if (!isValidDecision(d, req)) throw new Error("invalid decision");
      return d;
    },
  };
}
