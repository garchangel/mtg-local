// Explains a refused block declaration. The engine only says "not valid", but its
// DeclareBlockers prompt carries the rules it enforces (menace, must block, must be blocked).

type Hints = {
  block_requirements?: Record<string, { count?: number } | number>;
  blocker_constraints?: Record<string, { kind?: string }>;
  must_be_blocked_targets?: Record<string, number[]>;
};

/** The block rule `blocks` ([blocker, attacker] pairs) breaks, or null when none of the hints explain it. */
export function blockProblem(hints: Hints | undefined, blocks: [number, number][], name: (id: number) => string): string | null {
  const blockersOf = (attacker: number) => blocks.filter(([, a]) => a === attacker).length;
  for (const [id, req] of Object.entries(hints?.block_requirements ?? {})) {
    const count = typeof req === "number" ? req : Number(req.count ?? 1);
    const n = blockersOf(Number(id));
    if (n > 0 && n < count) return `${name(Number(id))} can't be blocked except by ${count} or more creatures.`;
  }
  for (const [id, c] of Object.entries(hints?.blocker_constraints ?? {})) {
    if (c.kind === "MustBlock" && !blocks.some(([b]) => b === Number(id))) return `${name(Number(id))} must block this combat if able.`;
  }
  for (const a of new Set(Object.values(hints?.must_be_blocked_targets ?? {}).flat())) {
    if (!blockersOf(a)) return `${name(a)} must be blocked if able.`;
  }
  return null;
}
