// A lobby: a game with Player seats waits here until every guest has a seat, a deck and says ready.
// Guests hold a seat by polling with a random per-tab token; a seat frees when the polling stops.
// Pure functions with the clock passed in; server/games.ts keeps the lobbies. See docs/adr/0013.
import { HttpError } from "./http-error.ts";
import type { SeatAi } from "./games.ts";

/**
 * A guest seat frees this long after its holder's last poll (clients poll every 2 s). Long, because phones
 * pause a hidden tab (a guest pasting a deck in another app); a closed tab leaves at once (src/ui/lobby.ts).
 */
export const LEASE_MS = 120_000;
/** A lobby is dropped this long after the host's last poll, or after it started (a guest whose phone slept still finds the game). */
export const LOBBY_IDLE_MS = 10 * 60_000;

export interface GameSetup {
  deckIds: number[];
  humanSeats: number[];
  ai?: (SeatAi | null)[];
  /** AIs don't pile on a player far behind (server/engine/styles.ts). */
  fairFight?: boolean;
}

export interface LobbySeat {
  holder: string | null;
  seenAt: number;
  ready: boolean;
}

export interface Lobby {
  id: string;
  setup: GameSetup;
  /** Per seat; null for AI seats and the host's seat 1, which nobody holds by polling. */
  seats: (LobbySeat | null)[];
  hostSeenAt: number;
  /** Set when the host presses Start, before the game exists; seats are frozen from then on. */
  startedAt: number | null;
  gameId: string | null;
}

export interface LobbyView {
  id: string;
  gameId: string | null;
  seats: { name: string; deck: string; deckId: number; human: boolean; host: boolean; taken: boolean; ready: boolean; mine: boolean }[];
}

export function openLobby(id: string, setup: GameSetup, now: number): Lobby {
  const host = setup.humanSeats[0];
  if (!setup.humanSeats.some((s) => s !== host)) throw new HttpError(400, "a lobby needs a Player seat");
  return {
    id,
    setup: { ...setup, deckIds: [...setup.deckIds] },
    seats: setup.deckIds.map((_, i) => setup.humanSeats.includes(i) && i !== host ? { holder: null, seenAt: 0, ready: false } : null),
    hostSeenAt: now,
    startedAt: null,
    gameId: null,
  };
}

/**
 * Claims or renews `seat` for `token`, with an optional deck pick or ready flag. Once the start is pressed a
 * poll changes nothing (it only learns `gameId`), and a deck or ready change is refused, not dropped.
 */
export function hold(l: Lobby, seat: number, token: string, now: number, change: { deckId?: number; ready?: boolean } = {}): void {
  const s = l.seats[seat];
  if (!s) {
    if (seat === l.setup.humanSeats[0]) throw new HttpError(400, `Seat ${seat + 1} is the host's seat.`);
    if (seat >= 0 && seat < l.seats.length) throw new HttpError(400, `Seat ${seat + 1} is played by AI.`);
    throw new HttpError(400, "no such seat");
  }
  expire(l, now);
  const taken = () => new HttpError(409, `Seat ${seat + 1} is taken by another player.`);
  if (l.startedAt !== null || l.gameId) {
    // Only the holder follows into the game: someone whose lease lapsed must not take the seat back there.
    if (s.holder !== token) throw taken();
    // Keep the lease fresh: if this start fails, the seats unfreeze and must not look abandoned.
    s.seenAt = now;
    if (!l.gameId && (change.deckId !== undefined || change.ready !== undefined)) throw new HttpError(409, "The game is starting.");
    return;
  }
  if (s.holder !== null && s.holder !== token) throw taken();
  if (s.holder !== token) s.ready = false;
  s.holder = token;
  s.seenAt = now;
  if (change.deckId !== undefined) {
    l.setup.deckIds[seat] = change.deckId;
    s.ready = false;
  }
  if (change.ready !== undefined) s.ready = change.ready;
}

export function leave(l: Lobby, token: string): void {
  if (l.startedAt !== null) return;
  for (const s of l.seats) if (s?.holder === token) Object.assign(s, { holder: null, ready: false });
}

/** Frees seats whose lease ran out; never once Start is pressed, since the game is being made for those players. */
export function expire(l: Lobby, now: number): void {
  if (l.startedAt !== null) return;
  for (const s of l.seats) if (s && s.holder !== null && s.seenAt + LEASE_MS < now) Object.assign(s, { holder: null, ready: false });
}

/** Why the host can't start yet, or null when every guest seat is held and ready. */
export function startProblem(l: Lobby): string | null {
  for (const [i, s] of l.seats.entries()) {
    if (!s) continue;
    if (s.holder === null) return `Seat ${i + 1} has no player yet.`;
    if (!s.ready) return `Seat ${i + 1} is not ready.`;
  }
  return null;
}

export function lobbyView(l: Lobby, deckName: (id: number) => string, mine?: string): LobbyView {
  const host = l.setup.humanSeats[0];
  return {
    id: l.id,
    gameId: l.gameId,
    seats: l.setup.deckIds.map((deckId, i) => {
      const human = l.setup.humanSeats.includes(i);
      const s = l.seats[i];
      return {
        name: human ? `Player ${i + 1}` : `AI ${i + 1}`,
        deck: deckName(deckId),
        deckId,
        human,
        host: i === host,
        taken: i === host || (s?.holder ?? null) !== null,
        ready: i === host || !!s?.ready,
        mine: mine !== undefined && s?.holder === mine,
      };
    }),
  };
}

export function stale(l: Lobby, now: number): boolean {
  return now - (l.startedAt ?? l.hostSeenAt) > LOBBY_IDLE_MS;
}
