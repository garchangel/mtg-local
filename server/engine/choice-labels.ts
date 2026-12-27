// Plain wording for engine choices that would otherwise show the engine's own action name ("Choose Entry Attack
// Target", "Free Cast Window Choice: 34"). Pure: the worker passes lookups for names and seats.

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface ChoiceContext {
  /** A card's name from its object id. */
  name: (id: number) => string;
  /** "You", "AI 2". */
  seat: (seat: number) => string;
  /** Controller of an object, when known. */
  controller: (id: number) => number | undefined;
  /** A ManaCost as {2}{R}. */
  mana: (cost: unknown) => string;
}

/**
 * An engine enum's variant name in any of its JSON forms: "Color", {type: "Color", data}, or externally tagged
 * {Color: {...}}. String() on the last one gives "[object Object]".
 */
export function variantName(v: unknown): string {
  if (typeof v === "string") return v;
  if (!v || typeof v !== "object") return "";
  const o = v as Record<string, unknown>;
  return typeof o.type === "string" ? o.type : Object.keys(o)[0] ?? "";
}

/** "CreatureType" or {CreatureType: {...}} -> "creature type". */
const words = (t: unknown): string => variantName(t).replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

/** A TargetRef ({Player: 1}, {Object: 7}) as a name. */
function ref(t: Any, ctx: ChoiceContext): string {
  if (typeof t?.Player === "number") return ctx.seat(t.Player);
  if (typeof t?.Object === "number") return ctx.name(t.Object);
  if (t?.type === "Player" && typeof t.data === "number") return ctx.seat(t.data);
  if (typeof t?.data === "number") return ctx.name(t.data);
  return "?";
}

const list = (ids: unknown, ctx: ChoiceContext): string =>
  Array.isArray(ids) ? ids.filter((x) => typeof x === "number").map(ctx.name).join(", ") : "";

/** "AI 2", or "Jace (AI 3's planeswalker)" for an attack target ({type, data}). */
function attackTarget(t: Any, ctx: ChoiceContext): string {
  if (t?.type === "Player") return ctx.seat(t.data);
  if (typeof t?.data !== "number") return "it";
  const ctrl = ctx.controller(t.data);
  const kind = t.type === "Battle" ? "battle" : "planeswalker";
  return typeof ctrl === "number" ? `${ctx.name(t.data)} (${ctx.seat(ctrl) === "You" ? "your" : `${ctx.seat(ctrl)}'s`} ${kind})` : ctx.name(t.data);
}

