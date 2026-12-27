// Fixes for engine cards whose parsed rules are wrong, applied to the card data before the engine loads it
// (docs/adr/0020). The engine itself is never edited. Each patch says what the broken part looks like; once the
// engine's card data no longer matches (fixed upstream, or reworked), the patch is skipped and reported, so an
// upstream fix is never overwritten. `npm run check:patches` shows each patch's state and its upstream issue.

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface CardPatch {
  /** The card-data key: the card name in lower case. */
  card: string;
  why: string;
  /** Upstream issue, when one is filed. */
  upstream?: string;
  /** The record still has the bug this patch fixes. */
  broken(record: Any): boolean;
  apply(record: Any): void;
}

const foodsPerSeven = {
  type: "Multiply", factor: 3,
  inner: { type: "DivideRounded", divisor: 7, rounding: "Down",
    inner: { type: "Ref", qty: { type: "ObjectCount", filter: { type: "Typed", type_filters: [{ Subtype: "Food" }], controller: "You", properties: [] } } } },
};

export const PATCHES: CardPatch[] = [
  {
    card: "soldier military program",
    why: "\"Each of up to two Soldiers\" asks for exactly one Soldier when chosen at resolution; choosing when the "
      + "trigger goes on the stack offers two (it then targets, which only matters for shroud).",
    upstream: "https://github.com/phase-rs/phase/issues/7872",
    broken: (r) => {
      const mode = r.triggers?.[0]?.execute?.mode_abilities?.[1];
      return mode?.effect?.type === "PutCounter" && mode.multi_target?.max?.value === 2 && mode.target_choice_timing === "Resolution";
    },
    apply: (r) => { delete r.triggers[0].execute.mode_abilities[1].target_choice_timing; },
  },
  {
    card: "meatsqueak, hoard lord",
    why: "\"For every seven Foods you control, Squirrels you control get +3/+3\" parsed as an unconditional +3/+3 on itself.",
    broken: (r) => {
      const st = r.static_abilities?.[0];
      return r.static_abilities?.length === 1 && st.affected?.type === "SelfRef" && st.modifications?.[0]?.type === "AddPower" && st.modifications[0].value === 3;
    },
    apply: (r) => {
      r.static_abilities[0].affected = { type: "Typed", type_filters: ["Creature", { Subtype: "Squirrel" }], controller: "You", properties: [] };
      r.static_abilities[0].modifications = [{ type: "AddDynamicPower", value: foodsPerSeven }, { type: "AddDynamicToughness", value: foodsPerSeven }];
    },
  },
  {
    card: "witherbloom command",
    why: "Casting it crashes the engine (a modal spell whose mode returns a card chosen at resolution). The land to "
      + "return is chosen on casting instead, up to one from lands already in your graveyard, so a land this spell "
      + "mills cannot be the one returned.",
    upstream: "https://github.com/phase-rs/phase/issues/8488",
    broken: (r) => {
      const ret = r.abilities?.[0]?.sub_ability;
      return !!r.modal && ret?.effect?.type === "ChangeZone" && ret.effect.origin === "Graveyard" && ret.target_choice_timing === "Resolution";
    },
    apply: (r) => {
      const ret = r.abilities[0].sub_ability;
      delete ret.target_choice_timing;
      ret.optional_targeting = true;
    },
  },
];

/** [start, end) of the top-level record for `key` in compact card-data JSON, or null. */
function recordSpan(text: string, key: string): [number, number] | null {
  const at = text.indexOf(`${JSON.stringify(key)}:{`);
  if (at < 0) return null;
  const start = text.indexOf("{", at);
  let depth = 0;
  let str = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (str) {
      if (ch === "\\") i++;
      else if (ch === '"') str = false;
    } else if (ch === '"') str = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return [start, i + 1];
  }
  return null;
}

/** Applies the patches whose record still matches. Only patched records are re-serialized: other records hold
 *  64-bit numbers that a whole-file JSON round trip would round, which the engine then rejects. */
export function patchCardData(text: string, patches = PATCHES): { text: string; applied: string[]; stale: string[] } {
  const applied: string[] = [];
  const stale: string[] = [];
  for (const p of patches) {
    const span = recordSpan(text, p.card);
    const record = span ? JSON.parse(text.slice(...span)) as Any : null;
    if (!span || !p.broken(record)) {
      stale.push(p.card);
      continue;
    }
    p.apply(record);
    text = text.slice(0, span[0]) + JSON.stringify(record) + text.slice(span[1]);
    applied.push(p.card);
  }
  return { text, applied, stale };
}
