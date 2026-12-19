// Smoke test for CI: starts the live server (scripts/live.mjs) on PORT (default 5199), waits for / to answer
// 200, stops it, and checks the port is free again. Exit 0 on success, 1 with the reason otherwise.
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const port = process.env.PORT ?? "5199";
const page = `http://127.0.0.1:${port}/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const status = async () => { try { return (await fetch(page, { signal: AbortSignal.timeout(2000) })).status; } catch { return 0; } };

if (await status()) {
  console.error(`smoke: port ${port} is already in use`);
  process.exit(1);
}
const server = spawn(process.execPath, ["scripts/live.mjs"], { cwd: root, stdio: "inherit", env: { ...process.env, PORT: port } });
let exited = false;
server.on("exit", () => { exited = true; });

let ok = false;
for (let i = 0; i < 120 && !exited; i++) {
  if ((await status()) === 200) { ok = true; break; }
  await sleep(1000);
}
// Windows doesn't pass a stop on to child processes (closing the console window does, for players): end the tree.
if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
else server.kill();
if (!ok) {
  console.error(exited ? "smoke: the live server exited before serving the page" : `smoke: no 200 from ${page} within 120 s`);
  process.exit(1);
}
for (let i = 0; i < 10; i++) {
  if (!(await status())) { console.log(`smoke: served ${page}, stopped, port free`); process.exit(0); }
  await sleep(1000);
}
console.error(`smoke: ${page} still answers after the server was stopped`);
process.exit(1);
