export interface CardInfo {
  scryfallId: string;
  oracleId: string;
  name: string;
  typeLine: string;
  oracleText: string;
  colorIdentity: string[];
  legalCommander: string;
}

export interface CardLookup {
  /** Resolve by exact name, front-face name, or "Front // Back". Case-insensitive. */
  byName(name: string, set?: string, collectorNo?: string): CardInfo | undefined;
  byOracleId(oracleId: string): CardInfo | undefined;
}
