import { test } from "node:test";
import assert from "node:assert/strict";
import { sweep } from "./heartbeat.ts";

const sock = () => ({ pings: 0, dead: false, ping() { this.pings++; }, terminate() { this.dead = true; } });

test("a socket that never answered the last ping is terminated; one that did is pinged again", () => {
  const quiet = sock(), live = sock();
  const answered = new Set([live]);
  sweep([quiet, live], answered);
  assert.equal(quiet.dead, true);
  assert.equal(live.dead, false);
  assert.equal(live.pings, 1);
  assert.equal(answered.has(live), false, "must answer the new ping before the next sweep");
  sweep([live], answered);
  assert.equal(live.dead, true);
});
