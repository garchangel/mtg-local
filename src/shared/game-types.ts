// The client sees only the engine-neutral model defined by the server adapter.
export type {
  ActionOption,
  CardView,
  GameView,
  LogEntry,
  PlayerView,
  StackItem,
  WaitingView,
  Zone,
} from "../../server/engine/adapter";

import type { ActionOption, GameView, LogEntry } from "../../server/engine/adapter";

export type ServerMessage =
  | { type: "state"; view: GameView; actions: ActionOption[]; log: LogEntry[] }
  | { type: "error"; message: string };

export type ClientMessage =
  | { type: "join"; gameId: string; seat: number | null }
  | { type: "action"; actionId: string };
