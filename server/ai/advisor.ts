// LLM advice for AI seats. The engine's heuristic AI always produces a legal
// default; the advisor may only pick among options the engine already offered,
// so a bad or missing answer can never cause an illegal action.

export type DecisionKind = "cast" | "attack" | "block" | "target";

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
}

export interface Decision {
  choice: string;
  reason: string;
  /** Optional one-line table talk shown in the game log. */
  say?: string;
}

export interface LlmAdvisor {
  readonly name: string;
  decide(req: DecisionRequest, signal: AbortSignal): Promise<Decision>;
}

// Stable across calls so the API backend can cache it.
export const SYSTEM_PROMPT = `You advise one AI player in a four-player Magic: The Gathering Commander game.
You receive the visible game situation, the player's persona, and a list of legal options.
Pick exactly one option id from the list. Consider threat assessment across all opponents,
who is closest to winning, open mana and likely responses, and the persona's play style.
The heuristic engine's preferred option is given; keep it unless you see a clear reason not to.
"reason" is one or two sentences. "say" is optional, at most one short in-character line
of table talk, and must not reveal hidden information.`;

export function userPrompt(req: DecisionRequest): string {
  const opts = req.options.map((o) => `${o.id}: ${o.label}`).join("\n");
  return [
    `Persona: ${req.persona}`,
    `You are seat ${req.seat}. Decision type: ${req.kind}.`,
    "",
    "Situation:",
    req.situation,
    "",
    "Options:",
    opts,
    req.heuristicChoice ? `\nHeuristic engine prefers: ${req.heuristicChoice}` : "",
  ].join("\n");
}

export function decisionSchema(optionIds: string[]): Record<string, unknown> {
  return {
    type: "object",
    properties: {
      choice: { type: "string", enum: optionIds },
      reason: { type: "string" },
      say: { type: "string" },
    },
    required: ["choice", "reason"],
    additionalProperties: false,
  };
}

export function isValidDecision(d: unknown, req: DecisionRequest): d is Decision {
  if (!d || typeof d !== "object") return false;
  const x = d as Record<string, unknown>;
  return (
    typeof x.choice === "string" &&
    req.options.some((o) => o.id === x.choice) &&
    typeof x.reason === "string" &&
    (x.say === undefined || typeof x.say === "string")
  );
}
