// Engine-neutral game model. The UI only sees these types, so swapping phase.rs
// for Forge or XMage means writing a new adapter, not touching the client.
// Shared with the client via src/shared/game-types.ts (re-export).

export type Zone = "battlefield" | "hand" | "library" | "graveyard" | "exile" | "command" | "stack";

export interface CardView {
  id: number;
  name: string;
  /** Scryfall printing id for the image, when known. */
  scryfallId?: string;
  owner: number;
  controller: number;
  zone: Zone;
  tapped: boolean;
  faceDown: boolean;
  /** Shows its second face: a transformed double-faced card (CR 712.3), or a modal one played as its back (CR 712.12). */
  backFace?: boolean;
  /** CR 708: what turned it face down (Morph, Disguise, Manifest, Cloak, TurnedFaceDown), for its reminder. */
  faceDownCause?: string;
  /** Scryfall id of the printed reminder card for `faceDownCause` (Morph, Manifest, A Mysterious Creature). */
  markerId?: string;
  /** The real name of a face-down or foretold card the viewer may look at (its controller or owner). */
  hiddenName?: string;
  /** CR 702.143: foretold in exile; its owner can cast it on a later turn for its foretell cost. */
  foretold?: boolean;
  types: string[];
  /** Creature types and other subtypes, for suggestions when a prompt asks to name one. */
  subtypes?: string[];
  power?: number;
  toughness?: number;
  /** Printed (pre-modifier) power and toughness, to show buffs and debuffs. */
  basePower?: number;
  baseToughness?: number;
  damage?: number;
  counters: Record<string, number>;
  attacking?: boolean;
  isCommander?: boolean;
  /** CR 903.8: extra generic mana the next cast from the command zone costs. Commanders only. */
  commanderTax?: number;
  /** Printed mana value (X counts 0); spells only, for "why can't I play anything". */
  manaValue?: number;
  /** A permanent with a mana ability (lands, mana rocks, Treasures, mana creatures). */
  manaSource?: boolean;
  /** CR 701.54: the creature the Ring is on. */
  ringBearer?: boolean;
  /** CR 508.1b: what this attacking creature attacks. */
  attackTarget?: Target;
  /** CR 509.1a: the attackers this creature blocks. */
  blocking?: number[];
  /** CR 301.5 / CR 303.4: the permanent or player an Aura or Equipment is attached to. */
  attachedTo?: Target;
  /** Tokens without an exact printed token id: what to match Scryfall token art against. */
  tokenArt?: TokenArt;
}

export interface TokenArt {
  name: string;
  power?: number;
  toughness?: number;
  /** WUBRG letters. */
  colors: string[];
}

/** A die rolled (CR 706) or, with `won` set, a coin flipped (CR 705) by a card effect. */
export interface DieRoll {
  seat: number;
  sides: number;
  result: number;
  won?: boolean;
}

export interface PlayerView {
  seat: number;
  name: string;
  isHuman: boolean;
  life: number;
  poison: number;
  /** Damage dealt to this player by each commander, keyed by commander card id. */
  commanderDamage: Record<string, number>;
  handCount: number;
  libraryCount: number;
  graveyardCount: number;
  exileCount: number;
  lost: boolean;
  /** Why a knocked-out player is out, for the nameplate ("life fell to 0\nfrom Tova's Dragon"). */
  lostNote?: string;
  /** Player-wide state the board shows as chips: the Ring, emblems, designations, player counters. */
  effects: PlayerEffect[];
}

/** One player-wide effect (CR 114 emblems, CR 701.54 the Ring, CR 725 monarch, ...), ready to display. */
export interface PlayerEffect {
  kind: "ring" | "emblem" | "monarch" | "initiative" | "dungeon" | "city-blessing" | "counter" | "speed";
  /** Short chip text: "Ring 2", "Monarch", "Energy 4". */
  label: string;
  /** Full text for the hover popover. */
  detail: string;
  /** Emblem: the emblem object. Ring: the Ring-bearer. */
  sourceId?: number;
  /** Emblem: art of the card that made it. */
  scryfallId?: string;
  /** Identical emblems are grouped. */
  count?: number;
}

