import type { DatabaseSync, StatementSync } from "node:sqlite";
import type { CardInfo, CardLookup } from "./types.ts";

interface Row {
  scryfall_id: string;
  oracle_id: string;
  name: string;
  type_line: string | null;
  oracle_text: string | null;
  color_identity: string | null;
  legal_commander: string | null;
}

const COLS =
  "scryfall_id, oracle_id, name, type_line, oracle_text, color_identity, legal_commander";
/**
 * Printings whose title and rules text are drawn into the art, so they are hard to read at play size: never shown
 * when another printing exists. Hand-drawn whole cards (MSCHF; Ricardo Cavolo's "Odds and Ends" deck) by artist,
 * Scryfall's "poster" promo type (Secret Lair and The Lord of the Rings poster cards), borderless printings (rules
 * text over busy full-card art), extended-art and full-art frames (the same, a step milder), textless promos (no rules
 * text at all), and non-English printings. Add an artist to drop theirs too.
 */
// COALESCE: a missing field (no artist, no textless) reads as NULL, and NOT NULL would make a card never readable.
export const HARD_TO_READ = "COALESCE((json_extract(raw, '$.artist') IN ('MSCHF', 'Ricardo Cavolo')" +
  " OR EXISTS (SELECT 1 FROM json_each(raw, '$.promo_types') WHERE value = 'poster')" +
  " OR EXISTS (SELECT 1 FROM json_each(raw, '$.frame_effects') WHERE value = 'extendedart') OR json_extract(raw, '$.full_art') = 1" +
  " OR json_extract(raw, '$.border_color') = 'borderless' OR json_extract(raw, '$.textless') = 1 OR COALESCE(json_extract(raw, '$.lang'), 'en') <> 'en'), 0)";

/** HARD_TO_READ for a raw Scryfall card fetched from the API (the art picker); keep the two in step. */
export function hardToRead(raw: { artist?: string; promo_types?: string[]; frame_effects?: string[]; full_art?: boolean; border_color?: string; textless?: boolean; lang?: string }): boolean {
  return raw.artist === "MSCHF" || raw.artist === "Ricardo Cavolo" || !!raw.promo_types?.includes("poster")
    || !!raw.frame_effects?.includes("extendedart") || raw.full_art === true
    || raw.border_color === "borderless" || raw.textless === true || (raw.lang ?? "en") !== "en";
}

/**
 * Which printing stands for a card named without a set: paper first, not hard to read, then a high-res scan (the newest
 * printing is often a low-res preview), then the most recent.
 */
export const PRINTING_ORDER =
  `ORDER BY is_paper DESC, ${HARD_TO_READ}, CASE json_extract(raw, '$.image_status') WHEN 'highres_scan' THEN 0 WHEN 'lowres' THEN 1 ELSE 2 END, released_at DESC LIMIT 1`;

function toInfo(r: Row | undefined): CardInfo | undefined {
  if (!r) return undefined;
  return {
    scryfallId: r.scryfall_id,
    oracleId: r.oracle_id,
    name: r.name,
    typeLine: r.type_line ?? "",
    oracleText: r.oracle_text ?? "",
    colorIdentity: r.color_identity ? (JSON.parse(r.color_identity) as string[]) : [],
    legalCommander: r.legal_commander ?? "not_legal",
  };
}

export function createLookup(db: DatabaseSync): CardLookup {
  const q = (where: string): StatementSync =>
    db.prepare(`SELECT ${COLS} FROM cards WHERE ${where} ${PRINTING_ORDER}`);
  const byPrint = q("set_code = ? COLLATE NOCASE AND collector_no = ?");
  // Theme cards (Scryfall front_card, e.g. "Spider-Verse" from Marvel Super Heroes) share names with real cards.
  const playable = "type_line NOT LIKE 'Token%' AND json_extract(raw, '$.layout') IS NOT 'front_card'";
  const byFull = q(`name = ? COLLATE NOCASE AND ${playable}`);
  const byFace = q(`face_name = ? COLLATE NOCASE AND ${playable}`);
  const byOracle = q("oracle_id = ?");

  return {
    byName(name, set, collectorNo) {
      const n = name.trim();
      if (set && collectorNo) {
        const hit = toInfo(byPrint.get(set, collectorNo) as Row | undefined);
        if (hit && sameCard(hit.name, n)) return hit;
      }
      const front = n.split(/\s*\/\/?\s*/)[0] ?? n;
      return (
        toInfo(byFull.get(n) as Row | undefined) ??
        toInfo(byFace.get(n) as Row | undefined) ??
        toInfo(byFace.get(front) as Row | undefined)
      );
    },
    byOracleId(oracleId) {
      return toInfo(byOracle.get(oracleId) as Row | undefined);
    },
  };
}

function sameCard(full: string, typed: string): boolean {
  const a = full.toLowerCase();
  const b = typed.toLowerCase();
  return a === b || a.split(" // ")[0] === b.split(/\s*\/\/?\s*/)[0];
}
