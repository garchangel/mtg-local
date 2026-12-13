import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "./db.ts";
import { fetchJsonCached } from "./http-cache.ts";

test("a non-JSON reply keeps the last good copy instead of replacing it", async (t) => {
  const db = openDb(":memory:");
  db.prepare("INSERT INTO http_cache (url, fetched_at, body) VALUES (?, ?, ?)").run("https://x.test/a", "2000-01-01T00:00:00.000Z", '{"ok":1}');
  t.mock.method(globalThis, "fetch", async () => new Response("<html>blocked</html>", { status: 200 }));
  assert.deepEqual(await fetchJsonCached(db, "https://x.test/a"), { ok: 1 });
  const row = db.prepare("SELECT body FROM http_cache WHERE url = ?").get("https://x.test/a") as { body: string };
  assert.equal(row.body, '{"ok":1}');
});

test("a non-JSON reply with nothing cached is an error and stores nothing", async (t) => {
  const db = openDb(":memory:");
  t.mock.method(globalThis, "fetch", async () => new Response("<html>blocked</html>", { status: 200 }));
  await assert.rejects(fetchJsonCached(db, "https://x.test/b"));
  assert.equal(db.prepare("SELECT count(*) AS n FROM http_cache").get()!.n, 0);
});

test("requests carry a time limit", async (t) => {
  const db = openDb(":memory:");
  let signal: AbortSignal | undefined;
  t.mock.method(globalThis, "fetch", async (_u: string, init: RequestInit) => ((signal = init.signal ?? undefined), new Response("{}")));
  await fetchJsonCached(db, "https://x.test/c");
  assert.ok(signal, "no AbortSignal passed to fetch");
});
