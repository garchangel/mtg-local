// Game screen: Pixi board plus a DOM side panel (turn, stack, log) and action bar.
import { Application } from "pixi.js";
import { BotMessageSquare, Layers, ScrollText } from "lucide";
import { Board } from "../render/board";
import { GameSocket } from "../net/game-socket";
import { imageUrl } from "../net/api";
import type { ActionOption, CardView, GameView, LogEntry, ServerMessage } from "../shared/game-types";
import { h } from "./dom";
import { icon } from "./icons";
import { showOpeningRoll, showRolls } from "./dice";

/** Engine log lines that only name a step; the phase tracker already shows these. */
const STEP_ONLY = /^(untap|upkeep|draw|first main|second main|beginning of combat|declare (attackers|blockers)|combat damage|end of combat|end|cleanup)( step| phase)?$/i;

/** Card actions that put a card into play; a drop onto the battlefield means one of these. */
const PLAY_KINDS = new Set(["PlayLand", "CastSpell"]);

const PHASES: [string, RegExp][] = [
  ["Begin", /untap|upkeep|draw/i],
  ["Main 1", /pre ?combat main|^main ?1?$/i],
  ["Combat", /combat|attack|block|damage/i],
  ["Main 2", /post ?combat main|main ?2/i],
  ["End", /end|cleanup/i],
];

function phaseIndex(phase: string): number {
  // Main phases contain "combat" in their names, so test them first.
  if (/post ?combat main/i.test(phase)) return 3;
  if (/pre ?combat main/i.test(phase)) return 1;
  return PHASES.findIndex(([, re]) => re.test(phase));
}

