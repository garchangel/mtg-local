import { test } from "node:test";
import assert from "node:assert/strict";
import { claimSeat, undoAllowed } from "./seats.ts";

test("a free human seat is claimed, a held one is refused, a released one is reclaimed", () => {
  const c = new Map<string, number | null>();
  assert.equal(claimSeat(c, [0, 2], "a", 2, false), 2);
  c.set("a", 2);
  assert.throws(() => claimSeat(c, [0, 2], "b", 2, false), /Seat 3 is taken by another player/);
  c.delete("a");
  assert.equal(claimSeat(c, [0, 2], "b", 2, false), 2);
});

test("the socket already holding a seat may claim it again", () => {
  const c = new Map<string, number | null>([["a", 2]]);
  assert.equal(claimSeat(c, [0, 2], "a", 2, false), 2);
});

test("guests never spectate; the host keeps Watch for games with at most one human", () => {
  assert.throws(() => claimSeat(new Map(), [0, 2], "a", 1, false), /No open seat to join in this game/);
  assert.throws(() => claimSeat(new Map(), [], "a", null, false), /No open seat/);
  assert.equal(claimSeat(new Map(), [], "a", null, true), null);
  assert.equal(claimSeat(new Map(), [0], "a", null, true), null);
  assert.throws(() => claimSeat(new Map(), [0, 1], "a", null, true), /No open seat/);
});

test("the first human seat is the host's: other machines can't take it, even while it is free", () => {
  assert.throws(() => claimSeat(new Map(), [0, 2], "a", 0, false), /Seat 1 is the host's seat/);
  assert.throws(() => claimSeat(new Map(), [0], "a", 0, false), /Seat 1 is the host's seat/);
  assert.equal(claimSeat(new Map(), [0, 2], "a", 0, true), 0);
  assert.equal(claimSeat(new Map(), [0, 2], "a", 2, false), 2);
});

test("undo only with a single human", () => {
  assert.equal(undoAllowed([0]), true);
  assert.equal(undoAllowed([]), true);
  assert.equal(undoAllowed([0, 1]), false);
});
