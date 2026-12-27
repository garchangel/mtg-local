// Loads a Scryfall bulk file (data/default_cards.jsonl or data/oracle_cards.jsonl)
// into the cards table. Bulk files are JSON Lines (one card per line), so
// this streams line by line instead of parsing a 500 MB array in memory.
import { createReadStream, existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DATA_DIR } from "../config.ts";
import { openDb } from "../db.ts";

interface Face {
  name?: string;
  oracle_id?: string;
  mana_cost?: string;
  type_line?: string;
  oracle_text?: string;
  image_uris?: Record<string, string>;
}

export interface ScryfallCard extends Face {
  id: string;
  name: string;
  layout: string;
  cmc?: number;
  color_identity?: string[];
  legalities?: Record<string, string>;
  card_faces?: Face[];
  artist?: string;
  set: string;
  collector_number: string;
  released_at?: string;
  games?: string[];
}

// Art cards and theme cards (front_card) are not playable; theme cards also reuse real card names.
const SKIP_LAYOUTS = new Set(["art_series", "front_card"]);

/** Inserts one toRow() result. */
export const INSERT_CARD = `INSERT OR REPLACE INTO cards (scryfall_id, oracle_id, name, face_name, mana_cost, cmc,
       type_line, oracle_text, color_identity, legal_commander, image_normal, image_art_crop,
       artist, set_code, collector_no, released_at, is_paper, raw)
     VALUES (${Array(18).fill("?").join(",")})`;

export function toRow(c: ScryfallCard): (string | number | null)[] | null {
  if (SKIP_LAYOUTS.has(c.layout)) return null;
  const faces = c.card_faces ?? [];
  const f0 = faces[0];
  const oracleId = c.oracle_id ?? f0?.oracle_id;
  if (!oracleId) return null;
  const images = c.image_uris ?? f0?.image_uris ?? {};
  const text =
    c.oracle_text ?? (faces.length ? faces.map((f) => f.oracle_text ?? "").join("\n//\n") : null);
  return [
    c.id,
    oracleId,
    c.name,
    f0?.name ?? c.name,
    c.mana_cost ?? f0?.mana_cost ?? null,
    c.cmc ?? null,
    c.type_line ?? f0?.type_line ?? null,
    text,
    JSON.stringify(c.color_identity ?? []),
    c.legalities?.commander ?? null,
    images.normal ?? null,
    images.art_crop ?? null,
    c.artist ?? null,
    c.set,
    c.collector_number,
    c.released_at ?? null,
    c.games?.includes("paper") ? 1 : 0,
    JSON.stringify(c),
  ];
}

async function main(): Promise<void> {
  const arg = process.argv[2];
  const candidates = arg ? [arg] : ["oracle_cards", "default_cards"];
  const file = candidates.map((t) => join(DATA_DIR, `${t}.jsonl`)).find(existsSync);
  if (!file) throw new Error("No bulk file in data/. Run `npm run fetch:scryfall` first.");

  const db = openDb();
  const insert = db.prepare(INSERT_CARD);

  console.log(`Importing ${file}`);
  const started = Date.now();
  let n = 0;
  db.exec("BEGIN");
  const lines = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (const raw of lines) {
    const line = raw.trim().replace(/,$/, "");
    if (line === "[" || line === "]" || line === "") continue;
    const row = toRow(JSON.parse(line) as ScryfallCard);
    if (!row) continue;
    insert.run(...row);
    if (++n % 20000 === 0) {
      db.exec("COMMIT; BEGIN");
      console.log(`  ${n} cards`);
    }
  }
  db.exec("COMMIT");
  console.log(`Imported ${n} cards in ${((Date.now() - started) / 1000).toFixed(1)}s`);
}

// Compare as URLs: a folder name with a space or accent is percent-encoded in import.meta.url.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
