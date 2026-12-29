// Runs the phase.rs WASM engine in a worker thread: one engine (one game) per
// worker. Translates engine state into the neutral GameView and labels legal
// actions. No game logic here: every rule decision is the engine's.
// Only erasable TypeScript (Node strips types natively in workers).
import { createRequire } from "node:module";
import { patchCardData } from "./card-patches.ts";
import { log } from "../log.ts";
import { DATA_DIR, ROOT } from "../config.ts";
import { panicLine, panicText, writeCrashReport } from "./crash-report.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { blockProblem } from "./blocks.ts";
import { mapGet, playerEffects, RING_LEVELS } from "./effects.ts";
import { effectText, thirdPerson, triggerOrderLabel, triggerText } from "./triggers.ts";
import { numberRepeats, withAllPartitions } from "./repeats.ts";
import { alternativeCastLabel, graveyardCastSources, handAbilityLabel } from "./cast-labels.ts";
import { choiceLabel, choicePrompt, freeCastPrompt, modalFaceLabel, namedChoicePrompt, searchRule, variantName, type ChoiceContext } from "./choice-labels.ts";
import { allowsWipe, isStyle, onlyUntapsItself, styleAttacks, styleBlocks, styleTarget, type Table } from "./styles.ts";
import { storyLines } from "./story.ts";
import { creatureList } from "./board-text.ts";
import { attackProblem, mustAttackNote } from "./attack-rules.ts";
import { eachGraveyardScope, emptyGraveyardLine, type GraveyardScope } from "./graveyard-notes.ts";
import { canonical, giveUp, noteTry, retrying, type Tries } from "./retry-guard.ts";
import { pickFate, pickPrompt } from "./pick-fate.ts";
import { manaLabel, manaPrompt, withManaActions } from "./mana-labels.ts";
import { collapse, logLines, mayLine, ownedPhrase, whose, type Line } from "./log-lines.ts";
import type { ActionOption, AttackChoice, BlockChoice, CardsChoice, CardView, TriggerOrder, GameView, PassingView, PlayerView, StackItem, Target, Zone, DieRoll } from "./adapter.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

interface WorkerInit {
  wasmPath: string;
  cardDataPath: string;
}

interface SeatMeta {
  name: string;
  commander: string[];
  mainDeck: string[];
  human: boolean;
  /** Play style id from config/ai/brains.json; the built-in ones change play (styles.ts). */
  style?: string;
}

const { wasmPath, cardDataPath } = workerData as WorkerInit;
const w: Any = createRequire(import.meta.url)(wasmPath);
// Our fixes for misparsed cards (card-patches.ts, docs/adr/0020); one whose engine record changed is skipped.
const patched = patchCardData(readFileSync(cardDataPath, "utf8"));
for (const card of patched.stale) {
  log("WARN", `card patch skipped: the engine's ${card} no longer has the bug it fixes; check upstream (npm run check:patches)`);
}
w.load_card_database(Buffer.from(patched.text));
const commanderFormat = (w.getFormatRegistry() as Any[]).find((f) => f.format === "Commander").default_config;

let seats: SeatMeta[] = [];
let printings: Record<string, string> = {}; // oracle id -> Scryfall printing id
let gameId = "";
/** The stack and active player as of the last view, to describe what an action responds to. */
let lastStack: { id: number; name: string; controller?: number; graveyards?: GraveyardScope | null }[] = [];
let lastActive = -1;
/** Per seat, the last thing that cost them life, for the knockout line. */
const lastHit = new Map<number, string>();
const hurtBy = new Map<number, Map<string, number>>();
const hurtBySeat = new Map<number, Map<number, number>>();
let fairFight = false;
let legalCache: { seat: number; revision: number; actions: Any[] } | null = null;
/** The engine checkpoint taken before a human's last own action, for undo. Cleared once another seat acts. */
let checkpoint: { seat: number; json: string; scope: string } | null = null;

const ZONES: Record<string, Zone> = {
  Battlefield: "battlefield", Hand: "hand", Library: "library", Graveyard: "graveyard",
  Exile: "exile", Command: "command", Stack: "stack",
};

function state(viewer: number | null): { st: Any; derived: Any } {
  const g = viewer === null ? w.get_game_state() : w.get_filtered_game_state(viewer);
  return { st: g.state, derived: g.derived ?? {} };
}

function actorOf(st: Any, derived: Any): number | null {
  const wf = st.waiting_for;
  if (wf.type === "GameOver") return null;
  if (typeof derived.unique_authorized_submitter === "number") return derived.unique_authorized_submitter;
  if (typeof wf.data?.player === "number") return wf.data.player;
  if (Array.isArray(wf.data?.pending) && wf.data.pending.length) return wf.data.pending[0].player;
  return typeof st.priority_player === "number" ? st.priority_player : null;
}

function seatName(i: number): string {
  return seats[i]?.name ?? `Player ${i + 1}`;
}

/** "You choose" / "AI 2 chooses": the human seat is named "You", which takes the plain verb. */
function seatDoes(i: number, verb: string): string {
  const n = seatName(i);
  return n === "You" ? `You ${verb}` : `${n} ${verb}s`;
}

/** Names of face-up objects seen this game, so a trigger whose source has left the game still names it. */
const seenNames = new Map<number, string>();

function objName(st: Any, id: number): string {
  const o = st.objects?.[id];
  if (!o) return seenNames.get(id) ?? "a card";
  // CR 708.2: a face-down card has no name. Only its controller's view keeps the real one (for their action
  // labels); the shared log and opponents' views get an empty name or "Hidden Card".
  if (o.face_down && (!o.name || o.name === "Hidden Card")) return o.zone === "Battlefield" || o.zone === "Stack" ? "a face-down creature" : "a face-down card";
  if (!o.face_down && o.name) seenNames.set(id, o.name);
  return o.name;
}

function cardView(o: Any): CardView {
  const oracle = o.printed_ref?.oracle_id ?? o.base_printed_ref?.oracle_id;
  const counters: Record<string, number> = {};
  for (const [k, v] of Object.entries(o.counters ?? {})) if (typeof v === "number" && v) counters[k] = v;
  return {
    id: o.id,
    name: o.face_down ? "Face-down" : o.name,
    ...(oracle && printings[oracle] ? { scryfallId: printings[oracle] } : {}),
    ...(o.is_token ? tokenFields(o) : {}),
    owner: o.owner,
    controller: o.controller,
    zone: ZONES[o.zone] ?? "exile",
    tapped: !!o.tapped,
    faceDown: !!o.face_down,
    ...(!o.face_down && (o.transformed || o.modal_back_face) ? { backFace: true } : {}),
    ...(o.face_down && o.face_down_cause ? { faceDownCause: String(o.face_down_cause) } : {}),
    // The filtered state keeps the name only for players allowed to look (CR 708.5, CR 702.143c).
    ...((o.face_down || o.foretold) && o.name && o.name !== "Hidden Card" ? { hiddenName: o.name } : {}),
    ...(o.foretold ? { foretold: true } : {}),
    types: o.card_types?.core_types ?? [],
    ...(o.has_mana_ability ? { manaSource: true } : {}),
    ...(o.mana_cost?.type === "Cost" ? { manaValue: (o.mana_cost.generic ?? 0) + (o.mana_cost.shards ?? []).filter((x: Any) => x !== "X").length } : {}),
    ...(o.card_types?.subtypes?.length ? { subtypes: o.card_types.subtypes } : {}),
    ...(typeof o.power === "number" ? { power: o.power } : {}),
    ...(typeof o.toughness === "number" ? { toughness: o.toughness } : {}),
    ...(typeof o.base_power === "number" ? { basePower: o.base_power } : {}),
    ...(typeof o.base_toughness === "number" ? { baseToughness: o.base_toughness } : {}),
    ...(o.damage_marked ? { damage: o.damage_marked } : {}),
    counters,
  };
}

const COLOR_LETTER: Record<string, string> = { White: "W", Blue: "U", Black: "B", Red: "R", Green: "G" };

/** Token art: the engine's exact printed token when it knows one, else the token's printed body. */
function tokenFields(o: Any): Partial<CardView> {
  const exact = o.token_image_ref?.scryfall_id;
  const art = o.token_art ?? {};
  const power = art.power ?? (typeof o.power === "number" ? o.power : undefined);
  const toughness = art.toughness ?? (typeof o.toughness === "number" ? o.toughness : undefined);
  return {
    ...(exact ? { scryfallId: exact } : {}),
    tokenArt: {
      name: o.token_image_ref?.face_name ?? o.name,
      ...(typeof power === "number" ? { power } : {}),
      ...(typeof toughness === "number" ? { toughness } : {}),
      colors: ((art.colors ?? o.color ?? []) as string[]).map((c) => COLOR_LETTER[c] ?? c),
    },
  };
}

/** CR 903.8: {2} per earlier cast from the command zone. The engine pre-computes it when it can. */
function commanderTax(st: Any, o: Any): number {
  if (typeof o.commander_tax === "number") return o.commander_tax;
  const counts = st.commander_cast_count ?? {};
  const n = Array.isArray(counts)
    ? (counts.find((e: Any) => (e[0] ?? e.key) === o.id)?.[1] ?? 0)
    : (counts[String(o.id)] ?? 0);
  return 2 * Number(n);
}

function commanderDamage(st: Any, seat: number): Record<string, number> {
  const out: Record<string, number> = {};
  const list = Array.isArray(st.commander_damage) ? st.commander_damage : [];
  for (const e of list) {
    // Defensive: tolerate tuple or object shapes.
    const victim = e.player ?? e.victim ?? e[0];
    const source = e.commander ?? e.source ?? e[1];
    const dmg = e.damage ?? e.amount ?? e[2];
    if (victim === seat && typeof dmg === "number") out[String(source)] = dmg;
  }
  return out;
}

const SHARD: Record<string, string> = { White: "W", Blue: "U", Black: "B", Red: "R", Green: "G", Colorless: "C", Snow: "S", X: "X" };

/** Mana cost as card text, e.g. {2}{W}. */
function manaText(c: Any): string {
  if (!c || c.type === "NoCost") return "{0}";
  const shards = (c.shards ?? []).map((sh: Any) => {
    const k = typeof sh === "string" ? sh : Object.keys(sh)[0] ?? "?";
    return `{${SHARD[k] ?? k.replace(/([a-z])([A-Z])/g, "$1/$2")}}`;
  });
  return `${c.generic ? `{${c.generic}}` : ""}${shards.join("")}` || "{0}";
}

/** An engine AbilityCost as short text; falls back to the cost type in words. */
function costText(c: Any): string {
  if (!c) return "";
  if (c.type === "Mana") return manaText(c.data?.cost ?? c.cost);
  if (c.type === "Tap") return "{T}";
  const parts = c.data?.costs ?? c.costs;
  if (c.type === "Composite" && Array.isArray(parts)) return parts.map(costText).join(", ");
  return c.type.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
}

