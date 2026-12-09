// Picks the advisor backend from the environment and wraps it with a timeout,
// a per-game call budget, and fallback to the heuristic choice.
//
//   LLM_BACKEND = cli (default) | api | off
//   LLM_MODEL   = model alias/id (cli default "haiku", api default "claude-haiku-5-5")
//   LLM_TIMEOUT_MS (default 15000), LLM_MAX_CALLS_PER_GAME (default 120)
import { isValidDecision, type Decision, type DecisionRequest, type LlmAdvisor } from "./advisor.ts";
import { createCliAdvisor } from "./claude-cli.ts";
import { createApiAdvisor } from "./anthropic-api.ts";

export * from "./advisor.ts";

export type Backend = "cli" | "api" | "off";

export interface AdvisorConfig {
  backend: Backend;
  model?: string;
  timeoutMs: number;
  maxCallsPerGame: number;
}

export function configFromEnv(env = process.env): AdvisorConfig {
  const backend = (env.LLM_BACKEND ?? "cli") as Backend;
  if (!["cli", "api", "off"].includes(backend)) throw new Error(`Bad LLM_BACKEND: ${backend}`);
  return {
    backend,
    ...(env.LLM_MODEL ? { model: env.LLM_MODEL } : {}),
    timeoutMs: Number(env.LLM_TIMEOUT_MS ?? 15000),
    maxCallsPerGame: Number(env.LLM_MAX_CALLS_PER_GAME ?? 120),
  };
}

export function createAdvisor(cfg: AdvisorConfig): LlmAdvisor | null {
  if (cfg.backend === "off") return null;
  return cfg.backend === "api" ? createApiAdvisor(cfg.model) : createCliAdvisor(cfg.model);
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
      const d = await this.advisor.decide(req, AbortSignal.timeout(this.cfg.timeoutMs));
      // Backends validate too; checked again here so a bad id can never reach the engine.
      if (!isValidDecision(d, req)) return heuristic("advisor chose an option that was not offered");
      return { ...d, source: "llm" };
    } catch (e) {
      return heuristic(e instanceof Error ? e.message : String(e));
    }
  }
}
