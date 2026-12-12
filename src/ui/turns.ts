// Turn helpers for the game screen: which tracker box a step lights, and how long until your turn.
import { STOP_PHASES } from "./passing";

/** Steps without a tracker box of their own show on the nearest one. */
const STEP_ALIAS: Record<string, string> = { Untap: "Upkeep", FirstStrikeDamage: "CombatDamage", EndCombat: "CombatDamage", Cleanup: "End" };

/** The tracker box for a GameView phase ("Pre Combat Main"). */
export function stepIndex(phase: string): number {
  const p = phase.replace(/\s+/g, "");
  return STOP_PHASES.findIndex(([name]) => name === (STEP_ALIAS[p] ?? p));
}

/** Seats that take a turn before `seat` does, counting `seat` itself; null when it is `seat`'s turn or it is out. */
export function turnsUntil(players: { seat: number; lost: boolean }[], active: number, seat: number): number | null {
  const alive = new Set(players.filter((p) => !p.lost).map((p) => p.seat));
  if (active === seat || !alive.has(seat)) return null;
  const n = players.length;
  let d = 0;
  for (let k = 1; k <= n; k++) {
    const s = (active + k) % n;
    if (alive.has(s)) d++;
    if (s === seat) return d;
  }
  return null;
}
