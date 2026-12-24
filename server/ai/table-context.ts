// Short game, turn and strategy summaries for one seat, built from the public game log.
// They let table talk and advisor prompts react to what happened, without sending the whole game state.
import type { LogEntry } from "../engine/adapter.ts";

export interface TableContext {
  /** Whole game so far: turns, who attacked whom, eliminations, recent big moments. */
  game: string;
  /** This turn's public plays and what the other seats said. */
  turn: string;
  /** The seat's play style, grudges and its own recent lines (so it doesn't repeat itself). */
  strategy: string;
}

const TURN = /^Turn (\d+)/;
const ATTACK = /\battacks? (.+)$/;
const BIG = /\b(destroy|exile|eliminat|counter|sacrifice|loses the game|wins|from the command zone|returns?|mill|steal|gains? control)/i;
const STEP_ONLY = /^(untap|upkeep|draw|first main|second main|beginning of combat|declare (attackers|blockers)|combat damage|end of combat|end|cleanup)( step| phase)?$/i;
const MAX_TURN_LINES = 14;
const MAX_HIGHLIGHTS = 6;

/** `names` are seat names as the log writes them ("You", "AI 2"); `persona` is the seat's style text. */
export function tableContext(log: readonly LogEntry[], names: readonly string[], seat: number, persona: string): TableContext {
  let turnNo = 0;
  let active: number | null = null;
  let turnLines: string[] = [];
  const highlights: { turn: number; text: string }[] = [];
  const attacks = new Map<string, number>(); // "from>to" -> count
  const eliminated: string[] = [];
  const mine: string[] = [];
  for (const e of log) {
    const t = TURN.exec(e.text);
    if (t && e.source === "engine") {
      turnNo = Number(t[1]);
      active = e.seat;
      turnLines = [];
      continue;
    }
    if (e.source === "llm" || e.source === "player") {
      // Only quoted lines are talk; the rest are advisor reasons ("Brain agrees: ...").
      if (!/^".*"$/.test(e.text) || e.seat === null) continue;
      if (e.seat === seat) mine.push(e.text);
      else turnLines.push(`${names[e.seat]} said ${e.text}`);
      continue;
    }
    if (e.source !== "engine" || STEP_ONLY.test(e.text.trim())) continue;
    turnLines.push(e.text);
    const a = ATTACK.exec(e.text);
    const target = a ? names.indexOf(a[1]!.trim()) : -1;
    if (a && active !== null && target >= 0 && target !== active) {
      const k = `${active}>${target}`;
      attacks.set(k, (attacks.get(k) ?? 0) + 1);
    }
    if (/is eliminated|loses the game/.test(e.text)) eliminated.push(e.text.replace(/ (is eliminated|loses the game)$/, ""));
    if (BIG.test(e.text)) highlights.push({ turn: turnNo, text: e.text });
  }

  const me = names[seat];
  // The log calls the human "You"; from an AI seat's view that needs saying.
  const who = (i: number) => (i === seat ? `${names[i]} (you)` : names[i] === "You" ? "You (the human)" : names[i]!);
  const attackText = [...attacks].map(([k, n]) => {
    const [from, to] = k.split(">").map(Number) as [number, number];
    return `${who(from)} attacked ${who(to)} ${n}x`;
  });
  // The turn number is on the board's first line, and this turn's big moments are under "This turn".
  const shown = turnLines.slice(-MAX_TURN_LINES);
  const earlier = highlights.filter((x) => x.turn !== turnNo || !shown.includes(x.text)).slice(-MAX_HIGHLIGHTS);
  const game = [
    attackText.length ? `Attacks so far: ${attackText.join("; ")}.` : "No attacks yet.",
    eliminated.length ? `Eliminated: ${[...new Set(eliminated)].join(", ")}.` : "",
    earlier.length ? `Recent big moments: ${earlier.map((x) => `T${x.turn}: ${x.text}`).join(" | ")}` : "",
  ].filter(Boolean).join("\n");

  const whose = active === null ? "" : active === seat ? " (your turn)" : ` (${names[active]}'s turn)`;
  const turn = shown.length ? `Turn ${turnNo}${whose}:\n${shown.join("\n")}` : `Turn ${turnNo}${whose}: nothing yet.`;

  // Grudge: whoever has attacked this seat most; target: whoever this seat has attacked most.
  const most = (pick: (from: number, to: number) => number | null) => {
    const tally = new Map<number, number>();
    for (const [k, n] of attacks) {
      const [from, to] = k.split(">").map(Number) as [number, number];
      const other = pick(from, to);
      if (other !== null) tally.set(other, (tally.get(other) ?? 0) + n);
    }
    const top = [...tally].sort((x, y) => y[1] - x[1])[0];
    return top ? `${who(top[0])}, ${top[1]}x` : null;
  };
  const grudge = most((from, to) => (to === seat ? from : null));
  const target = most((from, to) => (from === seat ? to : null));
  const strategy = [
    `You are ${me}. In the log, "You" is the human player. Style: ${persona}`,
    grudge ? `Has attacked you most: ${grudge}.` : "",
    target ? `You have attacked most: ${target}.` : "",
    mine.length ? `Your recent lines (do not repeat them): ${mine.slice(-3).join(" ")}` : "",
  ].filter(Boolean).join("\n");

  return { game, turn, strategy };
}

const HAND = /^Your hand: (.*)$/m;

/** The board text for table talk: the seat's own hand is hidden information, so it is left out. */
export function publicSituation(situation: string): string {
  return situation.replace(HAND, "").trim();
}

/** Why a talk line must not be shown, or null if it may: it names a card only in the seat's hand, or a seat
 *  that is not at the table ("AI 1" when the seats are You and AI 2 to 4). The seats are read from the board
 *  text, which has one "Name: life ..." or "Name: eliminated." line per seat. */
export function talkProblem(line: string, situation: string): string | null {
  const names = [...situation.matchAll(/^(.+?)(?: \(you\))?: (?:life|eliminated)/gm)].map((m) => m[1]!);
  const said = line.toLowerCase();
  const shown = publicSituation(situation).toLowerCase();
  const hidden = (HAND.exec(situation)?.[1] ?? "").split(", ").filter((c) => c && !shown.includes(c.toLowerCase()));
  const leak = hidden.find((c) => said.includes(c.toLowerCase()));
  if (leak) return `names a card in hand (${leak})`;
  const seat = [...line.matchAll(/\bAI \d+\b/g)].map((m) => m[0]).find((n) => !names.includes(n));
  return seat ? `names a seat not at the table (${seat})` : null;
}
