// Helpers for the launcher, setup and engine download. Node built-ins only: these run before npm ci.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, rmSync, unlinkSync } from "node:fs";
import { delimiter, join } from "node:path";

/** Node 22.13 or newer (node:sqlite without a flag). */
export function nodeOk(version) {
  const [a, b] = version.split(".").map(Number);
  return a > 22 || (a === 22 && b >= 13);
}

/** The command that opens `url` in the default browser, or null when this system has none. */
export function openCommand(platform, url, has) {
  if (platform === "darwin") return { cmd: "open", args: [url] };
  // start's first quoted argument is the window title. Node quotes an empty argument as "", the empty title;
  // a literal "\"\"" would reach cmd as "\"\"" and break the line.
  if (platform === "win32") return { cmd: "cmd", args: ["/c", "start", "", url] };
  for (const cmd of ["wslview", "xdg-open"]) if (has(cmd)) return { cmd, args: [url] };
  return null;
}

/** A directory link type that needs no admin rights or Developer Mode on Windows. */
export function linkType(platform) {
  return platform === "win32" ? "junction" : "dir";
}

/** True when `data` hashes to the first field of a `shasum -a 256` line. */
export function sha256Ok(data, sumFile) {
  const want = sumFile.trim().split(/\s+/)[0]?.toLowerCase();
  return !!want && createHash("sha256").update(data).digest("hex") === want;
}

/** True when `cmd` is on PATH (with PATHEXT on Windows). Runs nothing. */
export function has(cmd) {
  const exts = process.platform === "win32" ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";") : [""];
  return (process.env.PATH ?? "").split(delimiter).some((dir) => dir && exts.some((e) => existsSync(join(dir, cmd + e))));
}

export const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";

/** Runs a command with the console attached; returns its exit status (1 when it could not start). */
export function run(cmd, args, opts = {}) {
  // Node refuses to spawn a .cmd without a shell on Windows; these arguments are our own, never user text.
  const shell = process.platform === "win32" && /\.(cmd|bat)$/i.test(cmd);
  const r = spawnSync(cmd, args, { stdio: "inherit", shell, ...opts });
  return r.error ? 1 : (r.status ?? 1);
}

/**
 * Deletes the live copy. Its links (node_modules, data: junctions on Windows) are unlinked first, so a
 * recursive delete can never walk into the real data folder with the player's decks.
 */
export function clearLive(live) {
  if (!existsSync(live)) return;
  for (const f of readdirSync(live)) {
    const p = join(live, f);
    if (lstatSync(p).isSymbolicLink()) unlinkSync(p);
  }
  // Retries: Windows Defender briefly locks freshly built files.
  rmSync(live, { recursive: true, force: true, maxRetries: 5 });
}
