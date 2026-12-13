// The optional explain layer: one plain-language rules note for what the game is asking now.
// On by default (Settings, or the ? key); experts turn it off and keep the short hint line.
import type { GameView } from "../shared/game-types";

/** Notes for the decision kinds a new player meets most; keyed by the engine's waiting kind. */
const BY_KIND: Record<string, string> = {
  MulliganDecision: "Mulligan: shuffle this hand away and draw seven new cards. In multiplayer Commander your first mulligan is free; after each later one you put a card on the bottom for each mulligan taken.",
  DeclareAttackers: "Choose which untapped creatures attack, and whether each attacks a player, a planeswalker or a battle. A creature can attack only if you have controlled it since your turn began, unless it has haste. Attacking taps it unless it has vigilance.",
  DeclareBlockers: "Each untapped creature you control can block one attacker. A blocked attacker deals its damage to its blockers (excess goes through only with trample); unblocked attackers deal damage to whatever they attack.",
  TargetSelection: "Choose what this spell or ability affects. Players can respond before it resolves; a target that is no longer legal by then is not affected.",
  TriggerTargetSelection: "An ability triggered and is going on the stack: choose its targets. Players can respond before it resolves.",
  DiscardToHandSize: "In your cleanup step you discard down to your maximum hand size, normally seven.",
  CommanderZoneChoice: "When your commander is put into a graveyard or exile, or would go to your hand or library, you may move it to the command zone instead. You can cast it again from there.",
  OptionalEffectChoice: "An ability says \"may\": you choose whether it happens.",
  OrderTriggers: "Several abilities triggered at once. The one you put on the stack last resolves first.",
  ChooseRingBearer: "The Ring tempts you: choose a creature you control as your Ring-bearer. Each time, the Ring gains its next ability, up to four, and they apply to your Ring-bearer.",
};

/** Combat steps, as the view writes them ("Declare Attackers"); "Pre Combat Main" is a main phase, not combat. */
const COMBAT = /^(Begin Combat|Declare Attackers|Declare Blockers|First Strike Damage|Combat Damage|End Combat)$/i;

/** The rules note for this moment, or null when there is nothing worth saying. */
export function explainNow(v: GameView, seat: number | null): string | null {
  if (seat === null || v.over) return null;
  const mine = v.waiting.seat === seat;
  if (mine && BY_KIND[v.waiting.kind]) return BY_KIND[v.waiting.kind]!;
  if (mine && v.waiting.kind === "Priority") {
    if (v.stack.length) return "The stack holds spells and abilities waiting to resolve, newest on top. Each player can respond; when everyone passes, the top item resolves.";
    if (v.activePlayer === seat && /main$/i.test(v.phase)) return "Main phase: you can play one land per turn and, with the stack empty, cast spells of any type. Pay their mana costs by tapping lands and other mana sources.";
    if (v.activePlayer !== seat) return "It's another player's turn. You can cast instants and spells with flash, and activate abilities; most of the time you pass.";
  }
  if (!mine && COMBAT.test(v.phase)) return "Combat: unblocked attackers deal damage to the player, planeswalker or battle they attack. 21 combat damage from a single commander knocks a player out.";
  return null;
}

/** Commander rules for the card hover, in full when explaining, else one line. */
export function commanderNote(owner: string, tax: number | undefined, inCommandZone: boolean, explain: boolean): string {
  const next = inCommandZone && tax !== undefined ? `; its next cast from the command zone costs ${tax ? `${tax} more` : "no extra"} mana` : "";
  if (!explain) return `${owner} commander${next}`;
  return `${owner} commander${next}. A commander is cast from the command zone, and each cast from there costs 2 more for every earlier cast from there (commander tax). When it is put into a graveyard or exile, or would go to a hand or library, its owner may move it to the command zone.`;
}
