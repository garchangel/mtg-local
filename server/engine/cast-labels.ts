// Labels for the engine's AlternativeCastChoice prompt: cast normally, or for a keyword's alternative cost.
import { variantName } from "./choice-labels.ts";

/** What paying each keyword's cost does, in a few words. */
const RIDER: Record<string, string> = {
  FaceDown: "face down as a 2/2 (turn it face up later for its morph or disguise cost)",
  Evoke: "with evoke: it is sacrificed when it enters",
  Dash: "with dash: it has haste and returns to your hand at the end step",
  Blitz: "with blitz: it has haste, draws a card when it dies, and is sacrificed at the end step",
  Warp: "with warp: it is exiled at the end step and can be cast again later",
  Overload: "with overload: every \"target\" becomes \"each\"",
  Bestow: "with bestow: as an Aura on a creature",
  Emerge: "with emerge: sacrifice a creature to lower the cost",
  Awaken: "with awaken: a land you control also becomes a creature",
  Cleave: "with cleave: the bracketed text is removed",
  MoreThanMeetsTheEye: "converted (back face up)",
  Impending: "with impending: it enters with time counters and is not a creature yet",
  Prototype: "as its smaller prototype",
  Mutate: "with mutate: merged onto a non-Human creature you own",
  Spectacle: "with spectacle",
  Prowl: "with prowl",
  Surge: "with surge",
};

/** "Cast normally for {2}{B}" or "Cast face down as a 2/2 ... for {3}". `cost` formats a ManaCost. */
export function alternativeCastLabel(choice: string, wf: { keyword?: unknown; normal_cost?: unknown; alternative_cost?: unknown }, cost: (c: unknown) => string): string {
  if (choice === "Normal") return `Cast normally for ${cost(wf.normal_cost)}`;
  const k = variantName(wf.keyword);
  const how = RIDER[k] ?? `with ${k.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase() || "its alternative cost"}`;
  return `Cast ${how}${wf.alternative_cost ? ` for ${cost(wf.alternative_cost)}` : ""}`;
}

/**
 * An ability used from a hand or graveyard instead of casting the card (cycling, channel, landcycling):
 * "Cycle Gempalm Incinerator ({1}{R}, discard): draw a card". A bare "Activate Gempalm Incinerator" read like a cast.
 */
export function handAbilityLabel(name: string, ab: { ability_tag?: unknown; effect?: any }, cost: string): string {
  const tag = variantName(ab.ability_tag);
  const verb = tag === "Cycling" ? "Cycle" : tag.replace(/([a-z])([A-Z])/g, "$1 $2");
  const e = ab.effect ?? {};
  const n = Number(e.count?.value ?? 1);
  const what = e.type === "Draw" ? `draw ${n === 1 ? "a card" : `${n} cards`}`
    : e.type === "SearchLibrary" ? `search your library for ${searchWhat(e.filter)}`
    : "";
  return `${verb} ${name}${cost ? ` (${cost})` : ""}${what ? `: ${what}` : ""}`;
}

/** "a basic land", "an Island card", "a card" from a Typed filter. */
function searchWhat(f: any): string {
  const types: unknown[] = f?.type_filters ?? [];
  const sub = types.map((t) => (t && typeof t === "object" ? (t as { Subtype?: string }).Subtype : undefined)).find(Boolean);
  const basic = (f?.properties ?? []).some((p: any) => p?.type === "HasSupertype" && p.value === "Basic");
  const kind = types.find((t): t is string => typeof t === "string" && t !== "Card");
  const words = [basic ? "basic" : "", sub ?? "", (kind ?? "card").toLowerCase()].filter(Boolean).join(" ");
  return `${/^[aeiou]/i.test(words) ? "an" : "a"} ${words}`;
}

/**
 * Permanents of the card owner's that let it be cast from their graveyard (Exploration Broodship, Muldrotha),
 * matched by the permission's card types ("a permanent spell" leaves out a flashback sorcery).
 */
export function graveyardCastSources(st: any, card: any): any[] {
  const types: string[] = card?.card_types?.core_types ?? [];
  const isPermanent = !types.some((t) => t === "Instant" || t === "Sorcery");
  return (st.battlefield ?? []).map((id: number) => st.objects?.[id]).filter((o: any) => o?.controller === card?.owner &&
    (o.static_definitions ?? []).some((s: any) => {
      if (!s?.mode?.GraveyardCastPermission) return false;
      const want: string[] = s.affected?.type_filters ?? [];
      return want.every((t) => (t === "Permanent" ? isPermanent : typeof t !== "string" || types.includes(t)));
    }));
}
