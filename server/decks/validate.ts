// Commander deck checks. Errors block play; warnings are informational.
import type { CardInfo } from "../cards/types.ts";

export interface DeckCard {
  card: CardInfo;
  qty: number;
  board: "commander" | "main" | "maybe";
}

export interface Validation {
  ok: boolean;
  errors: string[];
  warnings: string[];
  total: number;
  colorIdentity: string[];
}

const PAIRING = /\b(partner|friends forever|choose a background|doctor's companion)\b/i;

function isBasic(c: CardInfo): boolean {
  return /^Basic\b.*\bLand\b/.test(c.typeLine) || c.name === "Wastes";
}

function anyNumberAllowed(c: CardInfo): boolean {
  return /a deck can have any number of cards named/i.test(c.oracleText) ||
    /a deck can have up to \w+ cards named/i.test(c.oracleText);
}

export function canBeCommander(c: CardInfo): boolean {
  const front = c.typeLine.split(" // ")[0] ?? c.typeLine;
  return (
    (/\bLegendary\b/.test(front) && /\bCreature\b/.test(front)) ||
    /can be your commander/i.test(c.oracleText) ||
    (/\bLegendary\b/.test(front) && /\bBackground\b/.test(front))
  );
}

export function validateDeck(cards: DeckCard[]): Validation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const commanders = cards.filter((c) => c.board === "commander");
  const playable = cards.filter((c) => c.board !== "maybe");
  const total = playable.reduce((n, c) => n + c.qty, 0);

  if (commanders.length === 0) errors.push("No commander. Mark one with *CMDR* or a Commander section.");
  if (commanders.length > 2) errors.push(`Too many commanders (${commanders.length}).`);
  if (commanders.length === 2 && !commanders.every((c) => PAIRING.test(c.card.oracleText))) {
    warnings.push("Two commanders without an obvious partner/background ability.");
  }
  for (const c of commanders) {
    if (!canBeCommander(c.card)) errors.push(`${c.card.name} can't be a commander.`);
  }

  if (total !== 100) errors.push(`Deck has ${total} cards; Commander needs exactly 100.`);

  const identity = new Set(commanders.flatMap((c) => c.card.colorIdentity));
  const counts = new Map<string, { card: CardInfo; n: number }>();
  for (const c of playable) {
    const prev = counts.get(c.card.oracleId);
    counts.set(c.card.oracleId, { card: c.card, n: (prev?.n ?? 0) + c.qty });
  }
  for (const { card, n } of counts.values()) {
    if (n > 1 && !isBasic(card) && !anyNumberAllowed(card)) {
      errors.push(`${card.name} x${n} breaks the singleton rule.`);
    }
    const outside = card.colorIdentity.filter((col) => !identity.has(col));
    if (commanders.length && outside.length) {
      errors.push(`${card.name} is outside the commander's color identity (${outside.join("")}).`);
    }
    if (card.legalCommander === "banned") errors.push(`${card.name} is banned in Commander.`);
    else if (card.legalCommander === "not_legal") warnings.push(`${card.name} is not Commander-legal.`);
  }

  return { ok: errors.length === 0, errors, warnings, total, colorIdentity: [...identity].sort() };
}
