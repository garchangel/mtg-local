import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { networkInterfaces } from "node:os";
import { LAN, lanOrigins } from "./lan.ts";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const DATA_DIR = join(ROOT, "data");
export const DB_PATH = process.env.DB_PATH ?? join(DATA_DIR, "app.sqlite");
export const SCHEMA_PATH = join(ROOT, "db", "schema.sql");
export const IMAGE_DIR = join(DATA_DIR, "images");
export const ENGINE_DIR = process.env.ENGINE_DIR ?? join(ROOT, "engine");
/** 5174 is the live server (npm start); the dev scripts default to 5176 so a restart never hits a live game. */
export const DEV_PORT = 5176;
export const PORT = Number(process.env.PORT ?? (process.env.npm_lifecycle_event?.startsWith("dev") ? DEV_PORT : 5174));

// Scryfall and MTGJSON both ask clients to identify themselves.
export const HTTP_HEADERS = {
  "User-Agent": "mtg-commander-sim/0.0.1 (personal local project)",
  Accept: "application/json",
};

export const DAY_MS = 24 * 60 * 60 * 1000;
/** Outside requests give up after this; Node's fetch would otherwise wait up to 5 minutes on a stalled connection. */
export const FETCH_TIMEOUT_MS = 15_000;

/** Browser origins allowed to call the API (the Vite dev server, and this server when it serves the built app). Requests from any other site are refused. */
export const ALLOWED_ORIGINS = new Set(
  (process.env.ALLOWED_ORIGINS ?? `http://commander.localhost:5173,http://localhost:5173,http://127.0.0.1:5173,http://commander.localhost:${PORT},http://localhost:${PORT},http://127.0.0.1:${PORT}`)
    .split(",").map((o) => o.trim())
    .concat(LAN ? lanOrigins(PORT, networkInterfaces()) : []),
);
