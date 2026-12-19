// Downloads the prebuilt phase.rs engine for the commit in engine.version from this repo's GitHub release
// engine-<commit>, checks its SHA-256 and unpacks it into engine/. Public repo: no sign-in needed.
// Run: node scripts/fetch-engine.mjs   (ENGINE_REPO=owner/name to use a fork's releases)
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { run, sha256Ok } from "./lib/platform.mjs";

/** True when the engine is installed under `root`/engine. */
export async function fetchEngine(root) {
  const commit = readFileSync(join(root, "engine.version"), "utf8").trim();
  const name = `phase-engine-${commit}.tar.gz`;
  const url = `https://github.com/${process.env.ENGINE_REPO ?? "garchangel/mtg-local"}/releases/download/engine-${commit}`;
  const tmp = mkdtempSync(join(tmpdir(), "engine-"));
  try {
    let data, sum;
    try {
      const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(String(r.status)); return Buffer.from(await r.arrayBuffer()); };
      [data, sum] = await Promise.all([get(`${url}/${name}`), get(`${url}/${name}.sha256`)]);
    } catch {
      console.log(`  couldn't download the prebuilt engine ${commit} from ${url}`);
      return false;
    }
    if (!sha256Ok(data, sum.toString("utf8"))) {
      console.log("  checksum mismatch; not installing");
      return false;
    }
    const file = join(tmp, name);
    writeFileSync(file, data);
    mkdirSync(join(root, "engine"), { recursive: true });
    // Archive named relative to cwd: a GNU tar earlier on PATH would read "C:\..." as a remote host.
    if (run("tar", ["-xzf", name, "-C", join(root, "engine")], { cwd: tmp }) !== 0) {
      console.log("  couldn't unpack the engine download");
      return false;
    }
    console.log(`  prebuilt engine ${commit} installed`);
    return true;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit((await fetchEngine(fileURLToPath(new URL("..", import.meta.url)))) ? 0 : 1);
}
