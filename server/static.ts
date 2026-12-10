// Serves the built client (dist/, from `vite build`) so `npm start` needs one port and no Vite.
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import type { ServerResponse } from "node:http";
import { ROOT } from "./config.ts";

export const CLIENT_DIR = join(ROOT, "dist");

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".json": "application/json",
  ".ico": "image/x-icon",
};

/** Sends a file from dist/; unknown paths get index.html (client-side screens). False when dist/ is missing. */
export async function serveClient(pathname: string, res: ServerResponse): Promise<boolean> {
  let rel: string;
  try {
    rel = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, "");
  } catch {
    return false; // malformed percent-encoding
  }
  const file = join(CLIENT_DIR, rel);
  if (!file.startsWith(CLIENT_DIR + sep) && file !== CLIENT_DIR) return false;
  const target = rel && extname(rel) ? file : join(CLIENT_DIR, "index.html");
  let body: Buffer;
  try {
    body = await readFile(target);
  } catch {
    return false;
  }
  res.writeHead(200, {
    "Content-Type": TYPES[extname(target)] ?? "application/octet-stream",
    // Vite puts content-hashed files under assets/, so they can be cached for good.
    "Cache-Control": target.includes(`${sep}assets${sep}`) ? "public, max-age=31536000, immutable" : "no-cache",
  });
  res.end(body);
  return true;
}
