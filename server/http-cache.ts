// Fetch JSON through the http_cache table. Third-party sources (MTGJSON, later
// EDHREC and Commander Spellbook) are cached hard: at least a day.
import type { DatabaseSync } from "node:sqlite";
import { DAY_MS, HTTP_HEADERS } from "./config.ts";

export async function fetchJsonCached<T>(
  db: DatabaseSync,
  url: string,
  maxAgeMs = DAY_MS,
): Promise<T> {
  const row = db.prepare("SELECT fetched_at, body FROM http_cache WHERE url = ?").get(url) as
    | { fetched_at: string; body: string }
    | undefined;
  if (row && Date.now() - Date.parse(row.fetched_at) < maxAgeMs) return JSON.parse(row.body) as T;
  let text: string;
  try {
    const res = await fetch(url, { headers: HTTP_HEADERS });
    if (!res.ok) throw new Error(`GET ${url} failed: ${res.status}`);
    text = await res.text();
  } catch (e) {
    // Serve stale data rather than nothing when the source is down or we are offline.
    if (row) return JSON.parse(row.body) as T;
    throw e;
  }
  db.prepare(
    "INSERT INTO http_cache (url, fetched_at, body) VALUES (?, ?, ?) " +
      "ON CONFLICT(url) DO UPDATE SET fetched_at = excluded.fetched_at, body = excluded.body",
  ).run(url, new Date().toISOString(), text);
  return JSON.parse(text) as T;
}
