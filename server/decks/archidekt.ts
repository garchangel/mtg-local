// Archidekt public deck API (unofficial, no key). Turns a deck link into pasted-list text,
// so the normal parse, preview and save path handles it.
import type { DatabaseSync } from "node:sqlite";
import { fetchJsonCached } from "../http-cache.ts";

interface ArchidektDeck {
  name: string;
  categories?: { name: string; includedInDeck?: boolean; isPremier?: boolean }[];
  cards?: { quantity: number; categories?: string[] | null; deletedAt?: string | null; card?: { oracleCard?: { name?: string } } }[];
}

export function archidektId(link: string): number | null {
  const m = /^(?:https?:\/\/)?(?:www\.)?archidekt\.com\/(?:api\/)?decks\/(\d+)/i.exec(link.trim()) ?? /^(\d+)$/.exec(link.trim());
  return m ? Number(m[1]) : null;
}

/** Deck text in sections: the premier category (Commander), the deck, and excluded categories as a maybeboard. */
export function archidektText(d: ArchidektDeck): string {
  const premier = new Set((d.categories ?? []).filter((c) => c.isPremier).map((c) => c.name));
  const excluded = new Set((d.categories ?? []).filter((c) => c.includedInDeck === false).map((c) => c.name));
  const sections: Record<"Commander" | "Deck" | "Maybeboard", string[]> = { Commander: [], Deck: [], Maybeboard: [] };
  for (const c of d.cards ?? []) {
    const name = c.card?.oracleCard?.name;
    if (!name || c.deletedAt) continue;
    const cats = c.categories ?? [];
    const where = cats.some((x) => premier.has(x)) ? "Commander" : cats.length && cats.every((x) => excluded.has(x)) ? "Maybeboard" : "Deck";
    sections[where].push(`${c.quantity} ${name}`);
  }
  return Object.entries(sections).filter(([, l]) => l.length).map(([h, l]) => `${h}\n${l.join("\n")}`).join("\n\n");
}

export async function fetchArchidekt(db: DatabaseSync, link: string): Promise<{ name: string; text: string }> {
  const id = archidektId(link);
  if (id === null) throw new Error("not an Archidekt deck link");
  // Short cache: the owner may have just edited the deck.
  const d = await fetchJsonCached<ArchidektDeck>(db, `https://archidekt.com/api/decks/${id}/`, 60_000);
  return { name: d.name, text: archidektText(d) };
}
