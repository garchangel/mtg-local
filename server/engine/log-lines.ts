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
  /** Owner of an object, for lines about control changing. */
  owner?: (id: number) => number | undefined;
  /** Whether an object is a creature (it "dies" rather than "goes to the graveyard"). */
  creature?: (id: number) => boolean;
  /** Per seat, the last thing that cost them life. Kept across calls so a knockout can name it. */
  lastHit: Map<number, string>;
  /** Per seat, life lost to each source this game. Kept across calls so a knockout can name the main one. */
  hurtBy?: Map<number, Map<string, number>>;
  /** Per seat, life lost to each other seat this game, for the Grudge and Defender styles. */
  hurtBySeat?: Map<number, Map<number, number>>;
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

/**
 * `who` ("your", "AI 2's") before a card name: "AI 3's face-down creature", not "AI 3's a face-down creature".
 * A name starting with an article takes the owner after it: "The Balrog of Moria (yours)", not "your The Balrog".
 */
export function ownedPhrase(name: string, who: string): string {
  if (/^(The|An?) /.test(name)) return `${name} (${who === "your" ? "yours" : who})`;
  return `${who} ${name.replace(/^an? /, "")}`;
}

/** "A", "A and B", "A, B and C"; "You" first. */
function list(names: string[]): string {
  const sorted = [...names].sort((a, b) => Number(b === "You") - Number(a === "You"));
  return sorted.length < 2 ? sorted.join("") : `${sorted.slice(0, -1).join(", ")} and ${sorted[sorted.length - 1]}`;
}

type LifeLine = Line & { life?: { key: string; who: number[]; gain: boolean; n: number; src: string } };

/** A yes/no "may" answer (CR 603.5), which the engine does not log: "AI 3 skips Foundation Breaker: destroy target artifact". */
export function mayLine(who: string, source: string, description: string, accept: boolean): string {
  const what = description.trim().replace(/\.$/, "").replace(/^(?:you|they) may /i, "");
  return `${who} ${accept ? "uses" : "skips"} ${source}${what ? `: ${what}` : "'s optional effect"}`;
}

