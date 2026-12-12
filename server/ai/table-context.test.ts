import { test } from "node:test";
import assert from "node:assert/strict";
import { tableContext } from "./table-context.ts";
import type { LogEntry } from "../engine/adapter.ts";

let seq = 0;
const e = (seat: number | null, text: string, source: LogEntry["source"] = "engine"): LogEntry => ({ seq: seq++, seat, text, source });

test("tableContext summarizes attacks, the current turn, talk and grudges", () => {
  const names = ["You", "AI 2", "AI 3"];
  const log = [
    e(1, "Turn 1 — AI 2"),
    e(1, "Gudul Lurker attacks You"),
    e(1, "\"Nothing personal.\"", "llm"),
    e(2, "Turn 2 — AI 3"),
    e(null, "Upkeep"),
    e(2, "Stratus Dancer attacks AI 2"),
    e(2, "Fathom Seer is destroyed"),
    e(1, "AI 2 agrees: Pass. Nothing to do.", "llm"),
    e(0, "\"Watch your back, AI 3.\"", "llm"),
    e(1, "Turn 3 — AI 2"),
    e(1, "Gudul Lurker and Echo Tracer attack AI 3"),
    e(2, "\"Really?\"", "llm"),
  ];
  const c = tableContext(log, names, 1, "Aggressive.");
  assert.match(c.game, /^Turn 3\./);
  assert.match(c.game, /AI 2 \(you\) attacked You \(the human\) 1x; AI 3 attacked AI 2 \(you\) 1x; AI 2 \(you\) attacked AI 3 1x/);
  assert.match(c.game, /T2: Fathom Seer is destroyed/);
  assert.equal(c.turn, "Turn 3 (your turn):\nGudul Lurker and Echo Tracer attack AI 3\nAI 3 said \"Really?\"");
  assert.match(c.strategy, /You are AI 2\. In the log, "You" is the human player\. Style: Aggressive\./);
  assert.match(c.strategy, /Has attacked you most: AI 3, 1x/);
  assert.match(c.strategy, /Your recent lines \(do not repeat them\): "Nothing personal\."/);
  assert.doesNotMatch(c.strategy, /agrees/);
});
