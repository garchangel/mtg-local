// LLM advice for AI seats. The engine's heuristic AI always produces a legal
// default; the advisor may only pick among options the engine already offered,
// so a bad or missing answer can never cause an illegal action.
// Prompt text lives in config/ai/prompts, not here.
import { fill, type Prompts } from "./config.ts";
import type { TableContext } from "./table-context.ts";

import type { DecisionKind } from "./config.ts";
export type { DecisionKind };

export interface DecisionOption {
  /** Short stable id, e.g. "a1". The engine adapter maps it back to an action. */
  id: string;
  /** Human-readable description of the action. */
  label: string;
}

export interface DecisionRequest {
  seat: number;
  persona: string;
  kind: DecisionKind;
  /** Compact text summary of the visible board for this seat. */
  situation: string;
  options: DecisionOption[];
  /** Option the heuristic AI would choose; shown so the model can agree or override. */
  heuristicChoice?: string;
  /** Game, turn and strategy summaries from the public log (table-context.ts). */
  context?: TableContext;
  /** Ask for a "reason": someone at the table shows AI reasoning. Off saves about a second per local-model call. */
  reasons?: boolean;
  /** The seat already spoke this round, so a "say" would be dropped: leave it out of the reply. */
  quiet?: boolean;
}

export interface Decision {
  choice: string;
  /** Only when the request asked for reasons. */
  reason?: string;
  /** Optional one-line table talk shown in the game log. */
  say?: string;
}

export interface LlmAdvisor {
  readonly name: string;
  decide(req: DecisionRequest, signal: AbortSignal): Promise<Decision>;
}

/** The user prompt for one decision, from the brain's template (config/ai/prompts). */
export function userPrompt(template: string, req: DecisionRequest): string {
  return fill(template, {
    persona: req.persona,
    seat: req.seat,
    kind: req.kind,
    situation: req.situation,
    options: req.options.map((o) => `${o.id}: ${o.label}`).join("\n"),
    engineChoice: req.heuristicChoice ? `Heuristic engine prefers: ${req.heuristicChoice}` : "",
    game: req.context?.game ?? "",
    turn: req.context?.turn ?? "",
    strategy: req.context?.strategy ?? "",
  });
}

/** The system prompt; the brain's reason rule (prompts.reason) goes in only when reasons are wanted. */
export function systemPrompt(p: Prompts, req: DecisionRequest): string {
  return fill(p.system, { reason: req.reasons ? p.reason ?? "" : "" });
}

export function decisionSchema(req: DecisionRequest): Record<string, unknown> {
  return {
    type: "object",
    properties: {
      choice: { type: "string", enum: req.options.map((o) => o.id) },
      ...(req.reasons ? { reason: { type: "string" } } : {}),
      ...(req.quiet ? {} : { say: { type: "string" } }),
    },
    required: req.reasons ? ["choice", "reason"] : ["choice"],
    additionalProperties: false,
  };
}

export function isValidDecision(d: unknown, req: DecisionRequest): d is Decision {
  if (!d || typeof d !== "object") return false;
  const x = d as Record<string, unknown>;
  return (
    typeof x.choice === "string" &&
    req.options.some((o) => o.id === x.choice) &&
    (x.reason === undefined || typeof x.reason === "string") &&
    (x.say === undefined || typeof x.say === "string")
  );
}
