// Shows each card patch (server/engine/card-patches.ts) against the local engine data and upstream:
// whether it still applies, its upstream issue's state, and with --latest whether phase.rs's newest card data
// still has the bug (about 100 MB download). Gone upstream: test the card without the patch, then drop it.
//   node --import tsx scripts/check-engine-patches.mts [--latest]
import { existsSync, readFileSync } from "node:fs";
import { CARD_DATA } from "../server/engine/phase.ts";
import { PATCHES, patchCardData } from "../server/engine/card-patches.ts";

const UA = { "User-Agent": "mtg-commander-sim (card patch check)", Accept: "application/json" };
const local = existsSync(CARD_DATA) ? patchCardData(readFileSync(CARD_DATA, "utf8")) : null;

let latest: ReturnType<typeof patchCardData> | null = null;
if (process.argv.includes("--latest")) {
  const meta = await (await fetch("https://data.phase-rs.dev/card-data-meta.json", { headers: UA })).json() as { data_filename?: string };
  if (!/^card-data-[0-9a-f]{16}\.json$/.test(meta.data_filename ?? "")) throw new Error("unexpected card-data-meta.json");
  latest = patchCardData(await (await fetch(`https://data.phase-rs.dev/${meta.data_filename}`, { headers: UA })).text());
}

for (const p of PATCHES) {
  const lines = [`${p.card}: ${p.why}`];
  lines.push(`  local engine data: ${!local ? "not built" : local.applied.includes(p.card) ? "patched" : "bug gone, patch skipped: test the card, then drop the patch"}`);
  if (latest) lines.push(`  newest upstream data: ${latest.applied.includes(p.card) ? "still broken, patch needed" : "bug gone: update the engine, then drop the patch"}`);
  const issue = p.upstream?.match(/github\.com\/([^/]+\/[^/]+)\/issues\/(\d+)/);
  if (issue) {
    const res = await fetch(`https://api.github.com/repos/${issue[1]}/issues/${issue[2]}`, { headers: UA });
    const state = res.ok ? ((await res.json()) as { state: string }).state : `lookup failed (${res.status})`;
    lines.push(`  upstream: ${p.upstream} (${state})`);
  } else lines.push("  upstream: no issue filed");
  console.log(lines.join("\n"));
}
