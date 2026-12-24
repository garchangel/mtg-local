// Card images: served from data/images if cached, else fetched once from
// Scryfall's image CDN (cards.scryfall.io) and stored. Images are served as-is:
// never cropped, resized or watermarked.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { FETCH_TIMEOUT_MS, HTTP_HEADERS, IMAGE_DIR } from "../config.ts";

export const SIZES = ["small", "normal", "large", "png", "art_crop", "border_crop"] as const;
export type ImageSize = (typeof SIZES)[number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_CONCURRENT = 4;
let active = 0;
const waiting: (() => void)[] = [];
const inflight = new Map<string, Promise<Buffer>>();

async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

function imageUrl(db: DatabaseSync, id: string, size: ImageSize, face: number): string | undefined {
  // card_prints: printings the art picker fetched that the card data lacks (docs/adr/0019).
  const row = db.prepare("SELECT raw FROM cards WHERE scryfall_id = ? UNION ALL SELECT raw FROM card_prints WHERE scryfall_id = ? LIMIT 1").get(id, id) as { raw: string } | undefined;
  if (!row) return undefined;
  const c = JSON.parse(row.raw) as {
    image_uris?: Record<string, string>;
    card_faces?: { image_uris?: Record<string, string> }[];
  };
  // Rooms, split and adventure cards print both halves on one image, so their second half uses it.
  const uris = (face > 0 && c.card_faces?.[face]?.image_uris) || c.image_uris || c.card_faces?.[0]?.image_uris;
  return uris?.[size];
}

export function contentType(size: ImageSize): string {
  return size === "png" ? "image/png" : "image/jpeg";
}

export async function getImage(db: DatabaseSync, id: string, size: ImageSize, face = 0): Promise<Buffer | null> {
  if (!UUID.test(id) || !SIZES.includes(size) || face < 0 || face > 1) return null;
  const ext = size === "png" ? "png" : "jpg";
  const file = join(IMAGE_DIR, size, `${id}${face ? `-${face}` : ""}.${ext}`);
  try {
    return await readFile(file);
  } catch {
    // not cached yet
  }
  const key = `${id}/${size}/${face}`;
  const pending = inflight.get(key);
  if (pending) return pending;

  const url = imageUrl(db, id, size, face);
  if (!url) return null;
  const p = slot(async () => {
    const res = await fetch(url, { headers: { "User-Agent": HTTP_HEADERS["User-Agent"], Accept: "image/*" }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`image ${url}: ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    await mkdir(join(IMAGE_DIR, size), { recursive: true });
    await writeFile(`${file}.tmp`, buf);
    await rename(`${file}.tmp`, file);
    return buf;
  }).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}
