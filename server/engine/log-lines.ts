// Turns the engine's public log entries into play-log lines that say why: the source of each life change,
// whose permanent a line is about, why a player lost. Pure: the worker passes names and controllers.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
type Seg = { type: string; value: Any };

export type Line = { seat: number | null; text: string };

export interface LogContext {
  seatName: (seat: number) => string;
  /** Controller of an object (its owner once it has left the battlefield); undefined when unknown. */
  controller: (id: number) => number | undefined;
  /** Per seat, the last thing that cost them life. Kept across calls so a knockout can name it. */
  lastHit: Map<number, string>;
}

const LOSS_REASONS: Record<string, string> = {
  LifeTotal: "life fell to 0", CommanderDamage: "21 combat damage from one commander", Poison: "10 poison counters",
  PoisonCounters: "10 poison counters", EmptyLibrary: "drew from an empty library", DrewFromEmptyLibrary: "drew from an empty library",
  Conceded: "conceded", Concede: "conceded",
};

export function entryText(segs: Seg[], seatName: (seat: number) => string): string {
  return segs.map((s) => {
    switch (s.type) {
      case "Text": return s.value;
      case "PlayerName": return seatName(s.value.player_id);
      // CR 708.2: a face-down spell or permanent has no name; say what it is instead of leaving a gap.
      case "CardName": return s.value?.name || "a face-down card";
      case "Zone": return String(s.value).toLowerCase();
      default: return typeof s.value === "string" || typeof s.value === "number" ? String(s.value) : (s.value?.name ?? "");
    }
  }).join("");
}

/** The engine writes third person ("You plays"); fix the verb after "You". */
export function youGrammar(text: string): string {
  // Mid-line ("Game over — You wins!") only the verbs the engine writes there; a guess could hit "You this turn".
  text = text.replace(/\bYou (wins|loses|is|has)\b/g, (_all, verb: string) => `You ${({ wins: "win", loses: "lose", is: "are", has: "have" } as Record<string, string>)[verb]}`);
  return text.replace(/^You (\w+)\b/, (all, verb: string) => {
    if (verb === "has") return "You have";
    if (verb === "is") return "You are";
    if (/[^aeiou]ies$/.test(verb)) return `You ${verb.slice(0, -3)}y`;
    if (/(ch|sh|ss|x|z)es$/.test(verb)) return `You ${verb.slice(0, -2)}`;
    if (/[^s]s$/.test(verb)) return `You ${verb.slice(0, -1)}`;
    return all;
  });
}

/** "your", "AI 2's". */
export function whose(seat: number, seatName: (seat: number) => string): string {
  const n = seatName(seat);
  return n === "You" ? "your" : `${n}'s`;
}

/** "A", "A and B", "A, B and C"; "You" first. */
function list(names: string[]): string {
  const sorted = [...names].sort((a, b) => Number(b === "You") - Number(a === "You"));
  return sorted.length < 2 ? sorted.join("") : `${sorted.slice(0, -1).join(", ")} and ${sorted[sorted.length - 1]}`;
}

type LifeLine = Line & { life?: { key: string; who: number[]; gain: boolean; n: number; src: string } };

