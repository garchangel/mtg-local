// Game screen: Pixi board plus a DOM side panel (turn, stack, log) and action bar.
import { Application } from "pixi.js";
import { hitOn, lastHitOn, mentions } from "./me";
import { BotMessageSquare, FastForward, Layers, RotateCcw, ScrollText, Undo2 } from "lucide";
import { Board } from "../render/board";
import { GameSocket } from "../net/game-socket";
import { imageUrl } from "../net/api";
import type { ActionOption, AttackChoice, BlockChoice, CardView, GameView, LogEntry, PlayerEffect, ServerMessage } from "../shared/game-types";
import { h } from "./dom";
import { icon } from "./icons";
import { showOpeningRoll, showRolls } from "./dice";
import { createPassing, hasStop, STOP_PHASES } from "./passing";
import { stepIndex, turnsUntil } from "./turns";
import { cuesFor, play, soundSettings } from "./sound";
import { saveTablePrefs, tablePrefs, tableSettings, type TablePrefs } from "./settings";
import { commanderNote, explainNow } from "./explain";
import { api } from "../net/api";
import { reminderLines } from "../render/reminders";
import { AttackPicks } from "./attack-picks";
import { triggerOrderPanel } from "./trigger-order";

/** Engine log lines that only name a step; the phase tracker already shows these. */
const STEP_ONLY = /^(untap|upkeep|draw|first main|second main|beginning of combat|declare (attackers|blockers)|combat damage|end of combat|end|cleanup)( step| phase)?$/i;

/** Card actions that put a card into play; a drop onto the battlefield means one of these. */
const PLAY_KINDS = new Set(["PlayLand", "CastSpell"]);

/** Tracker labels short enough for nine boxes in the side panel; the full name is the box's tooltip. */
const STEP_SHORT: Record<string, string> = {
  Upkeep: "Upk", Draw: "Draw", PreCombatMain: "M1", BeginCombat: "Cmbt", DeclareAttackers: "Atk",
  DeclareBlockers: "Blk", CombatDamage: "Dmg", PostCombatMain: "M2", End: "End",
};

/** Hint-line names for the current step (view.phase, words split by the server). */
const STEP_FULL: Record<string, string> = {
  "Pre Combat Main": "your first main phase", "Post Combat Main": "your second main phase", "Begin Combat": "beginning of combat",
  "Declare Attackers": "declare attackers step", "Declare Blockers": "declare blockers step", "Combat Damage": "combat damage step",
  "End Combat": "end of combat", Upkeep: "upkeep", Draw: "draw step", End: "end step",
};

