// Search and sort for the Decks page, for players with many decks.
import type { DeckSummary } from "../net/api";

export type DeckSort = "recent" | "name" | "commander" | "colors";

export const DECK_SORTS: { id: DeckSort; label: string }[] = [
  { id: "recent", label: "Recently changed" },
  { id: "name", label: "Name" },
  { id: "commander", label: "Commander" },
  { id: "colors", label: "Most colors" },
];

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base" });

/**
 * Decks matching `query`, sorted. A query made only of color letters ("ub", "R") matches decks with all those
 * colors; any other query matches the deck name, its commanders, or "precon" for imported precons.
 */
export function listDecks<D extends Pick<DeckSummary, "name" | "notes" | "commanders" | "colors" | "updatedAt">>(decks: D[], query: string, sort: DeckSort): D[] {
  const q = query.trim().toLowerCase();
  const colors = /^[wubrg]{1,5}$/.test(q) ? q.toUpperCase().split("") : null;
  const hit = (d: D) => {
    if (!q) return true;
    if (colors) return colors.every((c) => d.colors.includes(c));
    return `${d.name} ${d.commanders.join(" ")} ${d.notes?.startsWith("precon:") ? "precon" : ""}`.toLowerCase().includes(q);
  };
  const cmp: Record<DeckSort, (a: D, b: D) => number> = {
    recent: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
    name: (a, b) => byName(a.name, b.name),
    commander: (a, b) => byName(a.commanders[0] ?? "\uffff", b.commanders[0] ?? "\uffff") || byName(a.name, b.name),
    colors: (a, b) => b.colors.length - a.colors.length || byName(a.name, b.name),
  };
  return decks.filter(hit).sort(cmp[sort]);
}
