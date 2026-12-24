// Every printing of a card, for the deck art picker (docs/adr/0019). Fresh installs keep one printing per
// card, so the list comes from Scryfall's search; each printing is kept in card_prints for its image.
import type { DatabaseSync } from "node:sqlite";
import { DAY_MS } from "../config.ts";
import { fetchJsonCached } from "../http-cache.ts";
import { HARD_TO_READ, hardToRead } from "./lookup.ts";
import { log } from "../log.ts";

export interface Printing {
  id: string;
  set: string;
  setName: string;
  number: string;
  released: string;
  /** Skipped by default (borderless, textless, poster, non-English, hand-drawn); a pick still wins. */
  hardToRead: boolean;
}

interface Page { data: Record<string, any>[]; has_more?: boolean; next_page?: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// shortcut: three pages (about 525 printings) covers every card today; raise if a card ever has more.
const MAX_PAGES = 3;

/** `get` fetches one search page; tests pass a fake. */
export async function listPrintings(db: DatabaseSync, oracleId: string,
  get: (url: string) => Promise<unknown> = (url) => fetchJsonCached(db, url, 7 * DAY_MS)): Promise<Printing[]> {
  if (!UUID.test(oracleId)) throw new Error("bad oracle id");
  const cards: Record<string, any>[] = [];
  let url: string | undefined = `https://api.scryfall.com/cards/search?unique=prints&order=released&dir=desc&q=${encodeURIComponent(`oracleid:${oracleId}`)}`;
  for (let i = 0; url && i < MAX_PAGES; i++) {
    const page = (await get(url)) as Page;
    cards.push(...(page.data ?? []));
    url = page.has_more ? page.next_page : undefined;
  }
  const keep = db.prepare("INSERT INTO card_prints (scryfall_id, oracle_id, raw) VALUES (?, ?, ?) ON CONFLICT(scryfall_id) DO UPDATE SET raw = excluded.raw");
  const out: Printing[] = [];
  for (const c of cards) {
    if (typeof c.id !== "string" || (c.oracle_id ?? c.card_faces?.[0]?.oracle_id) !== oracleId) continue;
    keep.run(c.id, oracleId, JSON.stringify(c));
    out.push({ id: c.id, set: String(c.set ?? ""), setName: String(c.set_name ?? c.set ?? ""), number: String(c.collector_number ?? ""),
      released: String(c.released_at ?? ""), hardToRead: hardToRead(c) });
  }
  // Readable first; Scryfall's newest-first order stays within each group (sort is stable).
  return out.sort((a, b) => Number(a.hardToRead) - Number(b.hardToRead));
}

/** A printing the art picker listed for this card, from the card data or card_prints. */
export function knownPrinting(db: DatabaseSync, oracleId: string, id: string): boolean {
  return !!db.prepare("SELECT 1 FROM cards WHERE scryfall_id = ? AND oracle_id = ? UNION SELECT 1 FROM card_prints WHERE scryfall_id = ? AND oracle_id = ?")
    .get(id, oracleId, id, oracleId);
}

/** SQL for a saved readable printing of the card `col` names, used only when the card data has no readable one
 *  (precon commanders printed only borderless locally). Unqualified `raw` binds to the nearest table. */
export function savedReadable(col: string): string {
  return `(SELECT p.scryfall_id FROM card_prints p WHERE p.oracle_id = ${col} AND NOT ${HARD_TO_READ}
    AND NOT EXISTS (SELECT 1 FROM cards WHERE oracle_id = ${col} AND NOT ${HARD_TO_READ})
    ORDER BY json_extract(p.raw, '$.released_at') DESC LIMIT 1)`;
}

let filling: Promise<void> | null = null;

/** Looks up every printing of deck cards whose known printings are all hard to read, so savedReadable finds one.
 *  Runs in the background after start and deck saves; Scryfall answers are cached for a week. */
export function fillReadablePrintings(db: DatabaseSync, get?: (url: string) => Promise<unknown>): Promise<void> {
  filling ??= (async () => {
    const ids = (db.prepare(`SELECT DISTINCT dc.oracle_id AS id FROM deck_cards dc
      WHERE NOT EXISTS (SELECT 1 FROM cards WHERE oracle_id = dc.oracle_id AND NOT ${HARD_TO_READ})
        AND NOT EXISTS (SELECT 1 FROM card_prints WHERE oracle_id = dc.oracle_id AND NOT ${HARD_TO_READ})`).all() as { id: string }[]).map((r) => r.id);
    for (const id of ids) {
      await listPrintings(db, id, get).catch((e) => log("WARN", `printings lookup failed: ${e instanceof Error ? e.message : e}`, { "card.oracle_id": id }));
      if (!get) await new Promise((r) => setTimeout(r, 500)); // Scryfall's search allows about 2 requests a second
    }
  })().finally(() => { filling = null; });
  return filling;
}