/** Button text for an action, or null to use the generic label. `wd` is the prompt's data. */
export function choiceLabel(type: string, d: Any, wd: Any, ctx: ChoiceContext): string | null {
  switch (type) {
    case "ChooseEntryAttackTarget": return `Attack ${attackTarget(d.target, ctx)}`;
    case "FreeCastWindowChoice": return typeof d.selection === "number" ? `Cast ${ctx.name(d.selection)} for free` : "Done: cast nothing more";
    case "PayUnlessCost": return d.pay ? "Pay" : "Don't pay";
    case "PayCombatTax": return d.accept ? `Pay${wd?.total_cost ? ` ${ctx.mana(wd.total_cost)}` : ""} and attack` : "Don't pay (those creatures don't attack)";
    case "ChooseTopOrBottom": return d.top ? "Put it on top" : "Put it on the bottom";
    case "ChooseLegend": return `Keep ${ctx.name(d.keep)} (the other goes to the graveyard)`;
    case "ChooseX": return `X = ${d.value}`;
    case "SubmitPayAmount": return `Pay ${d.amount}`;
    case "ChooseExert": return d.exert ? `Exert ${typeof wd?.attacker === "number" ? ctx.name(wd.attacker) : "it"}` : "Don't exert";
    case "ChooseUntap": return d.untap ? `Untap ${ctx.name(d.object_id)}` : `Leave ${ctx.name(d.object_id)} tapped`;
    case "Transform": return `Transform ${ctx.name(d.object_id)}`;
    case "TurnFaceUp": return `Turn ${ctx.name(d.object_id)} face up`;
    case "Foretell": return `Foretell ${ctx.name(d.object_id)}`;
    case "Equip": return `Equip ${ctx.name(d.equipment_id)} to ${ctx.name(d.target_id)}`;
    case "CrewVehicle": return `Crew ${ctx.name(d.vehicle_id)} with ${list(d.creature_ids, ctx) || "nothing"}`;
    case "SaddleMount": return `Saddle ${ctx.name(d.mount_id)} with ${list(d.creature_ids, ctx) || "nothing"}`;
    case "ChooseGiftRecipient": return `Give the gift to ${ctx.seat(d.opponent)}`;
    case "ChooseKeptPermanents": return `Keep ${list(d.kept, ctx) || "none"}`;
    case "ChooseEnlist": return typeof d.target === "number" ? `Enlist ${ctx.name(d.target)}` : "Don't enlist";
    case "ChooseDamageSource": return ctx.name(d.source);
    case "CastSpellForFree": return `Cast ${ctx.name(d.object_id)} for free`;
    // Cascade puts a declined card on the bottom; discover puts it in your hand.
    case "CascadeChoice": return d.choice === "Cast" ? "Cast it for free" : "Don't cast it (it goes to the bottom of your library)";
    case "DiscoverChoice": return d.choice === "Cast" ? "Cast it for free" : "Don't cast it (put it into your hand)";
    case "ChooseResolutionOptionalPaymentBranch":
    case "ChooseUnlessCostBranch": return d.choice === "Pay" ? "Pay" : "Don't pay";
    case "KeepAllCopyTargets": return "Keep the same targets";
    case "RetargetSpell": {
      const t: Any[] = d.new_targets ?? [];
      return t.length ? `New target${t.length > 1 ? "s" : ""}: ${t.map((x) => (x ? ref(x, ctx) : "unchanged")).join(", ")}` : "Keep the same targets";
    }
    case "DistributeAmong": return (d.distribution ?? []).map(([t, n]: Any) => `${n} to ${ref(t, ctx)}`).join(", ") || "Nothing";
    case "AssignCombatDamage": {
      const parts = (d.assignments ?? []).filter(([, n]: Any) => n > 0).map(([id, n]: Any) => `${n} to ${ctx.name(id)}`);
      if (d.trample_damage) parts.push(`${d.trample_damage} to the player (trample)`);
      if (d.controller_damage) parts.push(`${d.controller_damage} to the planeswalker's controller`);
      return parts.length ? `Deal ${parts.join(", ")}` : "Deal no damage";
    }
    case "ChooseCastingVariant": {
      const o = wd?.options?.[d.index];
      return o ? `Cast ${words(o.variant) || "it"}${o.face ? ` (${words(o.face)} face)` : ""} for ${ctx.mana(o.mana_cost)}` : `Option ${d.index + 1}`;
    }
    case "ChooseBranch": return String(wd?.branch_descriptions?.[d.index] ?? `Option ${d.index + 1}`);
    case "ChooseEntryController": return `${ctx.seat(d.opponent)} gets control of it`;
    case "ChooseKeptCreatures": return `Keep ${list(d.kept, ctx) || "none"}`;
    case "TapForConvoke": {
      // The engine uses this one action for convoke, improvise, delve and waterbend.
      const mode = variantName(wd?.convoke_mode) || "Convoke";
      if (mode === "Delve") return `Exile ${ctx.name(d.object_id)} from your graveyard (delve, pays {1})`;
      return `Tap ${ctx.name(d.object_id)} (${mode.toLowerCase()}, pays ${mode === "Convoke" ? "{1} or one of its colors" : "{1}"})`;
    }
    case "SubmitVoteCandidate": {
      const labels: unknown[] = wd?.option_labels ?? wd?.options ?? [];
      return `Vote for ${String(labels[d.candidate_index] ?? `option ${d.candidate_index + 1}`)}`;
    }
    default: return null;
  }
}

