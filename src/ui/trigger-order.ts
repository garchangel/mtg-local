// Trigger ordering (CR 603.3b) as one reorderable list, instead of a button per possible order.
import type { TriggerOrder } from "../shared/game-types";
import { h } from "./dom";

/** Rows in resolution order with up/down buttons; `onConfirm` gets trigger indexes, first to resolve first. */
export function triggerOrderPanel(order: TriggerOrder, onConfirm: (order: number[]) => void, hover: (sourceId: number | undefined) => Record<string, unknown>): HTMLElement {
  const seq = order.triggers.map((_, i) => i);
  // Identical triggers (one creature's copies entering together): any order is the same, so skip the list.
  if (seq.length > 1 && new Set(order.triggers.map((t) => t.label)).size === 1) {
    return h("div", { class: "picker" },
      h("p", { class: "muted" }, `${seq.length} identical triggers: ${order.triggers[0]!.label}. Their order makes no difference.`),
      h("div", { class: "picker-foot" }, h("button", { class: "primary", onclick: () => onConfirm([...seq]) }, "Resolve them")));
  }
  const list = h("ol", { class: "trigger-order" });
  const move = (at: number, by: number) => {
    [seq[at], seq[at + by]] = [seq[at + by]!, seq[at]!];
    render();
    (list.children[at + by]?.querySelector(by < 0 ? "button" : "button:last-child") as HTMLButtonElement | null)?.focus();
  };
  const render = () => list.replaceChildren(...seq.map((t, at) => {
    const label = order.triggers[t]!.label;
    return h("li", { class: "trigger-row", ...hover(order.triggers[t]!.sourceId) },
      h("span", {}, label),
      h("button", { class: "ghost", "aria-label": `Move up: ${label}`, disabled: at === 0, onclick: () => move(at, -1) }, "\u2191"),
      h("button", { class: "ghost", "aria-label": `Move down: ${label}`, disabled: at === seq.length - 1, onclick: () => move(at, 1) }, "\u2193"));
  }));
  render();
  return h("div", { class: "picker" },
    h("p", { class: "muted" }, "Top resolves first. Move a trigger up to resolve it sooner."),
    list,
    h("div", { class: "picker-foot" }, h("button", { class: "primary", onclick: () => onConfirm([...seq]) }, "Confirm order")));
}