export function logLines(entries: Any[], events: Any[], ctx: LogContext): Line[] {
  const { seatName } = ctx;
  const text = (segs: Seg[]) => entryText(segs, seatName);
  const owned = (card: Any) => {
    const c = typeof card?.object_id === "number" ? ctx.controller(card.object_id) : undefined;
    return card?.name && c !== undefined ? `${whose(c, seatName)} ${card.name}` : (card?.name || "a face-down card");
  };
  const lost = new Map<number, string[]>();
  for (const e of events) if (e?.type === "PlayerLost") lost.set(e.data.player_id, (e.data.reasons ?? []).map(String));
  const pub: Any[] = entries.filter((e) => e.presentation?.visibility === "Public");
  const out: LifeLine[] = [];
  let lastDamage: { card: Any; n: number } | null = null;

  for (let i = 0; i < pub.length; i++) {
    const segs: Seg[] = pub[i].segments ?? [];
    const raw = text(segs);
    const first = segs[0];
    if (pub[i].presentation?.importance === "Detail") {
      // Of the detail lines only public cards leaving a graveyard or exile matter (reanimation, a card returned).
      const m = /^.+ moves from (graveyard|exile) to (battlefield|hand)$/.exec(raw);
      if (m && first?.type === "CardName") {
        const c = ctx.controller(first.value.object_id);
        out.push({ seat: c ?? null, text: `${owned(first.value)} returns from the ${m[1]} to the ${m[2]}` });
      }
      continue;
    }
    const playerSeg = segs.find((s) => s.type === "PlayerName");

    // CR 120.3: damage to a player costs life; remember the source for a later lifelink gain or knockout.
    const dmg = /^.+ deals (\d+) (combat )?damage to (.+)$/.exec(raw);
    if (dmg && first?.type === "CardName") {
      lastDamage = { card: first.value, n: Number(dmg[1]) };
      const to = segs.slice(1).find((s) => s.type === "PlayerName")?.value.player_id;
      if (typeof to === "number") ctx.lastHit.set(to, `${dmg[1]} ${dmg[2] ?? ""}damage from ${owned(first.value)}`);
    }

    const life = /^(.+) (loses|gains) (\d+) life$/.exec(raw);
    if (life && first?.type === "PlayerName") {
      const who: number = first.value.player_id;
      const gain = life[2] === "gains";
      const n = Number(life[3]);
      const next: Seg[] = pub[i + 1]?.segments ?? [];
      let src = "";
      let srcSeat: number | undefined;
      if (next[0]?.type === "CardName" && /'s effect resolves$/.test(text(next))) {
        src = owned(next[0].value);
        srcSeat = ctx.controller(next[0].value.object_id);
      } else if (gain && lastDamage && lastDamage.n === n && ctx.controller(lastDamage.card.object_id) === who) {
        // CR 702.15b: lifelink gains as much life as the damage its source dealt.
        src = `lifelink, ${owned(lastDamage.card)}`;
        srcSeat = who;
      }
      if (!gain && src) ctx.lastHit.set(who, `${n} life lost to ${src}`);
      const key = `${src}|${gain}|${n}`;
      const prev = out[out.length - 1];
      if (src && prev?.life?.key === key && !prev.life.who.includes(who)) prev.life.who.push(who);
      else out.push({ seat: srcSeat ?? who, text: "", life: { key, who: [who], gain, n, src } });
      continue;
    }

    const ko = /^(.+) loses the game$/.exec(raw);
    if (ko && first?.type === "PlayerName") {
      const who: number = first.value.player_id;
      const reasons = lost.get(who) ?? [];
      const why = reasons.map((r) => LOSS_REASONS[r] ?? r.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()).join(", ");
      const hit = reasons.some((r) => r === "LifeTotal" || r === "CommanderDamage") ? ctx.lastHit.get(who) : undefined;
      out.push({ seat: who, text: `${youGrammar(raw)}${why ? `: ${why}` : ""}${hit ? `; last hit: ${hit}` : ""}` });
      continue;
    }
    // "is eliminated" repeats the knockout line above it.
    if (/ is eliminated$/.test(raw) && playerSeg && lost.has(playerSeg.value.player_id)) continue;

    // A line about a card names whose card it is, and belongs to that player (its colour in the log).
    if (first?.type === "CardName" && first.value?.name) {
      const c = ctx.controller(first.value.object_id);
      out.push({ seat: c ?? playerSeg?.value.player_id ?? null, text: youGrammar(`${owned(first.value)}${raw.slice(first.value.name.length)}`) });
      continue;
    }
    out.push({ seat: playerSeg ? playerSeg.value.player_id : null, text: youGrammar(raw) });
  }

  return out.map((l) => {
    if (!l.life) return l;
    const names = l.life.who.map(seatName);
    const plural = names.length > 1 || names[0] === "You";
    const verb = l.life.gain ? (plural ? "gain" : "gains") : (plural ? "lose" : "loses");
    return { seat: l.seat, text: `${list(names)} ${verb} ${l.life.n} life${l.life.src ? ` (${l.life.src})` : ""}` };
  }).filter((l) => l.text.trim()).map((l) => ({ ...l, text: l.text[0]!.toUpperCase() + l.text.slice(1) }));
}

/** Repeated lines become one with a count; three or more destroyed permanents in a row become one line. */
export function collapse(lines: Line[]): Line[] {
  const same: Line[] = [];
  for (const l of lines) {
    const prev = same[same.length - 1];
    const m = prev ? / \(x(\d+)\)$/.exec(prev.text) : null;
    if (prev && (m ? prev.text.slice(0, m.index) : prev.text) === l.text) {
      prev.text = `${l.text} (x${(m ? Number(m[1]) : 1) + 1})`;
      continue;
    }
    same.push({ ...l });
  }
  const out: Line[] = [];
  for (let i = 0; i < same.length;) {
    let j = i;
    while (j < same.length && / is destroyed$/.test(same[j]!.text)) j++;
    if (j - i >= 3) {
      out.push({ seat: null, text: `${j - i} permanents are destroyed: ${same.slice(i, j).map((l) => l.text.replace(/ is destroyed$/, "").replace(/^Your /, "your ")).join(", ")}` });
      i = j;
    } else out.push(same[i++]!);
  }
  return out;
}
