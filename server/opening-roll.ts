// Opening d20 roll that decides who goes first: every seat rolls, ties for the
// highest roll reroll among the tied seats until one seat is highest.
import { randomInt } from "node:crypto";
import type { OpeningRoll } from "./engine/adapter.ts";

export function rollForFirst(seats: number[], d20: () => number = () => randomInt(1, 21)): OpeningRoll {
  if (!seats.length) throw new Error("no seats to roll for");
  const rounds: OpeningRoll["rounds"] = [];
  let rolling = seats;
  for (;;) {
    const round = rolling.map((seat) => ({ seat, roll: d20() }));
    rounds.push(round);
    const high = Math.max(...round.map((r) => r.roll));
    rolling = round.filter((r) => r.roll === high).map((r) => r.seat);
    if (rolling.length === 1) return { rounds, winner: rolling[0]! };
  }
}