export async function gameScreen(root: HTMLElement, gameId: string, seat: number | null): Promise<() => void> {
  const canvasHost = h("div", { class: "board" });
  const turn = h("div", { class: "turn" });
  const phases = h("div", { class: "phases", "aria-label": "Turn steps" }, ...STOP_PHASES.map(([phase]) => h("div", {}, STEP_SHORT[phase] ?? phase)));
  const hint = h("div", { class: "hint", "aria-live": "polite" });
  const explainEl = h("div", { class: "explain hidden" });
  const stack = h("div", { class: "stack" });
  // Two feeds: a strict play log, and table talk (AI reasoning and in-character lines).
  const log = h("div", { class: "log", id: "feed-play", role: "tabpanel", "aria-live": "polite" });
  const talk = h("div", { class: "log talk hidden", id: "feed-talk", role: "tabpanel", "aria-live": "polite" },
    h("div", { class: "muted empty" }, "No table talk yet. AI players speak up here, and you can answer below; their reasoning shows too if you turn it on in Settings."));
  const feeds = { play: log, talk };
  // Seated players can speak; the AI players see the line in their table context.
  const sayInput = h("input", { type: "text", maxlength: "200", placeholder: "Say something to the table", "aria-label": "Say something to the table" });
  const sayForm = h("form", { class: "say hidden", onsubmit: (e: Event) => {
    e.preventDefault();
    if (!sayInput.value.trim()) return;
    socket.say(sayInput.value);
    sayInput.value = "";
  } }, sayInput, h("button", { type: "submit", class: "ghost" }, "Say"));
  type Feed = keyof typeof feeds;
  const unread: Record<Feed, number> = { play: 0, talk: 0 };
  const tabBtn = (feed: Feed, ico: typeof ScrollText, label: string) =>
    h("button", { class: "tab", role: "tab", "aria-controls": `feed-${feed}`, onclick: () => selectFeed(feed) },
      icon(ico), label, h("span", { class: "count hidden" }));
  const tabs = { play: tabBtn("play", ScrollText, "Play log"), talk: tabBtn("talk", BotMessageSquare, "Table talk") };
  let activeFeed: Feed = localStorage.getItem("feed") === "talk" ? "talk" : "play";
  function selectFeed(feed: Feed): void {
    activeFeed = feed;
    localStorage.setItem("feed", feed);
    unread[feed] = 0;
    for (const f of Object.keys(feeds) as Feed[]) {
      feeds[f].classList.toggle("hidden", f !== feed);
      tabs[f].setAttribute("aria-selected", String(f === feed));
      const count = tabs[f].querySelector(".count")!;
      count.textContent = String(unread[f]);
      count.classList.toggle("hidden", !unread[f]);
    }
    sayForm.classList.toggle("hidden", seat === null || feed !== "talk");
  }
  const options = h("div", { class: "options" });
  const passBtn = h("button", { class: "primary lg pass hidden" });
  const menu = h("div", { class: "menu hidden", role: "menu" });
  const zoom = h("div", { class: "zoom hidden" });
  const passing = createPassing((req) => socket.passing(req), () => [...soundSettings(), ...tableSettings((p) => { applyPrefs(p); renderExplain(); })]);
  const undoBtn = h("button", { class: "ghost hidden", title: "Take back your last action (Z)", onclick: () => socket.undo() }, icon(Undo2), "Undo", h("kbd", {}, "Z"));
  // Fast-forward: no pause between AI moves, until turned off.
  let turbo = localStorage.getItem("turbo") === "1";
  const fastBtn = h("button", { class: `ghost fast${turbo ? " on" : ""}`, "aria-pressed": String(turbo), title: "Fast-forward: AI players move without pausing",
    onclick: () => setTurbo(!turbo) }, icon(FastForward), "Fast");
  function setTurbo(on: boolean): void {
    turbo = on;
    localStorage.setItem("turbo", on ? "1" : "0");
    fastBtn.classList.toggle("on", on);
    fastBtn.setAttribute("aria-pressed", String(on));
    socket.pace(on ? 0 : tablePrefs().aiPace);
  }
  root.replaceChildren(
    h("div", { class: "game" },
      canvasHost,
      h("aside", {},
        h("div", { class: "turn-card" }, turn, phases, hint, explainEl),
        h("div", { class: "side-section" }, h("h3", {}, icon(Layers), "Stack"), stack),
        h("div", { class: "side-section log-wrap" },
          h("div", { class: "feed-tabs", role: "tablist", "aria-label": "Game feeds" }, tabs.play, tabs.talk),
          log, talk, sayForm)),
      h("div", { class: "actions" }, undoBtn, options, passing.banner, passing.buttons, passBtn, fastBtn, passing.gear),
      menu, zoom),
  );

  selectFeed(activeFeed);
  await document.fonts.load("700 20px Cinzel").catch(() => undefined);
  const app = new Application();
  // Render at device resolution so cards stay sharp on high-DPI screens.
  await app.init({
    resizeTo: canvasHost,
    background: "#0b1020",
    antialias: true,
    resolution: window.devicePixelRatio || 1,
    autoDensity: true,
  });
  canvasHost.appendChild(app.canvas);

  const socket = new GameSocket(gameId, seat, onMessage);
  const board = new Board(app, {
    click: (card, actions, x, y) => {
      if (attack && attackers.has(card.id)) return toggleAttacker(card.id);
      // A planeswalker or battle that can be attacked: clicking it selects it as the target.
      const asTarget = attack?.targets.findIndex((t) => t.to && "card" in t.to && t.to.card === card.id) ?? -1;
      if (asTarget >= 0) return selectTarget(asTarget);
      if (block && clickBlock(card.id)) return;
      showCardMenu(card, actions, x, y);
    },
    drop: (card, actions, x, y) => {
      const plays = actions.filter((a) => PLAY_KINDS.has(a.kind));
      if (plays.length === 1) socket.act(plays[0]!.id);
      else if (plays.length > 1) showCardMenu(card, plays, x, y);
    },
    hover: showZoom,
    pile: showPile,
    effect: showEffect,
    effects: showEffects,
    effectActions: (e, actions, x, y) => showCardMenu({ name: e.label }, actions, x, y),
    player: (s) => {
      const i = attack?.targets.findIndex((t) => t.seat === s) ?? -1;
      if (i >= 0) selectTarget(i);
    },
  });
  function applyPrefs(p: TablePrefs): void {
    board.setPrefs(p);
    socket.pace(turbo ? 0 : p.aiPace);
    socket.reasons(p.showReasoning);
  }
  applyPrefs(tablePrefs());
  const logSeqs = new Set<number>();
  let passAction: ActionOption | undefined;
  /** What Space does: pass priority, or the highlighted choice when there is no pass (keep hand, no attack). */
  let spaceAction: (() => void) | undefined;
  let view: GameView | null = null;
  let rollShownAt = 0;
  let lastActions: ActionOption[] = [];
  // Declare attackers is built here, not picked from the engine's sample declarations:
  // choose a target (button, nameplate or planeswalker), click creatures to send them at it, then confirm
  // (src/ui/attack-picks.ts).
  let attack: AttackChoice | undefined;
  let attackers = new Map<number, number[]>();
  const picks = new AttackPicks((id) => attackers.get(id) ?? []);
  const picked = picks.picked;
  /** The last attack confirmed (creature -> target key), offered again at the next declare-attackers. */
  let lastAttack = new Map<number, string>();
  /** The player changed this step's picks; until then Space keeps meaning "No attack", even with picks offered. */
  let touched = false;
  const targetKey = (t: AttackChoice["targets"][number]) => (t.to ? JSON.stringify(t.to) : t.label);
  // Declare blockers, same idea: click your creature, then the attacker it blocks.
  let block: BlockChoice | undefined;
  let blockers = new Map<number, number[]>();
  const blocks = new Map<number, number>();
  let pendingBlocker: number | null = null;

  let lastError: string | null = null;
  /** Resolves once the opening roll overlay is gone, so the mulligan view opens on top of a clear table. */
  let rolled: Promise<void> = Promise.resolve();
  function onMessage(m: ServerMessage): void {
    if (m.type === "error") {
      // Refused before any state (no open seat, seat taken, game gone), or the seat went to someone
      // else while this player was disconnected: there is no table to show.
      if ((!view && !m.message.startsWith("Disconnected")) || / is taken by another player\./.test(m.message)) {
        root.replaceChildren(h("div", { class: "page" }, h("div", { class: "empty" }, m.message, " ", h("a", { href: "#join" }, "Back to Join"))));
        return;
      }
      // The server resends state right after an error; keep the message for that render.
      // A dropped connection is over once state arrives again, so that one is not kept.
      const msg = m.message.startsWith("stale action") ? "The game moved on before that landed. Choose again" : m.message;
      lastError = m.message.startsWith("Disconnected") ? null : msg;
      hint.textContent = msg;
      hint.className = "hint";
      return;
    }
    if (m.type === "thinking") return board.setThinking(m.seat);
    if (m.type === "dice") {
      if (view) void showRolls(canvasHost, m.rolls, new Map(view.players.map((p) => [p.seat, p.name])));
      return;
    }
    const prev = view;
    view = m.view;
    lastActions = m.actions;
    const stopped = passing.update(m.view, seat !== null && m.actions.some((a) => a.kind === "PassPriority"));
    const cues = cuesFor(prev, m.view, seat);
    play(stopped ? ["interrupt", ...cues.filter((c) => c !== "decision")] : cues);
    const next = seat !== null && m.view.waiting.seat === seat ? m.view.waiting.attack : undefined;
    if (next?.revision !== attack?.revision) {
      picks.clear();
      touched = false;
      if (!next?.targets[picks.target]) picks.target = 0;
      if (next) offerLastAttack(next);
    }
    attack = next;
    const nextBlock = seat !== null && m.view.waiting.seat === seat ? m.view.waiting.block : undefined;
    if (nextBlock?.revision !== block?.revision) {
      blocks.clear();
      pendingBlocker = null;
    }
    block = nextBlock;
    blockers = new Map((block?.blockers ?? []).map((b) => [b.id, b.attackers]));
    attackers = new Map((attack?.attackers ?? []).map((a) => [a.id, a.targets]));
    // Show the opening roll once per game, and only near the start (not when rejoining mid-game).
    const rolledKey = `d20-shown:${gameId}`;
    if (m.view.turn <= 1 && !sessionStorage.getItem(rolledKey)) {
      sessionStorage.setItem(rolledKey, "1");
      rolled = showOpeningRoll(root, m.opening, new Map(m.view.players.map((p) => [p.seat, p.name])));
      rollShownAt = Date.now();
    }
    // The roll takes about four seconds; past that it must never cover a decision of yours (a throttled tab can stall it).
    if (m.actions.length && Date.now() - rollShownAt > 5000) root.querySelector<HTMLElement>(".dice-overlay:not(.leaving)")?.click();
    renderBoard();
    renderTurn(m.view, m.actions);
    if (stopped) hint.textContent = `Auto-pass stopped. ${stopped}. ${hint.textContent}`;
    if (m.stalled) {
      hint.textContent = `This game has stopped: ${m.stalled.replace(/\.?$/, ".")} Leave it, then use Rematch on New game to play the same decks again.`;
      hint.className = "hint active";
    }
    if (lastError) hint.textContent = `${lastError.replace(/\.?$/, ".")} ${hint.textContent}`;
    lastError = null;
    renderStack(m.view);
    renderActions(m.actions);
    appendLog(m.log);
    if (prev) recapTurn(prev, m.view);
    undoBtn.classList.toggle("hidden", !m.view.canUndo);
    if (m.view.over) showGameOver();
    else if (m.view.players.find((p) => p.seat === seat)?.lost) showEliminated();
  }

  function hitList(hits: Map<string, number>): string {
    const top = [...hits].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([src, n]) => `${src.replace(/^Your /, "your ")} ${n}`);
    return top.length ? ` (${top.join(", ")}${hits.size > 3 ? ", ..." : ""})` : "";
  }

  /** Your life and permanents when your turn ended, for the "since your last turn" recap. */
  let since: { life: number; perms: Map<number, string>; hits: Map<string, number> } | null = null;
  /** Adds a log line's cost to your life to the recap, by source ("AI 4's Lathliss" 6). */
  function countHit(text: string): void {
    if (!since) return;
    const hit = hitOn(text, myName());
    if (hit) since.hits.set(hit.src, (since.hits.get(hit.src) ?? 0) + hit.n);
  }
  function recapTurn(prev: GameView, v: GameView): void {
    const me = v.players.find((p) => p.seat === seat);
    if (!me || me.lost) return;
    const perms = () => new Map(v.cards.filter((c) => c.zone === "battlefield" && c.controller === seat).map((c) => [c.id, c.name]));
    if (prev.activePlayer === seat && v.activePlayer !== seat) since = { life: me.life, perms: perms(), hits: new Map() };
    else if (prev.activePlayer !== seat && v.activePlayer === seat && since) {
      const now = perms();
      const lost = [...since.perms].filter(([id]) => !now.has(id)).map(([, name]) => name);
      const parts = [
        ...(me.life !== since.life ? [`life ${since.life} to ${me.life}${hitList(since.hits)}`] : []),
        ...(lost.length ? [`lost ${lost.join(", ")}`] : []),
      ];
      since = null;
      if (parts.length) playBody.append(h("div", { class: "entry system mine recap" }, `Since your last turn: ${parts.join("; ")}.`));
    }
  }

  function rematchButton(): HTMLElement {
    const btn = h("button", { class: "primary" }, icon(RotateCcw), "Rematch") as HTMLButtonElement;
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      try {
        const r = await api.rematch(gameId);
        // Same setup, so each player keeps their seat.
        location.hash = `game/${r.id}/${seat !== null && r.humanSeats.includes(seat) ? seat : r.humanSeats[0] ?? "watch"}`;
      } catch (e) {
        hint.textContent = e instanceof Error ? e.message : String(e);
        btn.disabled = false;
      }
    });
    return btn;
  }

  let outShown = false;
  /** You lost while the game goes on: say what hit you, then watch fast, rematch or leave. */
  function showEliminated(): void {
    if (outShown) return;
    outShown = true;
    const me = myName();
    const hits = recent.filter((t) => mentions(t, me)).slice(-6);
    const last = [...recent].reverse().find((t) => lastHitOn(t, me));
    const close = openPanel("You are out of the game", h("div", { class: "picker" },
      h("p", {}, last ? `Last hit: ${last}.` : "You were eliminated."),
      hits.length ? h("ul", { class: "recap-list" }, ...hits.map((t) => h("li", {}, t))) : null,
      h("div", { class: "picker-foot" },
        h("button", { onclick: () => { setTurbo(true); close(); } }, icon(FastForward), "Watch the rest, fast"),
        rematchButton(),
        h("a", { class: "btn ghost", href: "#new" }, "Leave"))));
  }

  let overShown = false;
  /** Rematch (same decks, seats and AI) or a new game, once the game ends. */
  function showGameOver(): void {
    if (overShown) return;
    overShown = true;
    options.replaceChildren(rematchButton(), h("a", { class: "btn ghost", href: "#new" }, "New game"));
  }

  /** Card choices (discard, choose N): one picker instead of a button per combination. */
  let pickSel = new Set<number>();
  let pickKey = "";
  let closePick: (() => void) | null = null;
  function cardChoices(actions: ActionOption[]): ActionOption[] {
    return view?.pick?.length ? actions.filter((a) => a.cardIds) : [];
  }
  function openPicker(choices: ActionOption[]): void {
    const cards = view?.pick ?? [];
    const fate = view?.waiting.pickFate;
    // A free choice (escape's "exile five") has no listed combinations: any min..max of the cards goes.
    const free = view?.waiting.choose;
    const sizes = free ? Array.from({ length: free.max - free.min + 1 }, (_, i) => free.min + i)
      : [...new Set(choices.map((a) => a.cardIds!.length))].sort((a, b) => a - b);
    const need = sizes.length === 1 ? `${sizes[0]}` : `${sizes[0]} to ${sizes[sizes.length - 1]}`;
    const match = () => (free ? (sizes.includes(pickSel.size) ? true : undefined)
      : choices.find((a) => a.cardIds!.length === pickSel.size && a.cardIds!.every((id) => pickSel.has(id))));
    const confirm = h("button", { class: "primary" }, "Confirm");
    const count = h("span", { class: "muted" });
    const refresh = () => {
      const m = match();
      confirm.disabled = !m;
      count.textContent = m || !pickSel.size || !sizes.includes(pickSel.size)
        ? `${pickSel.size} selected, choose ${need}.`
        : "The engine doesn't offer that combination. Try another.";
      for (const t of Array.from(grid.children) as HTMLElement[]) {
        const on = pickSel.has(Number(t.dataset.id));
        t.classList.toggle("on", on);
        const tag = t.querySelector(".fate");
        if (tag && fate) {
          tag.textContent = on ? fate.chosen : fate.rest;
          t.setAttribute("aria-label", `${t.title}: ${tag.textContent}`);
        }
      }
    };
    const grid = h("div", { class: "pile-grid" }, ...cards.map((c) => {
      const tile = h("button", { class: "pile-card pick", title: c.name, "data-id": String(c.id), "aria-label": c.name },
        c.scryfallId ? h("img", { src: imageUrl(c.scryfallId, "normal", !!c.backFace), alt: c.name }) : h("span", {}, c.name),
        fate ? h("span", { class: "fate", "aria-hidden": "true" }) : null);
      tile.addEventListener("click", () => {
        if (pickSel.has(c.id)) pickSel.delete(c.id);
        else {
          // At the single size, a full selection swaps out the oldest pick instead of refusing the click.
          if (sizes.length === 1 && pickSel.size >= sizes[0]! && sizes[0]! > 0) pickSel.delete(pickSel.values().next().value!);
          pickSel.add(c.id);
        }
        refresh();
      });
      tile.addEventListener("mouseenter", (e) => showZoom(c, e.clientX, e.clientY));
      tile.addEventListener("mouseleave", () => zoom.classList.add("hidden"));
      return tile;
    }));
    confirm.addEventListener("click", () => {
      const m = match();
      if (!m) return;
      closePick?.();
      if (free) socket.pick(free.revision, [...pickSel]);
      else if (m !== true) socket.act(m.id);
    });
    closePick = openPanel(view?.waiting.prompt ?? "Choose cards", h("div", { class: "picker" }, grid, h("div", { class: "picker-foot" }, count, confirm)));
    refresh();
  }

  const nameOf = (v: GameView, s: number | null | undefined) => v.players.find((p) => p.seat === s)?.name ?? "?";
  /** How the log names this player: "You", or "Player N" when several people play. */
  const myName = () => (view && seat !== null ? nameOf(view, seat) : "You");

  /** The card the current decision is about, else the top of the stack. */
  function hintCard(): CardView | undefined {
    if (!view) return undefined;
    const id = view.waiting.sourceId ?? view.stack[view.stack.length - 1]?.sourceId;
    return view.cards.find((c) => c.id === id);
  }
  const hintZoom = (e: MouseEvent) => { const c = hintCard(); if (c) showZoom(c, e.clientX, e.clientY); };
  hint.addEventListener("mouseenter", hintZoom);
  hint.addEventListener("mousemove", hintZoom);
  hint.addEventListener("mouseleave", () => zoom.classList.add("hidden"));

  function renderExplain(): void {
    const note = view && tablePrefs().explain ? explainNow(view, seat) : null;
    explainEl.textContent = note ?? "";
    explainEl.classList.toggle("hidden", !note);
  }

  function renderTurn(v: GameView, actions: ActionOption[]): void {
    renderExplain();
    hint.classList.toggle("has-card", !!hintCard());
    const whose = v.activePlayer === seat ? "Your turn" : `${nameOf(v, v.activePlayer)}'s turn`;
    const wait = seat === null ? null : turnsUntil(v.players, v.activePlayer, seat);
    const until = wait === null ? "" : wait === 1 ? " · you're next" : ` · yours in ${wait}`;
    turn.replaceChildren(h("b", { title: "Every player's turn counts. The round is how many turns the active player has had." }, `Turn ${v.turn}`, v.round ? h("small", {}, ` round ${v.round}`) : ""), h("span", {}, `${whose}${until}${v.dayNight ? ` · ${v.dayNight === "day" ? "Day" : "Night"}` : ""}`));
    const idx = stepIndex(v.phase);
    const mine = v.activePlayer === seat;
    Array.from(phases.children).forEach((el, i) => {
      const stop = !!v.passing && hasStop(v.passing.stops, STOP_PHASES[i]![0], mine);
      el.classList.toggle("on", i === idx);
      el.classList.toggle("stop", stop);
      (el as HTMLElement).title = `${STOP_PHASES[i]![1]}${stop ? ": you stop here" : ""}`;
    });
    if (v.over) {
      hint.className = "hint over";
      hint.textContent = v.winner === null ? "Game over: draw." : v.winner === seat ? "Game over. You win!" : `Game over. ${nameOf(v, v.winner)} wins.`;
      return;
    }
    const plays = actions.filter((a) => a.cardId !== undefined).length;
    const prompt = /[.?!]$/.test(v.waiting.prompt) ? v.waiting.prompt : `${v.waiting.prompt}.`;
    if (seat !== null && actions.length) {
      hint.className = `hint active${hintCard() ? " has-card" : ""}`;
      hint.textContent = v.waiting.kind === "Priority" ? `Your move: ${priorityHint(v, plays)}`
        : plays && /Target/.test(v.waiting.kind) ? `Your move: ${prompt} Click a glowing card (gold: an opponent's, blue: yours), or pick a button below.`
        : plays ? `Your move: ${prompt} Drag a glowing card onto the battlefield, or click it.` : `Your move: ${prompt}`;
    } else {
      hint.className = `hint${hintCard() ? " has-card" : ""}`;
      // Plain priority is noise for a non-active player; name the turn owner instead.
      hint.textContent = v.waiting.seat === null
        ? v.phase
        : v.waiting.kind === "Priority" ? `${whose}.` : `${nameOf(v, v.waiting.seat)}: ${v.waiting.prompt}`;
    }
  }

  /** What a priority window means for you now, and why nothing glows when nothing does. */
  function priorityHint(v: GameView, plays: number): string {
    const step = STEP_FULL[v.phase] ?? v.phase.toLowerCase();
    const where = v.activePlayer === seat ? step : `${nameOf(v, v.activePlayer)}'s ${step.replace(/^your /, "")}`;
    const top = v.stack[v.stack.length - 1];
    if (plays) return `${where}${top ? `, ${top.label} on the stack` : ""}. Drag a glowing card onto the battlefield or click it, or press Space to pass.`;
    if (top) return `${top.label} is on the stack and you have no response. Press Space to let it resolve.`;
    const mine = v.cards.filter((c) => c.controller === seat);
    const lands = mine.filter((c) => c.zone === "battlefield" && c.types.includes("Land") && !c.tapped).length;
    const spells = mine.filter((c) => c.zone === "hand" && !c.types.includes("Land") && c.manaValue !== undefined);
    const cheapest = Math.min(...spells.map((c) => c.manaValue!));
    const why = v.activePlayer !== seat ? "nothing you can play at instant speed"
      : !spells.length ? "no spells in hand"
      : `your cheapest spell costs ${cheapest} and you have ${lands} untapped land${lands === 1 ? "" : "s"}`;
    const land = v.activePlayer === seat && /main/.test(step) && mine.some((c) => c.zone === "hand" && c.types.includes("Land")) ? " You have already played a land this turn." : "";
    return `${where}: ${why}.${land} Press Space to move on.`;
  }

  /** The last chain to leave the stack, top first; AI steps are fast enough to hide a whole response chain. */
  let resolved: string[] = [];
  let shownStack: string[] = [];
  function renderStack(v: GameView): void {
    if (!v.stack.length) {
      if (shownStack.length) resolved = shownStack;
      shownStack = [];
      return void stack.replaceChildren(h("div", { class: "muted", style: "font-size:13px" },
        resolved.length ? `Empty. Just resolved: ${resolved.join(", then ")}` : "Empty"));
    }
    // Remember everything seen during this chain, top first, so items that resolved mid-chain are kept.
    shownStack = [...new Set([...[...v.stack].reverse().map((s) => s.label), ...shownStack])].slice(0, 6);
    stack.replaceChildren(...[...v.stack].reverse().map((s) => {
      const src = v.cards.find((c) => c.id === s.sourceId);
      const targets = (s.targets ?? []).map((t) => ("seat" in t ? nameOf(v, t.seat) : v.cards.find((c) => c.id === t.card)?.name ?? "a card"));
      return h("div", { class: "item", title: s.text ?? s.label, ...previewOn(src) },
        src?.scryfallId ? h("img", { src: imageUrl(src.scryfallId, "normal", !src.faceDown && !!src.backFace), alt: "" }) : null,
        h("div", {},
          h("div", { class: "who", style: `color:var(--seat-${s.controller})` }, nameOf(v, s.controller)),
          h("div", {}, s.label),
          s.text && !s.label.includes(s.text) ? h("div", { class: "full" }, s.text) : null,
          targets.length ? h("div", { class: "targets" }, `Targets: ${targets.join(", ")}`) : null));
    }));
  }

  /** Hover handlers that show the large card preview, so stack and prompt text can be checked against the card. */
  function previewOn(card: CardView | undefined): Record<string, unknown> {
    if (!card) return {};
    return {
      onmouseenter: (e: MouseEvent) => showZoom(card, e.clientX, e.clientY),
      onmousemove: (e: MouseEvent) => showZoom(card, e.clientX, e.clientY),
      onmouseleave: () => zoom.classList.add("hidden"),
    };
  }

  /** Picked attackers render as attacking; attack-capable creatures glow like playable cards. */
  function renderBoard(): void {
    if (!view) return;
    board.setAttackTargets(attack && attack.targets.length > 1 ? attack.targets.flatMap((t) => (t.seat !== null ? [t.seat] : [])) : null,
      attack?.targets[picks.target]?.seat ?? null);
    if (!attack && !block) return board.render(view, lastActions);
    const inCombat = (id: number) => picked.has(id) || blocks.has(id) || id === pendingBlocker;
    // Picked attackers get their target, so the board draws an arrow to it while the attack is built.
    const to = (id: number) => attack?.targets[picked.get(id) ?? -1]?.to;
    const cards = view.cards.map((c) => (inCombat(c.id) ? { ...c, attacking: true, ...(to(c.id) ? { attackTarget: to(c.id)! } : {}) } : c));
    const glow = [...attackers.keys(), ...blockers.keys()].map((id): ActionOption => ({ id: `cmb${id}`, kind: "Combat", label: "Combat", cardId: id }));
    board.render({ ...view, cards }, [...lastActions, ...glow]);
  }

  /** Pre-selects last attack's creatures at the same targets, where still legal; the most used target is selected. */
  function offerLastAttack(a: AttackChoice): void {
    const allowed = new Map(a.attackers.map((x) => [x.id, x.targets]));
    const uses = new Map<number, number>();
    for (const [id, key] of lastAttack) {
      const i = a.targets.findIndex((t) => targetKey(t) === key);
      if (i < 0 || !allowed.get(id)?.includes(i)) continue;
      picked.set(id, i);
      uses.set(i, (uses.get(i) ?? 0) + 1);
    }
    const top = [...uses].sort((x, y) => y[1] - x[1])[0];
    if (top) picks.target = top[0];
  }

  function toggleAttacker(id: number): void {
    touched = true;
    const ok = picks.toggle(id);
    renderBoard();
    renderActions(lastActions);
    if (!ok && attack) {
      hint.textContent = `${view?.cards.find((c) => c.id === id)?.name ?? "That creature"} can't attack ${attack.targets[picks.target]?.label}. Choose another target first.`;
      hint.className = "hint active";
    }
  }

  function selectTarget(i: number): void {
    touched = true;
    picks.setTarget(i);
    renderBoard();
    renderActions(lastActions);
  }

  /** Returns false when the click was not part of building blocks. */
  function clickBlock(id: number): boolean {
    const can = blockers.get(id);
    if (can) {
      if (blocks.has(id) || pendingBlocker === id) { blocks.delete(id); pendingBlocker = null; }
      else if (can.length === 1) blocks.set(id, can[0]!);
      else pendingBlocker = id;
    } else if (pendingBlocker !== null && blockers.get(pendingBlocker)?.includes(id)) {
      blocks.set(pendingBlocker, id);
      pendingBlocker = null;
    } else return false;
    renderBoard();
    renderActions(lastActions);
    return true;
  }

  function blockControls(noBlock: ActionOption | undefined): HTMLElement[] {
    const b = block!;
    const name = (id: number) => view?.cards.find((c) => c.id === id)?.name ?? "?";
    const confirm = () => socket.block(b.revision, [...blocks]);
    spaceAction = blocks.size ? confirm : noBlock && (() => socket.act(noBlock.id));
    const summary = pendingBlocker !== null
      ? `${name(pendingBlocker)} blocks... click an attacker`
      : blocks.size ? [...blocks].map(([bl, at]) => `${name(bl)} blocks ${name(at)}`).join(", ") : "Click your creatures to block";
    const me = view?.players.find((p) => p.seat === seat);
    const blocked = new Set(blocks.values());
    const incoming = (view?.cards ?? [])
      .filter((c) => c.attackTarget && "seat" in c.attackTarget && c.attackTarget.seat === seat && !blocked.has(c.id))
      .reduce((n, c) => n + Math.max(0, c.power ?? 0), 0);
    return [
      incoming && me ? h("span", { class: `incoming${incoming >= me.life ? " lethal" : ""}`, title: "Unblocked combat damage coming at you, before any tricks" },
        `Incoming ${incoming}, you have ${me.life}`) : null,
      blocks.size || pendingBlocker !== null
        ? h("button", { class: "ghost", onclick: () => { blocks.clear(); pendingBlocker = null; renderBoard(); renderActions(lastActions); } }, "Clear")
        : null,
      h("span", { class: "attack-summary", title: summary }, summary),
      blocks.size
        ? h("button", { class: "primary", onclick: confirm }, `Block with ${blocks.size}`, h("kbd", {}, "Space"))
        : noBlock ? h("button", { class: "primary", onclick: () => socket.act(noBlock.id) }, "No blocks", h("kbd", {}, "Space")) : null,
    ].filter((e): e is HTMLElement => e !== null);
  }

  function attackControls(noAttack: ActionOption | undefined): HTMLElement[] {
    const a = attack!;
    const name = (id: number) => view?.cards.find((c) => c.id === id)?.name ?? "?";
    const confirm = () => {
      lastAttack = new Map([...picked].map(([id, t]) => [id, targetKey(a.targets[t]!)]));
      socket.attack(a.revision, [...picked]);
    };
    const all = () => {
      touched = true;
      picks.all(attackers.keys());
      renderBoard();
      renderActions(lastActions);
    };
    // Picks offered from last turn wait for a click: Space still skips attacking until the player changes something.
    const offered = picked.size > 0 && !touched;
    spaceAction = picked.size && !offered ? confirm : noAttack && (() => socket.act(noAttack.id));
    const targets = a.targets.length > 1
      ? h("div", { class: "segmented", role: "group", "aria-label": "Attack target" },
          ...a.targets.map((t, i) => h("button", {
            class: i === picks.target ? "on" : "",
            "aria-pressed": String(i === picks.target),
            style: t.seat !== null ? `color:var(--seat-${t.seat})` : "",
            onclick: () => selectTarget(i),
          }, t.label)))
      : null;
    // Kardur, Doomscourge or goad: name the creatures still left out, so the engine's refusal is no surprise.
    const left = (a.must?.ids ?? []).filter((id) => attackers.has(id) && !picked.has(id));
    const must = left.length ? `${a.must!.note}: ${left.map(name).join(", ")}` : "";
    // Grouped by target: "Nell: Ooze, Uugguu; Uri: Ochre Jelly".
    const byTarget = a.targets.map((t, i) => ({ t, ids: [...picked].filter(([, x]) => x === i).map(([id]) => id) })).filter((g) => g.ids.length);
    const at = a.targets[picks.target]?.label ?? "";
    const summary = [picked.size
      ? `${offered ? "Same as your last attack. " : ""}${byTarget.map((g) => `${g.t.label}: ${g.ids.map(name).join(", ")}`).join("; ")}`
      : a.targets.length > 1 ? `Click creatures to attack ${at}` : "Click creatures to attack", must].filter(Boolean).join(". ");
    return [
      ...(targets ? [targets] : []),
      h("button", { onclick: all }, a.targets.length > 1 ? `All at ${at}` : "All attack"),
      picked.size ? h("button", { class: "ghost", onclick: () => { picks.clear(); renderBoard(); renderActions(lastActions); } }, "Clear") : null,
      h("span", { class: "attack-summary", title: summary }, summary),
      picked.size
        ? h("button", { class: "primary", onclick: confirm }, `Attack with ${picked.size}`, offered ? null : h("kbd", {}, "Space"))
        : null,
      (!picked.size || offered) && noAttack
        ? h("button", { class: offered ? "" : "primary", onclick: () => socket.act(noAttack.id) }, "No attack", h("kbd", {}, "Space")) : null,
    ].filter((e): e is HTMLElement => e !== null);
  }

  function renderActions(actions: ActionOption[]): void {
    if (attack || block) {
      const kind = attack ? "DeclareAttackers" : "DeclareBlockers";
      const none = actions.find((a) => a.kind === kind && /^No (attack|blocks)$/.test(a.label));
      const others = actions.filter((a) => a.kind !== kind);
      options.replaceChildren(...(attack ? attackControls(none) : blockControls(none)),
        ...others.map((a) => h("button", { class: a.id === "ai" ? "ghost" : "", onclick: () => socket.act(a.id) }, a.label)));
      passBtn.classList.add("hidden");
      numberKeys();
      return;
    }
    maybeMulligan(actions);
    // Card actions live on the board (click or drag the glowing card); the bar holds the rest.
    const cardPlays = actions.filter((a) => a.cardId !== undefined).length;
    passAction = actions.find((a) => a.kind === "PassPriority");
    const choices = cardChoices(actions);
    const free = view?.waiting.choose;
    const key = free ? `free:${free.revision}` : choices.map((a) => a.id).join();
    if (key !== pickKey) {
      pickKey = key;
      pickSel = new Set();
      closePick?.();
      closePick = null;
      if (choices.length || free) openPicker(choices);
    }
    // Named choices (a card type, a creature type, a card name) open a window; long lists get a search box.
    const named = actions.filter((a) => a.kind === "ChooseOption");
    const nameChoices = named.length > 1 ? named : [];
    const nkey = nameChoices.map((a) => a.id).join();
    if (nkey !== nameKey) {
      nameKey = nkey;
      // The prompt moved on (answered, or the AI decided): its window goes too, like the card picker.
      closeName?.();
      closeName = null;
      if (nameChoices.length) openNamePicker(nameChoices);
    }
    // Trigger order: Space takes the engine's order; "Order triggers..." opens the reorderable list.
    const order = view?.waiting.order;
    const okey = order ? `order:${order.revision}` : "";
    if (okey !== orderKey) {
      orderKey = okey;
      closeOrder?.();
      closeOrder = null;
    }
    // "Always yes/no" answers wait behind one button; X values become one number field.
    const remember = actions.filter((a) => a.kind === "DecideOptionalEffectAndRemember");
    const xs = actions.filter((a) => a.kind === "ChooseX");
    const rest = actions.filter((a) => a.cardId === undefined && a !== passAction && !choices.includes(a) && !nameChoices.includes(a)
      && !remember.includes(a) && !xs.includes(a) && !(order && a.kind === "OrderTriggers"));
    if (choices.length || free) rest.unshift({ id: "pick", kind: "Pick", label: "Choose cards..." });
    if (nameChoices.length) rest.unshift({ id: "name", kind: "Pick", label: "Choose..." });
    if (order) rest.unshift({ id: "order-default", kind: "Pick", label: `Resolve in default order (${order.triggers.length})` },
      { id: "order", kind: "Pick", label: "Order triggers..." });
    // Before "Let the AI decide", which stays last.
    if (remember.length) rest.splice(rest.some((a) => a.id === "ai") ? rest.length - 1 : rest.length, 0, { id: "remember", kind: "Pick", label: "Remember my answer..." });
    const run = (a: ActionOption) => (a.id === "pick" ? openPicker(choices) : a.id === "name" ? openNamePicker(nameChoices)
      : a.id === "order" ? openOrder() : a.id === "order-default" && order ? socket.order(order.revision, order.triggers.map((_, i) => i))
      : a.id === "remember" ? openRemember(remember) : socket.act(a.id));
    // With no pass available the first real choice is the expected one; give it the primary style.
    // Never make a backing-out choice (cancel) the highlighted one that Space triggers.
    const lead = passAction ? undefined : rest.find((a) => a.id !== "ai" && a.kind !== "CancelCast");
    const space = passAction ?? lead;
    spaceAction = space && (() => run(space));
    // A button can name a card face (which face of a modal double-faced card to cast): hovering it shows that face.
    const face = (a: ActionOption) => {
      const c = a.preview && view?.cards.find((x) => x.id === a.preview!.cardId);
      return c ? { ...c, backFace: !!a.preview!.backFace } : undefined;
    };
    options.replaceChildren(xField(xs) ?? "", ...rest.map((a) =>
      h("button", { class: a.id === "ai" ? "ghost" : a === lead ? "primary" : "", onclick: () => run(a), ...previewOn(face(a)) },
        a.label, a === lead ? h("kbd", {}, "Space") : null)));
    numberKeys();
    passBtn.classList.toggle("hidden", !passAction);
    if (passAction) {
      // With a stack, passing only resolves the top item once every player passes in turn; "Resolve" overpromised.
      // During a payment, passing finishes it (the engine pays the rest); "Pass" read as giving up the spell.
      const paying = /^Mana(Ability)?(Mana)?Payment$/.test(view?.waiting.kind ?? "");
      const label = paying ? "Finish paying" : view?.stack.length || cardPlays ? "Pass" : "Next";
      passBtn.replaceChildren(label, h("kbd", {}, "Space"));
      passBtn.title = paying ? passAction.label : cardPlays ? `Pass priority, skipping ${cardPlays} available play${cardPlays === 1 ? "" : "s"}` : passAction.label;
      // Only a land or a spell makes passing a likely mistake; an activatable ability alone (Dina, a mana sink) does not.
      const bigPlay = actions.some((a) => a.cardId !== undefined && (a.kind === "PlayLand" || a.kind === "CastSpell"));
      passBtn.className = `${bigPlay ? "" : "primary "}lg pass`;
    }
  }
  passBtn.addEventListener("click", () => passAction && socket.act(passAction.id));

  /** Buttons the 1-9 keys press inside an open window. */
  const PANEL_KEYS = ".name-list button, .picker-foot button";
  /** Show which number key presses each button (the 1-9 hotkeys): the action bar by default. */
  function numberKeys(scope: Element = options, sel = "button:not(.ghost)"): void {
    scope.querySelectorAll<HTMLButtonElement>(sel).forEach((b, i) => {
      if (i < 9) b.prepend(h("kbd", { class: "num" }, String(i + 1)));
    });
  }

  let orderKey = "";
  let closeOrder: (() => void) | null = null;
  function openOrder(): void {
    const order = view?.waiting.order;
    if (!order) return;
    closeOrder?.();
    const close = openPanel(view?.waiting.prompt ?? "Order triggers", triggerOrderPanel(order, (seq) => { close(); socket.order(order.revision, seq); },
      (id) => previewOn(view?.cards.find((c) => c.id === id))));
    closeOrder = close;
  }

  function openRemember(list: ActionOption[]): void {
    const close = openPanel("Remember my answer", h("div", { class: "picker" }, h("div", { class: "name-list" },
      ...list.map((a) => h("button", { onclick: () => { close(); socket.act(a.id); } }, a.label)))));
  }

  /** ChooseX values (labelled "X = n") as one number field and a button, instead of a button per value. */
  function xField(xs: ActionOption[]): HTMLElement | null {
    const byValue = new Map(xs.map((a) => [Number(/^X = (\d+)/.exec(a.label)?.[1]), a] as const).filter(([v]) => Number.isInteger(v)));
    if (byValue.size < 2) return null;
    const values = [...byValue.keys()].sort((a, b) => a - b);
    const input = h("input", { type: "number", class: "x-value", min: String(values[0]), max: String(values[values.length - 1]),
      value: String(values[values.length - 1]), "aria-label": "Value for X" });
    const go = h("button", { class: "primary", onclick: () => { const a = byValue.get(Number(input.value)); if (a) socket.act(a.id); } }, "Choose X");
    input.addEventListener("input", () => { go.disabled = !byValue.has(Number(input.value)); });
    input.addEventListener("keydown", (e) => e.key === "Enter" && go.click());
    return h("label", { class: "x-field" }, "X =", input, go);
  }

  let nameKey = "";
  let closeName: (() => void) | null = null;
  /** Named choices in a window: a short list as buttons, a long one (creature types, card names) behind a search box. */
  function openNamePicker(choices: ActionOption[]): void {
    const value = (a: ActionOption) => a.label.replace(/^Choose: /, "");
    if (choices.length <= 12) {
      const close = openPanel(view?.waiting.prompt ?? "Choose one", h("div", { class: "picker" }, h("div", { class: "name-list" },
        ...choices.map((a) => h("button", { onclick: () => { close(); socket.act(a.id); } }, value(a))))));
      closeName = close;
      return;
    }
    const counts = new Map<string, number>();
    for (const c of view?.cards ?? []) if (c.owner === seat) for (const t of c.subtypes ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
    const suggested = choices.filter((a) => counts.has(value(a))).sort((a, b) => counts.get(value(b))! - counts.get(value(a))!);
    const input = h("input", { type: "search", placeholder: "Type to search", "aria-label": "Search choices" });
    const note = h("div", { class: "muted" });
    const list = h("div", { class: "name-list" });
    const pick = (a: ActionOption) => { close(); socket.act(a.id); };
    const refresh = () => {
      const q = input.value.trim().toLowerCase();
      const shown = q ? choices.filter((a) => value(a).toLowerCase().includes(q)).slice(0, 60) : suggested.slice(0, 12);
      note.textContent = q ? (shown.length ? "" : "No match.") : suggested.length ? "From your cards:" : `${choices.length} choices. Type to search.`;
      list.replaceChildren(...shown.map((a) => h("button", { onclick: () => pick(a) }, value(a))));
    };
    input.addEventListener("input", refresh);
    input.addEventListener("keydown", (e) => e.key === "Enter" && list.querySelector("button")?.click());
    const close = openPanel(view?.waiting.prompt ?? "Choose one", h("div", { class: "picker" }, input, note, list));
    closeName = close;
    refresh();
    input.focus();
  }

  let mullKey = "";
  let closeMull: (() => void) | null = null;
  /** The mulligan decision shows your opening hand large, with the choices under it. */
  function maybeMulligan(actions: ActionOption[]): void {
    const mull = view?.waiting.kind === "MulliganDecision" ? actions.filter((a) => a.kind === "MulliganDecision") : [];
    const key = mull.map((a) => a.id).join();
    if (key === mullKey) return;
    mullKey = key;
    closeMull?.();
    closeMull = null;
    if (!mull.length) return;
    const hand = (view?.cards ?? []).filter((c) => c.zone === "hand" && c.owner === seat);
    void rolled.then(() => {
      if (mullKey !== key) return;
      closeMull = openPanel(`Your opening hand (${hand.length})`, h("div", { class: "picker" },
        h("div", { class: "pile-grid hand-grid" }, ...hand.map(cardTile)),
        h("div", { class: "picker-foot" }, ...mull.map((a, i) =>
          h("button", { class: i === 0 ? "primary" : "", onclick: () => { closeMull?.(); socket.act(a.id); } }, a.label)))));
    });
  }

  let lastTurnHead = "";
  let talkTurnHead = "";
  // Turns newest first; inside a turn, lines read top to bottom in the order they happened.
  let playBody: HTMLElement = log;
  let talkBody: HTMLElement = talk;
  /** The latest play-log lines, oldest first, for the elimination recap. */
  const recent: string[] = [];
  function turnGroup(feed: HTMLElement, head: string, seatCls: string): HTMLElement {
    const body = h("div", { class: "turn-body" });
    feed.prepend(h("div", { class: "turn-group" }, h("div", { class: `entry turn-head${seatCls}` }, head), body));
    return body;
  }
  /** A line about you or one of your cards. */
  function aboutMe(e: LogEntry, text: string): boolean {
    if (seat === null) return false;
    if (e.seat === seat || mentions(text, myName())) return true;
    return (view?.cards ?? []).some((c) => c.owner === seat && c.name.length > 2 && text.includes(c.name));
  }
  function appendLog(entries: LogEntry[]): void {
    for (const e of entries) {
      if (logSeqs.has(e.seq)) continue;
      logSeqs.add(e.seq);
      if (e.source === "engine" && STEP_ONLY.test(e.text.trim())) continue;
      const turnHeader = /^Turn \d+/.test(e.text);
      const text = turnHeader ? e.text.replace(/\s+\u2014\s+/, " \u00b7 ") : e.text;
      const seatCls = e.seat !== null ? ` s${e.seat}` : "";
      if (turnHeader) {
        lastTurnHead = text;
        playBody = turnGroup(log, text, seatCls);
        continue;
      }
      if (e.source === "llm" || e.source === "player" || (e.source === "system" && /^LLM /.test(text))) {
        addTalk(e, text, seatCls);
        continue;
      }
      playBody.append(h("div", { class: `entry ${e.source}${seatCls}${aboutMe(e, text) ? " mine" : ""}` }, text));
      countHit(text);
      recent.push(text);
      if (recent.length > 80) recent.shift();
      bump("play");
    }
    // Trim whole turns from the bottom (oldest).
    for (const f of [log, talk]) while (f.childElementCount > 40) f.lastElementChild?.remove();
  }

  /** Table talk: quoted lines are speech, everything else is the AI's reasoning. */
  function addTalk(e: LogEntry, text: string, seatCls: string): void {
    const speech = /^".*"$/s.test(text.trim());
    const notice = e.source === "system";
    // Reasoning is noisy; it is only kept when the player asked for it in Settings.
    if (!speech && !notice && !tablePrefs().showReasoning) return;
    talk.querySelector(".empty")?.remove();
    if (lastTurnHead && lastTurnHead !== talkTurnHead) {
      talkTurnHead = lastTurnHead;
      talkBody = turnGroup(talk, lastTurnHead, "");
    }
    const who = e.seat !== null && view ? nameOf(view, e.seat) : "Table";
    const kind = notice ? "notice" : speech ? "say" : "thought";
    const verb = notice ? "advisor" : speech ? "says" : "thinks";
    talkBody.append(h("div", { class: `entry ${kind}${seatCls}` },
      h("span", { class: "who", style: e.seat !== null ? `color:var(--seat-${e.seat % 4})` : "" }, `${who} ${verb}`),
      h("span", {}, text.trim())));
    bump("talk");
  }

  function bump(feed: Feed): void {
    if (feed === activeFeed) return;
    unread[feed]++;
    const count = tabs[feed].querySelector(".count")!;
    count.textContent = unread[feed] > 99 ? "99+" : String(unread[feed]);
    count.classList.remove("hidden");
  }

  /** Lists every card in a graveyard or exile pile, newest first; hover a card to zoom. */
  function showPile(seat: number, zone: "graveyard" | "exile", cards: CardView[]): void {
    const who = view ? nameOf(view, seat) : "?";
    // Cards with an action here (a Reanimate target, a flashback cast) are clickable and listed first.
    const acts = (c: CardView) => lastActions.filter((a) => a.cardId === c.id);
    const newest = [...cards].reverse();
    const live = newest.filter((c) => acts(c).length);
    const tiles = [...live, ...newest.filter((c) => !live.includes(c))].map((c) => {
      const tile = cardTile(c);
      if (!live.includes(c)) return tile;
      tile.classList.add("pick", "on");
      tile.addEventListener("click", (e) => { close(); showCardMenu(c, acts(c), e.clientX, e.clientY); });
      return tile;
    });
    const title = `${who === "You" ? "Your" : `${who}'s`} ${zone} (${cards.length})${live.length ? ": choose a highlighted card" : ""}`;
    const close = openPanel(title, cards.length ? h("div", { class: "pile-grid" }, ...tiles) : h("p", { class: "muted" }, "Empty."));
  }

  /** A card image tile that zooms on hover. */
  function cardTile(c: CardView): HTMLElement {
    const tile = h("button", { class: "pile-card", title: c.name },
      tileArt(c) ? h("img", { src: imageUrl(tileArt(c)!, "normal", !c.faceDown && !!c.backFace), alt: c.hiddenName ?? c.name, loading: "lazy" }) : h("span", {}, c.faceDown ? (c.foretold ? "Foretold card" : "Face-down card") : c.name));
    tile.addEventListener("mouseenter", (e) => showZoom(c, e.clientX, e.clientY));
    tile.addEventListener("mouseleave", () => zoom.classList.add("hidden"));
    return tile;
  }

  /** A modal panel over the board; Esc, Close or a click outside closes it. */
  function openPanel(title: string, body: HTMLElement): () => void {
    zoom.classList.add("hidden");
    const close = () => {
      overlay.remove();
      zoom.classList.add("hidden");
      removeEventListener("keydown", onEsc);
    };
    const onEsc = (e: KeyboardEvent) => e.key === "Escape" && close();
    const overlay = h("div", { class: "pile-overlay", role: "dialog", "aria-label": title },
      h("div", { class: "pile-panel" },
        h("div", { class: "pile-head" }, h("h2", {}, title), h("button", { class: "ghost", onclick: close }, "Close")),
        body));
    overlay.addEventListener("click", (e) => e.target === overlay && close());
    addEventListener("keydown", onEsc);
    numberKeys(body, PANEL_KEYS);
    root.append(overlay);
    return close;
  }

  /** Every player-wide effect of one player: the Ring, emblems, designations, counters. */
  function showEffects(seat: number, list: PlayerEffect[]): void {
    const who = view ? nameOf(view, seat) : "?";
    openPanel(`${who === "You" ? "Your" : `${who}'s`} effects`, h("div", { class: "effect-list" }, ...list.map((e) =>
      h("div", { class: "effect-row" },
        e.scryfallId ? h("img", { src: imageUrl(e.scryfallId, "normal"), alt: "", loading: "lazy" }) : null,
        h("div", {}, h("div", { class: "title" }, e.label), h("p", {}, e.detail))))));
  }

  /** Hover text for a player-effect chip, in the card preview box. */
  function showEffect(e: PlayerEffect | null, x: number, y: number): void {
    if (!e || !menu.classList.contains("hidden")) return void zoom.classList.add("hidden");
    zoom.replaceChildren(h("div", { class: "text-card" },
      e.scryfallId ? h("img", { class: "effect-art", src: imageUrl(e.scryfallId, "normal"), alt: "" }) : null,
      h("div", { class: "title" }, e.label),
      h("div", {}, e.detail)));
    placeZoom(x, y, 300, 220);
  }

  /** The image to show: a face-down card shows what is underneath only to whoever may look, else its reminder card. */
  function tileArt(c: CardView): string | undefined {
    return c.faceDown ? (c.hiddenName ? c.scryfallId : undefined) ?? c.markerId : c.scryfallId;
  }

  function showZoom(card: CardView | null, x: number, y: number): void {
    if (!card || !menu.classList.contains("hidden")) return void zoom.classList.add("hidden");
    const art = tileArt(card);
    if (card.faceDown && !art && !reminderLines(card).length) return void zoom.classList.add("hidden");
    const pt = card.power !== undefined && card.toughness !== undefined ? `${card.power}/${card.toughness}` : "";
    const facts = view ? cardFacts(card, view) : [];
    const acts = lastActions.filter((a) => a.cardId === card.id || a.viaId === card.id);
    if (acts.length === 1 && !confirmFirst(card, acts[0]!)) facts.unshift(`Click: ${acts[0]!.label}`);
    else if (acts.length) facts.unshift(`Click to choose: ${acts.map((a) => a.label).join(" | ")}`);
    zoom.replaceChildren(art
      ? h("img", { src: imageUrl(art, "large", !card.faceDown && !!card.backFace), alt: card.hiddenName ?? card.name })
      : h("div", { class: "text-card" },
          h("div", { class: "title" }, card.name),
          h("div", { class: "muted" }, card.types.join(" ")),
          pt ? h("div", {}, pt) : null),
      ...(facts.length ? [h("div", { class: "zoom-facts" }, ...facts.map((f) => h("div", {}, f)))] : []));
    placeZoom(x, y, 336, 468 + facts.length * 20);
  }

  /** What the image can't show: current P/T against printed, counters, damage, attachments, controller. */
  function cardFacts(c: CardView, v: GameView): string[] {
    const out: string[] = reminderLines(c);
    const name = (id: number) => v.cards.find((x) => x.id === id)?.name ?? "a card";
    const target = (t: NonNullable<CardView["attachedTo"]>) => ("seat" in t ? nameOf(v, t.seat) : name(t.card));
    if (c.zone === "battlefield" && c.power !== undefined && c.toughness !== undefined) {
      const changed = c.basePower !== undefined && (c.power !== c.basePower || c.toughness !== c.baseToughness);
      out.push(`Power/toughness ${c.power}/${c.toughness}${changed ? ` (printed ${c.basePower}/${c.baseToughness})` : ""}`);
    }
    if (c.damage) out.push(`${c.damage} damage marked`);
    const counters = Object.entries(c.counters).map(([k, n]) => `${n} ${k.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()}`);
    if (counters.length) out.push(`Counters: ${counters.join(", ")}`);
    if (c.attachedTo) out.push(`Attached to ${target(c.attachedTo)}`);
    const gear = v.cards.filter((x) => x.attachedTo && "card" in x.attachedTo && x.attachedTo.card === c.id);
    if (gear.length) out.push(`Wearing ${gear.map((x) => x.name).join(", ")}`);
    if (c.attackTarget) out.push(`Attacking ${target(c.attackTarget)}`);
    if (c.blocking?.length) out.push(`Blocking ${c.blocking.map(name).join(", ")}`);
    if (c.isCommander) out.push(commanderNote(c.owner === seat ? "Your" : `${nameOf(v, c.owner)}'s`, c.commanderTax, c.zone === "command", tablePrefs().explain));
    if (c.zone === "battlefield" && c.controller !== c.owner) out.push(`Controlled by ${nameOf(v, c.controller)}, owned by ${nameOf(v, c.owner)}`);
    return out;
  }

  /** Place the preview box beside the pointer, kept inside the window. */
  function placeZoom(x: number, y: number, w: number, hgt: number): void {
    const left = x + 24 + w < window.innerWidth ? x + 24 : Math.max(8, x - w - 24);
    zoom.style.left = `${left}px`;
    zoom.style.top = `${Math.min(Math.max(8, y - hgt / 2), window.innerHeight - hgt - 8)}px`;
    zoom.classList.remove("hidden");
  }

  function showCardMenu(card: Pick<CardView, "name"> & Partial<Pick<CardView, "zone" | "id">>, actions: ActionOption[], x: number, y: number): void {
    zoom.classList.add("hidden");
    if (actions.length === 0) return;
    if (actions.length === 1 && !confirmFirst(card, actions[0]!)) return socket.act(actions[0]!.id);
    menu.replaceChildren(
      h("div", { class: "title" }, card.name),
      ...actions.map((a) => h("button", { role: "menuitem", onclick: () => { hideMenu(); socket.act(a.id); } }, a.label)),
      h("button", { class: "ghost", role: "menuitem", onclick: hideMenu }, "Cancel"),
    );
    menu.style.left = `${Math.min(x, window.innerWidth - 360)}px`;
    menu.style.top = `${Math.min(y, window.innerHeight - 60 - actions.length * 44)}px`;
    menu.classList.remove("hidden");
    (menu.querySelector("button") as HTMLButtonElement | null)?.focus();
  }
  /** Off the battlefield, a click plays a land or casts; anything else (cycling, channel, ninjutsu) asks first. */
  function confirmFirst(card: Partial<Pick<CardView, "zone" | "id">>, a: ActionOption): boolean {
    // A cast another card allows (Broodship casting from the graveyard) always asks first.
    return (a.viaId !== undefined && a.viaId === card.id) || (card.zone !== undefined && card.zone !== "battlefield" && !PLAY_KINDS.has(a.kind));
  }
  function hideMenu(): void {
    menu.classList.add("hidden");
  }

  const onKey = (e: KeyboardEvent) => {
    // The opening roll overlay takes the key (to skip it); it must not also keep or mulligan a hand.
    if (root.querySelector(".dice-overlay:not(.leaving)")) return void e.preventDefault();
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
    if (e.key === "?" && !e.repeat) {
      saveTablePrefs({ ...tablePrefs(), explain: !tablePrefs().explain });
      return void renderExplain();
    }
    // An open window owns the keyboard: 1-9 press its numbered buttons, Space or Enter its primary one,
    // and nothing reaches the board or action bar underneath (Esc is the window's own listener).
    const panels = root.querySelectorAll(".pile-panel");
    const panel = panels[panels.length - 1];
    if (panel) {
      if (e.repeat || e.altKey || e.metaKey || e.ctrlKey) return;
      const btn = /^[1-9]$/.test(e.key) ? panel.querySelectorAll<HTMLButtonElement>(PANEL_KEYS)[Number(e.key) - 1]
        : e.code === "Space" || e.key === "Enter" ? panel.querySelector<HTMLButtonElement>("button.primary") : null;
      if (btn) { e.preventDefault(); btn.click(); }
      return;
    }
    if (menu.classList.contains("hidden") && !e.repeat && passing.key(e)) return void e.preventDefault();
    if (e.repeat || e.altKey) return;
    // Z or Cmd/Ctrl+Z: take back your last action.
    if (e.key.toLowerCase() === "z" && !e.shiftKey && view?.canUndo) return void (e.preventDefault(), socket.undo());
    // 1-9 pick the nth menu entry, or the nth button in the action bar.
    if (/^[1-9]$/.test(e.key) && !e.metaKey && !e.ctrlKey) {
      const scope = menu.classList.contains("hidden") ? options : menu;
      const btn = scope.querySelectorAll<HTMLButtonElement>("button:not(.ghost)")[Number(e.key) - 1];
      if (btn) return void (e.preventDefault(), btn.click());
    }
    // Enter does what Space does (pass, confirm attackers or blockers, the highlighted choice), unless a menu is open.
    if (e.key === "Enter" && menu.classList.contains("hidden") && !(e.target instanceof HTMLInputElement) && spaceAction) {
      e.preventDefault();
      const run = spaceAction;
      spaceAction = undefined;
      return void run();
    }
    if (e.key === "Escape") {
      if (!menu.classList.contains("hidden")) return hideMenu();
      // Esc backs out of a half-built attack or block.
      if (attack && picked.size) { picks.clear(); renderBoard(); renderActions(lastActions); }
      if (block && (blocks.size || pendingBlocker !== null)) { blocks.clear(); pendingBlocker = null; renderBoard(); renderActions(lastActions); }
    }
    // An open card menu keeps normal keyboard behavior (Space clicks its focused button).
    if (e.code !== "Space" || !menu.classList.contains("hidden")) return;
    // Space on a focused button would also click it natively; handle it once, here.
    e.preventDefault();
    if (e.repeat || !spaceAction) return;
    const run = spaceAction;
    spaceAction = undefined; // one press, one action, until the next state arrives
    run();
  };
  window.addEventListener("keydown", onKey);

  return () => {
    window.removeEventListener("keydown", onKey);
    passing.dispose();
    board.destroy();
    socket.close();
    app.destroy(true, { children: true });
  };
}
