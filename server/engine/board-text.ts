// Board text for model prompts. Kept short: prompt length is most of a local model's time per decision.

/** Distinct creature kinds named per player; the rest are counted, as other permanents are capped at 10. */
const MAX_KINDS = 15;

export interface CreatureLine {
  name: string;
  power: unknown;
  toughness: unknown;
  tapped: boolean;
}

/** "Vampire 5/5 x45 (12 tapped), Horse 6/6": identical creatures once, with a count, in board order. */
export function creatureList(creatures: CreatureLine[]): string {
  const kinds = new Map<string, { n: number; tapped: number }>();
  for (const c of creatures) {
    const key = `${c.name} ${c.power}/${c.toughness}`;
    const k = kinds.get(key) ?? kinds.set(key, { n: 0, tapped: 0 }).get(key)!;
    k.n++;
    if (c.tapped) k.tapped++;
  }
  const parts = [...kinds].slice(0, MAX_KINDS).map(([key, { n, tapped }]) =>
    n === 1 ? `${key}${tapped ? " (tapped)" : ""}` : `${key} x${n}${tapped ? ` (${tapped === n ? "all" : tapped} tapped)` : ""}`);
  const rest = kinds.size - MAX_KINDS;
  if (rest > 0) parts.push(`${rest} more kind${rest === 1 ? "" : "s"}`);
  return parts.join(", ");
}
