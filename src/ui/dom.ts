// Tiny DOM helper for menus and forms. The board itself is Pixi.
type Attrs = Record<string, string | number | boolean | ((e: Event) => void)>;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === "function") el.addEventListener(k.replace(/^on/, ""), v);
    else if (typeof v === "boolean") el.toggleAttribute(k, v);
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Color identity as WUBRG pips; colorless shows a single C. */
export function pips(colors: string[]): HTMLElement {
  const list = colors.length ? colors : ["C"];
  return h("span", { class: "pips", title: `Color identity: ${colors.join("") || "colorless"}` },
    ...list.map((c) => h("span", { class: `pip ${c}`, "aria-hidden": "true" }, c)));
}
