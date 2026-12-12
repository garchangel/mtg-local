// Builds an advisor from a brain spec (config/ai/brains.json) and wraps it with a timeout,
// a per-game call budget, and fallback to the heuristic choice.
import { isValidDecision, type Decision, type DecisionRequest, type LlmAdvisor } from "./advisor.ts";
import { createCliAdvisor } from "./claude-cli.ts";
import { createApiAdvisor } from "./anthropic-api.ts";
import { createOllamaAdvisor } from "./ollama.ts";
import { createOpenAiAdvisor, OPENAI_BASE_URL } from "./openai-compat.ts";
import type { BrainSpec } from "./config.ts";

export * from "./advisor.ts";
export * from "./config.ts";

/** What GameAdvisor needs from a brain spec. */
export interface AdvisorConfig {
  timeoutMs: number;
  maxCallsPerGame: number;
  /** Independent play: the model is not shown the engine's preferred option (it is still the fallback). */
  hideHeuristic?: boolean;
}

export function createAdvisor(b: BrainSpec): LlmAdvisor | null {
  if (b.backend === "off") return null;
  if (b.backend === "ollama") return createOllamaAdvisor(b.prompts, b.model ?? "", b.options);
  if (b.backend === "openai") return createOpenAiAdvisor(b.prompts, b.baseUrl ?? OPENAI_BASE_URL, b.model, b.options, b.apiKeyEnv);
  if (b.backend === "bedrock") return createApiAdvisor(b.prompts, b.model ?? "global.anthropic.claude-haiku-5-5", "bedrock");
  return b.backend === "api" ? createApiAdvisor(b.prompts, b.model) : createCliAdvisor(b.prompts, b.model);
}

/** A GameAdvisor for one brain spec. */
export function advisorFor(b: BrainSpec): GameAdvisor {
  return new GameAdvisor(createAdvisor(b), { timeoutMs: b.timeoutMs, maxCallsPerGame: b.maxCallsPerGame, hideHeuristic: !b.showEngineChoice });
}

export interface AdvisedDecision extends Decision {
  source: "llm" | "heuristic";
  error?: string;
}

/** One per game. Never throws: any failure returns the heuristic choice. */
export class GameAdvisor {
  private calls = 0;
  constructor(
    private readonly advisor: LlmAdvisor | null,
    private readonly cfg: AdvisorConfig,
  ) {}

  get callsUsed(): number {
    return this.calls;
  }

  async decide(req: DecisionRequest): Promise<AdvisedDecision> {
    const fallback = req.heuristicChoice ?? req.options[0]?.id ?? "";
    const heuristic = (error?: string): AdvisedDecision => ({
      choice: fallback,
      reason: "heuristic",
      source: "heuristic",
      ...(error ? { error } : {}),
    });
    if (!this.advisor || req.options.length < 2) return heuristic();
    if (this.calls >= this.cfg.maxCallsPerGame) return heuristic("call budget exhausted");
    this.calls++;
    try {
      const { heuristicChoice: _hidden, ...blind } = req;
      const asked = this.cfg.hideHeuristic ? blind : req;
      const d = await this.advisor.decide(asked, AbortSignal.timeout(this.cfg.timeoutMs));
      // Backends validate too; checked again here so a bad id can never reach the engine.
      if (!isValidDecision(d, req)) return heuristic("advisor chose an option that was not offered");
      return { ...d, source: "llm" };
    } catch (e) {
      return heuristic(e instanceof Error ? e.message : String(e));
    }
  }
}
