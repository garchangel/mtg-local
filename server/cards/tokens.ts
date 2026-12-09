// Scryfall token art for engine tokens that carry no exact printed token id.
// Matches by name, then prefers the same power/toughness and colors, then the newest printing.
// A token that copies a card (no token printing by that name) shows the card's newest paper printing.
import type { DatabaseSync } from "node:sqlite";
import type { TokenArt } from "../engine/adapter.ts";

interface Row { id: string; power: string | null; toughness: string | null; colors: string | null }

export function tokenArtResolver(db: DatabaseSync): { find(t: TokenArt): string | undefined; has(id: string): boolean } {
  const byName = db.prepare(`
    SELECT scryfall_id AS id, json_extract(raw, '$.power') AS power, json_extract(raw, '$.toughness') AS toughness,
           json_extract(raw, '$.colors') AS colors
    FROM cards
    WHERE json_extract(raw, '$.layout') IN ('token', 'double_faced_token') AND (name = ? COLLATE NOCASE OR face_name = ? COLLATE NOCASE)
    ORDER BY released_at DESC`);
  const exists = db.prepare("SELECT 1 FROM cards WHERE scryfall_id = ?");
  const card = db.prepare(`
    SELECT scryfall_id AS id FROM cards
    WHERE (name = ? COLLATE NOCASE OR face_name = ? COLLATE NOCASE) AND is_paper = 1
    ORDER BY released_at DESC LIMIT 1`);
  const found = new Map<string, string | undefined>();
  const known = new Map<string, boolean>();
  return {
    find(t) {
      const key = `${t.name}|${t.power ?? ""}|${t.toughness ?? ""}|${[...t.colors].sort().join("")}`;
      if (found.has(key)) return found.get(key);
      const rows = byName.all(t.name, t.name) as unknown as Row[];
      const want = [...t.colors].sort().join("");
      const score = (r: Row) =>
        (r.power === (t.power === undefined ? null : String(t.power)) ? 2 : 0) +
        (r.toughness === (t.toughness === undefined ? null : String(t.toughness)) ? 2 : 0) +
        ((JSON.parse(r.colors ?? "[]") as string[]).sort().join("") === want ? 1 : 0);
      // Stable sort keeps newest-first among equal scores.
      const best = [...rows].sort((a, b) => score(b) - score(a))[0]?.id
        ?? (card.get(t.name, t.name) as { id: string } | undefined)?.id;
      found.set(key, best);
      return best;
    },
    has(id) {
      if (!known.has(id)) known.set(id, !!exists.get(id));
      return known.get(id)!;
    },
  };
}
