import { test } from "node:test";
import assert from "node:assert/strict";
import { playerEffects } from "./effects.ts";

const names: Record<number, string> = { 5: "Sméagol, Helpful Guide" };
const name = (id: number) => names[id] ?? `#${id}`;
const art = (oracle: string) => (oracle === "chandra-oracle" ? "chandra-art" : undefined);
const kinds = (st: object, seat = 0) => playerEffects(st, seat, name, art);

test("the Ring shows its level, the bearer and what the bearer has so far", () => {
  const [ring] = kinds({ players: [{ id: 0 }], ring_level: { "0": 2 }, ring_tempt_count: { "0": 2 }, ring_bearer: { "0": 5 } });
  assert.equal(ring!.label, "Ring 2");
  assert.equal(ring!.sourceId, 5);
  assert.match(ring!.detail, /level 2 of 4 \(tempted 2 times\)\. Ring-bearer: Sméagol, Helpful Guide\./);
  assert.match(ring!.detail, /legendary.*When it attacks/);
  assert.doesNotMatch(ring!.detail, /sacrifices/);
  assert.deepEqual(kinds({ players: [{ id: 0 }], ring_level: [[1, 3]] }), [], "another player's Ring is not ours");
});

test("identical emblems group with a count and use the source card's art", () => {
  const emblem = (id: number, controller = 0) => ({
    id, controller, is_emblem: true, name: "Emblem",
    emblem_source: { name: "Chandra, Torch of Defiance", printed_ref: { oracle_id: "chandra-oracle" } },
    static_definitions: [{ description: "Creatures you control get +1/+1" }],
    trigger_definitions: [{ description: "Whenever you cast a spell, this emblem deals 5 damage to any target." }],
  });
  const st = { players: [{ id: 0 }, { id: 1 }], command_zone: [10, 11, 12], objects: { 10: emblem(10), 11: emblem(11), 12: emblem(12, 1) } };
  const [e] = kinds(st);
  assert.equal(e!.label, "Chandra emblem x2");
  assert.equal(e!.scryfallId, "chandra-art");
  assert.match(e!.detail, /^Emblem from Chandra, Torch of Defiance: Creatures you control get \+1\/\+1\. Whenever you cast a spell/);
  assert.equal(kinds(st, 1)[0]!.count, undefined);
});

test("designations, dungeon progress and player counters", () => {
  const st = {
    players: [{ id: 0, energy: 3, player_counters: { Experience: 2, Poison: 4 }, speed: 2 }],
    monarch: 0, initiative: 1, city_blessing: [0], dungeon_progress: { "0": { current_dungeon: "Undercity", current_room: 1, completed: [] } },
  };
  assert.deepEqual(kinds(st).map((e) => e.label), ["Monarch", "Undercity room 2", "City's blessing", "Energy 3", "Experience 2", "Speed 2"]);
});
