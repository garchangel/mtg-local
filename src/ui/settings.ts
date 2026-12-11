// Table settings kept in localStorage: card size, animation speed, AI pace.
import { h } from "./dom";

export interface TablePrefs {
  /** Multiplies every card's size on the board. */
  cardSize: number;
  /** Multiplies the spring time step; 0 snaps cards into place. */
  animSpeed: number;
  /** Pause between shown AI moves, ms. */
  aiPace: number;
}

const DEFAULTS: TablePrefs = { cardSize: 1, animSpeed: 1, aiPace: 250 };

export function tablePrefs(): TablePrefs {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem("table") ?? "{}") as Partial<TablePrefs>) };
  } catch {
    return { ...DEFAULTS };
  }
}

const ROWS: [keyof TablePrefs, string, [number, string][]][] = [
  ["cardSize", "Card size", [[0.85, "Small"], [1, "Normal"], [1.15, "Large"]]],
  ["animSpeed", "Animation", [[0, "Off"], [0.6, "Calm"], [1, "Normal"], [1.6, "Fast"]]],
  ["aiPace", "AI pace", [[900, "Slow"], [250, "Normal"], [0, "Fast"]]],
];

/** Settings rows for the game settings popover; `onChange` gets the new prefs after each click. */
export function tableSettings(onChange: (p: TablePrefs) => void): HTMLElement[] {
  return ROWS.flatMap(([key, label, options]) => {
    const group = h("div", { class: "segmented", role: "group", "aria-label": label },
      ...options.map(([value, text]) => h("button", {
        class: tablePrefs()[key] === value ? "on" : "", "aria-pressed": String(tablePrefs()[key] === value),
        onclick: () => {
          const p = { ...tablePrefs(), [key]: value };
          localStorage.setItem("table", JSON.stringify(p));
          options.forEach(([v], i) => {
            group.children[i]!.classList.toggle("on", v === value);
            group.children[i]!.setAttribute("aria-pressed", String(v === value));
          });
          onChange(p);
        },
      }, text)));
    return [h("h4", {}, label), group];
  });
}