export async function gameScreen(root: HTMLElement, gameId: string, seat: number | null): Promise<() => void> {
  const canvasHost = h("div", { class: "board" });
  const turn = h("div", { class: "turn" });
  const phases = h("div", { class: "phases", "aria-label": "Turn phases" }, ...PHASES.map(([name]) => h("div", {}, name)));
  const hint = h("div", { class: "hint", "aria-live": "polite" });
  const stack = h("div", { class: "stack" });
  // Two feeds: a strict play log, and table talk (AI reasoning and in-character lines).
  const log = h("div", { class: "log", id: "feed-play", role: "tabpanel", "aria-live": "polite" });
  const talk = h("div", { class: "log talk hidden", id: "feed-talk", role: "tabpanel", "aria-live": "polite" },
    h("div", { class: "muted empty" }, "No table talk yet. AI players explain their bigger decisions here."));
  const feeds = { play: log, talk };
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
  }
  const options = h("div", { class: "options" });
  const passBtn = h("button", { class: "primary lg pass hidden" });
  const menu = h("div", { class: "menu hidden", role: "menu" });
  const zoom = h("div", { class: "zoom hidden" });
  root.replaceChildren(
    h("div", { class: "game" },
      canvasHost,
      h("aside", {},
        h("div", { class: "turn-card" }, turn, phases, hint),
        h("div", { class: "side-section" }, h("h3", {}, icon(Layers), "Stack"), stack),
        h("div", { class: "side-section log-wrap" },
          h("div", { class: "feed-tabs", role: "tablist", "aria-label": "Game feeds" }, tabs.play, tabs.talk),
          log, talk)),
      h("div", { class: "actions" }, options, passBtn),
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
    click: showCardMenu,
    drop: (card, actions, x, y) => {
      const plays = actions.filter((a) => PLAY_KINDS.has(a.kind));
      if (plays.length === 1) socket.act(plays[0]!.id);
      else if (plays.length > 1) showCardMenu(card, plays, x, y);
    },
    hover: showZoom,
    pile: showPile,
  });
  const logSeqs = new Set<number>();
  let passAction: ActionOption | undefined;
  /** What Space does: pass priority, or the highlighted choice when there is no pass (keep hand, no attack). */
  let spaceAction: ActionOption | undefined;
  let view: GameView | null = null;

  function onMessage(m: ServerMessage): void {
    if (m.type === "error") {
      hint.textContent = m.message;
      hint.className = "hint";
      return;
    }
    if (m.type === "dice") {
      if (view) void showRolls(canvasHost, m.rolls, new Map(view.players.map((p) => [p.seat, p.name])));
      return;
    }
    view = m.view;
    // Show the opening roll once per game, and only near the start (not when rejoining mid-game).
    const rolledKey = `d20-shown:${gameId}`;
    if (m.view.turn <= 1 && !sessionStorage.getItem(rolledKey)) {
      sessionStorage.setItem(rolledKey, "1");
      void showOpeningRoll(root, m.opening, new Map(m.view.players.map((p) => [p.seat, p.name])));
    }
    board.render(m.view, m.actions);
    renderTurn(m.view, m.actions);
    renderStack(m.view);
    renderActions(m.actions);
    appendLog(m.log);
  }

  const nameOf = (v: GameView, s: number | null | undefined) => v.players.find((p) => p.seat === s)?.name ?? "?";

  function renderTurn(v: GameView, actions: ActionOption[]): void {
    const whose = v.activePlayer === seat ? "Your turn" : `${nameOf(v, v.activePlayer)}'s turn`;
    turn.replaceChildren(h("b", {}, `Turn ${v.turn}`), h("span", {}, whose));
    const idx = phaseIndex(v.phase);
    Array.from(phases.children).forEach((el, i) => el.classList.toggle("on", i === idx));
    if (v.over) {
      hint.className = "hint over";
      hint.textContent = v.winner === null ? "Game over: draw." : `Game over. ${nameOf(v, v.winner)} wins.`;
      return;
    }
    const plays = actions.filter((a) => a.cardId !== undefined).length;
    const prompt = /[.?!]$/.test(v.waiting.prompt) ? v.waiting.prompt : `${v.waiting.prompt}.`;
    if (seat !== null && actions.length) {
      hint.className = "hint active";
      hint.textContent = plays
        ? `Your move: ${prompt} Drag a glowing card onto the battlefield, or click it.`
        : `Your move: ${prompt}`;
    } else {
      hint.className = "hint";
      // Plain priority is noise for a non-active player; name the turn owner instead.
      hint.textContent = v.waiting.seat === null
        ? v.phase
        : v.waiting.kind === "Priority" ? `${whose}.` : `${nameOf(v, v.waiting.seat)}: ${v.waiting.prompt}`;
    }
  }

  function renderStack(v: GameView): void {
    if (!v.stack.length) return void stack.replaceChildren(h("div", { class: "muted", style: "font-size:13px" }, "Empty"));
    stack.replaceChildren(...[...v.stack].reverse().map((s) => {
      const src = v.cards.find((c) => c.id === s.sourceId);
      return h("div", { class: "item" },
        src?.scryfallId ? h("img", { src: imageUrl(src.scryfallId, "small"), alt: "" }) : null,
        h("div", {},
          h("div", { class: "who", style: `color:var(--seat-${s.controller})` }, nameOf(v, s.controller)),
          h("div", {}, s.label)));
    }));
  }

  function renderActions(actions: ActionOption[]): void {
    // Card actions live on the board (click or drag the glowing card); the bar holds the rest.
    const cardPlays = actions.filter((a) => a.cardId !== undefined).length;
    passAction = actions.find((a) => a.kind === "PassPriority");
    const rest = actions.filter((a) => a.cardId === undefined && a !== passAction);
    // With no pass available the first real choice is the expected one; give it the primary style.
    // Never make a backing-out choice (cancel) the highlighted one that Space triggers.
    const lead = passAction ? undefined : rest.find((a) => a.id !== "ai" && a.kind !== "CancelCast");
    spaceAction = passAction ?? lead;
    options.replaceChildren(...rest.map((a) =>
      h("button", { class: a.id === "ai" ? "ghost" : a === lead ? "primary" : "", onclick: () => socket.act(a.id) },
        a.label, a === lead ? h("kbd", {}, "Space") : null)));
    passBtn.classList.toggle("hidden", !passAction);
    if (passAction) {
      const label = view?.stack.length ? "Resolve" : cardPlays ? "Pass" : "Next";
      passBtn.replaceChildren(label, h("kbd", {}, "Space"));
      passBtn.title = cardPlays ? `Pass priority, skipping ${cardPlays} available play${cardPlays === 1 ? "" : "s"}` : passAction.label;
      passBtn.className = `${cardPlays ? "" : "primary "}lg pass`;
    }
  }
  passBtn.addEventListener("click", () => passAction && socket.act(passAction.id));

  let lastTurnHead = "";
  let talkTurnHead = "";
  function appendLog(entries: LogEntry[]): void {
    for (const e of entries) {
      if (logSeqs.has(e.seq)) continue;
      logSeqs.add(e.seq);
      if (e.source === "engine" && STEP_ONLY.test(e.text.trim())) continue;
      const turnHeader = /^Turn \d+/.test(e.text);
      const text = turnHeader ? e.text.replace(/\s+\u2014\s+/, " \u00b7 ") : e.text;
      const seatCls = e.seat !== null ? ` s${e.seat}` : "";
      if (turnHeader) lastTurnHead = text;
      if (e.source === "llm" || (e.source === "system" && /^LLM /.test(text))) {
        addTalk(e, text, seatCls);
        continue;
      }
      log.prepend(h("div", { class: `entry ${e.source}${turnHeader ? " turn-head" : ""}${seatCls}` }, text));
      bump("play");
    }
    for (const f of [log, talk]) while (f.childElementCount > 300) f.lastElementChild?.remove();
  }

  /** Table talk: quoted lines are speech, everything else is the AI's reasoning. */
  function addTalk(e: LogEntry, text: string, seatCls: string): void {
    talk.querySelector(".empty")?.remove();
    if (lastTurnHead && lastTurnHead !== talkTurnHead) {
      talkTurnHead = lastTurnHead;
      talk.prepend(h("div", { class: "entry turn-head" }, lastTurnHead));
    }
    const who = e.seat !== null && view ? nameOf(view, e.seat) : "Table";
    const speech = /^".*"$/s.test(text.trim());
    const notice = e.source === "system";
    const kind = notice ? "notice" : speech ? "say" : "thought";
    const verb = notice ? "advisor" : speech ? "says" : "thinks";
    talk.prepend(h("div", { class: `entry ${kind}${seatCls}` },
      h("span", { class: "who", style: e.seat !== null ? `color:var(--seat-${e.seat % 4})` : "" }, `${who} ${verb}`),
      h("span", {}, speech ? text.trim() : text.replace(/^LLM (agrees|overrides): /, (_, v: string) => (v === "agrees" ? "Agrees: " : "Overrides: ")))));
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
    const title = `${who === "You" ? "Your" : `${who}'s`} ${zone} (${cards.length})`;
    const close = () => {
      overlay.remove();
      zoom.classList.add("hidden");
      removeEventListener("keydown", onEsc);
    };
    const onEsc = (e: KeyboardEvent) => e.key === "Escape" && close();
    const grid = h("div", { class: "pile-grid" }, ...[...cards].reverse().map((c) => {
      const tile = h("button", { class: "pile-card", title: c.name },
        c.scryfallId && !c.faceDown ? h("img", { src: imageUrl(c.scryfallId, "small"), alt: c.name, loading: "lazy" }) : h("span", {}, c.faceDown ? "Face-down card" : c.name));
      tile.addEventListener("mouseenter", (e) => showZoom(c, e.clientX, e.clientY));
      tile.addEventListener("mouseleave", () => zoom.classList.add("hidden"));
      return tile;
    }));
    const overlay = h("div", { class: "pile-overlay", role: "dialog", "aria-label": title },
      h("div", { class: "pile-panel" },
        h("div", { class: "pile-head" }, h("h2", {}, title), h("button", { class: "ghost", onclick: close }, "Close")),
        cards.length ? grid : h("p", { class: "muted" }, "Empty.")));
    overlay.addEventListener("click", (e) => e.target === overlay && close());
    addEventListener("keydown", onEsc);
    root.append(overlay);
  }

  function showZoom(card: CardView | null, x: number, y: number): void {
    if (!card || card.faceDown || !menu.classList.contains("hidden")) return void zoom.classList.add("hidden");
    const pt = card.power !== undefined && card.toughness !== undefined ? `${card.power}/${card.toughness}` : "";
    zoom.replaceChildren(card.scryfallId
      ? h("img", { src: imageUrl(card.scryfallId, "large"), alt: card.name })
      : h("div", { class: "text-card" },
          h("div", { class: "title" }, card.name),
          h("div", { class: "muted" }, card.types.join(" ")),
          pt ? h("div", {}, pt) : null));
    // Place beside the pointer, kept inside the window.
    const w = 336, hgt = 468;
    const left = x + 24 + w < window.innerWidth ? x + 24 : Math.max(8, x - w - 24);
    zoom.style.left = `${left}px`;
    zoom.style.top = `${Math.min(Math.max(8, y - hgt / 2), window.innerHeight - hgt - 8)}px`;
    zoom.classList.remove("hidden");
  }

  function showCardMenu(card: CardView, actions: ActionOption[], x: number, y: number): void {
    zoom.classList.add("hidden");
    if (actions.length === 0) return;
    if (actions.length === 1) return socket.act(actions[0]!.id);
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
  function hideMenu(): void {
    menu.classList.add("hidden");
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
    if (e.key === "Escape") hideMenu();
    // An open card menu keeps normal keyboard behavior (Space clicks its focused button).
    if (e.code !== "Space" || !menu.classList.contains("hidden")) return;
    // Space on a focused button would also click it natively; handle it once, here.
    e.preventDefault();
    if (e.repeat || !spaceAction) return;
    const id = spaceAction.id;
    spaceAction = undefined; // one press, one action, until the next state arrives
    socket.act(id);
  };
  window.addEventListener("keydown", onKey);

  return () => {
    window.removeEventListener("keydown", onKey);
    board.destroy();
    socket.close();
    app.destroy(true, { children: true });
  };
}
