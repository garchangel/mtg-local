import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { panicLine, panicText, writeCrashReport } from "./crash-report.ts";

const hook = "panicked at crates/engine/src/game/ability_utils.rs:1145:17:\nassertion `left == right` failed: build_target_slots_labelled slot count diverged\n  left: 2\n right: 1\n\nStack:\n\nError\n    at __wbg_new (engine_wasm.js:2222:25)";

test("a panic keeps its location and message, not the JS stack", () => {
  const p = panicText(hook);
  assert.match(p, /^panicked at crates\/engine/);
  assert.match(p, /right: 1$/);
  assert.equal(panicLine(p), "assertion `left == right` failed: build_target_slots_labelled slot count diverged");
  assert.equal(panicLine(p, 20).length, 20);
  // take_last_panic_message puts the message on the location's line.
  assert.equal(panicLine("panicked at crates/a.rs:1145:17: assertion failed: x: y\n  left: 2"), "assertion failed: x: y");
});

test("a crash report is written as JSON under the crashes folder", () => {
  const dir = join(mkdtempSync(join(tmpdir(), "crash-")), "crashes");
  const path = writeCrashReport(dir, { at: "2026-12-27T06:05:00.123Z", gameId: "8be16079-e3ac", engine: "6d2b1e7", method: "aiAct",
    args: [1, "Medium", null], panic: panicText(hook), seats: [], patches: [], stateBefore: { turn: 26 }, stateTaken: "before" });
  assert.match(path, /2026-12-27T06-05-00-123Z-8be16079\.json$/);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")).stateBefore, { turn: 26 });
});
