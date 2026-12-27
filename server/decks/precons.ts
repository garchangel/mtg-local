// Commander precons from MTGJSON. Moxfield blocks automated imports, so
// MTGJSON's static deck files are the source: official lists, Scryfall ids included.
import type { DatabaseSync } from "node:sqlite";
import { DAY_MS } from "../config.ts";
import { fetchJsonCached } from "../http-cache.ts";
import type { DeckRow } from "./repo.ts";
import { INSERT_CARD, toRow, type ScryfallCard } from "../cards/import-bulk.ts";

const BASE = "https://mtgjson.com/api/v5";

export interface PreconSummary {
  fileName: string;
  name: string;
  setCode: string;
  releaseDate: string;
  /** Full set name from the card database, when known (e.g. "Star Trek Commander"). */
  setName?: string;
}

interface DeckListEntry {
  code: string;
  fileName: string;
  name: string;
  releaseDate: string;
  type: string;
}

interface MtgjsonCard {
  name: string;
  count: number;
  identifiers: { scryfallId?: string; scryfallOracleId?: string };
}

export interface MtgjsonDeck {
  code: string;
  name: string;
  releaseDate: string;
  type: string;
  commander?: MtgjsonCard[];
  mainBoard?: MtgjsonCard[];
}

/** Every released Commander deck, newest first. Announced decks not yet out are left off. */
export function filterPrecons(entries: DeckListEntry[], now: Date): PreconSummary[] {
  const today = now.toISOString().slice(0, 10);
  return entries
    .filter((e) => e.type === "Commander Deck" && e.releaseDate <= today)
    .sort((a, b) => b.releaseDate.localeCompare(a.releaseDate) || a.name.localeCompare(b.name))
    .map((e) => ({ fileName: e.fileName, name: e.name, setCode: e.code, releaseDate: e.releaseDate }));
}

export async function listPrecons(db: DatabaseSync, now = new Date()): Promise<PreconSummary[]> {
  const body = await fetchJsonCached<{ data: DeckListEntry[] }>(db, `${BASE}/DeckList.json`, DAY_MS);
  const setName = db.prepare("SELECT json_extract(raw, '$.set_name') AS n FROM cards WHERE set_code = ? LIMIT 1");
  return filterPrecons(body.data, now).map((p) => {
    const n = (setName.get(p.setCode.toLowerCase()) as { n: string | null } | undefined)?.n;
    return n ? { ...p, setName: n } : p;
  });
}

/** Maps an MTGJSON deck to deck rows. Cards without an oracle id are returned as `missing`. */
export function mtgjsonToRows(deck: MtgjsonDeck): { rows: DeckRow[]; missing: string[] } {
  const rows: DeckRow[] = [];
  const missing: string[] = [];
  const add = (cards: MtgjsonCard[] | undefined, board: DeckRow["board"]): void => {
    for (const c of cards ?? []) {
      const oracleId = c.identifiers.scryfallOracleId;
      if (!oracleId) {
        missing.push(c.name);
        continue;
      }
      // MTGJSON lists foil and nonfoil copies separately; merge by card.
      const existing = rows.find((r) => r.oracleId === oracleId && r.board === board);
      if (existing) existing.qty += c.count;
      else rows.push({ oracleId, name: c.name, printing: c.identifiers.scryfallId ?? null, board, qty: c.count });
    }
  };
  add(deck.commander, "commander");
  add(deck.mainBoard, "main");
  return { rows, missing };
}

export async function fetchPrecon(db: DatabaseSync, fileName: string): Promise<MtgjsonDeck> {
  if (!/^[A-Za-z0-9_]+$/.test(fileName)) throw new Error("Bad precon file name");
  // Published decklists don't change; cache for 30 days.
  const body = await fetchJsonCached<{ data: MtgjsonDeck }>(db, `${BASE}/decks/${fileName}.json`, 30 * DAY_MS);
  return body.data;
}

// Scryfall's /cards/collection takes at most 75 identifiers per request.
const COLLECTION_MAX = 75;

/**
 * Adds cards the local card data lacks (a precon released after setup imported the bulk file), fetched by
 * printing from Scryfall. Returns how many were added. `post` fetches one collection batch; tests pass a fake.
 */
export async function fillMissingCards(db: DatabaseSync, rows: DeckRow[],
  post: (body: unknown) => Promise<{ data?: ScryfallCard[] }> = (body) =>
    fetchJsonCached(db, "https://api.scryfall.com/cards/collection", 30 * DAY_MS, body)): Promise<number> {
  const has = db.prepare("SELECT 1 FROM cards WHERE oracle_id = ? LIMIT 1");
  const ids = [...new Set(rows.filter((r) => r.printing && !has.get(r.oracleId)).map((r) => r.printing!))];
  const insert = db.prepare(INSERT_CARD);
  let added = 0;
  for (let i = 0; i < ids.length; i += COLLECTION_MAX) {
    const { data = [] } = await post({ identifiers: ids.slice(i, i + COLLECTION_MAX).map((id) => ({ id })) });
    for (const c of data) {
      const row = toRow(c);
      if (row) { insert.run(...row); added++; }
    }
  }
  return added;
}
