// Play styles that change what an AI does, not only what it says. The engine plans each move; a style
// reshapes that plan using only choices the engine listed as legal (who an attacker hits, which legal
// blocks to add, which listed target to pick, whether to cast a board wipe). The engine still validates
// the result, and the caller falls back to the engine's own move if it refuses.

/** What a style needs to know about the table, from one AI seat's point of view. */
export interface Table {
  me: number;
  /** Turns the active player has taken: 1 in the first round. */
  round: number;
  seats: { seat: number; life: number; alive: boolean; power: number; openMana: number }[];
  creatures: { id: number; controller: number; power: number; toughness: number; tapped: boolean }[];
  /** Damage and life loss dealt to `me` by each other seat this game. */
  hurtBy: Record<number, number>;
  /** Damage and life loss `me` dealt to each other seat this game. */
  dealt?: Record<number, number>;
  /** The seat's engine skill (VeryEasy ... CEDH): the easy ones attack less. */
  skill?: string;
  /** Table option: nobody piles on a player who is already far behind. */
  fair: boolean;
}

export const STYLE_IDS = ["aggressive", "political", "controlling", "combo", "grudge", "defender", "battlecruiser"] as const;
export type StyleId = (typeof STYLE_IDS)[number];

export function isStyle(s: string | undefined): s is StyleId {
  return (STYLE_IDS as readonly string[]).includes(s ?? "");
}

/** Opponents this seat may pick on. Fair fight drops one who is far behind (at most 60% of the healthiest's life). */
export function candidates(t: Table): number[] {
  const opp = t.seats.filter((s) => s.alive && s.seat !== t.me);
  if (!t.fair || opp.length < 2) return opp.map((s) => s.seat);
  const top = Math.max(...opp.map((s) => s.life));
  const low = opp.reduce((a, b) => (b.life < a.life ? b : a));
  return opp.filter((s) => !(s === low && low.life <= 0.6 * top)).map((s) => s.seat);
}

/** The opponent this style wants to hit, or null to leave the engine's choice. */
export function favorite(style: StyleId | undefined, t: Table): number | null {
  // Ties go to the next seat clockwise from `me`, not to seat 0: in seat order every tie (all at 40 life at the
  // start) landed on the human, and once behind they stayed the weakest.
  const n = t.seats.length;
  const pool = t.seats.filter((s) => candidates(t).includes(s.seat)).sort((a, b) => (a.seat - t.me + n) % n - (b.seat - t.me + n) % n);
  if (!pool.length) return null;
  const best = (score: (s: Table["seats"][number]) => number) => pool.reduce((a, b) => (score(b) > score(a) ? b : a)).seat;
  switch (style) {
    case "aggressive": return best((s) => -s.life);
    case "political": return best((s) => s.life + s.power);
    case "controlling":
    case "battlecruiser": return best((s) => s.power);
    case "combo": return best((s) => -s.openMana * 100 - s.life);
    case "grudge":
    case "defender": {
      const hurt = pool.filter((s) => (t.hurtBy[s.seat] ?? 0) > 0);
      return hurt.length ? hurt.reduce((a, b) => ((t.hurtBy[b.seat] ?? 0) > (t.hurtBy[a.seat] ?? 0) ? b : a)).seat : null;
    }
    default: return null;
  }
}

/** A player attack target's seat ({Player: n} or {type: "Player", data: n}); null for planeswalkers and battles. */
export function seatOf(target: unknown): number | null {
  const t = target as { Player?: unknown; type?: unknown; data?: unknown } | null;
  if (typeof t?.Player === "number") return t.Player;
  return t?.type === "Player" && typeof t.data === "number" ? t.data : null;
}

