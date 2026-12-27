// Pass by turn (CR 117.4 auto-pass sessions), phase stops and the passing mode.
// The engine runs the passes; this module only sends preferences and shows the live session.
import type { GameView, PassingMode, PassingRequest, PhaseStop } from "../shared/game-types";
import { h } from "./dom";

/** Ladder rows: engine phase name and its short label. Untap and cleanup never give priority. */
export const STOP_PHASES: [string, string][] = [
  ["Upkeep", "Upkeep"], ["Draw", "Draw"], ["PreCombatMain", "Main 1"], ["BeginCombat", "Combat"],
  ["DeclareAttackers", "Attack"], ["DeclareBlockers", "Block"], ["CombatDamage", "Damage"],
  ["PostCombatMain", "Main 2"], ["End", "End"],
];

/** Blockers on opponents' turns: the one stop that matters while passing whole turns. */
export const DEFAULT_STOPS: PhaseStop[] = [{ phase: "DeclareBlockers", scope: "OpponentsTurns" }];

const MODES: [PassingMode, string, string][] = [
  ["Standard", "Standard", "Stop when you have something to do."],
  ["SkipLowUseWindows", "Fewer stops", "Also skip upkeep, draw and end steps with an empty stack."],
  ["AutoPass", "Auto", "Pass everything, even responses. Only required choices stop you."],
];

const UNTIL: Record<string, string> = {
  "end-of-turn": "Skipping this turn",
  "my-turn": "Skipping to your turn",
  stack: "Resolving the stack",
};

export interface PassingPrefs {
  stops: PhaseStop[];
  mode: PassingMode;
}

export function loadPrefs(): PassingPrefs {
  try {
    const p = JSON.parse(localStorage.getItem("passing") ?? "null") as PassingPrefs | null;
    if (p && Array.isArray(p.stops) && typeof p.mode === "string") return p;
  } catch { /* fall through to defaults */ }
  // Fewer stops by default: "Standard" stops at nearly every step once any ability could be activated.
  return { stops: DEFAULT_STOPS, mode: "SkipLowUseWindows" };
}

function savePrefs(p: PassingPrefs): void {
  localStorage.setItem("passing", JSON.stringify(p));
}

export function hasStop(stops: PhaseStop[], phase: string, mine: boolean): boolean {
  return stops.some((s) => s.phase === phase && (s.scope === "AllTurns" || s.scope === (mine ? "OwnTurn" : "OpponentsTurns")));
}

/** Flips one ladder pip; an AllTurns stop splits into the scope that stays on. */
export function toggleStop(stops: PhaseStop[], phase: string, mine: boolean): PhaseStop[] {
  const own = hasStop(stops, phase, true) !== mine;
  const opp = hasStop(stops, phase, false) !== !mine;
  const rest = stops.filter((s) => s.phase !== phase);
  if (own && opp) return [...rest, { phase, scope: "AllTurns" }];
  if (own) return [...rest, { phase, scope: "OwnTurn" }];
  if (opp) return [...rest, { phase, scope: "OpponentsTurns" }];
  return rest;
}

export interface Passing {
  /** Buttons for the action bar, shown while the viewer holds priority. */
  buttons: HTMLElement;
  /** Session banner above the action bar. */
  banner: HTMLElement;
  /** Gear button; opens the settings popover. */
  gear: HTMLElement;
  /** Call with every new state. Returns why an auto-pass session just stopped, if it did. */
  update(view: GameView, canPass: boolean): string | null;
  /** Hotkeys: Enter (skip turn, again: to my turn), Shift+Enter, Escape, F. True when handled. */
  key(e: KeyboardEvent): boolean;
  /** Removes the document listener; call when the game screen closes. */
  dispose(): void;
}

