// Tokens a deck's cards make (Scryfall all_parts), and the player's art picks for them (card_art, docs/adr/0019).
import type { DatabaseSync } from "node:sqlite";
import type { TokenArt } from "../engine/adapter.ts";
import { PRINTING_ORDER } from "../cards/lookup.ts";

export interface DeckToken {
  oracleId: string;
  name: string;
  /** Size and colors, to tell same-named tokens apart ("2/1 G"). */
  detail: string;
  image: string | null;
  chosen: boolean;
}

interface Shape { name: string; power?: string | null; toughness?: string | null; colors?: string[] | null }

/** Matches a game token to a printed one: name, power/toughness and colors. */
export function tokenKey(t: TokenArt | Shape): string {
  const n = (v: unknown) => (v === undefined || v === null ? "" : String(v));
  return `${t.name.toLowerCase()}|${n(t.power)}|${n(t.toughness)}|${[...(t.colors ?? [])].sort().join("")}`;
}

function detail(s: Shape): string {
  return [s.power != null && s.toughness != null ? `${s.power}/${s.toughness}` : "", (s.colors ?? []).join("")].filter(Boolean).join(" ");
}

export function deckTokens(db: DatabaseSync, deckId: number): DeckToken[] {
  // One printing per deck card is enough: every printing lists the same tokens.
  const rows = db.prepare(`
    WITH parts AS (
      SELECT DISTINCT json_extract(p.value, '$.id') AS id
      FROM deck_cards dc
      JOIN cards c ON c.scryfall_id = (SELECT scryfall_id FROM cards WHERE oracle_id = dc.oracle_id LIMIT 1),
        json_each(c.raw, '$.all_parts') p
      WHERE dc.deck_id = ? AND dc.board != 'maybe' AND json_extract(p.value, '$.component') = 'token')
    SELECT DISTINCT t.oracle_id AS oracleId FROM cards t WHERE t.scryfall_id IN (SELECT id FROM parts)`).all(deckId) as { oracleId: string }[];
  const chosen = db.prepare("SELECT printing FROM card_art WHERE deck_id = ? AND oracle_id = ?");
  const fallback = db.prepare(`SELECT scryfall_id AS id FROM cards WHERE oracle_id = ? ${PRINTING_ORDER}`);
  const shape = db.prepare("SELECT name, raw FROM cards WHERE scryfall_id = ?");
  return rows.flatMap(({ oracleId }) => {
    const pick = (chosen.get(deckId, oracleId) as { printing: string } | undefined)?.printing;
    const image = pick ?? (fallback.get(oracleId) as { id: string } | undefined)?.id ?? null;
    const row = image ? shape.get(image) as { name: string; raw: string } | undefined : undefined;
    if (!row) return [];
    const raw = JSON.parse(row.raw) as Shape;
    return [{ oracleId, name: row.name, detail: detail(raw), image, chosen: pick !== undefined }];
  }).sort((a, b) => a.name.localeCompare(b.name) || a.detail.localeCompare(b.detail));
}

/** The deck's token art picks, keyed by tokenKey, for the game to show on tokens its seat creates. */
export function tokenPicks(db: DatabaseSync, deckId: number): Map<string, string> {
  const rows = db.prepare(`
    SELECT a.printing, p.raw FROM card_art a
    JOIN (SELECT scryfall_id, raw FROM cards UNION ALL SELECT scryfall_id, raw FROM card_prints) p ON p.scryfall_id = a.printing
    WHERE a.deck_id = ? AND json_extract(p.raw, '$.layout') IN ('token', 'double_faced_token')`).all(deckId) as { printing: string; raw: string }[];
  const out = new Map<string, string>();
  for (const r of rows) {
    const raw = JSON.parse(r.raw) as Shape;
    if (typeof raw.name === "string") out.set(tokenKey(raw), r.printing);
  }
  return out;
}

/** The pick for a game token. Noncreature tokens are printed without power and toughness, while the engine may
 *  give them 0/0, so a name-and-colors pick also counts. */
export function pickFor(picks: Map<string, string>, t: TokenArt): string | undefined {
  return picks.get(tokenKey(t)) ?? picks.get(tokenKey({ name: t.name, colors: t.colors }));
}
