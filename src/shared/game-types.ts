// The client sees only the engine-neutral model defined by the server adapter.
export type {
  ActionOption,
  AttackChoice,
  BlockChoice,
  CardView,
  DieRoll,
  GameView,
  LogEntry,
  OpeningRoll,
  PassingMode,
  PassingRequest,
  PassingView,
  PhaseStop,
  PlayerEffect,
  PlayerView,
  StackItem,
  Target,
  TriggerOrder,
  WaitingView,
  Zone,
} from "../../server/engine/adapter";

import type { ActionOption, DieRoll, GameView, LogEntry, OpeningRoll, PassingRequest } from "../../server/engine/adapter";

export type ServerMessage =
  | { type: "state"; view: GameView; actions: ActionOption[]; log: LogEntry[]; opening: OpeningRoll; stalled?: string }
  | { type: "dice"; rolls: DieRoll[] }
  /** An AI seat is taking a while over its move (null: done). */
  | { type: "thinking"; seat: number | null }
  | { type: "error"; message: string };

export type ClientMessage =
  | { type: "join"; gameId: string; seat: number | null; reasons?: boolean }
  | { type: "reasons"; on: boolean }
  | { type: "action"; actionId: string }
  | { type: "attack"; revision: number; attacks: [number, number][] }
  | { type: "block"; revision: number; blocks: [number, number][] }
  | { type: "pick"; revision: number; cards: number[] }
  | { type: "passing"; req: PassingRequest }
  | { type: "undo" }
  | { type: "pace"; ms: number }
  | { type: "say"; text: string }
  | { type: "order"; revision: number; order: number[] };
