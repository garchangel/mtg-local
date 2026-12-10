import { fileURLToPath } from "node:url";
import { join } from "node:path";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const DATA_DIR = join(ROOT, "data");
export const DB_PATH = process.env.DB_PATH ?? join(DATA_DIR, "app.sqlite");
export const SCHEMA_PATH = join(ROOT, "db", "schema.sql");
export const IMAGE_DIR = join(DATA_DIR, "images");
export const ENGINE_DIR = process.env.ENGINE_DIR ?? join(ROOT, "engine");
export const PORT = Number(process.env.PORT ?? 5174);

// Scryfall and MTGJSON both ask clients to identify themselves.
export const HTTP_HEADERS = {
  "User-Agent": "mtg-commander-sim/0.0.1 (personal local project)",
  Accept: "application/json",
};

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Browser origins allowed to call the API (the Vite dev server, and this server when it serves the built app). Requests from any other site are refused. */
export const ALLOWED_ORIGINS = new Set(
  (process.env.ALLOWED_ORIGINS ?? `http://localhost:5173,http://127.0.0.1:5173,http://localhost:${PORT},http://127.0.0.1:${PORT}`)
    .split(",").map((o) => o.trim()),
);
