// Log lines the engine's own log leaves out or orders oddly. Pure: the worker passes names and the stack.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

export type Line = { seat: number | null; text: string };

export interface StoryContext {
  name: (id: number) => string;
  seatName: (seat: number) => string;
  /** The stack before the action, bottom first. */
  stack: { id: number; name: string }[];
}

/**
 * What the engine's own log leaves out or orders oddly: a spell's cast before the "is targeted by" lines,
 * the source of each token, Ring temptations, responses and resolutions while the stack is deep.
 */
export function storyLines(lines: Line[], events: Any[], action: Any, ctx: StoryContext): Line[] {
  const { stack: lastStack, seatName } = ctx;
  const names = ctx.name;
  const out = [...lines];
  for (let i = 1; i < out.length; i++) {
    const cast = /^.+? casts? (.+?)( targeting .*)?$/.exec(out[i]!.text);
    if (!cast) continue;
    let j = i;
    while (j > 0 && new RegExp(`(is|are) targeted by ${cast[1]!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`).test(out[j - 1]!.text)) j--;
    if (j < i) out.splice(j, 0, ...out.splice(i, 1));
  }
  for (const e of events) {
    const d = e?.data ?? {};
    if (e?.type === "TokenCreated" && typeof d.source_id === "number") {
      const line = out.find((l) => l.text === `${d.name} token is created`);
      if (line) line.text = `${line.text} by ${names(d.source_id)}`;
    } else if (e?.type === "RingTemptsYou" && typeof d.player_id === "number") {
      const who = seatName(d.player_id);
      const bearer = typeof d.chosen_bearer === "number" ? `; Ring-bearer: ${names(d.chosen_bearer)}` : "";
      out.push({ seat: d.player_id, text: `${who} ${who === "You" ? "are" : "is"} tempted by the Ring${bearer}` });
    } else if (e?.type === "StackResolved" && lastStack.length >= 2) {
      const item = lastStack.find((x) => x.id === d.object_id);
      if (item) out.push({ seat: null, text: `${item.name} resolves` });
    }
  }
  // A cast or activation with something already on the stack responds to the top item.
  const top = lastStack[lastStack.length - 1];
  if (top && (action?.type === "CastSpell" || action?.type === "ActivateAbility")) {
    const line = [...out].reverse().find((l) => /\b(casts?|activates?)\b/.test(l.text));
    if (line) line.text = `${line.text} in response to ${top.name}`;
  }
  return out;
}

