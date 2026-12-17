// Labels for the engine's AlternativeCastChoice prompt: cast normally, or for a keyword's alternative cost.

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
  const k = typeof wf.keyword === "string" ? wf.keyword : String((wf.keyword as { type?: string } | undefined)?.type ?? "");
  const how = RIDER[k] ?? `with ${k.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase() || "its alternative cost"}`;
  return `Cast ${how}${wf.alternative_cost ? ` for ${cost(wf.alternative_cost)}` : ""}`;
}
