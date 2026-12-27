// Engine crashes (a Rust panic inside the WASM engine). The engine is unusable after one, so the worker
// records what it can for a troubleshooter: the panic, the call that caused it, and the state before it.
// Replay a report with scripts/replay-crash.mts (docs/engine-phase.md, "Engine crashes").
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface CrashReport {
  at: string;
  gameId: string;
  /** engine.version of the build that crashed. */
  engine: string;
  /** Worker method and its arguments (e.g. aiAct [seat, difficulty, optionId]). */
  method: string;
  args: unknown[];
  panic: string;
  seats: { name: string; human: boolean; commander: string[] }[];
  /** Card patches applied at load (card-patches.ts); a replay uses the current ones and notes a difference. */
  patches: string[];
  /** export_game_state_json(); null when no export worked. */
  stateBefore: unknown;
  /** "before": saved before the call (replayable). "after-crash": exported after the panic, so it may hold a
   *  half-applied action. "none": nothing could be exported. */
  stateTaken: "before" | "after-crash" | "none";
}

/**
 * The panic's location and message without the JS stack console_error_panic_hook appends.
 * "panicked at a.rs:1:2:\nassertion failed: x\n  left: 2\n right: 1\n\nStack:..." -> first lines.
 */
export function panicText(consoleText: string): string {
  return consoleText.split(/\n\s*\nStack:/)[0]!.trim();
}

/** One line for players: the panic message without the source location, cut to `max` characters. */
export function panicLine(panic: string, max = 200): string {
  // The location ends in line:column: and is followed by a newline (console hook) or a space (take_last_panic_message).
  const msg = panic.replace(/^panicked at \S+:\d+:\d+:\s*/, "").split("\n")[0]!.trim() || panic.split("\n")[0]!;
  return msg.length > max ? `${msg.slice(0, max - 3)}...` : msg;
}

/** Writes the report under `dir` and returns its path. */
export function writeCrashReport(dir: string, r: CrashReport): string {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${r.at.replace(/[:.]/g, "-")}-${r.gameId.slice(0, 8)}.json`);
  writeFileSync(path, JSON.stringify(r));
  return path;
}
