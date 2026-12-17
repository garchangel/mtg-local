// Options that read the same but point at different cards (three Myr tokens, two Insect blockers).

/** Number each repeated label that points at a different card: "Target AI 3's Myr (1 of 3)". Hovering an
 *  option outlines its card, so the number says which one. Options without a card are left alone. */
export function numberRepeats<T extends { label: string; cardId?: number }>(options: T[]): T[] {
  const total = new Map<string, number>();
  for (const o of options) if (o.cardId !== undefined) total.set(o.label, (total.get(o.label) ?? 0) + 1);
  const seen = new Map<string, number>();
  return options.map((o) => {
    const n = total.get(o.label) ?? 0;
    if (o.cardId === undefined || n < 2) return o;
    const k = (seen.get(o.label) ?? 0) + 1;
    seen.set(o.label, k);
    return { ...o, label: `${o.label} (${k} of ${n})` };
  });
}

/** CR 700.3: every way to split `eligible` into pile A and pile B, as SubmitPilePartition actions (other actions kept).
 *  shortcut: past 10 cards (1024 splits) keep the engine's sample splits; upgrade if a pile effect that big shows up. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function withAllPartitions(eligible: number[], actions: any[]): any[] {
  if (eligible.length > 10) return actions;
  const rest = actions.filter((a) => a.type !== "SubmitPilePartition");
  const splits = Array.from({ length: 2 ** eligible.length }, (_, mask) => ({
    type: "SubmitPilePartition", data: { pile_a: eligible.filter((_, i) => mask & (1 << i)) },
  }));
  return [...splits, ...rest];
}