export interface StackItem {
  id: number;
  label: string;
  controller: number;
  sourceId?: number;
  /** Full ability text, when the label is shortened. */
  text?: string;
  /** CR 115.1: chosen targets, for arrows on the board. */
  targets?: Target[];
}

/** A player or an object on the board. */
export type Target = { seat: number } | { card: number };

export interface WaitingView {
  seat: number | null;
  kind: string;
  prompt: string;
  /** Card the decision is about (trigger source, commander, spell being cast), for hover previews. */
  sourceId?: number;
  /** Declare attackers, viewer only: who can attack what, so the client can build a declaration. */
  attack?: AttackChoice;
  /** Declare blockers, viewer only: which attackers each of the viewer's creatures may block. */
  block?: BlockChoice;
  /** Card choices, viewer only: what picking a card does and where the others go, for tile labels. */
  pickFate?: PickFate;
  /** A card choice the engine lists no combinations for (escape: exile five of 13): pick any `min` to `max` of `cards`. */
  choose?: CardsChoice;
  /** Trigger ordering, viewer only (CR 603.3b): the triggers to put in any order, instead of one button per order. */
  order?: TriggerOrder;
  /** Mode choice, viewer only: each mode's text by index, for the mode picker. */
  modes?: string[];
}

export interface TriggerOrder {
  revision: number;
  /** In the engine's prompt order; an answer lists these indexes, first to resolve first. */
  triggers: { label: string; sourceId?: number }[];
}

export interface CardsChoice {
  revision: number;
  cards: number[];
  min: number;
  max: number;
}

/** Tile labels: `chosen` on picked cards, `rest` on the others. */
export interface PickFate {
  chosen: string;
  rest: string;
}

export interface BlockChoice {
  revision: number;
  blockers: { id: number; attackers: number[] }[];
}

/** Attack targets are indexes into `targets`; `revision` guards against a stale declaration. */
export interface AttackChoice {
  revision: number;
  /** `to`: the player or permanent, for the arrow drawn while picking. */
  targets: { label: string; seat: number | null; to?: Target }[];
  attackers: { id: number; targets: number[] }[];
  /** Creatures that must attack if able (Kardur, Doomscourge; goad), and why. */
  must?: { ids: number[]; note: string };
}

/** CR 117.4 priority-passing preferences, in the engine's own phase and mode names. */
export type PassingMode = "Standard" | "SkipLowUseWindows" | "AutoPass" | "FullControl";
export interface PhaseStop {
  /** Engine phase name: Upkeep, Draw, PreCombatMain, BeginCombat, DeclareAttackers, DeclareBlockers, CombatDamage, EndCombat, PostCombatMain, End. */
  phase: string;
  scope: "AllTurns" | "OwnTurn" | "OpponentsTurns";
}
export type PassingRequest =
  | { type: "pass-turn" }
  | { type: "pass-to-my-turn" }
  | { type: "resolve" }
  | { type: "cancel" }
  | { type: "stops"; stops: PhaseStop[] }
  | { type: "mode"; mode: PassingMode };

/** The viewer's passing state. `until` is the live auto-pass session, null when none. */
export interface PassingView {
  until: "end-of-turn" | "my-turn" | "stack" | null;
  stops: PhaseStop[];
  mode: PassingMode;
}

export interface GameView {
  gameId: string;
  viewer: number | null;
  turn: number;
  /** The active player's own turn count: turn 12 in a four-player game is about round 3. */
  round?: number;
  activePlayer: number;
  priorityPlayer: number;
  phase: string;
  players: PlayerView[];
  cards: CardView[];
  stack: StackItem[];
  waiting: WaitingView;
  /** Viewer only. */
  passing?: PassingView;
  over: boolean;
  winner: number | null;
  /** Cards a choose-cards prompt offers the viewer (some may be hidden elsewhere), for the card picker. */
  pick?: CardView[];
  /** The viewer can take back their last action. */
  canUndo?: boolean;
  /** CR 731: set once day/night has started. */
  dayNight?: "day" | "night";
}

