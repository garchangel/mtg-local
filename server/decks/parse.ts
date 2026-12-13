// Parses pasted decklists in Moxfield, Arena, MTGO and Archidekt text styles.
// Pure text handling; name resolution happens in resolve().
import type { CardInfo, CardLookup } from "../cards/types.ts";

export type Board = "commander" | "main" | "maybe";

export interface ParsedLine {
  qty: number;
  name: string;
  set?: string;
  collectorNo?: string;
  board: Board;
  line: number;
}

export interface ParseResult {
  entries: ParsedLine[];
  /** Lines that were neither cards nor recognised headers. */
  ignored: { line: number; text: string }[];
  /** Commander was inferred from the MTGO "sideboard holds the commander" convention. */
  inferredCommander: boolean;
}

const HEADERS: Record<string, Board | "skip" | "side"> = {
  commander: "commander",
  commanders: "commander",
  deck: "main",
  main: "main",
  mainboard: "main",
  maindeck: "main",
  sideboard: "side",
  side: "side",
  maybe: "maybe",
  maybeboard: "maybe",
  considering: "maybe",
  companion: "skip",
  tokens: "skip",
  attractions: "skip",
  stickers: "skip",
};

// qty? name (SET)? number? markers*
const CARD_RE =
  /^(?:(\d+)\s*x?\s+)?(.+?)(?:\s+\(([A-Za-z0-9]{2,6})\)(?:\s+([A-Za-z0-9★†-]+))?)?((?:\s+\*[A-Z]+\*|\s+\[[^\]]*\]|\s+\^[^^]*\^)*)\s*$/;

export function parseDeckText(text: string): ParseResult {
  const entries: ParsedLine[] = [];
  const ignored: ParseResult["ignored"] = [];
  const side: ParsedLine[] = [];
  let section: Board | "skip" | "side" = "main";
  let sawCommanderMarker = false;
  let blankAfterCards = false;
  let sawHeader = false;

  text.split(/\r?\n/).forEach((raw, i) => {
    const lineNo = i + 1;
    const line = raw.trim();
    if (!line) {
      if (entries.length + side.length > 0) blankAfterCards = true;
      return;
    }
    if (line.startsWith("//") || line.startsWith("#")) return;

    const header = line.replace(/[:\s]+$/, "").replace(/\s*\(\d+\)$/, "").toLowerCase();
    if (header in HEADERS) {
      section = HEADERS[header]!;
      sawHeader = true;
      return;
    }
    if (section === "skip") return;

    const m = CARD_RE.exec(line);
    if (!m || !m[2]) {
      ignored.push({ line: lineNo, text: line });
      return;
    }
    const markers = m[5] ?? "";
    const isCmdr = /\*CMDR\*/i.test(markers) || /\[[^\]]*\bcommander\b[^\]]*\]/i.test(markers);
    if (isCmdr) sawCommanderMarker = true;

    // MTGO (no headers): a blank line before a trailing block means sideboard.
    const sec = !sawHeader && blankAfterCards && !isCmdr ? "side" : section;
    const entry: ParsedLine = {
      qty: m[1] ? Number(m[1]) : 1,
      name: m[2].trim(),
      ...(m[3] ? { set: m[3].toLowerCase() } : {}),
      ...(m[4] ? { collectorNo: m[4] } : {}),
      board: isCmdr ? "commander" : sec === "side" ? "main" : sec,
      line: lineNo,
    };
    if (sec === "side" && !isCmdr) side.push(entry);
    else entries.push(entry);
  });

  // MTGO/Moxfield exports put the commander(s) in a 1-2 card sideboard.
  const hasCommander = sawCommanderMarker || entries.some((e) => e.board === "commander");
  let inferredCommander = false;
  if (!hasCommander && side.length >= 1 && side.length <= 2 && side.every((e) => e.qty === 1)) {
    side.forEach((e) => (e.board = "commander"));
    inferredCommander = true;
    entries.push(...side);
  } else {
    // A real sideboard in Commander is a maybeboard.
    side.forEach((e) => (e.board = "maybe"));
    entries.push(...side);
  }
  return { entries, ignored, inferredCommander };
}

export interface ResolvedEntry extends ParsedLine {
  card: CardInfo;
}

export interface ResolveResult {
  resolved: ResolvedEntry[];
  /** `problem` is set when the name resolved but the line is still refused. */
  unresolved: (ParsedLine & { problem?: string })[];
}

/** A whole Commander deck is 100 cards; a larger count is a typo, and would build a huge list in memory. */
const MAX_QTY = 100;

export function resolve(parsed: ParseResult, lookup: CardLookup): ResolveResult {
  const resolved: ResolvedEntry[] = [];
  const unresolved: ResolveResult["unresolved"] = [];
  for (const e of parsed.entries) {
    if (e.qty > MAX_QTY) {
      unresolved.push({ ...e, problem: `quantity ${e.qty} is too large (at most ${MAX_QTY})` });
      continue;
    }
    const card = lookup.byName(e.name, e.set, e.collectorNo);
    if (card) resolved.push({ ...e, card });
    else unresolved.push(e);
  }
  return { resolved, unresolved };
}