/** Prompt text for a waiting state, or null to use the generic one. */
export function choicePrompt(type: string, d: Any, ctx: ChoiceContext): string | null {
  const card = (id: unknown, fallback: string) => (typeof id === "number" ? ctx.name(id) : fallback);
  switch (type) {
    // CR 508.4 / 508.7: put onto the battlefield attacking, or its attack moved.
    case "EntryAttackTargetChoice":
    case "MeldAttackTargetChoice":
      return d.purpose === "Reselect"
        ? `${card(d.object_id, "The creature")} is attacking. Choose who it attacks now.`
        : `${card(d.object_id, "The creature")} enters the battlefield attacking. Choose who it attacks.`;
    case "UnlessPayment": {
      const what = typeof d.effect_description === "string" ? d.effect_description.trim().replace(/\.$/, "") : "";
      // The engine's text is the card's own ("counter that spell unless its controller pays {3}").
      return what ? `Pay to prevent it? (${what})` : "Pay the cost, or let the effect happen?";
    }
    case "CombatTaxPayment": return `Attacking costs ${ctx.mana(d.total_cost)} here (a tax like Ghostly Prison's). Pay it?`;
    case "TopOrBottomChoice": return `Put ${card(d.object_id, "the card")} on top of the library or on the bottom?`;
    case "ChooseLegend": return `Legend rule: you control two named ${d.legend_name ?? "the same"}. Choose the one to keep.`;
    case "ExertChoice": return `Exert ${card(d.attacker, "this attacker")}? (It won't untap during your next untap step.)`;
    case "UntapChoice": return "Untap step: choose which of these to untap";
    case "VoteChoice": return `Vote${d.remaining_votes > 1 ? ` (${d.remaining_votes} votes left)` : ""}`;
    case "ChooseGiftRecipient": return "Choose the opponent who gets the gift";
    case "DamageSourceChoice": return "Choose a source of damage";
    case "CrewVehicle": return `Crew ${card(d.vehicle_id, "the vehicle")}: tap creatures with total power ${d.crew_power} or more`;
    case "SaddleMount": return `Saddle ${card(d.mount_id, "the mount")}: tap creatures with total power ${d.saddle_power} or more`;
    case "EquipTarget": return `Equip ${card(d.equipment_id, "the equipment")}: choose a creature you control`;
    case "PayAmountChoice": return `${card(d.source_id, "Pay")}: choose how much to pay (${d.min} to ${d.max})`;
    case "ExploreChoice": return `${card(d.source_id, "Explore")}: choose the creature that explores`;
    case "ProliferateChoice": return "Proliferate: choose any number of permanents and players to get one more of each counter they have";
    case "PopulateChoice": return "Populate: choose a creature token you control to copy";
    case "EnlistChoice": return `Enlist for ${card(d.attacker, "the attacker")}? Tap a creature that isn't attacking to add its power.`;
    case "KeepExactPermanentsChoice": return `Choose ${d.required_count} to keep; the rest are sacrificed`;
    case "KeepWithinTotalPowerChoice": return `Choose creatures to keep with total power ${d.cap} or less; the rest are sacrificed`;
    case "RevealChoice": return d.optional ? "Choose a card to reveal, or reveal none" : "Choose a card to reveal";
    case "DigBottomOrder": return `${card(d.source_id, "Bottom")}: choose the order these go on the bottom of the library`;
    case "DigRestSplitChoice": return `Choose ${d.top_count} to put on top of the library; the other ${d.bottom_count} go on the bottom`;
    case "LibraryTopArrangement": return "Arrange the top cards of the library (the first one ends up on top)";
    case "MultiTargetSelection": return d.min_targets === d.max_targets ? `Choose ${d.max_targets} targets` : `Choose ${d.min_targets} to ${d.max_targets} targets`;
    case "DistributeAmong": return `Divide ${d.total} ${words(d.unit) || ""} among the targets`.replace(/ +/g, " ");
    case "OpponentMayChoice": {
      const what = typeof d.description === "string" ? d.description.trim().replace(/\.$/, "").replace(/^(an )?opponents? may /i, "") : "";
      return `${d.source_display_name ?? card(d.source_id, "An effect")}: ${what ? `${what}?` : "use this option?"}`;
    }
    case "RemoveCountersChoice": return `${card(d.source_id, "Remove counters")}: choose the counters to remove`;
    case "MoveCountersDistribution": return `${card(d.source_id, "Move counters")}: choose where the counters go`;
    case "ChooseOneOfBranch": return `${card(d.source_id, "Choose one")}: choose one`;
    case "CopyTargetChoice": return `${card(d.source_id, "Copy")}: choose what to copy${typeof d.max_mana_value === "number" ? ` (mana value ${d.max_mana_value} or less)` : ""}`;
    case "CopyRetarget":
    case "RetargetChoice": return "The copy may have new targets: choose them, or keep the same ones";
    case "ModalFaceChoice": return `${card(d.object_id, "This card")}: cast which face?`;
    case "CastingVariantChoice": return `${card(d.object_id, "This card")}: choose how to cast it`;
    case "CostTypeChoice": return `Choose a ${words(d.choice_type) || "option"} for the cost`;
    case "ResolutionOptionalPaymentChoice": return `${card(d.source_id, "This effect")}: pay the optional cost?`;
    case "UnlessPaymentChooseCost": {
      const what = typeof d.effect_description === "string" ? d.effect_description.trim().replace(/\.$/, "") : "";
      return `Pay one of these costs to prevent it${what ? ` (${what})` : ""}, or don't pay`;
    }
    case "WardDiscardChoice": return "Ward: discard a card, or the spell or ability is countered";
    case "WardSacrificeChoice": return "Ward: sacrifice a permanent, or the spell or ability is countered";
    case "ChooseUntapSubset": return `Choose up to ${d.max} of these to untap`;
    case "ChooseTokenHost": return `${card(d.source_id, "The token")}: choose what the token is attached to`;
    case "RevealUntilKeptChoice": return `${card(d.source_id, "Reveal")}: keep ${card(d.hit_card, "this card")}?`;
    case "EntryControllerChoice": return "Choose the opponent who gains control of it";
    case "AssignCombatDamage": return `Divide ${card(d.attacker_id, "the attacker")}'s ${d.total_damage} combat damage among its blockers${d.trample ? " (with trample, the rest can go to the player)" : ""}`;
    case "PhyrexianPayment": return `${card(d.spell_object, "This spell")}: pay each Phyrexian mana with its color or 2 life`;
    case "OpeningHandBottomCards": return "Mulligan: choose the cards to put on the bottom of your library";
    case "ChooseObjectsSelection": return typeof d.max === "number" ? `Choose ${d.min} to ${d.max}` : `Choose ${d.min} or more`;
    case "ChooseFromZoneChoice": return `${card(d.source_id, "Choose")}: choose ${d.up_to ? "up to " : ""}${d.count}`;
    case "CoinFlipKeepChoice": return `Choose ${d.keep_count} coin flip${d.keep_count === 1 ? "" : "s"} to keep`;
    case "DieKeepChoice": return `Choose ${d.ignore_count} die roll${d.ignore_count === 1 ? "" : "s"} to ignore`;
    default: return null;
  }
}

