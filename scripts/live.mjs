// Live server: runs a frozen copy of the app from .live/, so edits in the working tree (and the
// dev server's restarts) never touch a game in progress. Run it again to pick up new changes.
import { cpSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { createConnection } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const live = join(root, ".live");
const port = Number(process.env.PORT ?? 5174);

const inUse = await new Promise((resolve) => {
  const s = createConnection({ port, host: "127.0.0.1" }, () => { s.destroy(); resolve(true); });
  s.on("error", () => resolve(false));
});
if (inUse) {
  // Replacing .live under a running server would change its next game's engine worker.
  console.error(`Port ${port} is in use (a live server already running?). Stop it first, then run npm start again.`);
  process.exit(1);
}

rmSync(live, { recursive: true, force: true });
mkdirSync(live);
for (const f of ["server", "src", "config", "db", "index.html", "vite.config.ts", "tsconfig.json", "tsconfig.server.json", "package.json"]) {
  cpSync(join(root, f), join(live, f), { recursive: true });
}
// Shared, not copied: packages, the engine build, and data (card database, decks, image cache).
for (const f of ["node_modules", "engine", "data"]) symlinkSync(join(root, f), join(live, f), "dir");

const npx = process.platform === "win32" ? "npx.cmd" : "npx";
if (spawnSync(npx, ["vite", "build", "--logLevel", "warn"], { cwd: live, stdio: "inherit" }).status !== 0) process.exit(1);
console.log(`Live copy in .live/. Edits to the working tree don't affect it until npm start runs again.`);
const server = spawn(npx, ["tsx", "server/index.ts"], { cwd: live, stdio: "inherit", env: { ...process.env, PORT: String(port) } });
const stop = () => server.kill();
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
server.on("exit", (code) => process.exit(code ?? 0));
