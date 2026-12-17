// Card-choice prompts (scry, surveil, look at the top N, discard): say what picking a card does
// and where the cards you don't pick go, so the picker can label every card with its fate.
import type { PickFate } from "./adapter.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const zoneOf = (z: Any): string | null => (z == null ? null : String(typeof z === "string" ? z : z.type));

/** "into your hand", "onto the battlefield". */
function into(z: string): string {
  if (z === "Battlefield") return "onto the battlefield";
  if (z === "Exile") return "into exile";
  if (z === "Library") return "back into your library";
  return `into your ${z.toLowerCase()}`;
}

const cards = (n: number, upTo = false) => `${upTo ? "up to " : ""}${n} card${n === 1 ? "" : "s"}`;

/** Tile labels for a card choice, or null when the prompt is not one this knows. */
export function pickFate(wf: Any): PickFate | null {
  const d = wf?.data ?? {};
  switch (wf?.type) {
    case "ScryChoice": return { chosen: "Top", rest: "Bottom" };
    case "SurveilChoice": return { chosen: "Top", rest: "Graveyard" };
    case "DigChoice": {
      const kept = zoneOf(d.kept_destination);
      return { chosen: kept ?? "Chosen", rest: zoneOf(d.rest_destination) ?? "Graveyard" };
    }
    case "ManifestDreadChoice": return { chosen: "Manifest", rest: "Graveyard" };
    case "SeparatePilesPartition": return { chosen: "Pile 1", rest: "Pile 2" };
    case "DiscardChoice":
    case "DiscardToHandSize":
    case "ConniveDiscard": return { chosen: "Discard", rest: "Keep" };
    case "EffectZoneChoice": {
      const to = zoneOf(d.destination);
      return to ? { chosen: to, rest: "Stays" } : null;
    }
    default: return null;
  }
}

/** The picker's title for library-look choices, or null to keep the generic prompt. `source`: the effect's card name. */
export function pickPrompt(wf: Any, source: (id: number | undefined) => string): string | null {
  const d = wf?.data ?? {};
  const n: number = (d.cards ?? []).length;
  switch (wf?.type) {
    case "ScryChoice": return `Scry ${n}: pick the cards to keep on top of your library. The rest go to the bottom.`;
    case "SurveilChoice": return `Surveil ${n}: pick the cards to keep on top of your library. The rest go to your graveyard.`;
    case "DigChoice": {
      const kept = zoneOf(d.kept_destination);
      const rest = zoneOf(d.rest_destination) ?? "Graveyard";
      return `${source(d.source_id ?? undefined)}: pick ${cards(d.keep_count ?? 1, !!d.up_to)}${kept ? ` to put ${into(kept)}` : ""}. The rest go ${into(rest)}.`;
    }
    case "SeparatePilesPartition": return `${source(d.source_id ?? undefined)}: split the cards into two piles. Pick the cards for pile 1; the rest are pile 2. Then a pile is chosen.`;
    case "ManifestDreadChoice": return "Manifest dread: pick a card to put onto the battlefield face down as a 2/2. The other goes to your graveyard.";
    case "ConniveDiscard": return `${source(d.source_id)}: connive, discard ${cards(d.count ?? 1)} (each nonland card discarded adds a +1/+1 counter)`;
    default: return null;
  }
}
