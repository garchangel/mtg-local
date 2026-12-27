// Replays an engine crash report (data/crashes/*.json, written by the engine worker on a Rust panic):
// loads the saved state into a fresh engine and repeats the call that crashed. Use it to confirm a crash,
// to check that a card patch (server/engine/card-patches.ts) or a newer engine fixes it, or to attach the
// state to an upstream issue. Usage: npm run replay:crash [-- data/crashes/<file>.json]  (default: newest)
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR, ROOT } from "../server/config.ts";
import { PATCHES } from "../server/engine/card-patches.ts";
import { replayCrash } from "../server/engine/phase.ts";
import type { CrashReport } from "../server/engine/crash-report.ts";

const dir = join(DATA_DIR, "crashes");
const file = process.argv[2] ?? (() => {
  const all = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  if (!all.length) throw new Error(`no crash reports in ${dir}`);
  return join(dir, all.at(-1)!);
})();
const report = JSON.parse(readFileSync(file, "utf8")) as CrashReport;

console.log(`${file}\n  ${report.at}, game ${report.gameId}, engine ${report.engine}`);
console.log(`  call: ${report.method}(${report.args.map((a) => JSON.stringify(a)).join(", ")})`);
console.log(`  panic: ${report.panic.split("\n").join("\n         ")}`);
const engine = readFileSync(join(ROOT, "engine.version"), "utf8").trim();
if (engine !== report.engine) console.log(`  note: engine is now ${engine}`);
const now = PATCHES.map((p) => p.card);
if (now.join("|") !== report.patches.join("|")) console.log(`  note: card patches then [${report.patches.join("; ")}], now [${now.join("; ")}]`);
if (report.stateTaken === "after-crash") console.log("  note: state exported after the panic; it may hold a half-applied action");
if (report.stateBefore === null) {
  console.log("No saved state (no export worked); cannot replay.");
  process.exit(2);
}

const r = await replayCrash(report);
// AI moves search with some randomness, so an AI call that crashed once may take another path on replay.
console.log(r.crashed ? `Reproduced: ${r.message}` : `Not reproduced: ${r.message}`);
process.exit(r.crashed ? 1 : 0);
