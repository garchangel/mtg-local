// Thin fetch wrappers for the local server's REST API.
import type { Combo, DeckSummary, GameRecord, LiveGame, LobbyView, Validation } from "../../server/api-types";
export type { Combo, DeckSummary, GameRecord, LiveGame, LobbyView, Validation };

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  const data = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) {
    const err = new Error((data as { error?: string } | null)?.error ?? `${method} ${url}: ${res.status}`);
    (err as Error & { data?: unknown }).data = data;
    throw err;
  }
  return data as T;
}

export interface ParsePreview {
  unresolved: { line: number; name: string; problem?: string }[];
  ignored: { line: number; text: string }[];
  inferredCommander: boolean;
  rows: { name: string; board: string }[];
  validation: Validation;
}

export interface Precon {
  fileName: string;
  name: string;
  setCode: string;
  setName?: string;
  releaseDate: string;
  imported: boolean;
}

export const api = {
  decks: () => req<DeckSummary[]>("GET", "/api/decks"),
  parse: (text: string) => req<ParsePreview>("POST", "/api/decks/parse", { text }),
  saveDeck: (name: string, text: string) => req<{ id: number; validation: Validation }>("POST", "/api/decks", { name, text }),
  deleteDeck: (id: number) => req<null>("DELETE", `/api/decks/${id}`),
  precons: () => req<Precon[]>("GET", "/api/precons"),
  importPrecon: (fileName: string) => req<{ id: number }>("POST", `/api/precons/${fileName}/import`),
  aiChoices: () => req<AiChoices>("GET", "/api/ai-choices"),
  newGame: (deckIds: number[], humanSeats: number[], ai: SeatAi[], fairFight = false) =>
    req<{ id: string; humanSeats: number[] }>("POST", "/api/games", { deckIds, humanSeats, ai, fairFight }),
  /** Invite links when the host runs LAN mode; empty otherwise, and refused off the host machine. */
  lan: () => req<{ urls: string[] }>("GET", "/api/lan"),
  liveGames: () => req<LiveGame[]>("GET", "/api/games/live"),
  deck: (id: number) => req<{ deck: DeckSummary & { cards: DeckCardRow[] } }>("GET", `/api/decks/${id}`),
  deckTokens: (id: number) => req<DeckToken[]>("GET", `/api/decks/${id}/tokens`),
  updateDeck: (id: number, name: string, text: string) => req<{ id: number; validation: Validation }>("PUT", `/api/decks/${id}`, { name, text }),
  printings: (oracleId: string) => req<Printing[]>("GET", `/api/cards/${oracleId}/printings`),
  setArt: (deckId: number, oracleId: string, printing: string | null) => req<null>("PUT", `/api/decks/${deckId}/art`, { oracleId, printing }),
  archidekt: (link: string) => req<{ name: string; text: string }>("POST", "/api/decks/archidekt", { link }),
  suggestions: (id: number) => req<Suggestions>("GET", `/api/decks/${id}/suggestions`),
  bracket: (id: number) => req<Bracket | null>("GET", `/api/decks/${id}/bracket`),
  games: () => req<GameRecord[]>("GET", "/api/games"),
  rematch: (gameId: string) => req<{ id: string; humanSeats: number[] }>("POST", `/api/games/${gameId}/rematch`),
  openLobby: (deckIds: number[], humanSeats: number[], ai: SeatAi[], fairFight = false) =>
    req<{ id: string }>("POST", "/api/lobbies", { deckIds, humanSeats, ai, fairFight }),
  lobbies: () => req<LobbyView[]>("GET", "/api/lobbies"),
  /** The host's view; also tells the server the host is still there. */
  lobby: (id: string) => req<LobbyView>("GET", `/api/lobbies/${id}`),
  /** Claims or renews a guest seat; polled every 2 s. */
  holdSeat: (id: string, body: { seat: number; token: string; deckId?: number; ready?: boolean }) => req<LobbyView>("POST", `/api/lobbies/${id}/seat`, body),
  leaveLobby: (id: string, token: string) => req<null>("POST", `/api/lobbies/${id}/leave`, { token }),
  startLobby: (id: string) => req<{ id: string }>("POST", `/api/lobbies/${id}/start`),
  closeLobby: (id: string) => req<null>("DELETE", `/api/lobbies/${id}`),
};

export interface DeckCardRow {
  oracleId: string;
  name: string;
  board: "commander" | "main" | "maybe";
  qty: number;
  /** The art that shows (the player's pick, else the list's, else the default). */
  image: string | null;
  /** The player picked this art (docs/adr/0019). */
  chosen: boolean;
}

/** A token the deck's cards make, for the art picker. `detail`: size and colors ("2/1 G"). */
export interface DeckToken {
  oracleId: string;
  name: string;
  detail: string;
  image: string | null;
  chosen: boolean;
}

/** One printing of a card, for the art picker. `hardToRead`: skipped unless picked. */
export interface Printing {
  id: string;
  set: string;
  setName: string;
  number: string;
  released: string;
  hardToRead: boolean;
}

/** Pasteable text for a stored deck, in the sections the parser reads. */
export function deckText(cards: DeckCardRow[]): string {
  const sections: [string, DeckCardRow["board"]][] = [["Commander", "commander"], ["Deck", "main"], ["Maybeboard", "maybe"]];
  return sections.map(([head, board]) => [head, cards.filter((c) => c.board === board).map((c) => `${c.qty} ${c.name}`)] as const)
    .filter(([, lines]) => lines.length).map(([head, lines]) => `${head}\n${lines.join("\n")}`).join("\n\n");
}

export interface Suggestions {
  cards: { name: string; list: string; inclusion: number; synergy: number }[] | null;
  combos: { included: Combo[]; almost: Combo[] } | null;
  errors: string[];
}
/** The engine's estimate. Tier names follow the official brackets: exhibition 1 ... cedh 5. */
export interface Bracket {
  tier: "exhibition" | "core" | "upgraded" | "optimized" | "cedh";
  checks: { outcome: { kind: string }; official_line: string; evidence: string[] }[];
}
export const BRACKET_NUMBER: Record<Bracket["tier"], number> = { exhibition: 1, core: 2, upgraded: 3, optimized: 4, cedh: 5 };
/** Display names from the 2026-12-14 brackets update; the engine still sends the older tier keys. */
export const BRACKET_NAME: Record<Bracket["tier"], string> = { exhibition: "Exhibition", core: "Battlecruiser", upgraded: "Clash", optimized: "High-Power", cedh: "Unlimited" };

/** `back`: the second face, for a double-faced card showing that side (transformed, or an MDFC played as its back). */
export function imageUrl(scryfallId: string, size: "small" | "normal" | "large" = "normal", back = false): string {
  return `/api/img/${scryfallId}/${size}${back ? "/1" : ""}`;
}

/** Per AI seat settings: who decides (a brain id from config/ai/brains.json), how it plays, and engine skill. */
export interface SeatAi {
  brain: string;
  style: string;
  skill: string;
}

export interface AiChoices {
  /** `problem` says why a brain can't run on this machine (null when it can). */
  brains: { id: string; label: string; detail: string; problem: string | null }[];
  styles: { id: string; label: string }[];
  skills: string[];
  defaultBrain: string;
}
