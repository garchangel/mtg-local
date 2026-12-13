import { test } from "node:test";
import assert from "node:assert/strict";
import { collapse, logLines, type LogContext } from "./log-lines.ts";

// Entry shapes as the engine writes them (recorded from real games).
const P = (id: number) => ({ type: "PlayerName", value: { name: `Player ${id + 1}`, player_id: id } });
const C = (id: number, name: string) => ({ type: "CardName", value: { name, object_id: id } });
const T = (value: string) => ({ type: "Text", value });
const N = (value: number) => ({ type: "Number", value });
const E = (category: string, importance: string, ...segments: unknown[]) => ({ category, presentation: { importance, visibility: "Public" }, segments });
const resolves = (id: number, name: string) => E("Trigger", "Detail", C(id, name), T("'s effect resolves"));

const controllers: Record<number, number> = { 67: 1, 30: 0, 47: 0, 7: 2, 400: 3 };
const ctx = (): LogContext => ({ seatName: (s) => ["You", "AI 2", "AI 3", "AI 4"][s]!, controller: (id) => controllers[id], lastHit: new Map() });
const texts = (lines: { text: string }[]) => lines.map((l) => l.text);

test("a drain names its source once for everyone it hit", () => {
  const out = logLines([
    E("Life", "Essential", P(0), T(" loses "), N(1), T(" life")), resolves(67, "Psychosis Crawler"),
    E("Life", "Essential", P(2), T(" loses "), N(1), T(" life")), resolves(67, "Psychosis Crawler"),
    E("Life", "Essential", P(3), T(" loses "), N(1), T(" life")), resolves(67, "Psychosis Crawler"),
  ], [], ctx());
  assert.deepEqual(texts(out), ["You, AI 3 and AI 4 lose 1 life (AI 2's Psychosis Crawler)"]);
  assert.equal(out[0]!.seat, 1, "coloured as the drainer's line");
});

test("lifelink gains name the creature; plain gains name their trigger", () => {
  const out = logLines([
    E("Combat", "Essential", C(30, "Sunblast Angel"), T(" deals "), N(5), T(" combat damage to "), P(2)),
    E("Life", "Essential", P(0), T(" gains "), N(5), T(" life")),
    E("Life", "Essential", P(0), T(" gains "), N(6), T(" life")), resolves(47, "Righteous Valkyrie"),
  ], [], ctx());
  assert.deepEqual(texts(out), [
    "Your Sunblast Angel deals 5 combat damage to AI 3",
    "You gain 5 life (lifelink, your Sunblast Angel)",
    "You gain 6 life (your Righteous Valkyrie)",
  ]);
});

test("a knockout says why and names the last hit, even from an earlier turn", () => {
  const c = ctx();
  logLines([E("Combat", "Essential", C(400, "Lathliss, Dragon Queen"), T(" deals "), N(6), T(" combat damage to "), P(1))], [], c);
  const out = logLines([
    E("Game", "Essential", P(1), T(" loses the game")),
    E("Game", "Essential", P(1), T(" is eliminated")),
  ], [{ type: "PlayerLost", data: { player_id: 1, reasons: ["LifeTotal"] } }], c);
  assert.deepEqual(texts(out), ["AI 2 loses the game: life fell to 0; last hit: 6 combat damage from AI 4's Lathliss, Dragon Queen"]);
});

test("card lines name the owner and take their colour; cards back from the graveyard are shown", () => {
  const out = logLines([
    E("Destroy", "Essential", C(7, "Mountain"), T(" is destroyed")),
    E("Zone", "Detail", C(7, "Mountain"), T(" moves from "), { type: "Zone", value: "Graveyard" }, T(" to "), { type: "Zone", value: "Battlefield" }),
    E("Zone", "Detail", C(7, "Mountain"), T(" moves from "), { type: "Zone", value: "Hand" }, T(" to "), { type: "Zone", value: "Battlefield" }),
    E("Stack", "Essential", P(1), T(" casts "), C(67, "Psychosis Crawler")),
  ], [], ctx());
  assert.deepEqual(out, [
    { seat: 2, text: "AI 3's Mountain is destroyed" },
    { seat: 2, text: "AI 3's Mountain returns from the graveyard to the battlefield" },
    { seat: 1, text: "AI 2 casts Psychosis Crawler" },
  ]);
});

test("repeats get a count and board wipes one line", () => {
  const L = (...t: string[]) => t.map((text) => ({ seat: null, text }));
  assert.deepEqual(texts(collapse(L("1 +1/+1 counter on Plant", "1 +1/+1 counter on Plant", "1 +1/+1 counter on Plant", "AI 2 draws"))),
    ["1 +1/+1 counter on Plant (x3)", "AI 2 draws"]);
  assert.deepEqual(texts(collapse(L("Your Soldier is destroyed", "AI 2's Dragon is destroyed", "AI 3's Elf is destroyed"))),
    ["3 permanents are destroyed: your Soldier, AI 2's Dragon, AI 3's Elf"]);
});
