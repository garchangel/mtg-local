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
  types: string[];
  power?: number;
  toughness?: number;
  damage?: number;
  counters: Record<string, number>;
  attacking?: boolean;
  isCommander?: boolean;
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
}

export interface StackItem {
  id: number;
  label: string;
  controller: number;
  sourceId?: number;
}

export interface WaitingView {
  seat: number | null;
  kind: string;
  prompt: string;
}

export interface GameView {
  gameId: string;
  viewer: number | null;
  turn: number;
  activePlayer: number;
  priorityPlayer: number;
  phase: string;
  players: PlayerView[];
  cards: CardView[];
  stack: StackItem[];
  waiting: WaitingView;
  over: boolean;
  winner: number | null;
}

export interface ActionOption {
  id: string;
  label: string;
  kind: string;
  /** Card the action is about, for click-to-act on the board. */
  cardId?: number;
}

export interface LogEntry {
  seq: number;
  seat: number | null;
  text: string;
  source: "engine" | "llm" | "system";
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
}

export interface NewGameConfig {
  gameId: string;
  seats: SeatConfig[];
  seed?: number;
}

export interface EngineAdapter {
  newGame(cfg: NewGameConfig): Promise<void>;
  view(viewer: number | null): Promise<GameView>;
  legalActions(seat: number): Promise<ActionOption[]>;
  submit(seat: number, actionId: string): Promise<void>;
  /** Pass priority for a human seat when the engine recommends it (nothing useful to do). */
  autoPass(seat: number): Promise<boolean>;
  /** Let an AI seat act once (heuristic, optionally LLM-advised). Returns false if it isn't that seat's turn to act. */
  stepAi(seat: number): Promise<boolean>;
  dispose(): Promise<void>;
}
