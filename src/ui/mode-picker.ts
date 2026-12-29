// Mode choices ("choose three, you may choose the same mode more than once") as one list with a count per
// mode, instead of a button per combination (Rootcast Apprenticeship lists 20). The engine's combinations stay the
// authority: a mode can be added only while some listed combination still holds the picks.
import { h } from "./dom";

export interface ModeOption { id: string; modes: number[] }

const tally = (modes: number[], n: number) => {
  const c = Array<number>(n).fill(0);
  for (const m of modes) c[m] = (c[m] ?? 0) + 1;
  return c;
};

/** The combination exactly matching `counts`, if the engine lists it. */
export function matchModes(options: ModeOption[], counts: number[]): ModeOption | undefined {
  return options.find((o) => tally(o.modes, counts.length).every((n, i) => n === counts[i]));
}

/** Whether one more of mode `i` still fits inside some listed combination. */
export function canAddMode(options: ModeOption[], counts: number[], i: number): boolean {
  const next = counts.map((n, j) => (j === i ? n + 1 : n));
  return options.some((o) => tally(o.modes, counts.length).every((n, j) => next[j]! <= n));
}

/** Rows with -/+ per mode, a running summary, and Confirm once the picks are a listed combination. */
export function modePickerPanel(texts: string[], options: ModeOption[], onPick: (id: string) => void): HTMLElement {
  const counts = texts.map(() => 0);
  const total = Math.max(...options.map((o) => o.modes.length));
  const repeats = options.some((o) => new Set(o.modes).size < o.modes.length);
  const list = h("ol", { class: "mode-list" });
  const status = h("span", { class: "muted" });
  const confirm = h("button", { class: "primary", onclick: () => { const m = matchModes(options, counts); if (m) onPick(m.id); } }, "Confirm");
  const clear = h("button", { class: "ghost", onclick: () => { counts.fill(0); render(); } }, "Clear");
  const change = (i: number, by: number) => {
    if (by > 0 ? !canAddMode(options, counts, i) : !counts[i]) return;
    counts[i]! += by;
    render();
  };
  const render = () => {
    list.replaceChildren(...texts.map((t, i) => {
      const add = canAddMode(options, counts, i);
      const n = counts[i]!;
      return h("li", { class: `mode-row${n ? " on" : ""}${!add && !n ? " off" : ""}` },
        h("button", { class: "mode-text", disabled: !add, onclick: () => change(i, 1), title: add ? "Add this mode" : "Can't add this mode now" }, t),
        h("span", { class: "mode-count", "aria-label": `chosen ${n} times` }, n ? (repeats ? `x${n}` : "\u2713") : ""),
        h("button", { class: "ghost", "aria-label": `Remove: ${t}`, disabled: !n, onclick: () => change(i, -1) }, "\u2212"),
        h("button", { class: "ghost", "aria-label": `Add: ${t}`, disabled: !add, onclick: () => change(i, 1) }, "+"));
    }));
    const chosen = counts.reduce((a, b) => a + b, 0);
    const match = matchModes(options, counts);
    confirm.disabled = !match;
    status.textContent = match
      ? `${chosen} chosen. Confirm to continue.`
      : `${chosen} of ${total} chosen${repeats ? ". A mode can be chosen more than once" : ""}.`;
  };
  render();
  return h("div", { class: "picker" },
    h("p", { class: "muted" }, "Click a mode to add it; \u2212 removes one."),
    list,
    h("div", { class: "picker-foot" }, status, clear, confirm));
}
