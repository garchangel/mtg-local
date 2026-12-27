// Choices a human seat is not asked: a cost or target with only one possibility, and combat damage division
// (the engine's assignment: lethal to each blocker in order, the rest to the last).
import type { ActionOption } from "./adapter.ts";

const ONE_WAY = new Set(["PayCost", "TargetSelection"]);
const ENGINE_DECIDES = new Set(["AssignCombatDamage", "AssignBlockerDamage"]);

/** The option to take without asking, "ai" for the engine's own answer, or null to ask. */
export function forcedChoice(waiting: string | undefined, options: ActionOption[]): string | null {
  if (!waiting) return null;
  if (ENGINE_DECIDES.has(waiting)) return options.length > 1 ? "ai" : options[0]?.id ?? null;
  if (!ONE_WAY.has(waiting)) return null;
  const real = options.filter((o) => o.kind !== "CancelCast" && !/^Cancel\b/.test(o.label));
  if (real.length !== 1) return null;
  // The only target being yours (or you) still asks: it may be a removal spell aimed at your own creature.
  if (waiting === "TargetSelection" && /^Target (you|your)\b/i.test(real[0]!.label)) return null;
  return real[0]!.id;
}
