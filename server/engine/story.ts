// Log lines the engine's own log leaves out or orders oddly. Pure: the worker passes names and the stack.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

import type { Line } from "./log-lines.ts";

export type { Line };

export interface StoryContext {
  name: (id: number) => string;
  seatName: (seat: number) => string;
  /** The stack before the action, bottom first. Names say what each item is ("Lathliss's trigger"). */
  stack: { id: number; name: string }[];
}

/**
 * What the engine's own log leaves out or orders oddly: a cast or activation before its "is targeted by" lines,
 * the source of each token, Ring temptations, monarch changes, mills, responses and resolutions while the stack is deep.
 */
export function storyLines(lines: Line[], events: Any[], action: Any, ctx: StoryContext): Line[] {
  const { stack: lastStack, seatName } = ctx;
  const names = ctx.name;
  const out = [...lines];
  for (let i = 1; i < out.length; i++) {
    const cast = /^.+? (?:casts?|activates? ability:) (.+?)( targeting .*)?$/.exec(out[i]!.text);
    if (!cast) continue;
    let j = i;
    while (j > 0 && new RegExp(`(is|are) targeted by ${cast[1]!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`).test(out[j - 1]!.text)) j--;
    if (j < i) out.splice(j, 0, ...out.splice(i, 1));
  }
  for (const e of events) {
    const d = e?.data ?? {};
    if (e?.type === "TokenCreated" && typeof d.source_id === "number") {
      const line = out.find((l) => l.text.endsWith(`${d.name} token is created`));
      if (line) line.text = `${line.text} by ${names(d.source_id)}`;
    } else if (e?.type === "RingTemptsYou" && typeof d.player_id === "number") {
      const who = seatName(d.player_id);
      const bearer = typeof d.chosen_bearer === "number" ? `; Ring-bearer: ${names(d.chosen_bearer)}` : "";
      out.push({ seat: d.player_id, text: `${who} ${who === "You" ? "are" : "is"} tempted by the Ring${bearer}` });
    } else if (e?.type === "MonarchChanged" && typeof d.player_id === "number") {
      // CR 725.2: who the monarch is changes the end-step draw; the chip alone moves silently.
      const who = seatName(d.player_id);
      out.push({ seat: d.player_id, text: `${who} ${who === "You" ? "become" : "becomes"} the monarch` });
    } else if (e?.type === "StackResolved" && (d.outcome ?? "Resolved") === "Resolved") {
      // A spell alone on the stack resolves as cast; a trigger or ability alone would otherwise go unmentioned.
      const item = lastStack.find((x) => x.id === d.object_id);
      if (item && (lastStack.length >= 2 || / (trigger|ability)$/.test(item.name))) out.push({ seat: null, text: `${item.name} resolves` });
    } else if (e?.type === "PlayerCounterChanged" && typeof d.player === "number" && d.delta) {
      // CR 122.1f: ten poison counters lose the game, so each change is worth a line.
      const kind = String(d.counter_kind?.type ?? d.counter_kind ?? "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
      const who = seatName(d.player);
      const n = Math.abs(d.delta);
      const verb = d.delta > 0 ? (who === "You" ? "get" : "gets") : (who === "You" ? "lose" : "loses");
      out.push({ seat: d.player, text: `${who} ${verb} ${n} ${kind} counter${n === 1 ? "" : "s"}` });
    }
  }
  // Milled cards are public; one line per player.
  const milled = new Map<number, number>();
  for (const e of events) if (e?.type === "Milled" && typeof e.data?.player_id === "number") milled.set(e.data.player_id, (milled.get(e.data.player_id) ?? 0) + 1);
  for (const [seat, n] of milled) {
    const who = seatName(seat);
    out.push({ seat, text: `${who} ${who === "You" ? "mill" : "mills"} ${n} card${n === 1 ? "" : "s"}` });
  }
  // Hand sizes are public; the turn's normal draw is not news, extra draws are.
  const drawStep = events.some((e) => e?.type === "PhaseChanged" && e.data?.phase === "Draw");
  const drew = new Map<number, number>();
  for (const e of events) if (e?.type === "CardDrawn" && typeof e.data?.player_id === "number") drew.set(e.data.player_id, (drew.get(e.data.player_id) ?? 0) + 1);
  for (const [seat, n] of drew) {
    if (drawStep && n === 1) continue;
    const who = seatName(seat);
    out.push({ seat, text: `${who} ${who === "You" ? "draw" : "draws"} ${n} card${n === 1 ? "" : "s"}` });
  }
  // A cast or activation with something already on the stack responds to the top item.
  const top = lastStack[lastStack.length - 1];
  if (top && (action?.type === "CastSpell" || action?.type === "ActivateAbility")) {
    const line = [...out].reverse().find((l) => /\b(casts?|activates?)\b/.test(l.text));
    if (line) line.text = `${line.text} in response to ${top.name}`;
  }
  return out;
}

