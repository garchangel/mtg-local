import { test } from "node:test";
import assert from "node:assert/strict";
import { hasStop, toggleStop } from "./passing";
import { cuesFor } from "./sound";
import type { GameView } from "../shared/game-types";

test("ladder pips toggle per side and merge into AllTurns", () => {
  let s = toggleStop([], "End", true);
  assert.deepEqual(s, [{ phase: "End", scope: "OwnTurn" }]);
  s = toggleStop(s, "End", false);
  assert.deepEqual(s, [{ phase: "End", scope: "AllTurns" }]);
  s = toggleStop(s, "End", true);
  assert.deepEqual(s, [{ phase: "End", scope: "OpponentsTurns" }]);
  assert.ok(!hasStop(s, "End", true) && hasStop(s, "End", false));
  assert.deepEqual(toggleStop(s, "End", false), []);
});

const base = (o: Partial<GameView>): GameView => ({
  gameId: "g", viewer: 0, turn: 3, activePlayer: 1, priorityPlayer: 1, phase: "Main", cards: [], stack: [],
  players: [{ seat: 0, name: "You", isHuman: true, life: 40, poison: 0, commanderDamage: {}, handCount: 0, libraryCount: 0, graveyardCount: 0, exileCount: 0, lost: false, effects: [] }],
  waiting: { seat: 1, kind: "Priority", prompt: "" }, over: false, winner: null, ...o,
});

test("sound cues come from state changes", () => {
  assert.deepEqual(cuesFor(null, base({}), 0), []);
  assert.deepEqual(cuesFor(base({}), base({ turn: 4, activePlayer: 0 }), 0), ["your-turn"]);
  // Priority on an empty stack during someone else's turn is not worth a chime; a spell to answer is.
  assert.deepEqual(cuesFor(base({}), base({ waiting: { seat: 0, kind: "Priority", prompt: "" } }), 0), []);
  const spell = { id: 9, label: "Bolt", controller: 1 };
  assert.deepEqual(cuesFor(base({}), base({ stack: [spell], waiting: { seat: 0, kind: "Priority", prompt: "" } }), 0), ["decision", "cast"]);
  const hurt = base({ players: [{ ...base({}).players[0]!, life: 37 }] });
  assert.deepEqual(cuesFor(base({}), hurt, 0), ["damage"]);
  assert.deepEqual(cuesFor(base({}), base({ over: true }), 0), ["game-over"]);
});