/** Costs offered by an OptionalCostChoice, in DecideOptionalCost index order. */
function optionalCost(wf: Any): { name: string; costs: string[]; repeatable: boolean; paid: number; choice: boolean } {
  const d = wf.data ?? {};
  const add = d.cost ?? {};
  const origin = d.origin && variantName(d.origin) !== "Other" ? words(variantName(d.origin)) : add.type === "Kicker" ? (add.data?.repeatable ? "multikicker" : "kicker") : "additional cost";
  const ctx = d.pending_cast?.ability?.context ?? {};
  const paid = Number(d.times_kicked || ctx.additional_cost_payment_count || 0);
  if (add.type === "Choice") return { name: origin, costs: (add.data ?? []).map(costText), repeatable: false, paid, choice: true };
  const list = add.type === "Kicker" ? add.data?.costs ?? [] : [add.type === "Required" ? add.data : add.data?.cost];
  return { name: origin, costs: list.map(costText), repeatable: !!add.data?.repeatable, paid, choice: false };
}

/**
 * True when a repeatable optional cost (Squad) was paid more times than the player can
 * afford: the engine drops "Done" but still offers "Pay again", which can never help.
 * Multikicker and Replicate stop offering an unaffordable payment, so they never get here.
 */
function overpaid(wf: Any, actions: Any[]): boolean {
  if (wf?.type !== "OptionalCostChoice") return false;
  const o = optionalCost(wf);
  return o.repeatable && o.paid > 0 && !actions.some((a) => a.type === "DecideOptionalCost" && (a.data?.index ?? 0) > 0);
}

function optionalCostLabel(st: Any, index: number): string {
  const o = optionalCost(st.waiting_for);
  if (o.choice) return `Pay ${o.costs[index] ?? `option ${index + 1}`}`;
  if (index < o.costs.length && !(o.costs.length === 1 && index > 0)) {
    const cost = o.costs[index];
    return o.repeatable && o.paid ? `Pay ${o.name} ${cost} again` : `Pay ${o.name} ${cost}`;
  }
  return o.repeatable && o.paid ? `Done (${o.name} paid ${o.paid}x)` : `Don't pay ${o.name}`;
}