/** Reshape the engine's attack: who to hit, and (Battlecruiser, Defender) who stays home. */
export function styleAttacks(style: StyleId | undefined, t: Table, attacks: [number, unknown][], targetsOf: (id: number) => unknown[]): [number, unknown][] {
  // Battlecruiser: the first two rounds are for building a board.
  if (style === "battlecruiser" && t.round < 3) return [];
  let out = holdBack(t, attacks);
  if (style === "defender") {
    // Keep at least half the untapped creatures home, the sturdiest first, as blockers.
    const mine = t.creatures.filter((c) => c.controller === t.me && !c.tapped).sort((a, b) => b.toughness - a.toughness);
    const home = new Set(mine.slice(0, Math.ceil(mine.length / 2)).map((c) => c.id));
    out = out.filter(([id]) => !home.has(id));
  }
  const fav = favorite(style, t);
  const allowed = candidates(t);
  return out.map(([id, target]): [number, unknown] => {
    const at = seatOf(target);
    if (at === null) return [id, target];
    const legal = targetsOf(id);
    const pick = (seat: number | null) => (seat === null ? undefined : legal.find((x) => seatOf(x) === seat));
    // The style's favorite, else (fair fight) anyone but the player being piled on, else the engine's choice.
    const next = pick(fav) ?? (allowed.includes(at) ? undefined : allowed.map(pick).find((x) => x !== undefined));
    return [id, next ?? target];
  }).map(spread(t, targetsOf));
}

/** Damage `me` may deal one opponent beyond the least-hit one before attacks move on. */
export const SPREAD_LEAD = 8;

/**
 * Every AI used to swing at the same player (the engine's threat ranking ties to seat 0, the human), so attacks
 * move to the least-hit opponent once one is SPREAD_LEAD ahead. A lethal swing at them, or payback for
 * hurting `me` at least as much, still goes through.
 */
function spread(t: Table, targetsOf: (id: number) => unknown[]): (a: [number, unknown], _: number, all: [number, unknown][]) => [number, unknown] {
  const dealt = (seat: number) => t.dealt?.[seat] ?? 0;
  const power = (id: number) => Math.max(0, t.creatures.find((c) => c.id === id)?.power ?? 0);
  return ([id, target], _, all) => {
    const at = seatOf(target);
    if (at === null) return [id, target];
    const life = t.seats.find((s) => s.seat === at)?.life ?? 0;
    const swing = all.filter(([, x]) => seatOf(x) === at).reduce((n, [a]) => n + power(a), 0);
    if (swing >= life || (t.hurtBy[at] ?? 0) >= dealt(at)) return [id, target];
    const others = candidates(t).filter((s) => s !== at);
    if (!others.length) return [id, target];
    const least = Math.min(...others.map(dealt));
    if (dealt(at) - least < SPREAD_LEAD) return [id, target];
    const n = t.seats.length;
    const pick = others.filter((s) => dealt(s) === least).sort((a, b) => (a - t.me + n) % n - (b - t.me + n) % n)
      .map((s) => targetsOf(id).find((x) => seatOf(x) === s)).find((x) => x !== undefined);
    return [id, pick ?? target];
  };
}

/**
 * Very Easy and Easy attack less (skill otherwise only changes how well the engine chooses). Very Easy sends only
 * attackers that survive the defender's biggest untapped creature, and at most half of them; Easy keeps one
 * untapped creature home.
 */
export function holdBack(t: Table, attacks: [number, unknown][]): [number, unknown][] {
  const by = new Map(t.creatures.map((c) => [c.id, c]));
  if (t.skill === "VeryEasy") {
    const biggest = (seat: number | null) => Math.max(0, ...t.creatures.filter((c) => c.controller === seat && !c.tapped).map((c) => c.power));
    const safe = attacks.filter(([id, target]) => seatOf(target) === null || (by.get(id)?.toughness ?? 0) > biggest(seatOf(target)));
    return safe.slice(0, Math.ceil(attacks.length / 2));
  }
  if (t.skill === "Easy") {
    const sending = new Set(attacks.map(([id]) => id));
    const home = t.creatures.filter((c) => c.controller === t.me && !c.tapped && !sending.has(c.id));
    if (home.length || !attacks.length) return attacks;
    const sturdiest = attacks.reduce((a, b) => ((by.get(b[0])?.toughness ?? 0) > (by.get(a[0])?.toughness ?? 0) ? b : a));
    return attacks.filter((a) => a !== sturdiest);
  }
  return attacks;
}

/** Defender adds blocks the engine skipped: ones that survive or trade up, and chumps when the attack is lethal.
 *  `incoming`: attackers hitting `me`; `canBlock`: blocker id to the attackers it may legally block. */
