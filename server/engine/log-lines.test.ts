import { test } from "node:test";
import assert from "node:assert/strict";
import { collapse, logLines, mayLine, ownedPhrase, type LogContext, lossNote } from "./log-lines.ts";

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

test("several lifelink hits before their gains each name their own creature", () => {
  const out = logLines([
    E("Combat", "Essential", C(30, "Sunblast Angel"), T(" deals "), N(6), T(" combat damage to "), P(2)),
    E("Combat", "Essential", C(47, "Righteous Valkyrie"), T(" deals "), N(6), T(" combat damage to "), P(2)),
    E("Life", "Essential", P(0), T(" gains "), N(6), T(" life")),
    E("Life", "Essential", P(0), T(" gains "), N(6), T(" life")),
  ], [], ctx());
  assert.deepEqual(texts(out).slice(2), [
    "You gain 6 life (lifelink, your Sunblast Angel)",
    "You gain 6 life (lifelink, your Righteous Valkyrie)",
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

const Z = (value: string) => ({ type: "Zone", value });
const move = (id: number, name: string, from: string, to: string) => E("Zone", "Detail", C(id, name), T(" moves from "), Z(from), T(" to "), Z(to));

test("cards leaving the battlefield get a line unless another line already says so", () => {
  const c = { ...ctx(), creature: (id: number) => id === 30 };
  const out = logLines([
    move(30, "Giada, Font of Hope", "Battlefield", "Graveyard"),
    move(47, "Sol Ring", "Battlefield", "Exile"),
    move(7, "Shivan Devastator", "Battlefield", "Graveyard"),
    E("Destroy", "Essential", C(7, "Shivan Devastator"), T(" is destroyed")),
  ], [], c);
  assert.deepEqual(texts(out), ["Your Giada, Font of Hope dies", "Your Sol Ring is exiled", "AI 3's Shivan Devastator is destroyed"]);
});

test("searches name their source and say when nothing was found", () => {
  const search = E("Special", "Detail", P(1), T(" searches their library"));
  assert.deepEqual(texts(logLines([search, resolves(67, "Green Sun's Zenith")], [], ctx())), ["AI 2 searches their library (AI 2's Green Sun's Zenith)"]);
  const found = [{ type: "ZoneChanged", data: { from: "Library", to: "Battlefield" } }];
  assert.deepEqual(texts(logLines([search], found, ctx())), ["AI 2 searches their library"]);
});

test("control changes keep the owner; face-down cards keep their controller", () => {
  const c = { ...ctx(), owner: (id: number) => (id === 47 ? 1 : controllers[id]) };
  const out = logLines([
    E("State", "Context", C(47, "Astral Cornucopia"), T(" changed controller from "), P(1), T(" to "), P(0)),
    E("Combat", "Essential", C(7, ""), T(" attacks "), P(0)),
  ], [], c);
  assert.deepEqual(texts(out), ["AI 2's Astral Cornucopia: control passes from AI 2 to You", "AI 3's face-down card attacks You"]);
  assert.equal(out[1]!.seat, 2, "the attacker's colour, not the defender's");
});

test("a knocked-out player's cards leaving the game add no lines", () => {
  const out = logLines([move(47, "Plains", "Battlefield", "Exile"), E("Game", "Essential", P(0), T(" loses the game"))],
    [{ type: "PlayerLost", data: { player_id: 0, reasons: ["LifeTotal"] } }], ctx());
  assert.deepEqual(texts(out), ["You lose the game: life fell to 0"]);
});

test("a token that died is named with its owner from the engine's record", () => {
  const out = logLines([move(900, "Zombie", "Battlefield", "Graveyard")],
    [{ type: "ZoneChanged", data: { object_id: 900, from: "Battlefield", to: "Graveyard", record: { controller: 3, owner: 3, core_types: ["Creature"] } } }], ctx());
  assert.deepEqual(texts(out), ["AI 4's Zombie dies"]);
});

test("ownedPhrase puts the owner after an article and drops a lowercase one", () => {
  assert.equal(ownedPhrase("Sol Ring", "AI 2's"), "AI 2's Sol Ring");
  assert.equal(ownedPhrase("The Balrog of Moria", "your"), "The Balrog of Moria (yours)");
  assert.equal(ownedPhrase("An Offer You Can't Refuse", "AI 3's"), "An Offer You Can't Refuse (AI 3's)");
  assert.equal(ownedPhrase("a face-down creature", "AI 3's"), "AI 3's face-down creature");
});

test("a double-faced card is named by the face it had on the battlefield", () => {
  const moved = { type: "ZoneChanged", data: { object_id: 7, from: "Battlefield", to: "Graveyard", record: { name: "Kazandu Valley", controller: 2, core_types: ["Land"] } } };
  assert.deepEqual(texts(logLines([E("Destroy", "Essential", C(7, "Kazandu Mammoth"), T(" is destroyed"))], [moved], ctx())), ["AI 3's Kazandu Valley is destroyed"]);
});

test("a targeted card's result is said: attached, tapped, exiled from a graveyard", () => {
  const attach = logLines([E("Attach", "Detail", C(47, "Champion's Helm"), T(" becomes attached to "), C(30, "Barret"))], [], ctx());
  assert.deepEqual(texts(attach), ["Your Champion's Helm is attached to your Barret"]);
  const tapped = [E("Target", "Essential", C(400, "Zombie"), T(" is targeted by "), C(30, "Dispatch")), E("Tap", "Detail", C(400, "Zombie"), T(" tapped"))];
  assert.ok(texts(logLines(tapped, [], ctx())).includes("AI 4's Zombie is tapped"));
  assert.deepEqual(texts(logLines([E("Tap", "Detail", C(400, "Zombie"), T(" tapped"))], [], ctx())), [], "an untargeted tap (attacking, mana) stays quiet");
  const bog = [7, 67, 400].map((id) => E("Zone", "Detail", C(id, `Card ${id}`), T(" moves from "), { type: "Zone", value: "Graveyard" }, T(" to "), { type: "Zone", value: "Exile" }));
  assert.match(texts(collapse(logLines(bog, [], ctx())))[0]!, /^3 cards are exiled from the graveyard: /);
});

test("life lost is tallied by the seat that caused it", () => {
  const hurtBySeat = new Map<number, Map<number, number>>();
  logLines([E("Damage", "Essential", C(67, "Ogre"), T(" deals "), N(3), T(" combat damage to "), P(0))], [], { ...ctx(), hurtBySeat });
  logLines([E("Damage", "Essential", C(67, "Ogre"), T(" deals "), N(2), T(" damage to "), P(0))], [], { ...ctx(), hurtBySeat });
  assert.deepEqual([...hurtBySeat.get(0)!], [[1, 5]], "seat 1 controls the Ogre");
});

test("a declined may names the seat, card and effect", () => {
  assert.equal(mayLine("AI 3", "Foundation Breaker", "You may destroy target artifact or enchantment.", false), "AI 3 skips Foundation Breaker: destroy target artifact or enchantment");
  assert.equal(mayLine("AI 2", "Rhystic Study", "", true), "AI 2 uses Rhystic Study's optional effect");
});

test("a knocked-out seat's nameplate says why, from its log line", () => {
  const log = [
    { seat: 3, text: "Edie loses the game: 21 combat damage from one commander; last hit: 7 combat damage from your Kotis, the Fangkeeper" },
    { seat: 2, text: "Otto loses the game: life fell to 0; last hit: 5 combat damage from Tova's Dragon; most life lost to Tova's Lathliss, Dragon Queen (18)" },
    { seat: 1, text: "Tova loses the game: conceded" },
  ];
  assert.equal(lossNote(log, 3), "21 commander damage\nfrom your Kotis, the Fangkeeper");
  assert.equal(lossNote(log, 2), "life fell to 0\nfrom Tova's Dragon");
  assert.equal(lossNote(log, 1), "conceded");
  assert.equal(lossNote(log, 0), undefined);
});
