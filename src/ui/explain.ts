// The optional explain layer: one plain-language rules note for what the game is asking now.
// On by default (Settings, or the ? key); experts turn it off and keep the short hint line.
import type { GameView } from "../shared/game-types";

/** Notes for the decision kinds a new player meets most; keyed by the engine's waiting kind. */
const BY_KIND: Record<string, string> = {
  MulliganDecision: "Mulligan: shuffle this hand away and draw a new one. Your first mulligan in Commander is free; after that you put cards on the bottom.",
  DeclareAttackers: "Untapped creatures that have been under your control since your turn began can attack a player or planeswalker. Attacking taps them unless they have vigilance.",
  DeclareBlockers: "Each untapped creature you control can block one attacker. Blocked attackers deal damage to the blockers; unblocked ones hit you.",
  TargetSelection: "Choose what this spell or ability affects. Players can respond before it resolves, and it does nothing to a target that is gone by then.",
  TriggerTargetSelection: "A triggered ability is going on the stack: choose what it affects.",
  DiscardToHandSize: "At the end of your turn you discard down to seven cards (the maximum hand size).",
  CommanderZoneChoice: "When your commander would go to the graveyard or exile, you may move it to the command zone and cast it again later.",
  OptionalEffectChoice: "An ability says \"you may\": you choose whether it happens.",
  OrderTriggers: "Several abilities triggered at once. The one you put on the stack last resolves first.",
  ChooseRingBearer: "The Ring tempts you: choose a creature as your Ring-bearer. Each time, it gains another ability, up to four.",
};

/** The rules note for this moment, or null when there is nothing worth saying. */
export function explainNow(v: GameView, seat: number | null): string | null {
  if (seat === null || v.over) return null;
  const mine = v.waiting.seat === seat;
  if (mine && BY_KIND[v.waiting.kind]) return BY_KIND[v.waiting.kind]!;
  if (mine && v.waiting.kind === "Priority") {
    if (v.stack.length) return "The stack holds spells and abilities waiting to resolve, newest on top. Each player can respond; when everyone passes, the top item resolves.";
    if (v.activePlayer === seat && /main/i.test(v.phase)) return "Main phase: play one land per turn and cast spells by paying their mana cost with untapped lands. Creatures and sorceries only in your main phases.";
    if (v.activePlayer !== seat) return "It's another player's turn. You can only cast instants and use some abilities now; most of the time you pass.";
  }
  if (!mine && v.activePlayer === seat && /combat/i.test(v.phase)) return "Combat: attackers deal damage to the player they attack unless blocked. 21 combat damage from one commander also knocks a player out.";
  return null;
}

/** Commander rules for the card hover, in full when explaining, else one line. */
export function commanderNote(owner: string, tax: number | undefined, inCommandZone: boolean, explain: boolean): string {
  const next = inCommandZone && tax !== undefined ? `; its next cast from the command zone costs ${tax ? `${tax} more` : "no extra"} mana` : "";
  if (!explain) return `${owner} commander${next}`;
  return `${owner} commander${next}. A commander is cast from the command zone; every cast from there costs 2 more than the last (commander tax). If it dies or is exiled, its owner may return it to the command zone.`;
}
