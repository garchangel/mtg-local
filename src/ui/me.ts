// Log lines about the viewer. A lone human is "You"; with several humans each is "Player N" (server/games.ts).

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Life a log line cost `me`, and its source, or null. */
export function hitOn(text: string, me: string): { src: string; n: number } | null {
  const m = esc(me);
  const dmg = new RegExp(`^(.+) deals (\\d+) (?:combat )?damage to ${m}$`).exec(text);
  if (dmg) return { src: dmg[1]!, n: Number(dmg[2]) };
  const loss = new RegExp(`^${m}\\b[^(]* loses? (\\d+) life \\((.+)\\)$`).exec(text);
  return loss ? { src: loss[2]!, n: Number(loss[1]) } : null;
}

/** A line that hurt `me`: damage to them or life they lost, but not the game-loss line itself. */
export function lastHitOn(text: string, me: string): boolean {
  const m = esc(me);
  return new RegExp(`\\bto ${m}(?![\\w])|^${m} loses? `).test(text) && !new RegExp(`^${m} loses? the game`).test(text);
}

/** A line naming `me` or something of theirs. */
export function mentions(text: string, me: string): boolean {
  return new RegExp(`\\b${esc(me)}(?![\\w])`).test(text) || (me === "You" && /\byour\b/.test(text));
}
