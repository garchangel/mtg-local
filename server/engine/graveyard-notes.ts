// "Exile a card from each opponent's graveyard" skips players with empty graveyards, which reads like a bug in
// the play log. These name those players once the effect resolves.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

export type GraveyardScope = "Opponents" | "All";

/** Whether an ability (or one of its sub-abilities) reaches into each opponent's or each player's graveyard. */
export function eachGraveyardScope(ability: Any): GraveyardScope | null {
  for (let a = ability; a; a = a.sub_ability) {
    const e = a.effect ?? {};
    if (e.type === "ChooseFromZone" && e.zone === "Graveyard") {
      const each = e.zone_owner?.Each;
      if (each === "Opponents" || each === "All") return each;
    }
    if (e.type === "ChangeZoneAll" && e.origin === "Graveyard") {
      const owned = (e.target?.properties ?? []).find((p: Any) => p?.type === "Owned");
      if (owned?.controller === "Opponent") return "Opponents";
    }
  }
  return null;
}

/**
 * "AI 3's and AI 4's graveyards were empty, so <what> found nothing there", or null when every player in scope
 * had a card taken. `movedFrom`: owners of cards that left a graveyard as the effect resolved.
 */
export function emptyGraveyardLine(what: string, scope: GraveyardScope, controller: number, players: Any[],
  movedFrom: Set<number>, seatName: (seat: number) => string): string | null {
  const empty = players.filter((p) => !p.is_eliminated && (scope === "All" || p.id !== controller)
    && !movedFrom.has(p.id) && !(p.graveyard ?? []).length);
  if (!empty.length) return null;
  const names = empty.map((p) => (seatName(p.id) === "You" ? "Your" : `${seatName(p.id)}'s`));
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
  return `${list} graveyard${names.length > 1 ? "s were" : " was"} empty, so ${what} found nothing there`;
}
