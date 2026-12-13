import { test } from "node:test";
import assert from "node:assert/strict";
import { commanderNote, explainNow } from "./explain";
import type { GameView } from "../shared/game-types";

const view = (over: Partial<GameView>): GameView => ({ over: false, activePlayer: 0, phase: "Pre Combat Main", stack: [], waiting: { seat: 0, kind: "Priority", prompt: "Priority" }, ...over }) as GameView;

test("the note follows what is asked: a decision, the stack, your main phase, or nothing", () => {
  assert.match(explainNow(view({ waiting: { seat: 0, kind: "DeclareBlockers", prompt: "" } }), 0)!, /block one attacker/);
  assert.match(explainNow(view({ stack: [{ id: 1, controller: 1, label: "Shock", targets: [] }] }), 0)!, /newest on top/);
  assert.match(explainNow(view({}), 0)!, /one land per turn/);
  assert.equal(explainNow(view({ waiting: { seat: 2, kind: "Priority", prompt: "" }, activePlayer: 2 }), 0), null);
  assert.equal(explainNow(view({}), null), null, "spectators get no notes");
  const other = { waiting: { seat: 2, kind: "Priority", prompt: "" }, activePlayer: 2 };
  assert.equal(explainNow(view({ ...other, phase: "Pre Combat Main" }), 0), null, "a main phase is not combat");
  assert.match(explainNow(view({ ...other, phase: "Declare Attackers" }), 0)!, /unblocked attackers/);
});

test("commander hover: one line for experts, the rules when explaining", () => {
  assert.equal(commanderNote("Your", 4, true, false), "Your commander; its next cast from the command zone costs 4 more mana");
  assert.match(commanderNote("AI 2's", 0, true, true), /no extra mana\. A commander is cast from the command zone/);
});
