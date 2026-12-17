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

const WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

/** How many copies a deck may hold: 1, the "up to N" on the card (Nazgul, Seven Dwarves), or unlimited. */
function copyLimit(c: CardInfo): number {
  if (isBasic(c) || /a deck can have any number of cards named/i.test(c.oracleText)) return Infinity;
  const n = /a deck can have up to (\w+) cards named/i.exec(c.oracleText)?.[1]?.toLowerCase();
  return n ? (WORDS[n] ?? (Number(n) || Infinity)) : 1;
}

export function canBeCommander(c: CardInfo): boolean {
  const front = c.typeLine.split(" // ")[0] ?? c.typeLine;
  return (
    (/\bLegendary\b/.test(front) && /\bCreature\b/.test(front)) ||
    /can be your commander/i.test(c.oracleText) ||
    (/\bLegendary\b/.test(front) && /\bBackground\b/.test(front))
  );
}

/** A flat list (Moxfield's plain-text export) marks no commander. Mark one in place and return true when
 *  the first card is a commander that covers the deck's colors (two in a row with a pairing ability are a
 *  pair), or else exactly one card could lead the deck. `cards` are in list order. */
export function inferCommander(cards: DeckCard[]): boolean {
  if (cards.some((c) => c.board === "commander")) return false;
  const main = cards.filter((c) => c.board === "main");
  const can = (c: DeckCard | undefined): c is DeckCard => !!c && c.qty === 1 && canBeCommander(c.card);
  const covers = (leaders: DeckCard[]) => {
    const id = new Set(leaders.flatMap((c) => c.card.colorIdentity));
    return main.every((c) => leaders.includes(c) || c.card.colorIdentity.every((x) => id.has(x)));
  };
  const [first, second] = main;
  const pair = [first, second].filter(can);
  const lead = pair.length === 2 && pair.every((c) => PAIRING.test(c.card.oracleText)) && covers(pair) ? pair
    : can(first) && covers([first]) ? [first]
    : (() => { const fits = main.filter((c) => can(c) && covers([c])); return fits.length === 1 ? fits : []; })();
  for (const c of lead) c.board = "commander";
  return lead.length > 0;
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
    const limit = copyLimit(card);
    if (n > limit) {
      errors.push(limit === 1 ? `${card.name} x${n} breaks the singleton rule.` : `${card.name} x${n}: a deck can have at most ${limit}.`);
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
