// Starts the game: offers new changes from GitHub, catches up packages, card data and the engine
// (scripts/setup.mjs skips what is current), starts the live server and opens the browser.
// Ctrl+C or closing the window stops it. Node built-ins only: this runs before npm ci.
// Started by ./commander (macOS, Linux), Commander.command (macOS double-click), Commander.cmd (Windows).
//
//   launch.mjs              ask before updating
//   launch.mjs --update     update without asking
//   launch.mjs --no-update  start the current version
import { spawn, spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { has, openCommand, run } from "./lib/platform.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
process.chdir(root);
const self = fileURLToPath(import.meta.url);
const port = process.env.PORT ?? "5174";
const url = `http://commander.localhost:${port}`;

const flag = process.argv[2] ?? "";
let mode = "ask";
if (flag === "--update") mode = "yes";
else if (flag === "--no-update") mode = "no";
else if (flag === "-h" || flag === "--help") {
  console.log("Starts the game: offers updates, catches up setup, starts the live server and opens the browser.\n\n"
    + "  --update     update without asking\n  --no-update  start the current version");
  process.exit(0);
} else if (flag) {
  console.log(`Unknown option: ${flag} (see --help)`);
  process.exit(2);
}

function openUrl() {
  const c = openCommand(process.platform, url, has);
  if (!c) return console.log(`Open ${url} in your browser.`);
  spawn(c.cmd, c.args, { stdio: "ignore", detached: true, windowsHide: true }).on("error", () => console.log(`Open ${url} in your browser.`)).unref();
}

async function up() {
  try { await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(2000) }); return true; } catch { return false; }
}

const git = (...args) => spawnSync("git", args, { encoding: "utf8", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });

async function update() {
  if (mode === "no" || git("rev-parse", "--abbrev-ref", "@{u}").status !== 0) return;
  console.log("Checking for updates");
  // A timeout, so a captive portal or half-working network delays the game by seconds, not minutes.
  if (spawnSync("git", ["fetch", "--quiet"], { timeout: 20000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }).status !== 0) return console.log("  Can't reach GitHub; starting the current version.");
  const behind = Number(git("rev-list", "--count", "HEAD..@{u}").stdout.trim()) || 0;
  if (!behind) return console.log("  Up to date.");
  console.log(`  ${behind} new change(s):`);
  console.log(git("log", "-10", "--format=    %s", "HEAD..@{u}").stdout.trimEnd());
  if (mode === "ask") {
    // No terminal to ask (a launcher with no console): don't update unasked.
    if (!process.stdin.isTTY) return;
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const a = (await rl.question("  Update now? [Y/n] ")).trim();
    rl.close();
    if (/^n(o)?$/i.test(a)) return;
  }
  // Already fetched: the update itself is local (what git pull --ff-only does after its fetch).
  if (git("merge", "--ff-only", "--quiet", "@{u}").status === 0) {
    // The new launcher may differ from this one: run it.
    process.exit(run(process.execPath, [self, "--no-update"]));
  }
  console.log("  Couldn't update (local edits in the way, or another branch); starting the current version.");
}

if (await up()) {
  console.log(`The game is already running; opening ${url}`);
  openUrl();
  process.exit(0);
}

await update();

console.log("");
if (run(process.execPath, ["scripts/setup.mjs"], { env: { ...process.env, COMMANDER_LAUNCH: "1" } }) !== 0) {
  console.log("Setup failed; see above.");
  process.exit(1);
}

let tries = 0;
const poll = setInterval(async () => {
  if (++tries > 300) return clearInterval(poll);
  if (await up()) { clearInterval(poll); openUrl(); }
}, 1000);
poll.unref();

console.log(`\nStarting the game at ${url} (Ctrl+C or close this window to stop).`);
const server = spawn(process.execPath, ["scripts/live.mjs"], { stdio: "inherit" });
const stop = () => server.kill();
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
server.on("exit", (code) => process.exit(code ?? 0));
