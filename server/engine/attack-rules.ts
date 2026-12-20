// Explains a refused attack declaration. The engine only says "not valid", but its DeclareAttackers prompt carries
// each creature's requirement (must attack, maybe at certain defenders; can't attack) and the cards imposing it.
import { canonical } from "./retry-guard.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Hints = { attacker_constraints?: Record<string, { kind?: string; defenders?: Any[]; sources?: number[] }> } | undefined;

/** "Psychosis Crawler, 2 Wizards and Trance Kuja", in first-seen order. */
function list(names: string[]): string {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  const parts = [...counts].map(([n, k]) => (k > 1 ? `${k} ${n}s` : n));
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] ?? "";
}

function why(sources: number[] | undefined, name: (id: number) => string): string {
  return sources?.length ? [...new Set(sources.map(name))].join(", ") : "goaded";
}

/** The attack rule `attacks` ([attacker, target] pairs) breaks, or null when none of the hints explain it. */
export function attackProblem(hints: Hints, attacks: [number, Any][], name: (id: number) => string, target: (t: Any) => string): string | null {
  const rules = Object.entries(hints?.attacker_constraints ?? {}).map(([id, c]) => ({ id: Number(id), ...c }));
  const at = new Map(attacks.map(([id, t]) => [id, t]));
  const missing = rules.filter((r) => r.kind === "MustAttack" && !at.has(r.id));
  if (missing.length) {
    return `${list(missing.map((r) => name(r.id)))} must attack this combat if able (${why(missing.flatMap((r) => r.sources ?? []), name)}).`;
  }
  for (const r of rules) {
    const t = at.get(r.id);
    if (r.kind === "MustAttack" && t !== undefined && r.defenders?.length && !r.defenders.some((d) => canonical(d) === canonical(t))) {
      const allowed = r.defenders.map(target);
      return `${name(r.id)} must attack ${allowed.length > 1 ? `${allowed.slice(0, -1).join(", ")} or ${allowed.at(-1)}` : allowed[0]} if able (${why(r.sources, name)}).`;
    }
    if (r.kind === "CantAttack" && t !== undefined) return `${name(r.id)} can't attack (${why(r.sources, name)}).`;
  }
  return null;
}

/** Shown while building an attack when some creatures must attack: "Must attack if able (AI 3's Kardur, Doomscourge)". */
export function mustAttackNote(hints: Hints, name: (id: number) => string): string | undefined {
  const must = Object.values(hints?.attacker_constraints ?? {}).filter((c) => c.kind === "MustAttack");
  return must.length ? `Must attack if able (${why(must.flatMap((c) => c.sources ?? []), name)})` : undefined;
}