export function styleBlocks(style: StyleId | undefined, t: Table, blocks: [number, number][], incoming: number[], canBlock: Record<string, number[]>): [number, number][] {
  if (style !== "defender") return blocks;
  const by = new Map(t.creatures.map((c) => [c.id, c]));
  const used = new Set(blocks.map(([b]) => b));
  const covered = new Set(blocks.map(([, a]) => a));
  const out = [...blocks];
  const open = incoming.filter((a) => !covered.has(a)).sort((x, y) => (by.get(y)?.power ?? 0) - (by.get(x)?.power ?? 0));
  const myLife = t.seats.find((s) => s.seat === t.me)?.life ?? 0;
  let unblocked = open.reduce((n, a) => n + (by.get(a)?.power ?? 0), 0);
  for (const a of open) {
    const atk = by.get(a);
    if (!atk) continue;
    const free = Object.keys(canBlock).map(Number).filter((b) => !used.has(b) && canBlock[String(b)]!.includes(a) && by.has(b));
    const survive = free.filter((b) => by.get(b)!.toughness > atk.power).sort((x, y) => by.get(x)!.toughness - by.get(y)!.toughness);
    const trade = free.filter((b) => by.get(b)!.power >= atk.toughness && by.get(b)!.power + by.get(b)!.toughness <= atk.power + atk.toughness);
    const chump = unblocked >= myLife ? free.sort((x, y) => by.get(x)!.power + by.get(x)!.toughness - (by.get(y)!.power + by.get(y)!.toughness)) : [];
    const b = survive[0] ?? trade[0] ?? chump[0];
    if (b === undefined) continue;
    out.push([b, a]);
    used.add(b);
    unblocked -= atk.power;
  }
  return out;
}

/** Pick among listed targets for a harmful effect: the style's favorite opponent (Controlling: the biggest
 *  creature anywhere). `options` are the legal targets; returns the index to use. */
export function styleTarget(style: StyleId | undefined, t: Table, options: ({ seat: number } | { card: number } | null)[], engine: number): number {
  const by = new Map(t.creatures.map((c) => [c.id, c]));
  const owner = (o: (typeof options)[number]) => (o && "seat" in o ? o.seat : o ? by.get(o.card)?.controller : undefined);
  // Swap like for like: a player for a player, a creature for a creature.
  const kind = (o: (typeof options)[number]) => (!o ? "none" : "seat" in o ? "player" : by.has(o.card) ? "creature" : "card");
  const power = (i: number) => { const o = options[i]; return o && "card" in o ? (by.get(o.card)?.power ?? -1) : -1; };
  const chosen = options[engine];
  const target = owner(chosen);
  // Only steer a pick that already hurts an opponent; the engine decides whether to help or hurt.
  if (target === undefined || target === t.me) return engine;
  const alike = options.map((_, i) => i).filter((i) => kind(options[i]) === kind(chosen) && owner(options[i]) !== undefined && owner(options[i]) !== t.me);
  if (style === "controlling" && kind(chosen) === "creature") return alike.reduce((a, b) => (power(b) > power(a) ? b : a), engine);
  const fav = favorite(style, t) ?? (candidates(t).includes(target) ? null : candidates(t)[0] ?? null);
  if (fav === null || fav === target) return engine;
  const theirs = alike.filter((i) => owner(options[i]) === fav);
  return theirs.length ? theirs.reduce((a, b) => (power(b) > power(a) ? b : a)) : engine;
}

/** Battlecruiser keeps the board big: no board wipe unless it is losing (lowest life, or half the biggest board). */
export function allowsWipe(style: StyleId | undefined, t: Table): boolean {
  if (style !== "battlecruiser") return true;
  const me = t.seats.find((s) => s.seat === t.me);
  const opp = t.seats.filter((s) => s.alive && s.seat !== t.me);
  if (!me || !opp.length) return true;
  return me.life <= Math.min(...opp.map((s) => s.life)) || me.power * 2 < Math.max(...opp.map((s) => s.power));
}

/** "{3}: Untap ~." (Basalt Monolith, Grim Monolith): an ability that only pays mana to untap its own source.
 *  The engine AI pays for it with that source's own mana, which gains nothing. */
export function onlyUntapsItself(description: string | undefined): boolean {
  return /^(\{[^}T]+\})+: Untap ~\.$/.test(String(description ?? "").trim());
}
