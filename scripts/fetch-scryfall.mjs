// Downloads Scryfall bulk data to ./data. Bulk files are served from *.scryfall.io
// and are not rate limited; only the one api.scryfall.com call below is.
// Scryfall serves bulk data as gzipped JSON Lines (one card per line).
import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";

const type = process.argv[2] ?? "default_cards"; // or oracle_cards
const headers = {
  "User-Agent": "mtg-commander-sim/0.0.1 (personal local project)",
  Accept: "application/json",
};

const listRes = await fetch("https://api.scryfall.com/bulk-data", { headers });
if (!listRes.ok) throw new Error(`Scryfall bulk-data list failed: ${listRes.status}`);
const list = await listRes.json();
const entry = list.data.find((d) => d.type === type);
if (!entry) throw new Error(`No bulk type ${type}`);
const uri = entry.jsonl_download_uri ?? entry.download_uri;
if (!uri) throw new Error(`Bulk entry ${type} has no download URI: ${JSON.stringify(entry)}`);
const gz = uri.endsWith(".gz");

await mkdir("data", { recursive: true });
const out = `data/${type}.jsonl`;
const size = entry.compressed_size ?? entry.size;
console.log(`Downloading ${entry.name} (${(size / 1e6).toFixed(0)} MB${gz ? " gzipped" : ""}) -> ${out}`);
const res = await fetch(uri, { headers: { ...headers, Accept: "*/*" } });
if (!res.ok) throw new Error(`Download failed: ${res.status}`);
const body = Readable.fromWeb(res.body);
await (gz ? pipeline(body, createGunzip(), createWriteStream(out)) : pipeline(body, createWriteStream(out)));
console.log("Done. Cache again after 24h at the earliest.");