export function logLines(rawEntries: Any[], events: Any[], base: LogContext): Line[] {
  // A token that died is gone from the state by now; the engine's zone-change record still knows it.
  const rec = new Map<number, Any>();
  for (const e of events) if (e?.type === "ZoneChanged" && e.data?.record) rec.set(e.data.object_id, e.data.record);
  // CR 712.8: a double-faced card off the battlefield shows its front face, but the line is about the face that
  // was in play ("Kazandu Valley is destroyed", not "Kazandu Mammoth"); the record keeps that name.
  const entries = rawEntries.map((e) => ({
    ...e,
    segments: (e.segments ?? []).map((sg: Any) => {
      const r = sg?.type === "CardName" ? rec.get(sg.value?.object_id) : undefined;
      return r?.name && sg.value?.name && r.name !== sg.value.name ? { ...sg, value: { ...sg.value, name: r.name } } : sg;
    }),
  }));
  const ctx: LogContext = {
    ...base,
    controller: (id) => base.controller(id) ?? rec.get(id)?.controller,
    owner: (id) => (base.owner ?? base.controller)(id) ?? rec.get(id)?.owner,
    creature: (id) => !!base.creature?.(id) || (rec.get(id)?.core_types ?? []).includes("Creature"),
  };
  const { seatName } = ctx;
  const text = (segs: Seg[]) => entryText(segs, seatName);
  const owned = (card: Any, by: ((id: number) => number | undefined) = ctx.controller) => {
    const c = typeof card?.object_id === "number" ? by(card.object_id) : undefined;
    if (c === undefined) return card?.name || "a face-down card";
    return ownedPhrase(card?.name || "face-down card", whose(c, seatName));
  };
  const hurt = (who: number, src: string, n: number, by?: number) => {
    if (ctx.hurtBySeat && by !== undefined && by !== who) {
      const s = ctx.hurtBySeat.get(who) ?? new Map<number, number>();
      s.set(by, (s.get(by) ?? 0) + n);
      ctx.hurtBySeat.set(who, s);
    }
    if (!ctx.hurtBy) return;
    const m = ctx.hurtBy.get(who) ?? new Map<string, number>();
    m.set(src, (m.get(src) ?? 0) + n);
    ctx.hurtBy.set(who, m);
  };
  // Cards an Essential line already accounts for (destroyed, sacrificed, exiled by name), so a zone move adds nothing.
  const told = new Set<number>();
  for (const e of entries) {
    if (e.presentation?.importance === "Detail" || !["Destroy", "Zone"].includes(e.category)) continue;
    for (const sg of e.segments ?? []) if (sg.type === "CardName" && typeof sg.value?.object_id === "number") told.add(sg.value.object_id);
  }
  const lost = new Map<number, string[]>();
  for (const e of events) if (e?.type === "PlayerLost") lost.set(e.data.player_id, (e.data.reasons ?? []).map(String));
  const gone = new Set<number>([...lost.keys(), ...events.filter((e) => e?.type === "PlayerEliminated").map((e) => e.data?.player_id)]);
  const pub: Any[] = entries.filter((e) => e.presentation?.visibility === "Public");
  // Cards a spell or ability targeted in this batch: their tapping is the result, so it is said (Dispatch).
  const targeted = new Set<number>(pub.filter((e) => / is targeted by /.test(text(e.segments ?? [])) && e.segments?.[0]?.type === "CardName").map((e) => e.segments[0].value.object_id));
  const out: LifeLine[] = [];
  // Damage in this batch not yet matched to a lifelink gain. Combat logs every hit first, then every gain.
  const unclaimed: { card: Any; n: number }[] = [];

  for (let i = 0; i < pub.length; i++) {
    const segs: Seg[] = pub[i].segments ?? [];
    const raw = text(segs);
    const first = segs[0];
    if (pub[i].presentation?.importance === "Detail") {
      // Detail lines that matter: public cards changing zones with no other line saying so, and searches.
      const m = /^.+ moves from (\w+) to (\w+)$/.exec(raw);
      if (m && first?.type === "CardName") {
        const id: number = first.value.object_id;
        const c = ctx.controller(id);
        const name = owned(first.value);
        const moved: Record<string, string> = {
          "graveyard>battlefield": `${name} returns from the graveyard to the battlefield`,
          "graveyard>hand": `${name} returns from the graveyard to its owner's hand`,
          "exile>battlefield": `${name} returns from exile to the battlefield`,
          "exile>hand": `${name} returns from exile to its owner's hand`,
          "library>battlefield": `${name} is put onto the battlefield from the library`,
          "library>exile": `${name} is exiled from the top of the library`,
          "graveyard>exile": `${name} is exiled from the graveyard`,
          "battlefield>hand": `${name} returns to its owner's hand`,
          "battlefield>exile": `${name} is exiled`,
          "battlefield>library": `${name} is put into its owner's library`,
          // CR 700.4: "dies" means a creature put into a graveyard from the battlefield.
          "battlefield>graveyard": `${name} ${ctx.creature?.(id) ? "dies" : "is put into its owner's graveyard"}`,
        };
        const text = moved[`${m[1]}>${m[2]}`];
        const fromBattlefield = m[1] === "battlefield";
        // CR 800.4a: a player who leaves the game takes their cards along; the knockout line covers it.
        const by = (ctx.owner ?? ctx.controller)(id);
        if (by !== undefined && gone.has(by)) continue;
        if (text && !(fromBattlefield && told.has(id))) {
          out.push({ seat: c ?? null, text });
          told.add(id);
        }
        continue;
      }
      // An Aura or Equipment landing on its host is the point of an equip or an Aura spell.
      const attach = / becomes attached to (.+)$/.exec(raw);
      const host = segs[segs.length - 1];
      if (attach && first?.type === "CardName") {
        const to = host?.type === "CardName" ? owned(host.value) : host?.type === "PlayerName" ? seatName(host.value.player_id) : attach[1];
        out.push({ seat: ctx.controller(first.value.object_id) ?? null, text: `${owned(first.value)} is attached to ${to}` });
        continue;
      }
      const tap = /^.+ (tapped|untapped)$/.exec(raw);
      if (tap && first?.type === "CardName" && targeted.has(first.value.object_id)) {
        out.push({ seat: ctx.controller(first.value.object_id) ?? null, text: `${owned(first.value)} is ${tap[1]}` });
        continue;
      }
      const search = /^(.+) searches their library$/.exec(raw);
      if (search && first?.type === "PlayerName") {
        const who: number = first.value.player_id;
        const next: Seg[] = pub[i + 1]?.segments ?? [];
        const via = next[0]?.type === "CardName" && /'s effect resolves$/.test(text(next)) ? ` (${owned(next[0].value)})` : "";
        // No "finds nothing": the pick often comes in a later batch, and its move line says what was found.
        const n = seatName(who);
        out.push({ seat: who, text: `${n} ${n === "You" ? "search your" : "searches their"} library${via}` });
      }
      continue;
    }
    const playerSeg = segs.find((s) => s.type === "PlayerName");

    // CR 120.3: damage to a player costs life; remember the source for a later lifelink gain or knockout.
    const dmg = /^.+ deals (\d+) (combat )?damage to (.+)$/.exec(raw);
    if (dmg && first?.type === "CardName") {
      unclaimed.push({ card: first.value, n: Number(dmg[1]) });
      const to = segs.slice(1).find((s) => s.type === "PlayerName")?.value.player_id;
      if (typeof to === "number") {
        ctx.lastHit.set(to, `${dmg[1]} ${dmg[2] ?? ""}damage from ${owned(first.value)}`);
        hurt(to, owned(first.value), Number(dmg[1]), ctx.controller(first.value.object_id));
      }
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
      } else if (gain) {
        // CR 702.15b: lifelink gains as much life as the damage its source dealt.
        const k = unclaimed.findIndex((d) => d.n === n && ctx.controller(d.card.object_id) === who);
        if (k >= 0) {
          src = `lifelink, ${owned(unclaimed.splice(k, 1)[0]!.card)}`;
          srcSeat = who;
        }
      }
      if (!gain && src) {
        ctx.lastHit.set(who, `${n} life lost to ${src}`);
        hurt(who, src, n, srcSeat);
      }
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
      const byLife = reasons.some((r) => r === "LifeTotal" || r === "CommanderDamage");
      const hit = byLife ? ctx.lastHit.get(who) : undefined;
      // The last hit can be a 1/1 finishing the job; name who did the most too.
      const most = byLife ? [...(ctx.hurtBy?.get(who) ?? new Map<string, number>())].sort((a, b) => b[1] - a[1])[0] : undefined;
      const mostText = most && !(hit ?? "").endsWith(most[0]) ? `; most life lost to ${most[0]} (${most[1]})` : "";
      out.push({ seat: who, text: `${youGrammar(raw)}${why ? `: ${why}` : ""}${hit ? `; last hit: ${hit}` : ""}${mostText}` });
      continue;
    }
    // "is eliminated" repeats the knockout line above it.
    if (/ is eliminated$/.test(raw) && playerSeg && lost.has(playerSeg.value.player_id)) continue;

    // Control changes: the card is still its owner's, whoever controls it now.
    const ctrl = /^.+ changed controller from (.+) to (.+)$/.exec(raw);
    if (ctrl && first?.type === "CardName") {
      const c = ctx.controller(first.value.object_id);
      out.push({ seat: c ?? null, text: `${owned(first.value, ctx.owner ?? ctx.controller)}: control passes from ${ctrl[1]} to ${ctrl[2]}` });
      continue;
    }
    // A line about a card names whose card it is, and belongs to that player (its colour in the log).
    if (first?.type === "CardName") {
      const c = ctx.controller(first.value?.object_id);
      const shown = first.value?.name || "a face-down card";
      out.push({ seat: c ?? playerSeg?.value.player_id ?? null, text: youGrammar(`${owned(first.value)}${raw.slice(shown.length)}`) });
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
    const verb = / (is destroyed|is exiled|dies|is exiled from the graveyard)$/.exec(same[i]!.text)?.[1];
    while (verb && j < same.length && same[j]!.text.endsWith(` ${verb}`)) j++;
    if (verb && j - i >= 3) {
      const what = verb === "dies" ? "creatures die" : verb.endsWith("graveyard") ? "cards are exiled from the graveyard" : `permanents are ${verb.slice(3)}`;
      out.push({ seat: null, text: `${j - i} ${what}: ${same.slice(i, j).map((l) => l.text.slice(0, -verb.length - 1).replace(/^Your /, "your ")).join(", ")}` });
      i = j;
    } else out.push(same[i++]!);
  }
  return out;
}

/**
 * Why a seat is out, for its nameplate, from its knockout log line: "life fell to 0\nfrom Tova's Dragon".
 * Undefined when the log has no reason (an old game, or a loss the engine gave no cause for).
 */
export function lossNote(log: readonly { seat: number | null; text: string }[], seat: number): string | undefined {
  const line = [...log].reverse().find((e) => e.seat === seat && /\blose?s? the game\b/.test(e.text))?.text;
  const m = line && /\blose?s? the game: ([^;]+)(?:;.*?last hit: [^;]*? from ([^;]+))?/.exec(line);
  if (!m) return undefined;
  const why = m[1]!.replace("21 combat damage from one commander", "21 commander damage");
  return m[2] ? `${why}\nfrom ${m[2]}` : why;
}
