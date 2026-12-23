// Mana payment options (tap a land, sacrifice a Treasure, pick a color): name the source, the mana it
// makes and what it costs you, instead of a generic "Activate Mana Source" repeated per option.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const SYMBOL: Record<string, string> = { White: "W", Blue: "U", Black: "B", Red: "R", Green: "G", Colorless: "C" };

/** ["Red", "Green"] -> "{R}{G}". */
export function manaSymbols(types: string[]): string {
  return types.map((t) => `{${SYMBOL[t] ?? t}}`).join("");
}

/** "{R} (red)": the word too, so color never rests on a letter alone. */
function one(t: string): string {
  return `${manaSymbols([t])} (${t.toLowerCase()})`;
}

/** ManaSourcePenalty is externally tagged: "Sacrifices" or { PaysLifeOnActivation: { fixed_amount } }. */
function penalty(p: Any): { verb: string; note: string } {
  const kind = typeof p === "string" ? p : p && Object.keys(p)[0];
  const n = typeof p === "object" && p ? Object.values<Any>(p)[0]?.fixed_amount : undefined;
  if (kind === "Sacrifices") return { verb: "Sacrifice", note: "" };
  if (kind === "PaysLifeOnActivation") return { verb: "Tap", note: ` (pay ${n ?? "some"} life)` };
  if (kind === "DealsDamageOnResolution") return { verb: "Tap", note: ` (deals ${n ?? "some"} damage to you)` };
  return { verb: "Tap", note: "" };
}

/** A label for a mana action, or null for any other action. `waiting`: the prompt's type. */
export function manaLabel(a: Any, waiting: string, name: (id: number) => string): { label: string; cardId?: number } | null {
  const d = a?.data ?? {};
  switch (a?.type) {
    case "ActivateManaSource":
    case "TapLandForMana": {
      const s = d.selection ?? {};
      const id: number | undefined = s.source?.object_id;
      const { verb, note } = penalty(s.penalty);
      const made = s.atomic_combination?.length ? manaSymbols(s.atomic_combination) : one(String(s.mana_type));
      return { label: `${verb} ${id !== undefined ? name(id) : "a source"}: add ${made}${note}`, ...(id !== undefined ? { cardId: id } : {}) };
    }
    case "ChooseManaColor": {
      const c = d.choice ?? {};
      const n: number = d.count ?? 1;
      if (c.type === "Combination") return { label: `Add ${manaSymbols(c.data ?? [])}` };
      const t = String(c.data);
      return { label: n > 1 ? `Add ${manaSymbols(Array(n).fill(t))} (${t.toLowerCase()}, from ${n} sources)` : `Add ${one(t)}` };
    }
    case "BackToManaPayment": return { label: "Back (pick another source)" };
    case "PassPriority":
      return /^Mana(Ability)?(Mana)?Payment$/.test(waiting) ? { label: "Finish paying (the rest is paid automatically)" } : null;
    default: return null;
  }
}

/** The prompt for mana choices, or null to keep the generic one. */
export function manaPrompt(wf: Any, name: (id: number) => string): string | null {
  const d = wf?.data ?? {};
  switch (wf?.type) {
    case "ManaPayment":
    case "ManaAbilityManaPayment":
      return "Pay mana: click a glowing land or mana source to choose what pays, or Finish paying to let the rest pay automatically";
    case "ManaSourceSelection": return "Choose a mana source and the mana it makes";
    case "ChooseManaColor": {
      const id: number | undefined = d.context?.data?.source_id;
      return `${id !== undefined ? `${name(id)}: ` : ""}choose the mana to add`;
    }
    default: return null;
  }
}

const PAYING = new Set(["ManaPayment", "ManaAbilityManaPayment", "ManaSourceSelection"]);
const MANA = new Set(["ActivateManaSource", "TapLandForMana"]);

/** The engine leaves mana actions out of its flat list (they live per card in `legalActionsByObject`).
 *  While paying, they are the choices, so add them; a plain "Activate" for the same card then says less.
 *  Entries are bare actions tagged with an `interactionActionId` (older builds: `{ action }`); only type and data are submitted. */
export function withManaActions(waiting: string, actions: Any[], byObject: Record<string, Any[]> | undefined): Any[] {
  if (!PAYING.has(waiting)) return actions;
  const have = new Set(actions.map((a) => JSON.stringify(a)));
  const mana = Object.values(byObject ?? {}).flat().map((p) => p?.action ?? p).map((a) => a && { type: a.type, data: a.data })
    .filter((a) => MANA.has(a?.type) && !have.has(JSON.stringify(a)) && have.add(JSON.stringify(a)));
  const sources = new Set(mana.map((a) => a.data?.selection?.source?.object_id));
  const rest = actions.filter((a) => !(a.type === "ActivateAbility" && sources.has(a.data?.source_id)));
  // Picking a source: the sources come first, so Space never means Back.
  return waiting === "ManaSourceSelection" ? [...mana, ...rest] : [...rest, ...mana];
}
