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
  return d;
}

export function getDb(): DatabaseSync {
  db ??= openDb();
  return db;
}