export function createPassing(send: (req: PassingRequest) => void, extraSettings: () => HTMLElement[]): Passing {
  let prefs = loadPrefs();
  let synced = false;
  let canPass = false;
  let until: string | null = null;
  let fullControl = false;
  let view: GameView | null = null;

  // One control for both intents: press once to be done with this turn, again to be done until your turn.
  const skipBtn = h("button", { title: "Pass everything until this turn ends, opponents' spells included. Your stops and required choices still stop it. Shift+Enter: skip to your turn." });
  skipBtn.addEventListener("click", () => start("pass-turn"));
  const buttons = h("div", { class: "pass-group" }, skipBtn);
  const bannerText = h("span", {});
  const toMine = h("button", { class: "ghost sm", title: "Keep passing until your next turn" }, "To my turn", h("kbd", {}, "Enter"));
  toMine.addEventListener("click", () => send({ type: "pass-to-my-turn" }));
  const stop = h("button", { class: "ghost sm" }, "Stop", h("kbd", {}, "Esc"));
  stop.addEventListener("click", () => send({ type: "cancel" }));
  const banner = h("div", { class: "pass-banner hidden", role: "status", "aria-live": "polite" }, bannerText, toMine, stop);
  const popover = h("div", { class: "settings-pop hidden", role: "dialog", "aria-label": "Game settings" });
  const gear = h("button", { class: "ghost gear", "aria-label": "Passing and sound settings", "aria-haspopup": "dialog", title: "Passing and sound settings" }, "Settings");
  gear.addEventListener("click", () => {
    popover.classList.toggle("hidden");
    if (!popover.classList.contains("hidden")) renderPopover();
  });
  const wrap = h("div", { class: "gear-wrap" }, gear, popover);
  const listeners = new AbortController();
  document.addEventListener("pointerdown", (e) => {
    if (!wrap.contains(e.target as Node)) popover.classList.add("hidden");
  }, { signal: listeners.signal });

  function start(type: "pass-turn" | "pass-to-my-turn"): void {
    if (canPass) send({ type });
  }

  function setPrefs(p: PassingPrefs): void {
    prefs = p;
    savePrefs(p);
    send({ type: "stops", stops: p.stops });
    if (!fullControl) send({ type: "mode", mode: p.mode });
    renderPopover();
  }

  function setFullControl(on: boolean): void {
    fullControl = on;
    send({ type: "mode", mode: on ? "FullControl" : prefs.mode });
  }

  function renderPopover(): void {
    const row = (mine: boolean) => h("div", { class: "ladder-row" },
      h("span", { class: "ladder-who" }, mine ? "Your turn" : "Opponents"),
      ...STOP_PHASES.map(([phase, label]) => {
        const on = hasStop(prefs.stops, phase, mine);
        return h("button", {
          class: `pip-btn${on ? " on" : ""}`, "aria-pressed": String(on),
          title: `${on ? "Stop" : "No stop"} at ${label} on ${mine ? "your turn" : "opponents' turns"}`,
          onclick: () => setPrefs({ ...prefs, stops: toggleStop(prefs.stops, phase, mine) }),
        }, label);
      }));
    popover.replaceChildren(
      h("h4", {}, "Priority passing"),
      h("div", { class: "segmented", role: "group", "aria-label": "Passing mode" },
        ...MODES.map(([mode, label, tip]) => h("button", {
          class: prefs.mode === mode ? "on" : "", "aria-pressed": String(prefs.mode === mode), title: tip,
          onclick: () => setPrefs({ ...prefs, mode }),
        }, label))),
      h("p", { class: "muted small" }, MODES.find(([m]) => m === prefs.mode)?.[2] ?? ""),
      h("label", { class: "check" },
        h("input", { type: "checkbox", ...(fullControl ? { checked: true } : {}), onchange: (e: Event) => setFullControl((e.target as HTMLInputElement).checked) }),
        "Full control: stop at every priority window ", h("kbd", {}, "F")),
      h("h4", {}, "Stops while passing turns"),
      h("div", { class: "ladder" }, row(true), row(false)),
      ...extraSettings(),
    );
  }

  return {
    buttons,
    banner,
    gear: wrap,
    dispose: () => listeners.abort(),
    update(v, can) {
      const prev = until;
      view = v;
      canPass = can;
      until = v.passing?.until ?? null;
      fullControl = v.passing?.mode === "FullControl";
      if (!synced && v.passing) {
        synced = true;
        send({ type: "stops", stops: prefs.stops });
        send({ type: "mode", mode: prefs.mode });
      }
      buttons.classList.toggle("hidden", !can || until !== null);
      banner.classList.toggle("hidden", until === null && !fullControl);
      const mine = v.activePlayer === v.viewer;
      skipBtn.replaceChildren(mine ? "End turn" : "Skip turn", h("kbd", {}, "Enter"));
      bannerText.textContent = until === "end-of-turn" && mine ? "Ending your turn" : until ? `${UNTIL[until] ?? "Passing"}` : fullControl ? "Full control: every priority window stops" : "";
      toMine.classList.toggle("hidden", until !== "end-of-turn");
      stop.classList.toggle("hidden", until === null);
      banner.classList.toggle("full", fullControl && until === null);
      // A session that ended before its boundary was interrupted; say by what.
      if (prev && !until && v.stack.length) {
        const top = v.stack[v.stack.length - 1]!;
        return `${v.players.find((p) => p.seat === top.controller)?.name ?? "Someone"}: ${top.label}`;
      }
      return null;
    },
    key(e) {
      // Enter while skipping this turn extends the skip to your turn (no priority needed).
      // Not while a choice is ours (blockers): there Enter confirms it.
      if (e.key === "Enter" && until === "end-of-turn" && (canPass || view?.waiting.seat !== view?.viewer)) {
        send({ type: "pass-to-my-turn" });
        return true;
      }
      if (e.key === "Enter" && canPass && view && !until) {
        start(e.shiftKey ? "pass-to-my-turn" : "pass-turn");
        return true;
      }
      if (e.key === "Escape" && until) {
        send({ type: "cancel" });
        return true;
      }
      if ((e.key === "f" || e.key === "F") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        setFullControl(!fullControl);
        renderPopover();
        return true;
      }
      return false;
    },
  };
}
