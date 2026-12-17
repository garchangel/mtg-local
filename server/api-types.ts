// Shapes the HTTP API sends, shared with the client (src/net/api.ts re-exports them). No imports, so the
// client build can read this file.

export interface Validation {
  ok: boolean;
  errors: string[];
  warnings: string[];
  total: number;
  colorIdentity: string[];
}

export interface DeckSummary {
  id: number;
  name: string;
  notes: string | null;
  commanders: string[];
  cardCount: number;
  updatedAt: string;
  /** Scryfall printing ids of the commanders, for deck art. */
  commanderImages: string[];
  /** Combined color identity of the commanders, WUBRG order. */
  colors: string[];
}

export interface Combo {
  id: string;
  uses: string[];
  produces: string[];
  /** Cards the deck lacks; empty for a combo the deck already has. */
  missing: string[];
}

export interface LobbyView {
  id: string;
  gameId: string | null;
  seats: { name: string; deck: string; deckId: number; human: boolean; host: boolean; taken: boolean; ready: boolean; mine: boolean }[];
}

export interface GameRecord {
  id: string;
  startedAt: string;
  endedAt: string | null;
  players: { name: string; deck: string; human: boolean }[];
  winner: string | null;
  turns: number | null;
}

export interface LiveGame {
  id: string;
  /** `host`: the first human seat, which only the host machine may take. */
  players: { name: string; deck: string; human: boolean; taken: boolean; host: boolean }[];
}
