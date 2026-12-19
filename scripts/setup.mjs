// Setup for a fresh clone, and catch-up after a git pull (the launcher runs it on every start): checks
// prerequisites, installs packages, downloads card data, and gets the rules engine. Finished steps are skipped.
// Node built-ins only: this runs before npm ci.
//
//   npm run setup            full setup
//   npm run setup -- --check only check prerequisites
//   REFRESH=1 npm run setup  re-download Scryfall data and re-import cards
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchEngine } from "./fetch-engine.mjs";
import { has, nodeOk, npmCmd, run } from "./lib/platform.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
process.chdir(root);
const win = process.platform === "win32";

console.log("Checking prerequisites");
let ok = true;
for (const [cmd, why] of [["node", "Node.js 22.13 or newer: https://nodejs.org"], ["npm", "ships with Node.js"], ["git", "https://git-scm.com"]]) {
  if (has(cmd)) console.log(`  ok       ${cmd}`);
  else { console.log(`  MISSING  ${cmd}  (${why})`); ok = false; }
}
// Only a source build of the engine needs these, and Windows always downloads it.
if (!win) for (const opt of ["rustup", "jq"]) console.log(`  ${has(opt) ? "ok      " : "optional"} ${opt}`);
if (!nodeOk(process.versions.node)) {
  console.log(`  Node v${process.versions.node} is too old; need 22.13 or newer.`);
  ok = false;
}
if (!ok) {
  console.log("Install the missing tools above, then rerun npm run setup.");
  process.exit(1);
}
if (process.argv[2] === "--check") {
  console.log("All prerequisites found.");
  process.exit(0);
}

const step = (code) => { if (code !== 0) process.exit(code); };

console.log("\n[1/4] npm packages");
const locked = (f) => {
  try { const p = JSON.parse(readFileSync(f, "utf8")).packages; delete p[""]; return JSON.stringify(p); } catch { return null; }
};
const stamp = join("node_modules", ".installed-lock");
if (existsSync(stamp) && locked("package-lock.json") === locked(stamp)) console.log("  up to date");
else { step(run(npmCmd, ["ci"])); copyFileSync("package-lock.json", stamp); }

const cardData = process.env.CARD_DATA ?? "oracle_cards";
// A child node, so node:sqlite's experimental warning (Node 22) stays out of the output.
const count = spawnSync(process.execPath, ["-e", `
  const { DatabaseSync } = require("node:sqlite");
  try { console.log(new DatabaseSync("data/app.sqlite").prepare("SELECT count(*) n FROM cards").get().n); }
  catch { console.log(0); }`], { encoding: "utf8" });
const cards = Number(count.stdout?.trim()) || 0;
console.log(`\n[2/4] Scryfall card data (${cardData})`);
if (cards >= 1000 && process.env.REFRESH !== "1") {
  console.log(`  ${cards} cards already imported; skipping (REFRESH=1 to update)`);
} else {
  step(run(npmCmd, ["run", "fetch:scryfall", "--", cardData]));
  console.log("\n[3/4] Import cards into data/app.sqlite");
  step(run(npmCmd, ["run", "import:cards", "--", cardData]));
  rmSync(join("data", `${cardData}.jsonl`), { force: true });
}

console.log("\n[4/4] phase.rs rules engine");
const want = readFileSync("engine.version", "utf8").trim();
const gitHave = spawnSync("git", ["-C", "engine/phase", "rev-parse", "--short=7", "HEAD"], { encoding: "utf8" });
const have = existsSync("engine/build/VERSION") ? readFileSync("engine/build/VERSION", "utf8").trim() : gitHave.status === 0 ? gitHave.stdout.trim() : "";
if (existsSync("engine/build/engine_wasm.js") && existsSync("engine/phase/client/public/card-data.json") && have === want) {
  console.log(`  engine ${want} present; skipping (delete the engine folder to reinstall)`);
} else if (process.env.BUILD_ENGINE !== "1" && (await fetchEngine(root))) {
  // installed
} else if (win) {
  console.log("  Couldn't download the prebuilt engine. Check the internet connection and run this again.");
  process.exit(1);
} else {
  console.log("  Building from source instead (20+ minutes, ~15 GB disk; needs rustup and jq).");
  if (!has("rustup") || !has("jq")) {
    console.log("  Install rustup (https://rustup.rs) and jq, then rerun; or check https://github.com/garchangel/mtg-local/releases opens.");
    process.exit(1);
  }
  step(run(npmCmd, ["run", "build:engine"]));
}

if (process.env.COMMANDER_LAUNCH !== "1") {
  console.log(win
    ? "\nSetup done. Start the game with Commander.cmd or the MTG Commander desktop icon."
    : "\nSetup done. Start the game with ./commander (macOS: double-click Commander.command).");
}
