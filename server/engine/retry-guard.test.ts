import { test } from "node:test";
import assert from "node:assert/strict";
import { giveUp, noteTry, retrying, type Tries } from "./retry-guard.ts";

const cast = { type: "CastSpell", data: { object_id: 7 } };
const board = (pool: number, tapped = false) => ({
  turn_number: 3, phase: "PreCombatMain", stack: [],
  players: [{ life: 40, hand: [1], library: [2], graveyard: [], mana_pool: { mana: Array(pool).fill({ color: "Red" }) } }],
  objects: { 5: { id: 5, zone: "Battlefield", tapped } },
});

test("a seat passes after starting the same spell twice from the same spot", () => {
  const tries: Tries = new Map();
  const st = board(0);
  noteTry(tries, 0, st, cast);
  assert.equal(retrying(tries, 0, st, cast), false, "one try is not a loop");
  noteTry(tries, 0, st, cast);
  assert.equal(retrying(tries, 0, st, cast), true);
  assert.equal(retrying(tries, 0, st, { ...cast, data: { object_id: 8 } }), false, "another spell is fine");
  assert.equal(retrying(tries, 1, st, cast), false, "another seat is fine");
  assert.equal(retrying(tries, 0, st, { type: "PassPriority" }), false, "passing is never blocked");
});

test("any progress starts the count again, including spending floating mana", () => {
  const tries: Tries = new Map();
  const pump = { type: "ActivateAbility", data: { source_id: 5, ability_index: 0 } };
  noteTry(tries, 0, board(3), pump);
  noteTry(tries, 0, board(2), pump);
  noteTry(tries, 0, board(1), pump);
  assert.equal(retrying(tries, 0, board(1), pump), false, "each pump spent mana from the pool");
  noteTry(tries, 0, board(1), pump);
  assert.equal(retrying(tries, 0, board(1), pump), true);
  assert.equal(retrying(tries, 0, board(1, true), pump), false, "a tapped permanent is a new spot");
});

test("an attack that keeps coming back (a tax it cannot pay, declined) is caught like a spell", () => {
  const tries: Tries = new Map();
  const st = board(0);
  const attack = { type: "DeclareAttackers", data: { attacks: [[5, { type: "Player", data: 0 }]], bands: [] } };
  for (let i = 0; i < 2; i++) {
    assert.equal(retrying(tries, 1, st, attack), false);
    noteTry(tries, 1, st, attack);
  }
  assert.equal(retrying(tries, 1, st, attack), true);
});

test("giving up: pass for a spell, no attack or no blocks for a declaration", () => {
  const pass = { type: "PassPriority" };
  const noAttack = { type: "DeclareAttackers", data: { attacks: [], bands: [] } };
  assert.equal(giveUp(cast, [cast, pass]), pass);
  assert.equal(giveUp({ type: "DeclareAttackers", data: { attacks: [[5, {}]], bands: [] } }, [noAttack]), noAttack);
  assert.deepEqual(giveUp({ type: "DeclareAttackers", data: { attacks: [[5, {}]] } }, []), noAttack);
  assert.deepEqual(giveUp({ type: "DeclareBlockers", data: { assignments: [[6, 5]] } }, []), { type: "DeclareBlockers", data: { assignments: [] } });
  assert.equal(giveUp(cast, []), undefined);
});
