// Fetch JSON through the http_cache table. Third-party sources (MTGJSON, later
// EDHREC and Commander Spellbook) are cached hard: at least a day.
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { DAY_MS, FETCH_TIMEOUT_MS, HTTP_HEADERS } from "./config.ts";

/** `post`: a JSON body to POST instead of a GET; the cache key then includes a hash of it. */
export async function fetchJsonCached<T>(
  db: DatabaseSync,
  url: string,
  maxAgeMs = DAY_MS,
  post?: unknown,
): Promise<T> {
  const body = post === undefined ? undefined : JSON.stringify(post);
  const key = body === undefined ? url : `${url}#${createHash("sha256").update(body).digest("hex").slice(0, 32)}`;
  const row = db.prepare("SELECT fetched_at, body FROM http_cache WHERE url = ?").get(key) as
    | { fetched_at: string; body: string }
    | undefined;
  if (row && Date.now() - Date.parse(row.fetched_at) < maxAgeMs) return JSON.parse(row.body) as T;
  let text: string;
  let data: T;
  try {
    const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
    const res = body === undefined
      ? await fetch(url, { headers: HTTP_HEADERS, signal })
      : await fetch(url, { method: "POST", headers: { ...HTTP_HEADERS, "Content-Type": "application/json" }, body, signal });
    if (!res.ok) throw new Error(`${body === undefined ? "GET" : "POST"} ${url} failed: ${res.status}`);
    text = await res.text();
    // Parse before storing: a block page sent with status 200 must not replace the last good copy.
    data = JSON.parse(text) as T;
  } catch (e) {
    // Serve stale data rather than nothing when the source is down, offline or answering garbage.
    if (row) return JSON.parse(row.body) as T;
    throw e;
  }
  db.prepare(
    "INSERT INTO http_cache (url, fetched_at, body) VALUES (?, ?, ?) " +
      "ON CONFLICT(url) DO UPDATE SET fetched_at = excluded.fetched_at, body = excluded.body",
  ).run(key, new Date().toISOString(), text);
  return data;
}
