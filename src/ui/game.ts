// Game screen: Pixi board plus a DOM side panel (turn, stack, log) and action bar.
import { Application } from "pixi.js";
import { BotMessageSquare, Layers, ScrollText } from "lucide";
import { Board } from "../render/board";
import { GameSocket } from "../net/game-socket";
import { imageUrl } from "../net/api";
import type { ActionOption, AttackChoice, BlockChoice, CardView, GameView, LogEntry, PlayerEffect, ServerMessage } from "../shared/game-types";
import { h } from "./dom";
import { icon } from "./icons";
import { showOpeningRoll, showRolls } from "./dice";
import { createPassing } from "./passing";
import { cuesFor, play, soundSettings } from "./sound";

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
  const passing = createPassing((req) => socket.passing(req), soundSettings);
  root.replaceChildren(
    h("div", { class: "game" },
      canvasHost,
      h("aside", {},
        h("div", { class: "turn-card" }, turn, phases, hint),
        h("div", { class: "side-section" }, h("h3", {}, icon(Layers), "Stack"), stack),
        h("div", { class: "side-section log-wrap" },
          h("div", { class: "feed-tabs", role: "tablist", "aria-label": "Game feeds" }, tabs.play, tabs.talk),
          log, talk)),
      h("div", { class: "actions" }, options, passing.banner, passing.buttons, passBtn, passing.gear),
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
  });
  const logSeqs = new Set<number>();
  let passAction: ActionOption | undefined;
  /** What Space does: pass priority, or the highlighted choice when there is no pass (keep hand, no attack). */
  let spaceAction: (() => void) | undefined;
  let view: GameView | null = null;
  let lastActions: ActionOption[] = [];
  // Declare attackers is built here, not picked from the engine's sample declarations:
  // click creatures to toggle them toward the chosen target, then confirm.
  let attack: AttackChoice | undefined;
  let attackers = new Map<number, number[]>();
  const picked = new Map<number, number>();
  let attackTarget = 0;
  // Declare blockers, same idea: click your creature, then the attacker it blocks.
  let block: BlockChoice | undefined;
  let blockers = new Map<number, number[]>();
  const blocks = new Map<number, number>();
  let pendingBlocker: number | null = null;

  let lastError: string | null = null;
  function onMessage(m: ServerMessage): void {
    if (m.type === "error") {
      // The server resends state right after an error; keep the message for that render.
      // A dropped connection is over once state arrives again, so that one is not kept.
      lastError = m.message.startsWith("Disconnected") ? null : m.message;
      hint.textContent = m.message;
      hint.className = "hint";
      return;
    }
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
      picked.clear();
      if (!next?.targets[attackTarget]) attackTarget = 0;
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
      void showOpeningRoll(root, m.opening, new Map(m.view.players.map((p) => [p.seat, p.name])));
    }
    renderBoard();
    renderTurn(m.view, m.actions);
    if (stopped) hint.textContent = `Auto-pass stopped. ${stopped}. ${hint.textContent}`;
    if (lastError) hint.textContent = `${lastError.replace(/\.?$/, ".")} ${hint.textContent}`;
    lastError = null;
    renderStack(m.view);
    renderActions(m.actions);
    appendLog(m.log);
  }

  const nameOf = (v: GameView, s: number | null | undefined) => v.players.find((p) => p.seat === s)?.name ?? "?";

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

  function renderTurn(v: GameView, actions: ActionOption[]): void {
    hint.classList.toggle("has-card", !!hintCard());
    const whose = v.activePlayer === seat ? "Your turn" : `${nameOf(v, v.activePlayer)}'s turn`;
    turn.replaceChildren(h("b", {}, `Turn ${v.turn}`), h("span", {}, v.dayNight ? `${whose} · ${v.dayNight === "day" ? "Day" : "Night"}` : whose));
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
      hint.className = `hint active${hintCard() ? " has-card" : ""}`;
      hint.textContent = plays
        ? `Your move: ${prompt} Drag a glowing card onto the battlefield, or click it.`
        : `Your move: ${prompt}`;
    } else {
      hint.className = `hint${hintCard() ? " has-card" : ""}`;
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
      return h("div", { class: "item", ...previewOn(src) },
        src?.scryfallId ? h("img", { src: imageUrl(src.scryfallId, "small"), alt: "" }) : null,
        h("div", {},
          h("div", { class: "who", style: `color:var(--seat-${s.controller})` }, nameOf(v, s.controller)),
          h("div", {}, s.label)));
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
    if (!attack && !block) return board.render(view, lastActions);
    const inCombat = (id: number) => picked.has(id) || blocks.has(id) || id === pendingBlocker;
    const cards = view.cards.map((c) => (inCombat(c.id) ? { ...c, attacking: true } : c));
    const glow = [...attackers.keys(), ...blockers.keys()].map((id): ActionOption => ({ id: `cmb${id}`, kind: "Combat", label: "Combat", cardId: id }));
    board.render({ ...view, cards }, [...lastActions, ...glow]);
  }

  function toggleAttacker(id: number): void {
    const allowed = attackers.get(id) ?? [];
    if (picked.get(id) === attackTarget || !allowed.length) picked.delete(id);
    else picked.set(id, allowed.includes(attackTarget) ? attackTarget : allowed[0]!);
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
    return [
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
    const confirm = () => socket.attack(a.revision, [...picked]);
    const all = () => {
      for (const [id, allowed] of attackers) if (allowed.includes(attackTarget)) picked.set(id, attackTarget);
      renderBoard();
      renderActions(lastActions);
    };
    spaceAction = picked.size ? confirm : noAttack && (() => socket.act(noAttack.id));
    const targets = a.targets.length > 1
      ? h("div", { class: "segmented", role: "group", "aria-label": "Attack target" },
          ...a.targets.map((t, i) => h("button", {
            class: i === attackTarget ? "on" : "",
            "aria-pressed": String(i === attackTarget),
            style: t.seat !== null ? `color:var(--seat-${t.seat})` : "",
            onclick: () => { attackTarget = i; renderActions(lastActions); },
          }, t.label)))
      : null;
    const summary = picked.size
      ? [...picked].map(([id, t]) => `${name(id)} -> ${a.targets[t]?.label}`).join(", ")
      : "Click creatures to attack";
    return [
      ...(targets ? [targets] : []),
      h("button", { onclick: all }, "All attack"),
      picked.size ? h("button", { class: "ghost", onclick: () => { picked.clear(); renderBoard(); renderActions(lastActions); } }, "Clear") : null,
      h("span", { class: "attack-summary", title: summary }, summary),
      picked.size
        ? h("button", { class: "primary", onclick: confirm }, `Attack with ${picked.size}`, h("kbd", {}, "Space"))
        : noAttack ? h("button", { class: "primary", onclick: () => socket.act(noAttack.id) }, "No attack", h("kbd", {}, "Space")) : null,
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
      return;
    }
    // Card actions live on the board (click or drag the glowing card); the bar holds the rest.
    const cardPlays = actions.filter((a) => a.cardId !== undefined).length;
    passAction = actions.find((a) => a.kind === "PassPriority");
    const rest = actions.filter((a) => a.cardId === undefined && a !== passAction);
    // With no pass available the first real choice is the expected one; give it the primary style.
    // Never make a backing-out choice (cancel) the highlighted one that Space triggers.
    const lead = passAction ? undefined : rest.find((a) => a.id !== "ai" && a.kind !== "CancelCast");
    const space = passAction ?? lead;
    spaceAction = space && (() => socket.act(space.id));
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
    const title = `${who === "You" ? "Your" : `${who}'s`} ${zone} (${cards.length})`;
    const grid = h("div", { class: "pile-grid" }, ...[...cards].reverse().map((c) => {
      const tile = h("button", { class: "pile-card", title: c.name },
        c.scryfallId && !c.faceDown ? h("img", { src: imageUrl(c.scryfallId, "small"), alt: c.name, loading: "lazy" }) : h("span", {}, c.faceDown ? "Face-down card" : c.name));
      tile.addEventListener("mouseenter", (e) => showZoom(c, e.clientX, e.clientY));
      tile.addEventListener("mouseleave", () => zoom.classList.add("hidden"));
      return tile;
    }));
    openPanel(title, cards.length ? grid : h("p", { class: "muted" }, "Empty."));
  }

  /** A modal panel over the board; Esc, Close or a click outside closes it. */
  function openPanel(title: string, body: HTMLElement): void {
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
    root.append(overlay);
  }

  /** Every player-wide effect of one player: the Ring, emblems, designations, counters. */
  function showEffects(seat: number, list: PlayerEffect[]): void {
    const who = view ? nameOf(view, seat) : "?";
    openPanel(`${who === "You" ? "Your" : `${who}'s`} effects`, h("div", { class: "effect-list" }, ...list.map((e) =>
      h("div", { class: "effect-row" },
        e.scryfallId ? h("img", { src: imageUrl(e.scryfallId, "small"), alt: "", loading: "lazy" }) : null,
        h("div", {}, h("div", { class: "title" }, e.label), h("p", {}, e.detail))))));
  }

  /** Hover text for a player-effect chip, in the card preview box. */
  function showEffect(e: PlayerEffect | null, x: number, y: number): void {
    if (!e || !menu.classList.contains("hidden")) return void zoom.classList.add("hidden");
    zoom.replaceChildren(h("div", { class: "text-card" },
      e.scryfallId ? h("img", { class: "effect-art", src: imageUrl(e.scryfallId, "small"), alt: "" }) : null,
      h("div", { class: "title" }, e.label),
      h("div", {}, e.detail)));
    placeZoom(x, y, 300, 220);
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
    placeZoom(x, y, 336, 468);
  }

  /** Place the preview box beside the pointer, kept inside the window. */
  function placeZoom(x: number, y: number, w: number, hgt: number): void {
    const left = x + 24 + w < window.innerWidth ? x + 24 : Math.max(8, x - w - 24);
    zoom.style.left = `${left}px`;
    zoom.style.top = `${Math.min(Math.max(8, y - hgt / 2), window.innerHeight - hgt - 8)}px`;
    zoom.classList.remove("hidden");
  }

  function showCardMenu(card: Pick<CardView, "name">, actions: ActionOption[], x: number, y: number): void {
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
    if (menu.classList.contains("hidden") && !e.repeat && passing.key(e)) return void e.preventDefault();
    if (e.key === "Escape") hideMenu();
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
    board.destroy();
    socket.close();
    app.destroy(true, { children: true });
  };
}
