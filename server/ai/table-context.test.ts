import { test } from "node:test";
import assert from "node:assert/strict";
import { publicSituation, tableContext, talkProblem } from "./table-context.ts";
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
    e(1, "Echo Tracer is destroyed"),
    e(2, "\"Really?\"", "llm"),
  ];
  const c = tableContext(log, names, 1, "Aggressive.");
  // The board's first line has the turn number; this turn's big moments show under "This turn" only.
  assert.doesNotMatch(c.game, /^Turn|T3: Echo Tracer/);
  assert.match(c.game, /AI 2 \(you\) attacked You \(the human\) 1x; AI 3 attacked AI 2 \(you\) 1x; AI 2 \(you\) attacked AI 3 1x/);
  assert.match(c.game, /T2: Fathom Seer is destroyed/);
  assert.equal(c.turn, "Turn 3 (your turn):\nGudul Lurker and Echo Tracer attack AI 3\nEcho Tracer is destroyed\nAI 3 said \"Really?\"");
  assert.match(c.strategy, /You are AI 2\. In the log, "You" is the human player\. Style: Aggressive\./);
  assert.match(c.strategy, /Has attacked you most: AI 3, 1x/);
  assert.match(c.strategy, /Your recent lines \(do not repeat them\): "Nothing personal\."/);
  assert.doesNotMatch(c.strategy, /agrees/);
});

test("talk never names a card only in hand, or a seat that is not at the table", () => {
  const board = "Turn 13, Main, active player: AI 3.\nYou: life 40, hand 5\nAI 2: life 38, hand 6\nAI 3 (you): life 40, hand 4; other: Sol Ring\nAI 4: eliminated.\nYour hand: Throne of the High City, Sol Ring";
  assert.equal(publicSituation(board).includes("Throne"), false);
  assert.match(talkProblem("Throne of the High City is coming down soon.", board)!, /card in hand/);
  assert.equal(talkProblem("My Sol Ring keeps me ahead of AI 2.", board), null, "a card also on the battlefield is public");
  assert.match(talkProblem("AI 1 is wide open.", board)!, /not at the table \(AI 1\)/);
  assert.equal(talkProblem("AI 4 is out, so I'm coming for You next.", board), null);
});

test("tableContext lets AI seats hear what a human player said", () => {
  const c = tableContext([e(1, "Turn 3 — Mae"), e(0, "\"Leave my dragons alone.\"", "player")], ["You", "Mae", "Otto"], 2, "Calm");
  assert.match(c.turn, /You said "Leave my dragons alone\."/);
});
