// Which seat a socket gets in a game with one or more human players.

const NO_SEAT = "No open seat to join in this game. Ask the host to start one with a Player seat.";

/**
 * The seat `ws` may play, or null to spectate. A human seat goes to the first socket asking for it
 * and frees when that socket closes. Spectators see unfiltered state, so other machines never
 * spectate, and the host only for games with at most one human (the Watch mode). The first human
 * seat is the host's (New game puts the host there), so other machines can't take it while the
 * host is on another screen.
 */
export function claimSeat<W>(clients: Map<W, number | null>, humans: number[], ws: W, seat: number | null, local: boolean): number | null {
  if (seat !== null && humans.includes(seat)) {
    if (!local && seat === humans[0]) throw new Error(`Seat ${seat + 1} is the host's seat.`);
    for (const [other, held] of clients) if (other !== ws && held === seat) throw new Error(`Seat ${seat + 1} is taken by another player.`);
    return seat;
  }
  if (local && humans.length <= 1) return null;
  throw new Error(NO_SEAT);
}

/** Undo lets a player see a result and take it back; fine alone, not against other people. */
export function undoAllowed(humans: number[]): boolean {
  return humans.length <= 1;
}
