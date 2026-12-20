// Loop guard for AI seats. The engine AI can start a spell it cannot pay for, back out, and propose it again
// forever; after two tries of the same spell or ability from the same spot, the seat passes instead. Attack and
// block declarations loop the same way: a combat tax (Ghostly Prison, Propaganda) that cannot be paid is declined,
// and the engine asks for the same declaration again. Those give up by declaring no attack or no blocks.
// Pure: the worker passes in the game state and its per-seat map.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

/** Per seat: the spot where it last started a spell or ability, which one, and how often. */
export type Tries = Map<number, { spot: string; action: string; n: number }>;

const STARTS = new Set(["CastSpell", "ActivateAbility", "DeclareAttackers", "DeclareBlockers"]);

/** Key order differs between the engine's legal list and its AI proposal, so compare canonically. */
export function canonical(v: Any): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
  return JSON.stringify(v);
}

/**
 * A summary of the game that changes whenever a play gets somewhere. The mana pool counts: paying for the
 * same ability from floating mana is progress, not a loop.
 */
export function spot(st: Any): string {
  return JSON.stringify([
    st.turn_number, st.phase, (st.stack ?? []).map((e: Any) => e.id),
    (st.players ?? []).map((p: Any) => [p.life, p.hand?.length, p.library?.length, p.graveyard?.length, canonical(p.mana_pool ?? null)]),
    (Object.values(st.objects ?? {}) as Any[]).filter((o) => o?.zone === "Battlefield").map((o) => [o.id, !!o.tapped, o.counters ?? null]),
  ]);
}

/** True when `seat` already started `action` twice from this same spot without getting anywhere. */
export function retrying(tries: Tries, seat: number, st: Any, action: Any): boolean {
  const t = tries.get(seat);
  return STARTS.has(action?.type) && !!t && t.n >= 2 && t.action === canonical(action) && t.spot === spot(st);
}

/** Records that `seat` is about to submit `action` from the spot `st`. */
export function noteTry(tries: Tries, seat: number, st: Any, action: Any): void {
  if (!STARTS.has(action?.type)) return;
  const here = spot(st);
  const key = canonical(action);
  const t = tries.get(seat);
  tries.set(seat, t && t.spot === here && t.action === key ? { ...t, n: t.n + 1 } : { spot: here, action: key, n: 1 });
}

/** What a seat that is going round in circles does instead of `action`: pass, or declare no attack or no blocks. */
export function giveUp(action: Any, legal: Any[]): Any | undefined {
  if (action?.type === "DeclareAttackers") {
    return legal.find((a) => a.type === "DeclareAttackers" && !a.data?.attacks?.length) ?? { type: "DeclareAttackers", data: { attacks: [], bands: [] } };
  }
  if (action?.type === "DeclareBlockers") {
    return legal.find((a) => a.type === "DeclareBlockers" && !a.data?.assignments?.length) ?? { type: "DeclareBlockers", data: { assignments: [] } };
  }
  return legal.find((a) => a.type === "PassPriority");
}
