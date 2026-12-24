import type { DatabaseSync } from "node:sqlite";
import type { CardLookup } from "../cards/types.ts";
import { HARD_TO_READ, PRINTING_ORDER } from "../cards/lookup.ts";
import { savedReadable } from "../cards/printings.ts";
import type { DeckCard } from "./validate.ts";
import type { DeckSummary } from "../api-types.ts";
export type { DeckSummary };

export interface DeckRow {
  oracleId: string;
  name: string;
  printing: string | null;
  board: "commander" | "main" | "maybe";
  qty: number;
}

export interface Deck extends DeckSummary {
  /** `printing`: the player's pick, else the list's printing unless hard to read, else null (the default).
   *  `image`: what shows, default included. `chosen`: the player picked this art (docs/adr/0019). */
  cards: (DeckRow & { image: string | null; chosen: boolean })[];
}

/** Store the player's art pick for a card in a deck, or with null go back to the default. */
export function setArt(db: DatabaseSync, deckId: number, oracleId: string, printing: string | null): void {
  if (printing === null) db.prepare("DELETE FROM card_art WHERE deck_id = ? AND oracle_id = ?").run(deckId, oracleId);
  else db.prepare("INSERT INTO card_art (deck_id, oracle_id, printing) VALUES (?, ?, ?) ON CONFLICT(deck_id, oracle_id) DO UPDATE SET printing = excluded.printing").run(deckId, oracleId, printing);
}

/** Inserts a deck, or with `id` replaces that deck's name and card list (notes are kept). */
export function saveDeck(db: DatabaseSync, name: string, rows: DeckRow[], notes: string | null = null, id?: number): number {
  db.exec("BEGIN");
  try {
    let deckId: number;
    if (id === undefined) deckId = Number(db.prepare("INSERT INTO decks (name, notes) VALUES (?, ?)").run(name, notes).lastInsertRowid);
    else {
      if (db.prepare("UPDATE decks SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(name, id).changes === 0) throw new Error("deck not found");
      db.prepare("DELETE FROM deck_cards WHERE deck_id = ?").run(id);
      deckId = id;
    }
    const ins = db.prepare(
      `INSERT INTO deck_cards (deck_id, oracle_id, name, printing, board, quantity)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(deck_id, oracle_id, board) DO UPDATE SET quantity = quantity + excluded.quantity`,
    );
    for (const c of rows) ins.run(deckId, c.oracleId, c.name, c.printing, c.board, c.qty);
    db.exec("COMMIT");
    return deckId;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/** Deck summaries, all of them or just one deck. */
export function listDecks(db: DatabaseSync, id?: number): DeckSummary[] {
  const one = id === undefined ? "" : "WHERE d.id = ?";
  const args = id === undefined ? [] : [id];
  const rows = db.prepare(
    `SELECT d.id, d.name, d.notes, d.updated_at,
       COALESCE(SUM(CASE WHEN c.board != 'maybe' THEN c.quantity END), 0) AS n,
       GROUP_CONCAT(CASE WHEN c.board = 'commander' THEN c.name END, ' + ') AS cmdrs
     FROM decks d LEFT JOIN deck_cards c ON c.deck_id = d.id
     ${one}
     GROUP BY d.id ORDER BY d.updated_at DESC`,
  ).all(...args) as { id: number; name: string; notes: string | null; updated_at: string; n: number; cmdrs: string | null }[];
  const art = new Map<number, { images: string[]; colors: Set<string> }>();
  const cmdRows = db.prepare(
    `SELECT dc.deck_id AS deckId,
       COALESCE((SELECT printing FROM card_art WHERE deck_id = dc.deck_id AND oracle_id = dc.oracle_id),
         (SELECT scryfall_id FROM cards WHERE scryfall_id = dc.printing AND NOT ${HARD_TO_READ}), ${savedReadable("dc.oracle_id")}, (SELECT scryfall_id FROM cards WHERE oracle_id = dc.oracle_id
         ${PRINTING_ORDER})) AS img,
       (SELECT color_identity FROM cards WHERE oracle_id = dc.oracle_id LIMIT 1) AS ci
     FROM deck_cards dc WHERE dc.board = 'commander' ${id === undefined ? "" : "AND dc.deck_id = ?"}`,
  ).all(...args) as { deckId: number; img: string | null; ci: string | null }[];
  for (const c of cmdRows) {
    const a = art.get(c.deckId) ?? art.set(c.deckId, { images: [], colors: new Set() }).get(c.deckId)!;
    if (c.img) a.images.push(c.img);
    for (const color of c.ci ? (JSON.parse(c.ci) as string[]) : []) a.colors.add(color);
  }
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    notes: r.notes,
    commanders: r.cmdrs ? r.cmdrs.split(" + ") : [],
    cardCount: r.n,
    updatedAt: r.updated_at,
    commanderImages: art.get(r.id)?.images ?? [],
    colors: "WUBRG".split("").filter((c) => art.get(r.id)?.colors.has(c)),
  }));
}

export function getDeck(db: DatabaseSync, id: number): Deck | undefined {
  const [summary] = listDecks(db, id);
  if (!summary) return undefined;
  const cards = (db.prepare(
    // A stored printing missing from the card data (oracle_cards keeps one per card) reads as null,
    // so callers fall back to the card's default printing. So does a hard-to-read one (hand-drawn or poster), even if the list named it.
    // A player's pick (card_art) beats the skip rules. A card with no readable printing locally takes a saved one.
    `SELECT oracle_id, name, board, quantity, chosen,
       COALESCE(chosen, (SELECT scryfall_id FROM cards WHERE scryfall_id = d.printing AND NOT ${HARD_TO_READ}), ${savedReadable("d.oracle_id")}) AS printing,
       COALESCE(chosen, (SELECT scryfall_id FROM cards WHERE scryfall_id = d.printing AND NOT ${HARD_TO_READ}), ${savedReadable("d.oracle_id")},
         (SELECT scryfall_id FROM cards WHERE oracle_id = d.oracle_id ${PRINTING_ORDER})) AS image
     FROM (SELECT deck_cards.*, (SELECT printing FROM card_art a WHERE a.deck_id = deck_cards.deck_id AND a.oracle_id = deck_cards.oracle_id) AS chosen
       FROM deck_cards WHERE deck_id = ?) d ORDER BY board, name`,
  ).all(id) as { oracle_id: string; name: string; printing: string | null; image: string | null; chosen: string | null; board: DeckRow["board"]; quantity: number }[])
    .map((r) => ({ oracleId: r.oracle_id, name: r.name, printing: r.printing, image: r.image, chosen: r.chosen !== null, board: r.board, qty: r.quantity }));
  return { ...summary, cards };
}

export function deleteDeck(db: DatabaseSync, id: number): boolean {
  return db.prepare("DELETE FROM decks WHERE id = ?").run(id).changes > 0;
}

/** Joins stored rows with card data for validation. Rows whose card is missing are reported. */
export function toDeckCards(deck: Deck, lookup: CardLookup): { cards: DeckCard[]; missing: string[] } {
  const cards: DeckCard[] = [];
  const missing: string[] = [];
  for (const r of deck.cards) {
    const card = lookup.byOracleId(r.oracleId);
    if (card) cards.push({ card, qty: r.qty, board: r.board });
    else missing.push(r.name);
  }
  return { cards, missing };
}
