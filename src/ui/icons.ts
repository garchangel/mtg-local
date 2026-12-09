// Lucide SVG icons as DOM nodes. Decorative unless a label is given.
import { createElement, type IconNode } from "lucide";

export function icon(node: IconNode, label?: string): SVGElement {
  const el = createElement(node);
  el.classList.add("icon");
  if (label) {
    el.setAttribute("role", "img");
    el.setAttribute("aria-label", label);
  } else el.setAttribute("aria-hidden", "true");
  return el;
}
