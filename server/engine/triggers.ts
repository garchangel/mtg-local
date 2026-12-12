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
  return d.length > max ? `${d.slice(0, max - 3)}...` : d;
}

/** Short label for a pending trigger: its source, then what it does. */
export function triggerText(t: Trigger | undefined): string {
  const d = effectText(t?.description, t?.source_name);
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
