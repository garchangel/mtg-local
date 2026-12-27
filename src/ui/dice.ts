// Dice animations: the opening d20 roll overlay and a banner for dice rolled by card effects.
// Opening d20 roll overlay. The server rolls (shared/game-types OpeningRoll); this only animates
// the result: dice tumble, settle on each seat's roll, tied seats reroll, the winner lights up.
import type { DieRoll, OpeningRoll } from "../shared/game-types";
import { h } from "./dom";

const SVG = "http://www.w3.org/2000/svg";
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Face-on d20: hexagon outline, front triangle face, edges to the rim. */
function d20(): { el: SVGSVGElement; num: SVGTextElement } {
  const el = document.createElementNS(SVG, "svg");
  el.setAttribute("viewBox", "0 0 100 100");
  el.setAttribute("aria-hidden", "true");
  const path = (d: string, cls: string) => {
    const p = document.createElementNS(SVG, "path");
    p.setAttribute("d", d);
    p.setAttribute("class", cls);
    el.append(p);
  };
  path("M50 4 L89.8 27 L89.8 73 L50 96 L10.2 73 L10.2 27 Z", "rim");
  path("M50 22 L76 67 L24 67 Z", "face");
  path("M50 4 L50 22 M50 22 L10.2 27 M50 22 L89.8 27 M24 67 L10.2 27 M24 67 L10.2 73 M24 67 L50 96 M76 67 L89.8 27 M76 67 L89.8 73 M76 67 L50 96", "edge");
  const num = document.createElementNS(SVG, "text");
  num.setAttribute("x", "50");
  num.setAttribute("y", "56");
  num.setAttribute("class", "num");
  el.append(num);
  return { el, num };
}

/** A coin face-on: rim, inner ring, and the result word. */
function coin(): { el: SVGSVGElement; num: SVGTextElement } {
  const el = document.createElementNS(SVG, "svg");
  el.setAttribute("viewBox", "0 0 100 100");
  el.setAttribute("aria-hidden", "true");
  for (const [r, cls] of [[44, "rim"], [34, "face"]] as const) {
    const c = document.createElementNS(SVG, "circle");
    c.setAttribute("cx", "50");
    c.setAttribute("cy", "50");
    c.setAttribute("r", String(r));
    c.setAttribute("class", cls);
    el.append(c);
  }
  const num = document.createElementNS(SVG, "text");
  num.setAttribute("x", "50");
  num.setAttribute("y", "52");
  num.setAttribute("class", "num");
  el.append(num);
  return { el, num };
}

/** Shows the roll; resolves when it closes (automatically, or on click / Escape). */
export async function showOpeningRoll(host: HTMLElement, roll: OpeningRoll, names: Map<number, string>): Promise<void> {
  const caption = h("div", { class: "dice-caption", "aria-live": "polite" }, "Rolling for first player");
  const row = h("div", { class: "dice-row" });
  const overlay = h("div", { class: "dice-overlay", role: "dialog", "aria-label": "Opening roll" },
    h("div", { class: "dice-panel" }, h("h2", {}, "Who goes first?"), row, caption,
      h("div", { class: "dice-skip" }, "Click or press any key to skip")));
  host.append(overlay);

  const dice = new Map<number, { box: HTMLElement; num: SVGTextElement }>();
  for (const seat of roll.rounds[0]!.map((r) => r.seat)) {
    const { el, num } = d20();
    const box = h("div", { class: "die", style: `--seat:var(--seat-${seat % 4})` }, el, h("div", { class: "die-name" }, names.get(seat) ?? `Seat ${seat + 1}`));
    row.append(box);
    dice.set(seat, { box, num });
  }

  let done = false;
  const close = () => {
    if (done) return;
    done = true;
    overlay.classList.add("leaving");
    setTimeout(() => overlay.remove(), reduced() ? 0 : 250);
    removeEventListener("keydown", onKey);
  };
  const onKey = (e: KeyboardEvent) => !e.repeat && close();
  overlay.addEventListener("click", close);
  addEventListener("keydown", onKey);

  for (const [i, round] of roll.rounds.entries()) {
    if (done) break;
    if (i > 0) {
      caption.textContent = `Tie at ${Math.max(...roll.rounds[i - 1]!.map((r) => r.roll))}. Rerolling.`;
      for (const [seat, d] of dice) d.box.classList.toggle("out", !round.some((r) => r.seat === seat));
      await sleep(reduced() ? 300 : 900);
    }
    await tumble(round.map((r) => ({ ...dice.get(r.seat)!, roll: r.roll })));
  }
  if (!done) {
    for (const [seat, d] of dice) {
      d.box.classList.toggle("winner", seat === roll.winner);
      d.box.classList.toggle("out", seat !== roll.winner);
    }
    const who = names.get(roll.winner) ?? `Seat ${roll.winner + 1}`;
    caption.textContent = who === "You" ? "You go first." : `${who} goes first.`;
    await sleep(2200);
  }
  close();
}

/** Spins the dice with numbers flickering, slowing down, then shows the real rolls. */
async function tumble(
  dice: { box: HTMLElement; num: SVGTextElement; roll: number | string }[],
  sides: number[] = dice.map(() => 20),
): Promise<void> {
  if (reduced()) {
    for (const d of dice) d.num.textContent = String(d.roll);
    return sleep(400);
  }
  // A coin (2 sides, result a word) flickers between its two words.
  const face = (i: number) => typeof dice[i]!.roll === "string" ? (Math.random() < 0.5 ? "Won" : "Lost") : String(1 + Math.floor(Math.random() * (sides[i] ?? 20)));
  for (const d of dice) {
    d.box.classList.remove("settled");
    d.box.classList.add("rolling");
  }
  // Ticks get longer each step so the dice visibly slow before landing.
  for (let delay = 45; delay < 260; delay *= 1.18) {
    dice.forEach((d, i) => (d.num.textContent = face(i)));
    await sleep(delay);
  }
  for (const d of dice) {
    d.num.textContent = String(d.roll);
    d.box.classList.remove("rolling");
    d.box.classList.add("settled");
  }
  await sleep(700);
}

/** Dice rolled by a card effect: a small banner at the top of the board that tumbles, settles, and fades. */
export async function showRolls(host: HTMLElement, rolls: DieRoll[], names: Map<number, string>): Promise<void> {
  const row = h("div", { class: "dice-row compact" });
  const banner = h("div", { class: "dice-banner", role: "status", "aria-live": "polite" }, row);
  host.append(banner);
  // Okaun flips until a loss: a long run shows its last flips and counts the rest.
  const MAX = 8;
  const skipped = Math.max(0, rolls.length - MAX);
  if (skipped) row.append(h("div", { class: "die-more" }, `+${skipped} earlier`));
  const dice = rolls.slice(skipped).map((r) => {
    const isCoin = r.won !== undefined;
    const { el, num } = isCoin ? coin() : d20();
    const who = names.get(r.seat) ?? `Seat ${r.seat + 1}`;
    const box = h("div", { class: `die${isCoin ? ` coin ${r.won ? "won" : "lost"}` : ""}`, style: `--seat:var(--seat-${r.seat % 4})` }, el,
      h("div", { class: "die-name" }, isCoin ? `${who} · coin` : `${who} · d${r.sides}`));
    row.append(box);
    return { box, num, roll: isCoin ? (r.won ? "Won" : "Lost") : r.result };
  });
  await tumble(dice, rolls.map((r) => r.sides));
  await sleep(1400);
  banner.classList.add("leaving");
  await sleep(reduced() ? 0 : 250);
  banner.remove();
}