function promptFor(st: Any, wf: Any): string {
  const map: Record<string, string> = {
    Priority: "Priority", DeclareAttackers: "Declare attackers", DeclareBlockers: "Declare blockers",
    TargetSelection: "Choose a target", MulliganDecision: "Mulligan?", ChooseStartingPlayer: "Choose who starts",
    SearchChoice: "Search library", PayCost: "Pay a cost", ManaPayment: "Pay mana",
  };
  if (wf.type === "OptionalCostChoice") {
    const o = optionalCost(wf);
    const what = o.choice ? `choose how to pay the ${o.name}` : `pay ${o.name} ${o.costs.join(" and/or ")}${o.repeatable ? " (any number of times)" : ""}`;
    const card = wf.data?.pending_cast?.object_id;
    if (overpaid(wf, w.get_legal_actions_for_viewer_js(wf.data?.player)?.actions ?? [])) {
      return `${card !== undefined ? `${objName(st, card)}: ` : ""}you can't pay for the spell plus ${o.name} ${o.paid}x. Cancel casting and cast it again with fewer payments.`;
    }
    return `${card !== undefined ? `${objName(st, card)}: ` : ""}${o.paid ? `paid ${o.name} ${o.paid}x. ` : ""}optional, ${what}?`;
  }
  const d = wf.data ?? {};
  const src = (id: number | undefined, shown?: string | null) => shown ?? (id !== undefined ? objName(st, id) : "An effect");
  const picking = pickPrompt(wf, (id) => src(id)) ?? manaPrompt(wf, (id) => objName(st, id));
  if (picking) return picking;
  if (wf.type === "OptionalEffectChoice") {
    // Effect text ends in a period; ask about it rather than tacking "?" onto a sentence.
    const what = fromDecider(st, d, String(d.description ?? "")).trim().replace(/\.$/, "").replace(/^you may /i, "");
    return `${src(d.source_id, d.source_display_name)}: ${what ? `${what}?` : "use this optional effect?"}`;
  }
  if (wf.type === "ChooseRingBearer") {
    const level = Number(mapGet(st.ring_level, d.player) ?? 0);
    const has = RING_LEVELS.slice(0, Math.max(1, level)).join(" ");
    return `The Ring tempts you (level ${Math.max(1, level)} of 4). Choose your Ring-bearer. It is: ${has}`;
  }
  if (wf.type === "TargetSelection") {
    const id = decisionSource(wf);
    return id !== undefined ? `${objName(st, id)}: choose a target` : "Choose a target";
  }
  if (wf.type === "PayCost") {
    const kind = variantName(d.kind);
    const spell = d.resume?.Spell?.object_id ?? d.resume?.ManaAbility?.source_id;
    const n = d.count ?? 1;
    const verb: Record<string, string> = { Discard: "discard", Sacrifice: "sacrifice", Reveal: "reveal", ReturnToHand: "return to your hand", ExileFromZone: "exile" };
    const what = verb[kind] ? `${verb[kind]} ${n} card${n === 1 ? "" : "s"}` : "choose what pays the cost";
    return `${spell !== undefined ? `${objName(st, spell)}: to pay its cost, ` : "To pay the cost, "}${what}`;
  }
  // A prompt title has room for the whole effect ("where X is the number of Dragons you control").
  if (wf.type === "TriggerTargetSelection") return `Choose a target for ${triggerText({ source_name: src(d.source_id), description: d.description }, 160)}`;
  if (wf.type === "DiscardToHandSize") return `Discard ${d.count} card${d.count === 1 ? "" : "s"} down to your hand size`;
  if (wf.type === "SearchChoice") {
    const rule = searchRule(d.constraint);
    const n = Number(d.count ?? 1);
    return rule ? `Search library: choose up to ${n} card${n === 1 ? "" : "s"} ${rule}` : "Search library";
  }
  if (wf.type === "ReplacementChoice") {
    if (variantName(d.kind) !== "OptionalBranch") return "Choose which replacement effect applies";
    const r = optionalReplacement(st, d.candidates?.[0]);
    const t = r ? effectText(r.text, r.source, 220) : "";
    return r ? `${r.source}: ${t.endsWith("...") ? t : `${t.replace(/\.$/, "")}.`} Use it?` : "Apply this replacement effect?";
  }
  if (wf.type === "AbilityModeChoice" || wf.type === "ModeChoice") {
    const m = d.modal ?? {};
    const n = m.min_choices === m.max_choices ? `${m.min_choices}` : `${m.min_choices} to ${m.max_choices}`;
    // Targets are chosen after the mode, so nothing glows yet; say so (Destroy Evil looked like it refused a target).
    const next = /\btarget\b/i.test(JSON.stringify(m)) ? ". You pick the target next" : "";
    return `${src(d.source_id ?? d.pending_cast?.object_id)}: choose ${n} mode${m.max_choices === 1 ? "" : "s"}${next}`;
  }
  if (wf.type === "CommanderZoneChoice") {
    return `${objName(st, d.commander_id)} went to the ${zoneWord(d.current_zone)}. Move it to the command zone? From there you can cast it again (2 more mana each time).`;
  }
  if (wf.type === "TributeChoice") return `Tribute: put ${d.count} +1/+1 counter${d.count === 1 ? "" : "s"} on ${objName(st, d.source_id)}?`;
  if (wf.type === "NamedChoice") {
    // Without a named source (Expert-Level Safe's "secretly choose 1, 2, or 3"), name the ability resolving now.
    const top = (st.stack ?? []).at(-1);
    const shown = d.source?.prompt?.display_name ?? (top?.source_id !== undefined ? objName(st, top.source_id) : undefined);
    return namedChoicePrompt(shown ? { ...d, source: { prompt: { display_name: shown } } } : d);
  }
  if (wf.type === "DiscardChoice") return `${src(d.source_id)}: discard ${d.up_to ? "up to " : ""}${d.count} card${d.count === 1 ? "" : "s"}`;
  if (wf.type === "EffectZoneChoice") {
    const from = zoneWord(d.zone);
    const n = `${d.up_to ? "up to " : ""}${d.count}`;
    const noun = from === "battlefield" ? "permanent" : "card";
    const what = d.destination ? `choose ${n} ${noun}${d.count === 1 ? "" : "s"} to move from ${from} to ${zoneWord(d.destination)}`
      : from === "battlefield" ? `sacrifice ${n} ${noun}${d.count === 1 ? "" : "s"}` : `choose ${n} ${noun}${d.count === 1 ? "" : "s"} from ${from}`;
    return `${src(d.source_id)}: ${what}`;
  }
  if (wf.type === "ChooseFromZoneOpponentChooser") {
    const what: Record<string, string> = {
      PerPlayerChoiceOrder: "choose whose cards are chosen from next",
      SubstituteChooser: "a player left the game; choose who makes their choice",
      SubstituteArranger: "a player left the game; choose who arranges their cards",
    };
    return `${src(d.ability?.source_id)}: ${what[d.purpose] ?? "choose which opponent makes the choice"}`;
  }
  if (wf.type === "SeparatePilesChooseOpponent") return "Choose an opponent to separate the cards into two piles";
  if (wf.type === "SeparatePilesChoice") return `Choose a pile${typeof d.current?.subject === "number" && d.current.subject !== d.player ? ` (${seatName(d.current.subject)}'s cards)` : ""}`;
  if (wf.type === "ChooseXValue") return `${src(d.pending_cast?.object_id)}: choose a value for X (${d.min ?? 0} to ${d.max})`;
  if (wf.type === "CastOffer") {
    const k = variantName(d.kind);
    if (k === "FreeCastWindow") {
      // Whose card each is: with Kefka, Dancing Mad its owner loses life equal to its mana value.
      const body = d.kind?.data ?? d.kind;
      const names = (body?.candidates ?? []).map((id: number) => {
        const owner = st.objects?.[id]?.owner;
        return `${owner === d.player ? "your" : typeof owner === "number" ? `${seatName(owner)}'s` : ""} ${objName(st, id)}`.trim();
      });
      return freeCastPrompt(body, names);
    }
    // The kind is adjacently tagged ({type, data}) for some offers and internally tagged for others.
    const body = d.kind?.data ?? d.kind ?? {};
    const id = body.object_id ?? body.hit_card;
    const kind = words(k || "Offer");
    return `${kind[0]!.toUpperCase()}${kind.slice(1)}: cast ${id !== undefined ? objName(st, id) : "the offered card"} now?`;
  }
  if (wf.type === "AlternativeCastChoice") return `${src(d.object_id)}: choose how to cast it`;
  // CR 702.94a: revealing puts a miracle trigger on the stack; the cast itself is offered when it resolves.
  if (wf.type === "MiracleReveal") return `Miracle: reveal ${objName(st, d.object_id)}? Its trigger then offers the cast for ${manaText(d.cost)}`;
  return map[wf.type] ?? choicePrompt(wf.type, d, choiceCtx(st)) ?? wf.type.replace(/([a-z])([A-Z])/g, "$1 $2");
}

function choiceCtx(st: Any): ChoiceContext {
  return { name: (id) => objName(st, id), seat: seatName, controller: (id) => st.objects?.[id]?.controller, mana: manaText };
}

/** "CreatureType" -> "creature type". */
function words(t: string): string {
  return t.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
}

function zoneWord(z: Any): string {
  return (variantName(z) || "graveyard").toLowerCase();
}

/**
 * Effect text is written from its controller's side ("they may pay {2}"). When an opponent decides (a tax like
 * Jace's or Rhystic Study's), rewrite it to them: "you may pay {2}. If you don't, your creatures can't attack
 * Jaces AI 2 controls".
 */
function fromDecider(st: Any, d: Any, text: string): string {
  const ctrl = st.objects?.[d.source_id]?.controller;
  if (typeof ctrl !== "number" || typeof d.player !== "number" || ctrl === d.player) return text;
  const owner = seatName(ctrl) === "You" ? "the human player" : seatName(ctrl);
  return text
    .replace(/\byou control\b/gi, `${owner} controls`).replace(/\byour\b/gi, `${owner}'s`)
    .replace(/\bcreatures they control\b/gi, "your creatures").replace(/\bthey control\b/gi, "you control")
    .replace(/\bthey don't\b/gi, "you don't").replace(/\bthey may\b/gi, "you may").replace(/\bthey\b/gi, "you");
}

/** DecideOptionalEffect answers several different yes/no questions; say which. */
function optionalLabel(st: Any, accept: boolean): string {
  const wf = st.waiting_for ?? {};
  const d = wf.data ?? {};
  switch (wf.type) {
    case "CommanderZoneChoice": {
      const name = objName(st, d.commander_id);
      return accept ? `Move ${name} to the command zone` : `Leave ${name} in the ${zoneWord(d.current_zone)}`;
    }
    case "TributeChoice": return accept ? `Pay tribute (${d.count} counters)` : "Refuse tribute";
    case "MiracleReveal": return accept ? "Reveal it (you cast it when the trigger resolves)" : "Don't reveal";
    case "OptionalEffectChoice": return accept ? `Yes${d.description ? `: ${effectText(fromDecider(st, d, d.description), objName(st, d.source_id), 90)}` : ""}` : "No, skip it";
    default: return accept ? "Yes" : "No";
  }
}

function view(viewer: number | null): GameView {
  const { st, derived } = state(viewer);
  const wf = st.waiting_for;
  const players: PlayerView[] = st.players.map((p: Any): PlayerView => ({
    seat: p.id,
    name: seatName(p.id),
    isHuman: !!seats[p.id]?.human,
    life: p.life,
    poison: p.poison_counters ?? 0,
    commanderDamage: commanderDamage(st, p.id),
    handCount: p.hand?.length ?? 0,
    libraryCount: p.library?.length ?? 0,
    graveyardCount: p.graveyard?.length ?? 0,
    exileCount: (st.exile ?? []).filter((id: number) => st.objects[id]?.owner === p.id).length,
    lost: !!p.is_eliminated,
    effects: playerEffects(st, p.id, (id) => objName(st, id), (oracle) => printings[oracle]),
  }));

  const cards: CardView[] = [];
  const add = (id: number) => {
    const o = st.objects[id];
    // Emblems show as chips on the player's plate, not as cards.
    if (!o || o.is_emblem) return;
    const commander = o.is_commander || (st.command_zone ?? []).includes(id);
    cards.push({ ...cardView(o), ...(commander ? { isCommander: true, commanderTax: commanderTax(st, o) } : {}) });
  };
  for (const id of st.battlefield ?? []) add(id);
  for (const id of st.command_zone ?? []) add(id);
  // Graveyards and exile are public (face-down exiled cards arrive already hidden), oldest first.
  for (const p of st.players) for (const id of p.graveyard ?? []) add(id);
  for (const id of st.exile ?? []) add(id);
  if (viewer !== null) for (const id of st.players[viewer]?.hand ?? []) add(id);
  // CR 401.5: a library's top card the viewer may see (Summoning Materia, Future Sight, Courser of Kruphix).
  // The filtered view leaves exactly those unhidden; without the card, "cast it from the top" has nothing to click.
  if (viewer !== null) {
    for (const p of st.players) {
      const o = st.objects[(p.library ?? [])[0]];
      if (o && o.name && o.name !== "Hidden Card" && !o.face_down) add(o.id);
    }
  }
  // CR 601.2a: a cast spell is public, so send its card for the stack panel's art and preview and the board.
  // A spell mid-cast can still be hidden in an opponent's filtered view; take it from the full state then.
  for (const e of st.stack ?? []) {
    const id = e.source_id;
    if ((e.kind?.type ?? "Spell") !== "Spell" || typeof id !== "number") continue;
    const o = st.objects[id];
    const shown = o && (o.face_down || (o.name && o.name !== "Hidden Card")) ? o : state(null).st.objects?.[id];
    if (shown && !cards.some((c) => c.id === id)) cards.push(cardView(shown));
  }
  const byId = new Map(cards.map((c) => [c.id, c]));
  for (const a of st.combat?.attackers ?? []) {
    const c = byId.get(a.object_id);
    if (!c) continue;
    c.attacking = true;
    const t = toTarget(a.attack_target);
    if (t) c.attackTarget = t;
  }
  // blocker_assignments: attacker -> blockers.
  for (const [attacker, blockers] of entries(st.combat?.blocker_assignments)) {
    for (const b of (blockers as number[]) ?? []) {
      const c = byId.get(b);
      if (c) (c.blocking ??= []).push(Number(attacker));
    }
  }
  for (const c of cards) {
    const t = toTarget(st.objects[c.id]?.attached_to);
    if (t) c.attachedTo = t;
  }
  const bearers = new Set(st.players.map((p: Any) => mapGet(st.ring_bearer, p.id)).filter((id: Any) => typeof id === "number"));
  for (const c of cards) if (bearers.has(c.id)) c.ringBearer = true;

  // A spell mid-cast (choosing targets, paying) can still be hidden in an opponent's filtered view, though
  // casting makes it public (CR 601.2a). Name it from the full state unless it really is face down.
  let full: Any = null;
  // `engineName`: the name the engine captured for a trigger; rule triggers with no card behind them
  // (the monarch's draw, the initiative, speed) carry only that ("The Monarch").
  const stackName = (id: number, engineName?: string): string => {
    const name = objName(st, id);
    if (name === "a card" && engineName) return engineName;
    if (!/^a face-down/.test(name) && name !== "a card") return name;
    full ??= state(null).st;
    return full.objects?.[id]?.face_down ? name : objName(full, id);
  };
  const stack: StackItem[] = (st.stack ?? []).map((e: Any): StackItem => {
    const src = e.source_id;
    const kind = e.kind?.type ?? "Spell";
    const raw = e.kind?.data?.description ?? e.kind?.data?.ability?.description;
    // Shown to anyone but its controller, "you" in the text means the controller.
    const desc = typeof raw === "string" && viewer !== null && e.controller !== viewer
      ? thirdPerson(raw, seatName(e.controller) === "You" ? "the human player" : seatName(e.controller)) : raw;
    const keyword = e.kind?.data?.action?.type;
    return {
      id: e.id,
      controller: e.controller,
      label: kind === "TriggeredAbility"
        ? triggerText({ source_name: stackName(src, e.kind?.data?.source_name), description: desc })
        : kind === "Spell" ? stackName(src) : `${stackName(src)} (${keyword ? words(variantName(keyword)) : "ability"})`,
      ...(typeof desc === "string" && desc ? { text: effectText(desc, stackName(src), 600) } : {}),
      ...(typeof src === "number" ? { sourceId: src } : {}),
      targets: abilityTargets(e.kind?.data?.ability),
    };
  });

  // Abilities say so, or "X resolves" reads as the card being cast again.
  lastStack = (st.stack ?? []).map((e: Any) => {
    const name = stackName(e.source_id ?? e.id, e.kind?.data?.source_name);
    const kind = e.kind?.type ?? "Spell";
    return { id: e.id, name: kind === "Spell" ? name : `${name}'s ${kind === "TriggeredAbility" ? "trigger" : "ability"}`,
      controller: e.controller, graveyards: eachGraveyardScope(e.kind?.data?.ability) };
  });
  lastActive = st.active_player;
  const seat = actorOf(st, derived);
  return {
    gameId,
    viewer,
    turn: st.turn_number,
    ...(typeof st.players?.find((p: Any) => p.id === st.active_player)?.turns_taken === "number" ? { round: st.players.find((p: Any) => p.id === st.active_player).turns_taken } : {}),
    activePlayer: st.active_player,
    priorityPlayer: st.priority_player,
    phase: String(st.phase).replace(/([a-z])([A-Z])/g, "$1 $2"),
    players,
    cards,
    stack,
    waiting: { seat, kind: wf.type, prompt: promptFor(st, wf), sourceId: decisionSource(wf), attack: viewer !== null && seat === viewer ? attackChoice(st, wf, derived) : undefined,
      block: viewer !== null && seat === viewer ? blockChoice(wf, derived) : undefined,
      pickFate: viewer !== null && seat === viewer ? pickFate(wf) ?? undefined : undefined,
      choose: viewer !== null && seat === viewer ? cardsChoice(wf, derived, viewer) : undefined,
      order: viewer !== null && seat === viewer ? triggerOrder(wf, derived) : undefined,
      modes: viewer !== null && seat === viewer ? modeTexts(wf) : undefined },
    ...(viewer !== null ? { passing: passingView(st, viewer) } : {}),
    over: wf.type === "GameOver",
    winner: wf.type === "GameOver" ? (wf.data?.winner ?? null) : null,
    ...(viewer !== null && checkpoint?.seat === viewer && wf.type !== "GameOver" ? { canUndo: true } : {}),
    ...(viewer !== null && seat === viewer && wf.type !== "Priority" ? pickCards(st, viewer, wf, derived) : {}),
    ...(st.day_night === "Day" || st.day_night === "Night" ? { dayNight: st.day_night === "Day" ? "day" as const : "night" as const } : {}),
  };
}

/** Engine maps (HashMap) as [key, value] pairs, whether serialized as an object or a pair list. */
function entries(m: Any): [string, Any][] {
  if (!m) return [];
  return Array.isArray(m) ? m.map((e: Any) => [String(e[0]), e[1]]) : Object.entries(m);
}

/** TargetRef ({Object}/{Player}), AttackTarget and AttachTarget ({type, data}) as a neutral Target. */
function toTarget(t: Any): Target | null {
  if (!t) return null;
  if (typeof t.Player === "number") return { seat: t.Player };
  if (typeof t.Object === "number") return { card: t.Object };
  if (t.type === "Player" && typeof t.data === "number") return { seat: t.data };
  if (typeof t.data === "number") return { card: t.data };
  return null;
}

/** A stack entry's targets, including those of chained sub-abilities ("deal 2 damage to X and 1 to Y"). */
function abilityTargets(ability: Any): Target[] {
  const out: Target[] = [];
  for (let a = ability, depth = 0; a && depth < 8; a = a.sub_ability, depth++) {
    for (const t of a.targets ?? []) {
      const x = toTarget(t);
      if (x && !out.some((o) => JSON.stringify(o) === JSON.stringify(x))) out.push(x);
    }
  }
  return out;
}

/**
 * A "you may" replacement's own text from its source card: the engine's candidates only say "Accept" and
 * "Decline". Pavel Chekov: "If you would draw a card, you may instead choose land or nonland...".
 */
function optionalReplacement(st: Any, c: Any): { source: string; text: string; event?: string } | null {
  if (!c) return null;
  const defs: Any[] = st.objects?.[c.source_id]?.replacement_definitions ?? [];
  const def = defs.find((r) => variantName(r.mode) === "Optional") ?? (defs.length === 1 ? defs[0] : undefined);
  const text = def?.description ?? (/^(accept|decline)$/i.test(c.description ?? "") ? "" : c.description);
  return text ? { source: c.source_name ?? objName(st, c.source_id), text, event: def?.event } : null;
}

function decisionSource(wf: Any): number | undefined {
  const d = wf?.data ?? {};
  // A replacement prompt is about its source card (hovering the prompt shows it).
  const id = d.source_id ?? d.commander_id ?? d.object_id ?? d.pending_cast?.object_id ?? d.candidates?.[0]?.source_id;
  return typeof id === "number" ? id : undefined;
}

function attackChoice(st: Any, wf: Any, derived: Any): AttackChoice | undefined {
  if (wf.type !== "DeclareAttackers") return undefined;
  const d = wf.data ?? {};
  const all: Any[] = d.valid_attack_targets ?? [];
  const keys = all.map(canonical);
  const byAttacker: Record<string, Any[]> | undefined = d.valid_attack_targets_by_attacker ?? undefined;
  const seatOf = (t: Any): number | null => (typeof t?.Player === "number" ? t.Player : t?.type === "Player" ? t.data : null);
  return {
    revision: derived.state_revision ?? -1,
    targets: all.map((t) => ({ label: targetName(st, t), seat: seatOf(t), ...(toTarget(t) ? { to: toTarget(t)! } : {}) })),
    ...must(st, d),
    attackers: (d.valid_attacker_ids ?? []).map((id: number) => ({
      id,
      // No per-attacker map (older states): every target is allowed.
      targets: byAttacker ? (byAttacker[String(id)] ?? []).map((t) => keys.indexOf(canonical(t))).filter((i) => i >= 0) : all.map((_, i) => i),
    })),
  };
}

/** Creatures that must attack if able, and the cards that say so, for the attack bar. */
function must(st: Any, d: Any): { must?: { ids: number[]; note: string } } {
  const me = d.player;
  const note = mustAttackNote(d, (id) => (st.objects?.[id]?.controller === me ? objName(st, id) : ownedName(st, id, me)));
  const ids = Object.entries(d.attacker_constraints ?? {}).filter(([, c]: [string, Any]) => c?.kind === "MustAttack").map(([id]) => Number(id));
  return note ? { must: { ids, note } } : {};
}

function blockChoice(wf: Any, derived: Any): BlockChoice | undefined {
  if (wf.type !== "DeclareBlockers") return undefined;
  const d = wf.data ?? {};
  const targets: Record<string, number[]> = d.valid_block_targets ?? {};
  return {
    revision: derived.state_revision ?? -1,
    blockers: (d.valid_blocker_ids ?? []).map((id: number) => ({ id, attackers: targets[String(id)] ?? [] })),
  };
}

/**
 * A cost paid by choosing cards (escape's "exile five other cards") where the engine lists no SelectCards
 * combinations, so the player picks freely. The engine wants exactly `count` unless it states a smaller minimum.
 */
function cardsChoice(wf: Any, derived: Any, seat: number): CardsChoice | undefined {
  const d = wf?.data ?? {};
  // The engine lists at most 64 discard or search combinations from the first 12 cards, but accepts any; pick
  // freely. A "discard N unless you discard a [type]" choice keeps its listed options (the single-card answers).
  if ((wf?.type === "DiscardToHandSize" || wf?.type === "SearchChoice" || (wf?.type === "DiscardChoice" && !d.unless_filter)) && Array.isArray(d.cards)) {
    const n = Number(d.count ?? 1);
    // CR 701.23b: a search with a stated quality may find fewer; the engine checks constraints ("different names").
    const constrained = d.constraint !== undefined && d.constraint !== "None" && d.constraint?.type !== "None";
    const partial = d.up_to || d.allows_partial_find || constrained;
    return { revision: derived.state_revision ?? -1, cards: d.cards, min: partial ? 0 : Math.min(n, d.cards.length), max: n };
  }
  if (wf?.type !== "PayCost" || !Array.isArray(d.choices) || !d.choices.length) return undefined;
  if (legal(seat).options.some((o) => o.cardIds)) return undefined;
  const max = Number(d.count ?? 1);
  return { revision: derived.state_revision ?? -1, cards: d.choices, min: Number(d.min_count) || max, max };
}

function chooseCards(seat: number, revision: number, cards: number[]) {
  const { st, derived } = state(seat);
  const c = cardsChoice(st.waiting_for, derived, seat);
  if (!c || actorOf(st, derived) !== seat) throw new Error("no card choice to answer");
  if (c.revision !== revision) throw new Error("stale action: the game moved on, choose again");
  if (cards.length < c.min || cards.length > c.max || !cards.every((id) => c.cards.includes(id))) {
    throw new Error(`Choose ${c.min === c.max ? c.max : `${c.min} to ${c.max}`} of the offered cards.`);
  }
  legalCache = null;
  capture_(seat);
  const r = w.submit_action(seat, { type: "SelectCards", data: { cards } });
  const err = rejected(r);
  const rule = st.waiting_for?.type === "SearchChoice" ? searchRule(st.waiting_for.data?.constraint) : "";
  if (err) throw new Error(rule ? `Not allowed: choose cards ${rule}.` : `Not allowed: ${err}`);
  return { ...outcome(r) };
}

/** A mode choice's mode texts, for the client's picker (the engine lists one action per combination). */
function modeTexts(wf: Any): string[] | undefined {
  if (wf?.type !== "ModeChoice" && wf?.type !== "AbilityModeChoice") return undefined;
  const texts: string[] = wf.data?.modal?.mode_descriptions ?? [];
  return texts.length ? texts.map((t, i) => (t ? effectText(t, "it", 200) : `Mode ${i + 1}`)) : undefined;
}

function triggerOrder(wf: Any, derived: Any): TriggerOrder | undefined {
  const ts = wf?.type === "OrderTriggers" ? wf.data?.triggers : undefined;
  if (!Array.isArray(ts) || ts.length < 2) return undefined;
  return { revision: derived.state_revision ?? -1, triggers: ts.map((t: Any) => ({ label: triggerText(t, 90), ...(typeof t.source_id === "number" ? { sourceId: t.source_id } : {}) })) };
}

/** `order` is first to resolve first; the engine wants stack order (first placed resolves last, CR 405.3). */
function orderTriggers(seat: number, revision: number, order: number[]) {
  const { st, derived } = state(seat);
  const o = triggerOrder(st.waiting_for, derived);
  if (!o || actorOf(st, derived) !== seat) throw new Error("no triggers to order");
  if (o.revision !== revision) throw new Error("stale action: the game moved on, choose again");
  if (order.length !== o.triggers.length || new Set(order).size !== order.length || !order.every((i) => Number.isInteger(i) && i >= 0 && i < order.length)) {
    throw new Error("Put every trigger in the order once.");
  }
  legalCache = null;
  capture_(seat);
  const r = w.submit_action(seat, { type: "OrderTriggers", data: { order: [...order].reverse() } });
  const err = rejected(r);
  if (err) throw new Error(`Not allowed: ${err}`);
  return { ...outcome(r) };
}

/** Submits a client-built combat declaration; the engine validates the whole declaration. */
function declareCombat(seat: number, revision: number, kind: "DeclareAttackers" | "DeclareBlockers", data: (wf: Any) => Any) {
  const { st, derived } = state(seat);
  const wf = st.waiting_for;
  if (wf?.type !== kind || actorOf(st, derived) !== seat) throw new Error(`not at ${kind}`);
  if ((derived.state_revision ?? -1) !== revision) throw new Error("stale action: the game moved on, choose again");
  const action = { type: kind, data: data(wf) };
  legalCache = null;
  capture_(seat);
  const r = w.submit_action(seat, action);
  const err = rejected(r);
  if (err) {
    // The engine's refusal is generic; name the broken block rule when the prompt data shows it.
    const named = (id: number) => (st.objects?.[id]?.controller === seat ? objName(st, id) : ownedName(st, id, seat));
    const why = kind === "DeclareBlockers" ? blockProblem(wf.data, action.data.assignments, (id) => objName(st, id))
      : attackProblem(wf.data, action.data.attacks, named, (t) => targetName(st, t));
    throw new Error(`Not allowed: ${why ?? err.replace(/ObjectId\((\d+)\)/g, (_m: string, id: string) => objName(st, Number(id)))}`);
  }
  return { ...outcome(r) };
}

function declareAttacks(seat: number, revision: number, attacks: [number, number][]) {
  return declareCombat(seat, revision, "DeclareAttackers", (wf) => {
    const targets: Any[] = wf.data?.valid_attack_targets ?? [];
    const pairs = attacks.map(([id, i]) => {
      if (!targets[i]) throw new Error("unknown attack target");
      return [id, targets[i]];
    });
    return { attacks: pairs, bands: [] };
  });
}

function declareBlocks(seat: number, revision: number, blocks: [number, number][]) {
  return declareCombat(seat, revision, "DeclareBlockers", () => ({ assignments: blocks }));
}

/** "your Sol Ring", "AI 2's Sol Ring", "Sol Ring in AI 2's graveyard", from `me`'s side. */
function ownedName(st: Any, id: number, me: number): string {
  const o = st.objects?.[id];
  const holder = o?.zone === "Battlefield" ? o.controller : o?.owner;
  if (typeof holder !== "number") return objName(st, id);
  // The shared names call the human "You"; an AI seat reading this needs a third-person owner.
  const who = holder === me ? "your" : seatName(holder) === "You" ? "the human player's" : whose(holder, seatName);
  const zone = o.zone === "Battlefield" ? "" : ` in ${who} ${zoneWord(o.zone)}`;
  const name = objName(st, id);
  return zone ? `${name}${zone}` : ownedPhrase(name, who);
}

function targetName(st: Any, t: Any): string {
  if (!t) return "nothing";
  if (typeof t.Player === "number") return seatName(t.Player);
  if (typeof t.Object === "number") return objName(st, t.Object);
  if (t.type === "Player") return seatName(t.data);
  if (t.type === "Object") return objName(st, t.data);
  if (t.type === "Planeswalker" || t.type === "Battle") return objName(st, t.data);
  return JSON.stringify(t);
}

/** Readable label for actions without a dedicated case: object ids become card names, players become names. */
function genericLabel(st: Any, type: string, d: Any): string {
  const words = type.replace(/([a-z])([A-Z])/g, "$1 $2");
  const parts: string[] = [];
  for (const [k, v] of Object.entries(d ?? {})) {
    if (typeof v === "number" && /(^|_)(object|source|card|creature|spacecraft|target|permanent|selection|keep|attacker|candidate)(_id)?$|_id$/.test(k)) parts.push(objName(st, v));
    // A player or card wrapped as a target ({type: "Player", data: 1}, {Object: 7}).
    else if (v && typeof v === "object" && !Array.isArray(v) && toTarget(v)) parts.push(targetName(st, v));
    else if (typeof v === "number" && /player|opponent|recipient/.test(k)) parts.push(seatName(v));
    else if (Array.isArray(v) && v.every((x) => typeof x === "number") && /ids?$|cards$|objects$/.test(k)) parts.push(v.map((x) => objName(st, x)).join(", "));
    else if (typeof v === "boolean") parts.push(`${k.replace(/_/g, " ")}: ${v ? "yes" : "no"}`);
    else if (typeof v === "string" || typeof v === "number") parts.push(String(v));
  }
  return parts.length ? `${words}: ${parts.join(", ")}` : words;
}

function describe(st: Any, a: Any): Omit<ActionOption, "id" | "kind"> {
  const d = a.data ?? {};
  const mana = manaLabel(a, st.waiting_for?.type ?? "", (id) => objName(st, id));
  if (mana) return mana;
  switch (a.type) {
    case "PassPriority": return { label: st.stack?.length ? "Pass (let it resolve)" : "Pass priority" };
    case "PlayLand": return { label: `Play ${objName(st, d.object_id)}`, cardId: d.object_id };
    case "ChooseAlternativeCast": {
      const wd = st.waiting_for?.data ?? {};
      return { label: alternativeCastLabel(String(d.choice), wd, manaText), ...(typeof wd.object_id === "number" ? { cardId: wd.object_id } : {}) };
    }
    case "CastSpell": {
      const t = (d.targets ?? []).map((id: number) => objName(st, id));
      const o = st.objects?.[d.object_id];
      const fromCommand = (st.command_zone ?? []).includes(d.object_id);
      const tax = fromCommand && o ? commanderTax(st, o) : 0;
      // A graveyard cast names what allows it, and that permanent's menu lists it too (Exploration Broodship).
      const via = o?.zone === "Graveyard" ? graveyardCastSources(st, o) : [];
      const where = fromCommand ? ` from the command zone${tax ? ` (tax +${tax})` : ""}`
        : o?.zone === "Graveyard" ? ` from your graveyard${via.length === 1 ? ` (${via[0].name})` : ""}` : "";
      return { label: `Cast ${objName(st, d.object_id)}${where}${t.length ? ` targeting ${t.join(", ")}` : ""}`, cardId: d.object_id, ...(via.length === 1 ? { viaId: via[0].id } : {}) };
    }
    case "ActivateAbility": {
      const o = st.objects?.[d.source_id];
      const ab = o?.abilities?.[d.ability_index];
      const desc = ab?.description;
      // Cycling, channel and the like are used from hand or graveyard instead of casting: name them.
      if (ab?.ability_tag && o?.zone !== "Battlefield") return { label: handAbilityLabel(objName(st, d.source_id), ab, costText(ab.cost)), cardId: d.source_id };
      return { label: `Activate ${objName(st, d.source_id)}${desc ? `: ${desc}` : ""}`, cardId: d.source_id };
    }
    case "DeclareAttackers": {
      const attacks: Any[] = d.attacks ?? [];
      if (!attacks.length) return { label: "No attack" };
      return { label: `Attack: ${attacks.map(([id, t]: Any) => `${objName(st, id)} -> ${targetName(st, t)}`).join(", ")}` };
    }
    case "DeclareBlockers": {
      const asg: Any[] = d.assignments ?? [];
      if (!asg.length) return { label: "No blocks" };
      return { label: `Block: ${asg.map(([b, at]: Any) => `${objName(st, b)} blocks ${objName(st, at)}`).join(", ")}` };
    }
    case "ChooseTarget": {
      // An optional target slot ("up to two"): null skips it.
      if (!d.target) return { label: "Skip this target" };
      const t = toTarget(d.target);
      const me = st.waiting_for?.data?.player;
      const gy = t && "seat" in t && /graveyard/i.test(decisionText(st)) ? ` (graveyard ${st.players?.[t.seat]?.graveyard?.length ?? 0})` : "";
      const name = t && "seat" in t ? (t.seat === me ? "yourself" : targetName(st, d.target)) : t ? ownedName(st, t.card, me) : targetName(st, d.target);
      return { label: `Target ${name}${gy}`, ...(t && "card" in t ? { cardId: t.card } : {}) };
    }
    case "SelectTargets": return { label: `Targets: ${(d.targets ?? []).map((t: Any) => targetName(st, t)).join(", ")}` };
    case "SelectCards": {
      const c: number[] = d.cards ?? [];
      // Paying a cost says what happens to the card: "Discard Atsushi", not "Choose Atsushi".
      const wd = st.waiting_for?.data ?? {};
      const pay = st.waiting_for?.type === "PayCost" ? ({ Discard: "Discard", Sacrifice: "Sacrifice", Reveal: "Reveal", ExileFromZone: "Exile" } as Record<string, string>)[wd.kind?.type ?? ""] : undefined;
      return { label: c.length ? `${pay ?? "Choose"} ${c.map((id) => objName(st, id)).join(", ")}` : "Choose nothing", cardIds: c };
    }
    case "DecideOptionalEffect": return { label: optionalLabel(st, !!d.accept) };
    case "DecideOptionalEffectAndRemember":
      return { label: `${variantName(d.choice) === "Decline" ? "Always no" : "Always yes"} ${variantName(d.scope) === "SameCard" ? "for every copy of this card" : "for this trigger"}` };
    case "ChoosePile": {
      // CR 700.3: name the cards in each pile; two "Choose pile" buttons say nothing.
      const cur = st.waiting_for?.data?.current ?? {};
      const side = variantName(d.pile) === "B" ? "B" : "A";
      const ids: number[] = (side === "A" ? cur.pile_a : cur.pile_b) ?? [];
      return { label: `Pile ${side === "A" ? 1 : 2}: ${ids.length ? ids.map((id) => objName(st, id)).join(", ") : "no cards"}` };
    }
    case "SubmitPilePartition": {
      const a: number[] = d.pile_a ?? [];
      const b: number[] = (st.waiting_for?.data?.eligible ?? []).filter((id: number) => !a.includes(id));
      const pile = (ids: number[]) => (ids.length ? ids.map((id) => objName(st, id)).join(", ") : "no cards");
      return { label: `Pile 1: ${pile(a)}. Pile 2: ${pile(b)}`, cardIds: a };
    }
    case "ChoosePileOpponent": return { label: `${seatDoes(d.opponent, "separate")} the cards into piles` };
    case "ChooseZoneOpponentChooser": {
      const purpose = st.waiting_for?.data?.purpose;
      if (purpose === "PerPlayerChoiceOrder") return { label: `${seatName(d.opponent) === "You" ? "Your" : `${seatName(d.opponent)}'s`} cards next` };
      if (purpose === "SubstituteArranger") return { label: `${seatDoes(d.opponent, "arrange")} them` };
      return { label: seatDoes(d.opponent, "choose") };
    }
    case "ChooseRingBearer": return { label: `Make ${objName(st, d.target)} your Ring-bearer`, cardId: d.target };
    case "MulliganDecision": {
      const c = typeof d.choice === "string" ? d.choice : d.choice?.type;
      if (c === "Keep") return { label: "Keep this hand" };
      if (c === "Mulligan") return { label: "Mulligan (shuffle, draw a new hand)" };
      return { label: `Mulligan: ${c ?? JSON.stringify(d.choice)}` };
    }
    case "ChooseStartingPlayer": {
      const who = seatName(d.player);
      return { label: who === "You" ? "I go first" : `${who} goes first` };
    }
    case "ChooseOption": return { label: `Choose: ${d.choice}` };
    case "SelectModes": {
      const texts: string[] = st.waiting_for?.data?.modal?.mode_descriptions ?? [];
      const picked = (d.indices ?? []).map((i: number) => (texts[i] ? effectText(texts[i], "it", 140) : `mode ${i + 1}`));
      return { label: picked.length ? `Choose: ${picked.join(" + ")}` : "Choose no mode", modes: d.indices ?? [] };
    }
    case "ChooseReplacement": {
      const wd = st.waiting_for?.data ?? {};
      const c = wd.candidates?.[d.index ?? 0];
      if (variantName(wd.kind) === "OptionalBranch") {
        const r = optionalReplacement(st, wd.candidates?.[0]);
        if (d.index) return { label: r?.event === "Draw" ? "No, draw normally" : "No, don't use it" };
        return { label: r ? `Yes, use ${r.source}` : `Apply: ${effectText(c?.description, c?.source_name, 80)}` };
      }
      return { label: c ? `${c.source_name}: ${effectText(c.description, c.source_name, 80)}` : `Option ${(d.index ?? 0) + 1}` };
    }
    case "CancelCast": return { label: "Cancel casting" };
    case "ChooseModalFace": {
      const id = st.waiting_for?.data?.object_id;
      const back = !!d.back_face;
      const label = modalFaceLabel(st.objects?.[id], back, manaText);
      return typeof id === "number" ? { label, preview: { cardId: id, ...(back ? { backFace: true } : {}) } } : { label };
    }
    case "ChooseAdventureFace": return { label: d.creature ? "Cast the creature" : "Cast the Adventure" };
    case "DecideOptionalCost": return { label: optionalCostLabel(st, d.index ?? 0) };
    case "OrderTriggers": return { label: triggerOrderLabel(st.waiting_for?.data?.triggers ?? [], d.order ?? []) };
    case "ActivateStation":
      return d.creature_id !== undefined
        ? { label: `Station ${objName(st, d.spacecraft_id)}: tap ${objName(st, d.creature_id)}`, cardId: d.spacecraft_id }
        : { label: `Station ${objName(st, d.spacecraft_id)}`, cardId: d.spacecraft_id };
    default: {
      const label = choiceLabel(a.type, d, st.waiting_for?.data, choiceCtx(st));
      if (!label) return { label: genericLabel(st, a.type, d) };
      // A card the button names, so hovering it shows the card.
      const id = [d.selection, d.object_id, d.keep, d.source, d.equipment_id, d.vehicle_id, d.target?.data].find((x) => typeof x === "number" && st.objects?.[x]);
      return { label, ...(id !== undefined && d.target?.type !== "Player" ? { cardId: id } : {}) };
    }
  }
}

/** True the first time `label` is seen. */
function firstLabel(seen: Set<string>, label: string): boolean {
  if (seen.has(label)) return false;
  seen.add(label);
  return true;
}

function legal(seat: number): { options: ActionOption[]; autoPass: boolean; waiting?: string } {
  const { st, derived } = state(seat);
  if (actorOf(st, derived) !== seat) return { options: [], autoPass: false };
  const la = w.get_legal_actions_for_viewer_js(seat) ?? {};
  // The engine repeats identical actions (one per pending player in a simultaneous
  // mulligan, for example); keep one of each.
  const seen = new Set<string>();
  let actions: Any[] = (la.actions ?? []).filter((a: Any) => {
    const key = JSON.stringify(a);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  actions = withManaActions(st.waiting_for?.type ?? "", actions, la.legalActionsByObject ?? la.legal_actions_by_object);
  // Two Treasures make the same mana for the same cost: one button.
  if (/Mana(SourceSelection|Payment)$/.test(st.waiting_for?.type ?? "")) {
    const labels = new Set<string>();
    actions = actions.filter((a) => !/^(ActivateManaSource|TapLandForMana)$/.test(a.type) || firstLabel(labels, describe(st, a).label));
  }
  // CR 700.3: the engine lists four sample splits; offer every split so the picker can build any pile.
  if (st.waiting_for?.type === "SeparatePilesPartition") actions = withAllPartitions(st.waiting_for.data?.eligible ?? [], actions);
  // Paying again can't make an overpaid cast affordable; leave only Cancel casting.
  if (overpaid(st.waiting_for, actions)) actions = actions.filter((a) => a.type !== "DecideOptionalCost");
  // Orders of identical triggers (Squad copies, say) read the same and play the same; keep one.
  if (st.waiting_for?.type === "OrderTriggers") {
    const labels = new Set<string>();
    actions = actions.filter((a) => a.type !== "OrderTriggers" || firstLabel(labels, describe(st, a).label));
  }
  // CR 903.9a: moving your commander back is almost always right; offer it first so a quick click keeps it.
  if (st.waiting_for?.type === "CommanderZoneChoice") actions = [...actions].sort((a, b) => Number(!!b.data?.accept) - Number(!!a.data?.accept));
  // "Skip this target" first made Space (the first option) skip an optional target; real targets come first.
  if (/TargetSelection$/.test(st.waiting_for?.type ?? "")) actions = [...actions].sort((a, b) => Number(a.type === "ChooseTarget" && !a.data?.target) - Number(b.type === "ChooseTarget" && !b.data?.target));
  // Harmful effects list opponents and their things first, so the first option is never yourself.
  if (HARMFUL.test(decisionText(st))) {
    const own = (a: Any) => {
      const t = a.type === "ChooseTarget" ? toTarget(a.data?.target) : null;
      return t && ("seat" in t ? t.seat === seat : st.objects?.[t.card]?.controller === seat) ? 1 : 0;
    };
    actions = actions.map((a, i) => [a, i] as const).sort((x, y) => own(x[0]) - own(y[0]) || x[1] - y[1]).map(([a]) => a);
  }
  const revision = derived.state_revision ?? -1;
  legalCache = { seat, revision, actions };
  // Ids carry the state revision so a click on an outdated option can never
  // be applied to a different option list.
  const options = numberRepeats(actions.map((a, i): ActionOption => ({ id: actionId(revision, i), kind: a.type, ...describe(st, a) })));
  return { options, autoPass: !!la.autoPassRecommended && !targetedBy(st, seat), waiting: st.waiting_for?.type };
}

const HARMFUL = /\b(destroy|exile|damage|sacrifice|discard|loses? .*life|counter target|tap target|mill|return target .* to (its|their) owner's hand)\b|-\d+\/-\d+/i;

/** What the current target prompt's effect says: the trigger text, else the abilities of the card being cast. */
function decisionText(st: Any): string {
  const d = st.waiting_for?.data ?? {};
  if (d.description) return String(d.description);
  const o = st.objects?.[decisionSource(st.waiting_for) ?? -1];
  return (o?.abilities ?? []).map((a: Any) => a?.description ?? "").join(" ");
}

/** Cards offered by a choose-cards prompt (they may be in a library or hand), for the picker. */
function pickCards(st: Any, seat: number, wf: Any, derived: Any): { pick?: CardView[] } {
  const ids = new Set([...legal(seat).options.flatMap((o) => o.cardIds ?? []), ...(cardsChoice(wf, derived, seat)?.cards ?? [])]);
  const cards = [...ids].map((id) => st.objects[id]).filter(Boolean).map(cardView);
  return cards.length ? { pick: cards } : {};
}

/** An opponent's spell or ability on top of the stack targets this player or something they control. */
function targetedBy(st: Any, seat: number): boolean {
  const top = (st.stack ?? [])[(st.stack ?? []).length - 1];
  if (!top || top.controller === seat) return false;
  return abilityTargets(top.kind?.data?.ability).some((t) =>
    "seat" in t ? t.seat === seat : st.objects[t.card]?.controller === seat);
}

/** Log lines plus any dice rolled, from one engine result. `action`: what was submitted, to say what it responded to. */
function outcome(r: Any, action?: Any): { logs: Line[]; rolls: DieRoll[] } {
  const events: Any[] = r?.result?.events ?? r?.events ?? [];
  const rolls = events
    .filter((e) => (e?.type === "DieRolled" && typeof e.data?.result === "number") || (e?.type === "CoinFlipped" && typeof e.data?.won === "boolean"))
    .map((e): DieRoll => e.type === "CoinFlipped"
      ? { seat: e.data.player_id, sides: 2, result: e.data.won ? 1 : 0, won: e.data.won }
      : { seat: e.data.player_id, sides: e.data.sides, result: e.data.result });
  // One read of the whole game for this result: each read serializes every object out of WASM.
  const st = state(null).st;
  const logs = collapse(storyLines(logsFrom(st, r), events, action, { name: (id) => objName(st, id), seatName, stack: lastStack }));
  // CR 903.8: a commander cast from the command zone costs 2 more each time; say what the next one costs.
  const cast = action?.type === "CastSpell" ? st.objects?.[action.data?.object_id] : null;
  if (cast?.is_commander) {
    const line = logs.find((l) => / casts? /.test(l.text) && l.text.includes(cast.name));
    if (line) line.text = `${line.text} (commander; next cast from the command zone costs ${commanderTax(st, cast)} more)`;
  }
  // Life paid as part of casting (Toxic Deluge, Snuff Out) has no "effect resolves" source; say it was a cost.
  const added = (st.stack ?? []).filter((x: Any) => !lastStack.some((y) => y.id === x.id) && x.kind?.type === "Spell");
  for (const item of added) {
    const who = seatName(item.controller);
    const spell = objName(st, item.source_id ?? item.id);
    for (const l of logs) if (l.text.startsWith(`${who} `) && /^.+ loses? \d+ life$/.test(l.text)) l.text = `${l.text} (paid to cast ${spell})`;
  }
  // "From each opponent's graveyard" passes over empty graveyards in silence; say whose were empty.
  const moved = new Set<number>(events.filter((e) => e?.type === "ZoneChanged" && variantName(e.data?.from) === "Graveyard")
    .map((e) => st.objects?.[e.data.object_id]?.owner).filter((o): o is number => typeof o === "number"));
  for (const item of lastStack) {
    if (!item.graveyards || item.controller === undefined || (st.stack ?? []).some((x: Any) => x.id === item.id)) continue;
    const text = emptyGraveyardLine(item.name, item.graveyards, item.controller, st.players ?? [], moved, seatName);
    if (text) logs.push({ seat: item.controller, text });
  }
  return { logs, rolls };
}

function logsFrom(st: Any, r: Any): Line[] {
  const controller = (id: number): number | undefined => st.objects?.[id]?.controller ?? st.objects?.[id]?.owner;
  const owner = (id: number): number | undefined => st.objects?.[id]?.owner;
  const creature = (id: number): boolean => (st.objects?.[id]?.card_types?.core_types ?? []).includes("Creature");
  return logLines(r?.result?.log_entries ?? r?.log_entries ?? [], r?.result?.events ?? r?.events ?? [], { seatName, controller, owner, creature, lastHit, hurtBy, hurtBySeat });
}

function rejected(r: Any): string | null {
  if (!r) return "no result";
  if (r.status === "rejected" && r.rejection?.message) return String(r.rejection.message);
  if (r.status && r.status !== "applied") return `${r.status}${r.reason ? `: ${JSON.stringify(r.reason).slice(0, 200)}` : ""}`;
  if (r.error) return String(r.error);
  return null;
}

function actionId(revision: number, index: number): string {
  return `r${revision}a${index}`;
}

/** `capture`: a human's own choice, which undo can take back. Auto-passes and AI picks don't capture. */
function submit(seat: number, id: string, capture = true): { logs: { seat: number | null; text: string }[] } {
  const m = /^r(-?\d+)a(\d+)$/.exec(id);
  if (!m) throw new Error("malformed action id");
  legal(seat);
  if (!legalCache || legalCache.seat !== seat || legalCache.revision !== Number(m[1])) {
    throw new Error("stale action: the game moved on, choose again");
  }
  const action = legalCache.actions[Number(m[2])];
  if (!action) throw new Error("unknown action");
  legalCache = null;
  if (capture) capture_(seat);
  const r = w.submit_action(seat, action);
  const err = rejected(r);
  if (err) throw new Error(`engine rejected action: ${err}`);
  return { ...outcome(r, action) };
}

function sameAction(a: Any, b: Any): boolean {
  return canonical(a) === canonical(b);
}

/**
 * The engine AI sometimes proposes nothing (seen with two triggers on the stack mid-combat). Rather than freeze
 * the table, pass priority if that is legal, else take the first legal option.
 */
function fallbackId(seat: number): string | null {
  legal(seat);
  if (!legalCache?.actions.length || legalCache.seat !== seat) return null;
  const pass = legalCache.actions.findIndex((a) => a.type === "PassPriority");
  return actionId(legalCache.revision, pass >= 0 ? pass : 0);
}

/**
 * The engine AI's move from the last aiPreview, so aiAct submits it instead of searching again (each search
 * runs up to the engine's time budget). Any other call that can change the game drops it (see the dispatcher).
 */
let previewed: { seat: number; difficulty: string; p: Any } | null = null;

/** Calls that keep `previewed`: the read-only ones, and aiAct, which takes or drops it itself. Any other call drops it. */
const KEEPS_PREVIEW = new Set(["view", "legal", "aiPreview", "bracket", "aiAct"]);

/** The AI loop guard's per-seat record (server/engine/retry-guard.ts). */
const tries: Tries = new Map();

/** Heuristic AI's choice plus the labelled legal options, for the LLM advisor. */
function aiPreview(seat: number, difficulty: string): Any {
  const opts = legal(seat);
  const p = w.get_ai_action_proposal(difficulty, seat);
  previewed = p ? { seat, difficulty, p } : null;
  if (!p) {
    const id = fallbackId(seat);
    if (!id) return { ok: false };
    const { st } = state(seat);
    const label = opts.options.find((o) => o.id === id)?.label ?? "Pass";
    return {
      ok: true, kind: st.waiting_for.type, options: opts.options, heuristicId: id, heuristicLabel: label,
      situation: situation(st, seat),
      context: { ownTurn: st.active_player === seat, stack: st.stack?.length ?? 0, phase: String(st.phase), turn: st.turn_number },
    };
  }
  const idx = legalCache?.actions.findIndex((a) => sameAction(a, p.action)) ?? -1;
  const { st } = state(seat);
  return {
    ok: true,
    kind: st.waiting_for.type,
    options: opts.options,
    heuristicId: idx >= 0 && legalCache ? actionId(legalCache.revision, idx) : null,
    // The move the seat will make, after its style (talk describes this one).
    heuristicLabel: describe(st, styled(seat, p.action, difficulty)).label,
    situation: situation(st, seat),
    context: { ownTurn: st.active_player === seat, stack: st.stack?.length ?? 0, phase: String(st.phase), turn: st.turn_number },
  };
}

/** An AI seat's answer to a "may" effect, read before it is submitted (the engine logs only what then happens). */
function aiMay(seat: number, action: Any): Line | null {
  if (action?.type !== "DecideOptionalEffect") return null;
  const { st } = state(null);
  if (st.waiting_for?.type !== "OptionalEffectChoice") return null;
  const d = st.waiting_for.data ?? {};
  return { seat, text: mayLine(seatName(seat), d.source_display_name ?? objName(st, d.source_id), String(d.description ?? ""), !!action.data?.accept) };
}

function withMay<T extends { logs: Line[] }>(may: Line | null, res: T): T {
  return may ? { ...res, logs: [may, ...res.logs] } : res;
}

/** Act for an AI seat. With an option id, submit that legal action; otherwise use the engine AI. */
function aiAct(seat: number, difficulty: string, optionId: string | null): Any {
  if (optionId) {
    previewed = null;
    const m = /a(\d+)$/.exec(optionId);
    let chosen = m ? legal(seat) && legalCache?.actions[Number(m[1])] : undefined;
    // The model can repeat a spell the seat cannot finish, as the engine does (see `tries`).
    if (chosen && legalCache && retrying(tries, seat, state(seat).st, chosen)) {
      const out = legalCache.actions.indexOf(giveUp(chosen, legalCache.actions));
      if (out >= 0) {
        optionId = actionId(legalCache.revision, out);
        chosen = legalCache.actions[out];
      }
    }
    noteTry(tries, seat, state(seat).st, chosen);
    checkpoint = null;
    const may = aiMay(seat, chosen);
    return { ...withMay(may, submit(seat, optionId, false)), acted: true, passed: chosen?.type === "PassPriority", play: aiPlay(seat, chosen) };
  }
  checkpoint = null;
  const reused = previewed?.seat === seat && previewed.difficulty === difficulty ? previewed.p : null;
  previewed = null;
  const p = reused ?? w.get_ai_action_proposal(difficulty, seat);
  if (!p) {
    const id = fallbackId(seat);
    return id ? aiAct(seat, difficulty, id) : { logs: [], acted: false };
  }
  // The seat's style may reshape the engine's plan; if the engine refuses the reshaped move, play its own.
  const mine = styled(seat, p.action, difficulty);
  if (mine !== p.action) {
    noteTry(tries, seat, state(seat).st, mine);
    const may = aiMay(seat, mine);
    const r = w.submit_action(seat, mine);
    if (!rejected(r)) {
      legalCache = null;
      return { ...withMay(may, outcome(r, mine)), acted: true, passed: mine?.type === "PassPriority", play: aiPlay(seat, mine) };
    }
  }
  const before = tries.get(seat);
  noteTry(tries, seat, state(seat).st, p.action);
  const may = aiMay(seat, p.action);
  const r = w.submit_ai_action_proposal(p.token, seat, p.action);
  // The engine voids a proposal on any change to the game; if one slipped past `previewed`, search again.
  if (reused && r?.status === "stale") {
    if (before) tries.set(seat, before);
    else tries.delete(seat);
    return aiAct(seat, difficulty, null);
  }
  const err = rejected(r);
  if (err) throw new Error(`AI action rejected: ${err}`);
  legalCache = null;
  return { ...withMay(may, outcome(r, p.action)), acted: true, passed: p.action?.type === "PassPriority", play: aiPlay(seat, p.action) };
}

/** The table from `seat`'s side, for its style. */
function tableFor(st: Any, seat: number, skill?: string): Table {
  const onField = (st.battlefield ?? []).map((id: number) => st.objects?.[id]).filter(Boolean);
  const creatures = onField.filter((o: Any) => o.card_types?.core_types?.includes("Creature"))
    .map((o: Any) => ({ id: o.id, controller: o.controller, power: Number(o.power ?? 0), toughness: Number(o.toughness ?? 0), tapped: !!o.tapped }));
  return {
    me: seat,
    round: Number(st.players?.find((p: Any) => p.id === st.active_player)?.turns_taken ?? 1),
    seats: (st.players ?? []).map((p: Any) => ({
      seat: p.id,
      life: p.life,
      alive: !p.is_eliminated,
      power: creatures.filter((c: Any) => c.controller === p.id).reduce((n: number, c: Any) => n + Math.max(0, c.power), 0),
      openMana: onField.filter((o: Any) => o.controller === p.id && !o.tapped && o.card_types?.core_types?.includes("Land")).length,
    })),
    creatures,
    hurtBy: Object.fromEntries(hurtBySeat.get(seat) ?? []),
    dealt: Object.fromEntries([...hurtBySeat].map(([victim, by]) => [victim, by.get(seat) ?? 0])),
    ...(skill ? { skill } : {}),
    fair: fairFight,
  };
}

const WIPE = /\b(destroy|exile) all\b|\ball (other )?creatures get -|\beach (other )?creature\b.*\b(destroy|sacrifice|-\d)/i;

/** The engine's proposed move for an AI seat, reshaped by the seat's play style (or unchanged). */
function styled(seat: number, action: Any, skill?: string): Any {
  if (!action) return action;
  const st = state(seat).st;
  // Every AI seat: don't spend a Monolith's own mana untapping it (the engine AI does, up to 4 times a turn).
  // shortcut: text match on "{N}: Untap ~."; drop once phase-rs/phase#12196 values these activations in the engine.
  if (action.type === "ActivateAbility" && onlyUntapsItself(st.objects?.[action.data?.source_id]?.abilities?.[action.data?.ability_index]?.description)) {
    return (legal(seat) && legalCache?.actions.find((a) => a.type === "PassPriority")) ?? action;
  }
  if (retrying(tries, seat, st, action)) return giveUp(action, (legal(seat) && legalCache?.actions) || []) ?? action;
  const style = seats[seat]?.style;
  // Every AI seat spreads its attacks and plays to its skill; a human's "Let the AI decide" keeps the engine's move.
  if (seats[seat]?.human) return action;
  const t = tableFor(st, seat, skill);
  const s = isStyle(style) ? style : undefined;
  const wf = st.waiting_for ?? {};
  const d = action.data ?? {};
  if (action.type === "DeclareAttackers" && wf.type === "DeclareAttackers") {
    const by: Record<string, Any[]> | undefined = wf.data?.valid_attack_targets_by_attacker ?? undefined;
    const all: Any[] = wf.data?.valid_attack_targets ?? [];
    const attacks = styleAttacks(s, t, d.attacks ?? [], (id) => by?.[String(id)] ?? all);
    if (canonical(attacks) === canonical(d.attacks ?? [])) return action;
    const mine = { ...action, data: { ...d, attacks } };
    // The engine planned its attack around combat taxes; a redirected one it cannot pay comes straight back.
    return retrying(tries, seat, st, mine) ? giveUp(mine, (legal(seat) && legalCache?.actions) || []) : mine;
  }
  if (action.type === "DeclareBlockers" && wf.type === "DeclareBlockers") {
    const incoming = (st.combat?.attackers ?? []).filter((a: Any) => { const x = toTarget(a.attack_target); return !!x && "seat" in x && x.seat === seat; }).map((a: Any) => a.object_id);
    const blocks = styleBlocks(s, t, d.assignments ?? [], incoming, wf.data?.valid_block_targets ?? {});
    if (blocks.length === (d.assignments ?? []).length) return action;
    const mine = { ...action, data: { ...d, assignments: blocks } };
    return retrying(tries, seat, st, mine) ? giveUp(mine, (legal(seat) && legalCache?.actions) || []) : mine;
  }
  if (action.type === "CastSpell" && !allowsWipe(s, t)) {
    const text = (st.objects?.[d.object_id]?.abilities ?? []).map((a: Any) => a?.description ?? "").join(" ");
    const pass = WIPE.test(text) ? legal(seat) && legalCache?.actions.find((a) => a.type === "PassPriority") : undefined;
    return pass ?? action;
  }
  if (action.type === "ChooseTarget" && /TargetSelection$/.test(wf.type ?? "") && HARMFUL.test(decisionText(st))) {
    legal(seat);
    const list = (legalCache?.actions ?? []).filter((a) => a.type === "ChooseTarget");
    const engine = list.findIndex((a) => sameAction(a, action));
    if (engine < 0) return action;
    return list[styleTarget(s, t, list.map((a) => toTarget(a.data?.target)), engine)] ?? action;
  }
  return action;
}

/** Interaction an AI seat used, for the end-of-game summary: blocks, and spells or abilities on another player's turn or in response. */
function aiPlay(seat: number, action: Any): "block" | "response" | null {
  if (action?.type === "DeclareBlockers" && (action.data?.assignments ?? []).length) return "block";
  if ((action?.type === "CastSpell" || action?.type === "ActivateAbility") && (lastActive !== seat || lastStack.length)) return "response";
  return null;
}

function situation(st: Any, seat: number): string {
  const lines: string[] = [`Turn ${st.turn_number}, ${st.phase}, active player: ${seatName(st.active_player)}.`];
  for (const p of st.players) {
    if (p.is_eliminated) {
      lines.push(`${seatName(p.id)}: eliminated.`);
      continue;
    }
    const perms = (st.battlefield ?? []).map((id: number) => st.objects[id]).filter((o: Any) => o?.controller === p.id);
    const creatures = creatureList(perms.filter((o: Any) => o.card_types?.core_types?.includes("Creature"))
      .map((o: Any) => ({ name: o.name, power: o.power, toughness: o.toughness, tapped: !!o.tapped })));
    const others = perms.filter((o: Any) => !o.card_types?.core_types?.includes("Creature") && !o.card_types?.core_types?.includes("Land"))
      .map((o: Any) => o.name);
    const lands = perms.filter((o: Any) => o.card_types?.core_types?.includes("Land"));
    const untapped = lands.filter((o: Any) => !o.tapped).length;
    const cmd = (st.command_zone ?? []).map((id: number) => st.objects[id]).filter((o: Any) => o?.owner === p.id).map((o: Any) => o.name);
    lines.push(
      `${seatName(p.id)}${p.id === seat ? " (you)" : ""}: life ${p.life}${p.poison_counters ? `, poison ${p.poison_counters}` : ""}, ` +
      `hand ${p.hand?.length ?? 0}, lands ${lands.length} (${untapped} untapped)` +
      `${cmd.length ? `, command zone: ${cmd.join(", ")}` : ""}` +
      `${creatures ? `; creatures: ${creatures}` : ""}` +
      `${others.length ? `; other: ${others.slice(0, 10).join(", ")}` : ""}`,
    );
  }
  if (st.stack?.length) {
    lines.push(`Stack (top first): ${[...st.stack].reverse().map((e: Any) => `${objName(st, e.source_id)} from ${seatName(e.controller)}`).join("; ")}`);
  }
  const hand = (st.players[seat]?.hand ?? []).map((id: number) => objName(st, id));
  if (hand.length) lines.push(`Your hand: ${hand.join(", ")}`);
  return lines.join("\n");
}

function newGame(cfg: { gameId: string; seats: SeatMeta[]; printings: Record<string, string>; seed: number; fairFight?: boolean }): Any {
  gameId = cfg.gameId;
  seats = cfg.seats;
  printings = cfg.printings;
  fairFight = !!cfg.fairFight;
  legalCache = null;
  seenNames.clear();
  tries.clear();
  lastHit.clear();
  hurtBy.clear();
  hurtBySeat.clear();
  const lists = seats.map((s) => ({ commander: s.commander, main_deck: s.mainDeck }));
  const r = w.initialize_game(
    { player: lists[0], opponent: lists[1], ai_decks: lists.slice(2) },
    cfg.seed, commanderFormat, null, seats.length, null,
  );
  if (r?.error) throw new Error(`engine refused game: ${JSON.stringify(r).slice(0, 400)}`);
  return { ...outcome(r) };
}

/** Answers ChooseStartingPlayer for whoever the engine asked, naming `starter` (the opening roll winner). */
function startWith(starter: number): Any {
  const { st, derived } = state(null);
  if (st.waiting_for?.type !== "ChooseStartingPlayer") return { logs: [], ok: false };
  const actor = actorOf(st, derived);
  if (actor === null) return { logs: [], ok: false };
  legal(actor);
  const action = legalCache?.actions.find((a: Any) => a.type === "ChooseStartingPlayer" && a.data?.player === starter);
  if (!action) return { logs: [], ok: false };
  legalCache = null;
  const r = w.submit_action(actor, action);
  const err = rejected(r);
  if (err) throw new Error(`engine rejected starting player: ${err}`);
  return { ...outcome(r), ok: true };
}

/** Priority-passing preferences (CR 117.4 auto-pass, phase stops). Not in the legal list; the engine checks the actor. */
function setPassing(seat: number, req: Any) {
  const action = passingAction(req);
  legalCache = null;
  const r = w.submit_action(seat, action);
  const err = rejected(r);
  if (err) throw new Error(`engine rejected ${req.type}: ${err}`);
  return { ...outcome(r) };
}

function passingAction(req: Any): Any {
  switch (req.type) {
    case "pass-turn":
    case "pass-to-my-turn":
      return { type: "SetAutoPass", data: { mode: { type: "UntilTurnBoundary", until: req.type === "pass-turn" ? "EndOfCurrentTurn" : "MyNextTurnStart", first_pass: "Unconditional" } } };
    case "resolve": return { type: "SetAutoPass", data: { mode: { type: "UntilStackEmpty" } } };
    case "cancel": return { type: "CancelAutoPass" };
    case "stops": return { type: "SetPhaseStops", data: { stops: req.stops } };
    case "mode": return { type: "SetPriorityPassingMode", data: { mode: req.mode } };
    default: throw new Error("unknown passing request");
  }
}

/** The viewer's live auto-pass session, stops and mode, from engine state. */
function passingView(st: Any, seat: number): PassingView {
  const ap = mapGet(st.auto_pass, seat);
  const until = !ap ? null : ap.type === "UntilStackEmpty" ? "stack" : ap.data?.until === "MyNextTurnStart" || ap.until === "MyNextTurnStart" ? "my-turn" : "end-of-turn";
  const stops = (mapGet(st.phase_stops, seat) ?? []).map((x: Any) => (typeof x === "string" ? { phase: x, scope: "AllTurns" } : x));
  return { until, stops, mode: mapGet(st.priority_passing_modes, seat) ?? "Standard" };
}

/** Engine HashMaps serialize as objects keyed by id, or as [key, value] pairs. */

/** Saves the engine's checkpoint before a human's own action, for undo. */
function capture_(seat: number): void {
  const c = w.capture_local_checkpoint(null);
  checkpoint = c?.kind === "captured" && typeof c.json === "string" ? { seat, json: c.json, scope: c.context?.scope ?? "" } : null;
}

/** Take back the seat's last own action. The engine decides whether that is still allowed. */
function undo(seat: number) {
  const cp = checkpoint;
  if (!cp || cp.seat !== seat) throw new Error("Nothing to take back");
  checkpoint = null;
  legalCache = null;
  const r = w.undo_to_checkpoint(cp.json, cp.scope);
  if (r?.status !== "restored") throw new Error(`Can't take that back${r?.reason ? `: ${r.reason}` : ""}`);
  return { logs: [{ seat, text: `${seatName(seat)} took back their last action` }] };
}

/** The engine's Commander bracket estimate for one deck; null without a commander. */
function bracket(commander: string[], mainDeck: string[]): Any {
  return w.estimate_bracket_for_deck({ deck: { commander, main_deck: mainDeck } }) ?? null;
}

/** Loads a crash report's saved state (scripts/replay-crash.mts); a crash while replaying writes no new report. */
let replaying = false;
function restore(r: { gameId: string; seats: { name: string; human: boolean; commander: string[] }[]; stateBefore: unknown }) {
  replaying = true;
  gameId = r.gameId;
  seats = r.seats.map((x) => ({ ...x, mainDeck: [] }));
  w.import_game_state(JSON.stringify(r.stateBefore));
}

const methods: Record<string, (...args: Any[]) => unknown> = { restore, newGame, view, legal, submit, declareAttacks, declareBlocks, chooseCards, orderTriggers, setPassing, aiPreview, aiAct, startWith, undo, bracket };

// console_error_panic_hook reports a Rust panic through console.error, then the call throws "unreachable".
let panicked = "";
const consoleError = console.error;
console.error = (...a: unknown[]) => {
  const text = a.map(String).join(" ");
  if (text.includes("panicked at")) panicked = panicText(text);
  consoleError(...a);
};
/** Set by the first panic: the engine's memory is unusable after one, so every later call fails with this. */
let crashed: string | null = null;
// Calls that may change the game save its state first, for a crash report. An export costs about 30 ms
// (4 MB), so the reads and the AI's preview (a search on a copy) skip it, and so do priority passes,
// most of a game's calls; a crash there exports the state after the fact.
const NO_SNAPSHOT = new Set(["view", "legal", "bracket", "restore", "aiPreview", "setPassing"]);

/** Whether a submit or aiAct call is a plain priority pass. */
function isPass(method: string, args: Any[]): boolean {
  const id = method === "submit" ? args[1] : method === "aiAct" ? args[2] : undefined;
  if (method === "aiAct" && !id) return previewed?.seat === args[0] && previewed?.p?.action?.type === "PassPriority";
  const m = typeof id === "string" ? /a(\d+)$/.exec(id) : null;
  return !!m && legalCache?.actions[Number(m[1])]?.type === "PassPriority";
}
/** The engine build for a crash report; read only then, so a missing file never stops a game. */
function engineVersion(): string {
  try { return readFileSync(join(ROOT, "engine.version"), "utf8").trim(); } catch { return "unknown"; }
}

function crash(method: string, args: Any[], saved: string | null, engineText: string | undefined): string {
  const panic = engineText ? panicText(engineText) : panicked;
  panicked = "";
  let path = "";
  if (replaying) return `engine crashed: ${panicLine(panic)}`;
  let stateBefore = saved;
  if (stateBefore === null) {
    try { stateBefore = w.export_game_state_json(); } catch { /* the panic left the engine unreadable */ }
  }
  try {
    path = writeCrashReport(join(DATA_DIR, "crashes"), {
      at: new Date().toISOString(), gameId, engine: engineVersion(), method, args, panic,
      seats: seats.map((x) => ({ name: x.name, human: x.human, commander: x.commander })),
      patches: patched.applied, stateBefore: stateBefore === null ? null : JSON.parse(stateBefore), stateTaken: saved !== null ? "before" : stateBefore !== null ? "after-crash" : "none",
    });
  } catch (e) {
    log("ERROR", `engine crash report not written: ${String(e)}`);
  }
  log("ERROR", `engine crashed in ${method}: ${panic}`, { "game.id": gameId, "crash.report": path });
  return `engine crashed (a rules engine bug): ${panicLine(panic)}${path ? ` (report: data/crashes/${path.split(/[\\/]/).pop()})` : ""}`;
}

parentPort!.on("message", (msg: { id: number; method: string; args: Any[] }) => {
  let before: string | null = null;
  try {
    if (crashed) throw new Error(crashed);
    const fn = methods[msg.method];
    if (!fn) throw new Error(`unknown method ${msg.method}`);
    if (!KEEPS_PREVIEW.has(msg.method)) previewed = null;
    if (gameId && !NO_SNAPSHOT.has(msg.method) && !isPass(msg.method, msg.args)) {
      try { before = w.export_game_state_json(); } catch { before = null; }
    }
    parentPort!.postMessage({ id: msg.id, result: fn(...msg.args) });
  } catch (e) {
    let engineText: string | undefined;
    try { engineText = w.take_last_panic_message() ?? undefined; } catch { /* unreadable after the panic */ }
    if ((engineText || panicked) && !crashed) crashed = crash(msg.method, msg.args, before, engineText);
    parentPort!.postMessage({ id: msg.id, error: crashed ?? (e instanceof Error ? e.message : String(e)) });
  }
});
parentPort!.postMessage({ ready: true });
