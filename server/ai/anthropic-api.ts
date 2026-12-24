// Advisor backend using the Anthropic Messages API, directly or through Amazon Bedrock.
// Anthropic: ANTHROPIC_API_KEY or an `ant auth login` profile; billed to the Console account,
// not a claude.ai subscription. Bedrock: a Bedrock API key in AWS_BEARER_TOKEN_BEDROCK, or AWS
// credentials (env vars or AWS_PROFILE), plus AWS_REGION; billed to the AWS account. Bedrock models are
// inference profile ids: global.anthropic.* by default, or a regional profile (us., eu., jp., au.) for data residency.
import Anthropic from "@anthropic-ai/sdk";
import { AnthropicBedrock } from "@anthropic-ai/bedrock-sdk";
import {
  decisionSchema,
  systemPrompt,
  isValidDecision,
  userPrompt,
  type Decision,
  type LlmAdvisor,
} from "./advisor.ts";
import type { Prompts } from "./config.ts";

export function createApiAdvisor(prompts: Prompts, model = "claude-haiku-5-5", via: "anthropic" | "bedrock" = "anthropic"): LlmAdvisor {
  const client = via === "bedrock" ? new AnthropicBedrock() : new Anthropic();
  return {
    name: `${via}:${model}`,
    async decide(req, signal): Promise<Decision> {
      const response = await client.messages.create(
        {
          model,
          max_tokens: 2000,
          output_config: {
            effort: "low",
            format: {
              type: "json_schema",
              schema: decisionSchema(req),
            },
          },
          system: [{ type: "text", text: systemPrompt(prompts, req), cache_control: { type: "ephemeral" } }],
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
