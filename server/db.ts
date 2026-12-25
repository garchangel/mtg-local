import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { DB_PATH, SCHEMA_PATH } from "./config.ts";

let db: DatabaseSync | undefined;

export function openDb(path = DB_PATH): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const d = new DatabaseSync(path);
  // The live and dev servers share this file; wait for the other writer instead of failing at once.
  d.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  d.exec(readFileSync(SCHEMA_PATH, "utf8"));
  repair(d);
  return d;
}

/** One-time data repairs, in order; PRAGMA user_version counts those done. */
const REPAIRS = [
  // Decks imported before theme cards (Scryfall front_card, typed "Card") were skipped can hold one in place of the
  // real card with the same name ("Spider-Verse"). Point them at the real card; its default printing applies.
  `DELETE FROM card_art WHERE oracle_id IN (SELECT dc.oracle_id FROM deck_cards dc JOIN cards c ON c.oracle_id = dc.oracle_id
     WHERE c.type_line = 'Card' AND json_extract(c.raw, '$.layout') = 'front_card');
   UPDATE OR IGNORE deck_cards SET printing = NULL, oracle_id = (
       SELECT r.oracle_id FROM cards r WHERE r.name = deck_cards.name COLLATE NOCASE
         AND json_extract(r.raw, '$.layout') IS NOT 'front_card' AND r.type_line NOT LIKE 'Token%' LIMIT 1)
     WHERE oracle_id IN (SELECT dc.oracle_id FROM deck_cards dc JOIN cards c ON c.oracle_id = dc.oracle_id
       WHERE c.type_line = 'Card' AND json_extract(c.raw, '$.layout') = 'front_card')
     AND EXISTS (SELECT 1 FROM cards r WHERE r.name = deck_cards.name COLLATE NOCASE
       AND json_extract(r.raw, '$.layout') IS NOT 'front_card' AND r.type_line NOT LIKE 'Token%');`,
];

function repair(d: DatabaseSync): void {
  const done = Number((d.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
  for (let i = done; i < REPAIRS.length; i++) {
    d.exec(`BEGIN; ${REPAIRS[i]} PRAGMA user_version = ${i + 1}; COMMIT;`);
  }
}

export function getDb(): DatabaseSync {
  db ??= openDb();
  return db;
}
