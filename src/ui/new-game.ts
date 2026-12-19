import { Eye, RotateCcw, Swords } from "lucide";
import { api, BRACKET_NAME, BRACKET_NUMBER, imageUrl, type AiChoices, type Bracket, type DeckSummary, type SeatAi } from "../net/api";
import { errorText, h, pips } from "./dom";
import { icon } from "./icons";

const SEAT_COLORS = ["var(--seat-0)", "var(--seat-1)", "var(--seat-2)", "var(--seat-3)"];

const SKILL_LABEL: Record<string, string> = { VeryEasy: "Very easy", VeryHard: "Very hard", CEDH: "cEDH" };

function choice(label: string, items: { id: string; label: string; detail?: string }[], value: string): HTMLSelectElement {
  const sel = h("select", { "aria-label": label }, ...items.map((o) => h("option", { value: o.id, title: o.detail ?? "" }, o.label)));
  // The closed menu shows only the short label; the tooltip says which model or fallback it will use.
  const tip = () => (sel.title = items.find((o) => o.id === sel.value)?.detail ?? "");
  sel.addEventListener("change", tip);
  sel.value = value;
  tip();
  return sel;
}

/** `deckId` preselects that deck for seat 1 (the Play button on a deck tile). */
export async function newGameScreen(root: HTMLElement, start: (gameId: string, seat: number | null) => void, deckId?: number): Promise<void> {
  const [decks, ai, lan] = await Promise.all([api.decks(), api.aiChoices(), api.lan().catch(() => ({ urls: [] }))]) as [DeckSummary[], AiChoices, { urls: string[] }];
  const skills = ai.skills.map((id) => ({ id, label: SKILL_LABEL[id] ?? id }));
  if (decks.length === 0) {
    root.replaceChildren(h("div", { class: "page" },
      h("div", { class: "empty" }, "Add or import at least one deck first.")));
    return;
  }
  let watch = false;
  let count = 4;
  /** Relabels the start button; set once it exists. */
  let syncGo = () => {};
  // One engine estimate per deck, shared by every seat showing it.
  const brackets = new Map<number, Promise<Bracket | null>>();
  const bracketOf = (id: number) => brackets.get(id) ?? brackets.set(id, api.bracket(id).catch(() => null)).get(id)!;
  const byId = new Map(decks.map((d) => [d.id, d]));

  const seatCards = [0, 1, 2, 3].map((i) => {
    const sel = h("select", { "aria-label": `Seat ${i + 1} deck` }, ...decks.map((d) => h("option", { value: d.id }, d.name)));
    sel.selectedIndex = i % decks.length;
    // Seat 1 takes the chosen deck; a seat that would have had it takes seat 1's default instead.
    if (deckId !== undefined && byId.has(deckId)) {
      if (i === 0) sel.value = String(deckId);
      else if (sel.value === String(deckId)) sel.selectedIndex = 0;
    }
    // AI profile: brain, play style, engine skill. Hidden for the human seat.
    // Only brains this machine can run; the rest appear once set up (README, "AI brains").
    const brain = choice(`Seat ${i + 1} brain`, ai.brains.filter((b) => !b.problem), ai.defaultBrain);
    const style = choice(`Seat ${i + 1} style`, ai.styles, ai.styles[i % ai.styles.length]?.id ?? "");
    const skill = choice(`Seat ${i + 1} skill`, skills, "Medium");
    const aiBox = h("div", { class: "ai-profile" },
      h("label", {}, "Brain", brain), h("label", {}, "Style", style), h("label", {}, "Skill", skill));
    const profile = (): SeatAi => ({ brain: brain.value, style: style.value, skill: skill.value });
    // LAN mode only: another person on the network takes this seat.
    let player = false;
    const aiBtn = h("button", { class: "on" }, "AI");
    const playerBtn = h("button", {}, "Player");
    const kind = h("div", { class: `segmented${i > 0 && lan.urls.length ? "" : " hidden"}`, role: "group", "aria-label": `Seat ${i + 1} played by` }, aiBtn, playerBtn);
    const setKind = (p: boolean) => {
      player = p;
      aiBtn.classList.toggle("on", !p);
      playerBtn.classList.toggle("on", p);
      paint();
      syncGo();
    };
    aiBtn.addEventListener("click", () => setKind(false));
    playerBtn.addEventListener("click", () => setKind(true));
    const art = h("div", { class: "art" });
    const meta = h("div", { class: "meta" });
    const who = h("span");
    const card = h("div", { class: "seat-card" },
      h("div", { class: "who" }, h("span", { class: "dot", style: `background:${SEAT_COLORS[i]}` }), who),
      art, sel, meta, kind, aiBox);
    const paint = () => {
      const d = byId.get(Number(sel.value)) as DeckSummary;
      art.replaceChildren(...d.commanderImages.slice(0, 1).map((id) => h("img", { src: imageUrl(id, "normal"), alt: d.commanders.join(" + ") })));
      meta.replaceChildren(h("span", { class: "muted" }, d.commanders.join(" + ")), " ", pips(d.colors));
      const chip = h("span", { class: "bracket-chip hidden", title: "Commander bracket, the engine's estimate" });
      meta.append(" ", chip);
      void bracketOf(d.id).then((b) => {
        if (!b) return;
        chip.textContent = `B${BRACKET_NUMBER[b.tier]}`;
        chip.title = `Bracket ${BRACKET_NUMBER[b.tier]}, ${BRACKET_NAME[b.tier]} (the engine's estimate)`;
        chip.classList.remove("hidden");
      });
      const you = i === 0 && !watch;
      const open = player && !watch;
      who.textContent = you ? "You" : open ? "Open seat" : `AI ${i + 1}`;
      card.classList.toggle("you", you);
      aiBox.classList.toggle("hidden", you || open);
      kind.classList.toggle("hidden", watch || i === 0 || !lan.urls.length);
    };
    sel.addEventListener("change", paint);
    return { sel, paint, card, profile, isPlayer: () => player };
  });
  const repaint = () => {
    seatCards.forEach((s, i) => (s.paint(), s.card.classList.toggle("hidden", i >= count)));
    watchBtn.lastChild!.textContent = `Watch ${count} AIs`;
    syncGo();
  };

  const playBtn = h("button", { class: "on" }, icon(Swords), "Play seat 1");
  const watchBtn = h("button", {}, icon(Eye), "Watch 4 AIs");
  const setMode = (w: boolean) => {
    watch = w;
    playBtn.classList.toggle("on", !w);
    watchBtn.classList.toggle("on", w);
    repaint();
  };
  playBtn.addEventListener("click", () => setMode(false));
  watchBtn.addEventListener("click", () => setMode(true));
  const countBtns = [2, 3, 4].map((n) => {
    const b = h("button", { class: n === count ? "on" : "", "aria-label": `${n} players` }, String(n));
    b.addEventListener("click", () => {
      count = n;
      countBtns.forEach((x, i) => x.classList.toggle("on", i + 2 === n));
      repaint();
    });
    return b;
  });
  repaint();

  const status = h("span", { class: "muted", "aria-live": "polite" });
  const fair = h("input", { type: "checkbox" }) as HTMLInputElement;
  const fairRow = h("label", { class: "check", title: "AI opponents won't pile on a player who is already far behind (60% or less of the healthiest player's life)." },
    fair, "Fair fight: no piling on whoever is behind");
  const go = h("button", { class: "primary lg" }, icon(Swords), "Start game");
  const humanSeatsNow = () => watch ? [] : seatCards.slice(0, count).flatMap((s, i) => i === 0 || s.isPlayer() ? [i] : []);
  // Player seats for friends open a lobby first, where each friend picks a deck and says ready.
  syncGo = () => void (go.lastChild!.textContent = humanSeatsNow().length > 1 ? "Open lobby" : "Start game");
  syncGo();
  const history = h("section", { class: "history" });
  go.addEventListener("click", async () => {
    go.disabled = true;
    const humanSeats = humanSeatsNow();
    status.textContent = humanSeats.length > 1 ? "Opening the lobby..." : "Shuffling up...";
    try {
      const seats = seatCards.slice(0, count);
      const deckIds = seats.map((s) => Number(s.sel.value));
      if (humanSeats.length > 1) {
        const l = await api.openLobby(deckIds, humanSeats, seats.map((s) => s.profile()), fair.checked);
        location.hash = `lobby/${l.id}`;
        return;
      }
      const g = await api.newGame(deckIds, humanSeats, seats.map((s) => s.profile()), fair.checked);
      start(g.id, watch ? null : 0);
    } catch (e) {
      status.textContent = errorText(e);
      go.disabled = false;
    }
  });

  root.replaceChildren(h("div", { class: "page" },
    h("div", { class: "page-head" },
      h("div", {}, h("h2", {}, "New game"), h("p", {}, "Pick a deck for each seat, and how each AI plays: its brain, style and skill. Brains not set up on this machine are hidden; the README says what each needs.")),
      h("div", { class: "head-controls" },
        h("div", { class: "segmented", role: "group", "aria-label": "Players" }, ...countBtns),
        h("div", { class: "segmented", role: "group", "aria-label": "Mode" }, playBtn, watchBtn))),
    h("div", { class: "seats" }, ...seatCards.map((s) => s.card)),
    h("div", { class: "start-row" }, go, fairRow, status),
    history));
  void api.games().then((games) => {
    if (!games.length) return;
    const when = (iso: string) => new Date(`${iso.replace(" ", "T")}Z`).toLocaleString();
    history.replaceChildren(h("h3", {}, "Recent games"), h("table", {},
      h("tr", {}, h("th", {}, "Started"), h("th", {}, "Players"), h("th", {}, "Result"), h("th", {})),
      ...games.slice(0, 15).map((g) => {
        const btn = h("button", { class: "ghost", title: "Same decks, seats and AI settings" }, icon(RotateCcw), "Rematch");
        btn.addEventListener("click", async () => {
          btn.disabled = true;
          try {
            const r = await api.rematch(g.id);
            start(r.id, r.humanSeats[0] ?? null);
          } catch (e) {
            status.textContent = errorText(e);
            btn.disabled = false;
          }
        });
        return h("tr", {},
          h("td", {}, when(g.startedAt)),
          h("td", {}, g.players.map((p) => `${p.name}${p.human ? " (you)" : ""}: ${p.deck}`).join(", ")),
          h("td", {}, g.endedAt ? `${g.winner ? `${g.winner} won` : "Draw"} on turn ${g.turns}` : "Unfinished"),
          h("td", {}, btn));
      })));
  }).catch(() => undefined);
}
