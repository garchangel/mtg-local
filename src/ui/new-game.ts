import { Eye, Swords } from "lucide";
import { api, imageUrl, type AiChoices, type DeckSummary, type SeatAi } from "../net/api";
import { errorText, h, pips } from "./dom";
import { icon } from "./icons";

const SEAT_COLORS = ["var(--seat-0)", "var(--seat-1)", "var(--seat-2)", "var(--seat-3)"];

const SKILL_LABEL: Record<string, string> = { VeryEasy: "Very easy", VeryHard: "Very hard", CEDH: "cEDH" };

function choice(label: string, items: { id: string; label: string; problem?: string | null }[], value: string): HTMLSelectElement {
  const sel = h("select", { "aria-label": label }, ...items.map((o) => {
    const opt = h("option", { value: o.id }, o.problem ? `${o.label} (${o.problem})` : o.label);
    opt.disabled = !!o.problem;
    return opt;
  }));
  sel.value = value;
  return sel;
}

export async function newGameScreen(root: HTMLElement, start: (gameId: string, seat: number | null) => void): Promise<void> {
  const [decks, ai] = await Promise.all([api.decks(), api.aiChoices()]) as [DeckSummary[], AiChoices];
  const skills = ai.skills.map((id) => ({ id, label: SKILL_LABEL[id] ?? id }));
  if (decks.length === 0) {
    root.replaceChildren(h("div", { class: "page" },
      h("div", { class: "empty" }, "Add or import at least one deck first.")));
    return;
  }
  let watch = false;
  const byId = new Map(decks.map((d) => [d.id, d]));

  const seatCards = [0, 1, 2, 3].map((i) => {
    const sel = h("select", { "aria-label": `Seat ${i + 1} deck` }, ...decks.map((d) => h("option", { value: d.id }, d.name)));
    sel.selectedIndex = i % decks.length;
    // AI profile: brain, play style, engine skill. Hidden for the human seat.
    const brain = choice(`Seat ${i + 1} brain`, ai.brains, ai.defaultBrain);
    const style = choice(`Seat ${i + 1} style`, ai.styles, ai.styles[i % ai.styles.length]?.id ?? "");
    const skill = choice(`Seat ${i + 1} skill`, skills, "Medium");
    const aiBox = h("div", { class: "ai-profile" },
      h("label", {}, "Brain", brain), h("label", {}, "Style", style), h("label", {}, "Skill", skill));
    const profile = (): SeatAi => ({ brain: brain.value, style: style.value, skill: skill.value });
    const art = h("div", { class: "art" });
    const meta = h("div", { class: "meta" });
    const who = h("span");
    const card = h("div", { class: "seat-card" },
      h("div", { class: "who" }, h("span", { class: "dot", style: `background:${SEAT_COLORS[i]}` }), who),
      art, sel, meta, aiBox);
    const paint = () => {
      const d = byId.get(Number(sel.value)) as DeckSummary;
      art.replaceChildren(...d.commanderImages.slice(0, 1).map((id) => h("img", { src: imageUrl(id, "normal"), alt: d.commanders.join(" + ") })));
      meta.replaceChildren(h("span", { class: "muted" }, d.commanders.join(" + ")), " ", pips(d.colors));
      const you = i === 0 && !watch;
      who.textContent = you ? "You" : `AI ${i + 1}`;
      card.classList.toggle("you", you);
      aiBox.classList.toggle("hidden", you);
    };
    sel.addEventListener("change", paint);
    return { sel, paint, card, profile };
  });
  const repaint = () => seatCards.forEach((s) => s.paint());
  repaint();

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

  const status = h("span", { class: "muted", "aria-live": "polite" });
  const go = h("button", { class: "primary lg" }, icon(Swords), "Start game");
  go.addEventListener("click", async () => {
    go.disabled = true;
    status.textContent = "Shuffling up...";
    try {
      const humanSeat = watch ? null : 0;
      const g = await api.newGame(seatCards.map((s) => Number(s.sel.value)), humanSeat, seatCards.map((s) => s.profile()));
      start(g.id, humanSeat);
    } catch (e) {
      status.textContent = errorText(e);
      go.disabled = false;
    }
  });

  root.replaceChildren(h("div", { class: "page" },
    h("div", { class: "page-head" },
      h("div", {}, h("h2", {}, "New four-player game"), h("p", {}, "Pick a deck for each seat, and how each AI plays: its brain, style and skill. Brains and prompts are set in config/ai.")),
      h("div", { class: "segmented", role: "group", "aria-label": "Mode" }, playBtn, watchBtn)),
    h("div", { class: "seats" }, ...seatCards.map((s) => s.card)),
    h("div", { class: "start-row" }, go, status)));
}
