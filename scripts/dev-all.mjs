// Runs the Vite dev server and the local API server together.
import { spawn } from "node:child_process";

// Node runs the tools' own entry points: no npm or npx, so no shell needed on Windows. Without npm the
// server can't tell it is a dev run, so the dev port (server/config.ts DEV_PORT) is passed to both.
const env = { ...process.env, PORT: process.env.PORT ?? "5176" };
const procs = [
  spawn(process.execPath, ["node_modules/tsx/dist/cli.mjs", "watch", "server/index.ts"], { stdio: "inherit", env }),
  spawn(process.execPath, ["node_modules/vite/bin/vite.js"], { stdio: "inherit", env }),
];
const stop = () => procs.forEach((p) => p.kill());
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
procs.forEach((p) => p.on("exit", stop));
