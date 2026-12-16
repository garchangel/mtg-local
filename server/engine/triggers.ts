// Button labels for the engine's trigger-ordering prompt (CR 603.3b).

/** One pending trigger as the engine's OrderTriggers prompt lists it. */
export interface Trigger {
  source_name?: string;
  description?: string;
}

/** What an ability does, from the engine's description: no rule citations, no "When ~ enters, you may" lead-in. */
export function effectText(description: string | undefined, sourceName = "it", max = 50): string {
  let d = String(description ?? "").replace(/^(CR [\w.]+(\s*\+\s*)?)+:\s*/, "").replace(/\s+/g, " ").trim();
  d = d.replace(/^(when|whenever|at)\b[^,]*,\s*/i, "").replace(/^you may /i, "");
  // Inside quotes, ~ is the object that gets the ability (a token, an enchanted creature), not the source.
  const self = /\btoken\b/i.test(d) ? "this token" : "this permanent";
  d = d.replace(/"[^"]*"/g, (q) => q.replace(/~/g, self)).replace(/~/g, sourceName);
  // Mode text arrives as "Name — {0} — effect": the free cost and the dashes say nothing to a player.
  d = d.replace(/\s*\u2014\s*\{0\}\s*\u2014\s*/g, ": ").replace(/\s+\u2014\s+/g, ": ");
  if (d.length <= max) return d;
  // Cut at a word, never mid-word.
  const cut = d.slice(0, max - 3);
  return `${cut.slice(0, cut.lastIndexOf(" ") > max / 2 ? cut.lastIndexOf(" ") : cut.length).replace(/[,;:]$/, "")}...`;
}

/** Short label for a pending trigger: its source, then what it does. */
export function triggerText(t: Trigger | undefined, max = 50): string {
  const d = effectText(t?.description, t?.source_name, max);
  const name = t?.source_name ?? "a trigger";
  return d ? `${name} (${d})` : name;
}

/** `order` lists triggers in stack order (first placed resolves last), so read it backwards. */
export function triggerOrderLabel(triggers: Trigger[], order: number[]): string {
  const runs: { text: string; n: number }[] = [];
  for (const i of [...order].reverse()) {
    const text = triggerText(triggers[i]);
    const last = runs[runs.length - 1];
    if (last?.text === text) last.n++;
    else runs.push({ text, n: 1 });
  }
  return `Resolve first: ${runs.map((r) => (r.n > 1 ? `${r.n}x ${r.text}` : r.text)).join(", then ")}`;
}

const S_VERBS = "lose|gain|draw|create|sacrifice|discard|put|return|search|mill|scry|surveil|look|reveal|choose|cast|pay|get|exile|shuffle|amass|investigate|proliferate|attack|win|control|untap|tap|copy|venture|take|add|play";

/**
 * Card text says "you" for its controller. Shown to someone else, "you" would read as the viewer:
 * "you lose 1 life" becomes "AI 2 loses 1 life", "your graveyard" becomes "AI 2's graveyard".
 */
export function thirdPerson(text: string, who: string): string {
  const s = (verb: string) => (/(ch|sh|ss|x)$/.test(verb) ? `${verb}es` : `${verb}s`);
  return text
    .replace(/\byour\b/gi, `${who}'s`)
    .replace(/\byou (don't|do not)\b/gi, `${who} doesn't`)
    .replace(/\byou (may|can|can't|cannot|must|would)\b/gi, (_a, m: string) => `${who} ${m}`)
    .replace(/\byou have\b/gi, `${who} has`).replace(/\byou are\b/gi, `${who} is`).replace(/\byou do\b/gi, `${who} does`)
    .replace(new RegExp(`\\byou (${S_VERBS})\\b`, "gi"), (_a, v: string) => `${who} ${s(v.toLowerCase())}`)
    .replace(/\byou\b/gi, who)
    // "AI 2 loses 1 life and amass" -> "and amasses": the second verb shares the rewritten subject.
    .replace(new RegExp(`(${escape(who)} (?:${S_VERBS})e?s\\b[^.;]*? and )(${S_VERBS})\\b`, "gi"), (_a, head: string, v: string) => `${head}${s(v.toLowerCase())}`);
}

function escape(t: string): string {
  return t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
