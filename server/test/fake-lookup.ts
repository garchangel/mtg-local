import type { CardInfo, CardLookup } from "../cards/types.ts";

export function card(name: string, typeLine: string, colorIdentity: string[] = [], oracleText = "", legal = "legal"): CardInfo {
  return {
    scryfallId: `s-${name}`,
    oracleId: `o-${name}`,
    name,
    typeLine,
    oracleText,
    colorIdentity,
    legalCommander: legal,
  };
}

export function fakeLookup(cards: CardInfo[]): CardLookup {
  const byName = new Map<string, CardInfo>();
  for (const c of cards) {
    byName.set(c.name.toLowerCase(), c);
    byName.set(c.name.split(" // ")[0]!.toLowerCase(), c);
  }
  return {
    byName: (n) => byName.get(n.trim().toLowerCase()) ?? byName.get(n.split(/\s*\/\/?\s*/)[0]!.toLowerCase()),
    byOracleId: (id) => cards.find((c) => c.oracleId === id),
  };
}
