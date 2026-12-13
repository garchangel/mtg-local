import { test } from "node:test";
import assert from "node:assert/strict";
import { hitOn, lastHitOn, mentions } from "./me";

test("hitOn reads damage and life loss for You and for a named player", () => {
  assert.deepEqual(hitOn("AI 2 deals 6 combat damage to You", "You"), { src: "AI 2", n: 6 });
  assert.deepEqual(hitOn("You lose 3 life (AI 4's Exsanguinate)", "You"), { src: "AI 4's Exsanguinate", n: 3 });
  assert.deepEqual(hitOn("AI 2 deals 6 damage to Player 3", "Player 3"), { src: "AI 2", n: 6 });
  assert.deepEqual(hitOn("Player 3 loses 3 life (AI 4's Exsanguinate)", "Player 3"), { src: "AI 4's Exsanguinate", n: 3 });
  assert.equal(hitOn("AI 2 deals 6 damage to Player 3", "Player 1"), null);
  assert.equal(hitOn("AI 2 deals 6 damage to Player 31", "Player 3"), null);
});

test("lastHitOn and mentions match the viewer, not the game loss line", () => {
  assert.equal(lastHitOn("AI 2 deals 6 damage to Player 3", "Player 3"), true);
  assert.equal(lastHitOn("Player 3 loses 2 life (Bitterblossom)", "Player 3"), true);
  assert.equal(lastHitOn("Player 3 loses the game", "Player 3"), false);
  assert.equal(lastHitOn("You lose the game", "You"), false);
  assert.equal(mentions("AI 2 destroys Player 3's Sol Ring", "Player 3"), true);
  assert.equal(mentions("AI 2 destroys your Sol Ring", "You"), true);
  assert.equal(mentions("AI 2 destroys Player 1's Sol Ring", "Player 3"), false);
});
