// Battlefield rows: order and group identical permanents so busy boards stay readable.
import type { CardView } from "../shared/game-types";

/** Same name, state and stats: cards that can share a pile without hiding a difference. */
function pileKey(c: CardView, solo: Set<number>): string {
  // Commanders, attackers, the Ring-bearer and cards with an action (combat picks too) stay clickable on their own.
  if (c.isCommander || c.attacking || c.ringBearer || solo.has(c.id)) return `solo:${c.id}`;
  return [c.name, c.faceDown, c.faceDownCause ?? "", c.tapped, c.power, c.toughness, c.damage ?? 0, JSON.stringify(c.counters), c.scryfallId ?? "", c.backFace ? 1 : 0].join("|");
}

/** Orders a row (nonland permanents before lands, then by name) and groups identical permanents into piles. */
export function pileUp(cards: CardView[], solo: Set<number> = new Set()): CardView[][] {
  const land = (c: CardView) => (c.types.includes("Land") && !c.types.includes("Creature") ? 1 : 0);
  const sorted = [...cards].sort((a, b) => land(a) - land(b) || a.name.localeCompare(b.name) || Number(a.tapped) - Number(b.tapped) || a.id - b.id);
  const piles: CardView[][] = [];
  const byKey = new Map<string, CardView[]>();
  for (const c of sorted) {
    const k = pileKey(c, solo);
    const pile = byKey.get(k);
    if (pile) pile.push(c);
    else {
      const fresh = [c];
      byKey.set(k, fresh);
      piles.push(fresh);
    }
  }
  return piles;
}
