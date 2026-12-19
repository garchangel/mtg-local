// Runs the Vite dev server and the local API server together.
import { spawn } from "node:child_process";

// Node runs the tools' own entry points: no npm or npx, so no shell needed on Windows.
const procs = [
  spawn(process.execPath, ["node_modules/tsx/dist/cli.mjs", "watch", "server/index.ts"], { stdio: "inherit" }),
  spawn(process.execPath, ["node_modules/vite/bin/vite.js"], { stdio: "inherit" }),
];
const stop = () => procs.forEach((p) => p.kill());
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
procs.forEach((p) => p.on("exit", stop));
