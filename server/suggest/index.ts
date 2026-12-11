// Card suggestions from two unofficial sources: EDHREC's page JSON (no official API, expect breakage)
// and Commander Spellbook's combo finder. Both are cached hard in http_cache.
import type { DatabaseSync } from "node:sqlite";
import { DAY_MS } from "../config.ts";
import { fetchJsonCached } from "../http-cache.ts";

export interface Suggestion {
  name: string;
  /** EDHREC list it came from, e.g. "High Synergy Cards". */
  list: string;
  /** Share of this commander's decks that play it, 0-1. */
  inclusion: number;
  synergy: number;
}

export interface Combo {
  id: string;
  uses: string[];
  produces: string[];
  /** Cards the deck lacks; empty for a combo the deck already has. */
  missing: string[];
}

/** EDHREC's URL slug: "Sméagol, Helpful Guide" -> "smeagol-helpful-guide". Front face only for DFCs. */
export function edhrecSlug(name: string): string {
  return name.split(" // ")[0]!.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/['’,.!?:]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

interface EdhrecPage {
  container?: { json_dict?: { cardlists?: { header?: string; cardviews?: { name: string; synergy?: number; num_decks?: number; potential_decks?: number }[] }[] } };
}

/** Popular and high-synergy cards for the commander that the deck does not already play. */
export async function edhrecSuggestions(db: DatabaseSync, commander: string, have: Set<string>, limit = 40): Promise<Suggestion[]> {
  const page = await fetchJsonCached<EdhrecPage>(db, `https://json.edhrec.com/pages/commanders/${edhrecSlug(commander)}.json`, 7 * DAY_MS);
  const out = new Map<string, Suggestion>();
  for (const list of page.container?.json_dict?.cardlists ?? []) {
    for (const c of list.cardviews ?? []) {
      if (!c?.name || have.has(c.name.toLowerCase()) || out.has(c.name)) continue;
      out.set(c.name, {
        name: c.name,
        list: list.header ?? "",
        inclusion: c.potential_decks ? (c.num_decks ?? 0) / c.potential_decks : 0,
        synergy: c.synergy ?? 0,
      });
    }
  }
  // Basic lands and staples are noise here; rank by synergy, then popularity.
  return [...out.values()].filter((s) => !/^(Plains|Island|Swamp|Mountain|Forest|Wastes)$/.test(s.name))
    .sort((a, b) => b.synergy - a.synergy || b.inclusion - a.inclusion).slice(0, limit);
}

interface SpellbookVariant {
  id: string;
  uses?: { card?: { name?: string } }[];
  produces?: { feature?: { name?: string } }[];
}
interface SpellbookResult {
  results?: { included?: SpellbookVariant[]; almostIncluded?: SpellbookVariant[] };
}

/** Combos the deck has, and combos it is one card away from. */
export async function spellbookCombos(db: DatabaseSync, commanders: string[], main: string[], limit = 15): Promise<{ included: Combo[]; almost: Combo[] }> {
  const body = { commanders: commanders.map((card) => ({ card })), main: main.map((card) => ({ card })) };
  const r = await fetchJsonCached<SpellbookResult>(db, "https://backend.commanderspellbook.com/find-my-combos", 7 * DAY_MS, body);
  const have = new Set([...commanders, ...main].map((n) => n.toLowerCase()));
  const combo = (v: SpellbookVariant): Combo => {
    const uses = (v.uses ?? []).map((u) => u.card?.name ?? "").filter(Boolean);
    return { id: v.id, uses, produces: (v.produces ?? []).map((p) => p.feature?.name ?? "").filter(Boolean).slice(0, 3), missing: uses.filter((n) => !have.has(n.toLowerCase())) };
  };
  return {
    included: (r.results?.included ?? []).slice(0, limit).map(combo),
    almost: (r.results?.almostIncluded ?? []).slice(0, limit).map(combo),
  };
}