export interface ActionOption {
  id: string;
  label: string;
  kind: string;
  /** Card the action is about, for click-to-act on the board. */
  cardId?: number;
  /** Every card in a card choice (SelectCards), so the client can offer one picker. */
  cardIds?: number[];
  /** A card to show while the button is hovered, without making it a board action: which face to cast. */
  preview?: { cardId: number; backFace?: boolean };
  /** A mode choice's modes by index, repeats included (Rootcast Apprenticeship: [0, 0, 2]); the client builds a picker. */
  modes?: number[];
  /** The permanent that allows this cast (Exploration Broodship for a graveyard cast): its menu lists the cast too. */
  viaId?: number;
}

export interface LogEntry {
  seq: number;
  seat: number | null;
  text: string;
  /** "player": a human seat speaking in the table talk. */
  source: "engine" | "llm" | "system" | "player";
}

export interface SeatConfig {
  name: string;
  deckName: string;
  commander: string[];
  mainDeck: string[];
  /** Oracle id to Scryfall printing id, for images. */
  printings: Record<string, string>;
  controller: "human" | "ai";
  persona?: string;
  /** Play style id (config/ai/brains.json "styles"); built-in ids also change how the seat plays. */
  style?: string;
  /** Engine AI skill for this seat: VeryEasy, Easy, Medium, Hard, VeryHard or CEDH. */
  difficulty?: string;
}

export interface NewGameConfig {
  gameId: string;
  seats: SeatConfig[];
  seed?: number;
  /** AIs don't pile on a player who is already far behind (server/engine/styles.ts). */
  fairFight?: boolean;
}

/** Opening d20 roll: every seat rolls, tied high rolls reroll among themselves. Highest goes first. */
export interface OpeningRoll {
  rounds: { seat: number; roll: number }[][];
  winner: number;
}

export interface EngineAdapter {
  newGame(cfg: NewGameConfig): Promise<void>;
  view(viewer: number | null): Promise<GameView>;
  legalActions(seat: number): Promise<ActionOption[]>;
  submit(seat: number, actionId: string): Promise<void>;
  /** Declare attackers as [attacker card id, AttackChoice target index] pairs. */
  declareAttacks(seat: number, revision: number, attacks: [number, number][]): Promise<void>;
  /** Declare blockers as [blocker card id, attacker card id] pairs. */
  declareBlocks(seat: number, revision: number, blocks: [number, number][]): Promise<void>;
  /** Answer a `choose` card choice with the picked card ids. */
  chooseCards(seat: number, revision: number, cards: number[]): Promise<void>;
  /** Answer an `order` prompt: trigger indexes, first to resolve first. */
  orderTriggers(seat: number, revision: number, order: number[]): Promise<void>;
  /** Set a priority-passing preference or start/stop an auto-pass session for this seat. */
  setPassing(seat: number, req: PassingRequest): Promise<void>;
  /** Take back the seat's last action, if the engine admits it (no other player acted since). */
  undo(seat: number): Promise<void>;
  /** Answer the engine's "who goes first" decision with this seat. False if not at that decision. */
  chooseStartingPlayer(seat: number): Promise<boolean>;
  /** Pass priority for a human seat when the engine recommends it (nothing useful to do). */
  autoPass(seat: number): Promise<boolean>;
  /** Let an AI seat act once (heuristic, optionally LLM-advised). "passed" means it only passed priority;
   *  null means it isn't that seat's turn to act. */
  stepAi(seat: number): Promise<"acted" | "passed" | null>;
  dispose(): Promise<void>;
}