/** The CastOffer prompt for Invoke Calamity style free casting from hand or graveyard. */
const QUALITY: Record<string, string> = {
  Name: "name", ManaValue: "mana value", Power: "power", Toughness: "toughness", TotalPowerToughness: "total power and toughness",
  CreatureType: "creature type", Color: "color", CardType: "card type", LandType: "land type", PermanentType: "permanent type",
};

/** A search's rule across the chosen cards (Myriad Landscape: "that share a land type"), or "" when it has none. */
export function searchRule(c: Any): string {
  const kind = variantName(c);
  if (kind === "SharesQualities" || kind === "DistinctQualities") {
    const qs: string[] = (c.qualities ?? []).map((q: unknown) => QUALITY[variantName(q)] ?? String(variantName(q)).toLowerCase());
    const list = qs.length > 1 ? `${qs.slice(0, -1).join(", ")} or ${qs[qs.length - 1]}` : qs[0] ?? "quality";
    // A missing relation is the legacy DistinctQualities reading.
    return variantName(c.relation) === "Shares" ? `that share a ${list}` : `that don't share a ${list}`;
  }
  if (kind === "TotalManaValue") {
    const cmp: Record<string, string> = { LE: `${c.value} or less`, LT: `less than ${c.value}`, GE: `${c.value} or more`, GT: `more than ${c.value}`, EQ: `${c.value}`, NE: `other than ${c.value}` };
    return `with total mana value ${cmp[c.comparator] ?? c.value}`;
  }
  return "";
}

export function freeCastPrompt(body: Any, names: string[] = []): string {
  const left = typeof body?.remaining_casts === "number" ? `up to ${body.remaining_casts} more of these spells` : "any number of these spells";
  const mv = typeof body?.remaining_mv_budget === "number" ? `, total mana value ${body.remaining_mv_budget} or less` : "";
  return `Cast ${left} for free${mv}, one at a time${names.length ? `: ${names.join(", ")}` : ""}. Choose Done when finished.`;
}

/** The NamedChoice prompt: "Kindred Discovery: choose a creature type", "Choose a number from 1 to 3". */
export function namedChoicePrompt(d: Any): string {
  const kind = variantName(d.choice_type);
  const nums = (d.options ?? []).map(Number).filter((n: number) => Number.isFinite(n));
  const what: Record<string, string> = {
    NumberRange: nums.length ? `choose a number from ${Math.min(...nums)} to ${Math.max(...nums)}` : "choose a number",
    OddOrEven: "choose odd or even",
    Opponent: "choose an opponent",
    Player: "choose a player",
    TwoColors: "choose two colors",
    CardName: "name a card",
    Labeled: "choose one",
    Word: "choose a word",
  };
  const w = words(kind) || "option";
  const text = what[kind] ?? `choose ${/^[aeiou]/.test(w) ? "an" : "a"} ${w}`;
  const name = d.source?.prompt?.display_name;
  return name ? `${name}: ${text}` : `${text[0]!.toUpperCase()}${text.slice(1)}`;
}

/** "Cast Tergrid's Lantern ({4}{B}), the back face": `o` is the engine object of a modal double-faced card. */
export function modalFaceLabel(o: Any, back: boolean, mana: (cost: unknown) => string): string {
  const face = back ? o?.back_face : o;
  if (!face?.name) return back ? "Cast the back face" : "Cast the front face";
  const cost = face.mana_cost ? mana(face.mana_cost) : "";
  return `Cast ${face.name}${cost ? ` (${cost})` : ""}${back ? ", the back face" : ""}`;
}
