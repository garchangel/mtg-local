// Optional sound cues, synthesized with Web Audio (no asset files). Off by default.
// "attention" plays only cues that ask you to look up; "full" adds quiet table sounds.
import type { GameView } from "../shared/game-types";
import { h } from "./dom";

export type SoundLevel = "off" | "attention" | "full";
export type Cue = "your-turn" | "decision" | "interrupt" | "game-over" | "land" | "cast" | "resolve" | "attack" | "damage";

const ATTENTION = new Set<Cue>(["your-turn", "decision", "interrupt", "game-over"]);

/** Which cues a state change deserves, loudest first. Pure; exported for tests. */
export function cuesFor(prev: GameView | null, next: GameView, seat: number | null): Cue[] {
  if (!prev) return [];
  const out: Cue[] = [];
  if (next.over && !prev.over) return ["game-over"];
  if (seat !== null) {
    const myTurn = next.activePlayer === seat && (prev.activePlayer !== seat || prev.turn !== next.turn);
    if (myTurn) out.push("your-turn");
    // Asked something after waiting on others: a required choice, or priority with a spell to answer.
    else if (next.waiting.seat === seat && prev.waiting.seat !== seat && (next.waiting.kind !== "Priority" || next.stack.length > 0)) out.push("decision");
  }
  const onField = (v: GameView) => new Set(v.cards.filter((c) => c.zone === "battlefield").map((c) => c.id));
  const before = onField(prev);
  if (next.cards.some((c) => c.zone === "battlefield" && !before.has(c.id) && c.types.includes("Land"))) out.push("land");
  if (next.stack.length > prev.stack.length) out.push("cast");
  else if (next.stack.length < prev.stack.length) out.push("resolve");
  const attacking = (v: GameView) => v.cards.filter((c) => c.attacking).length;
  if (attacking(next) > attacking(prev)) out.push("attack");
  if (next.players.some((p) => p.life < (prev.players.find((q) => q.seat === p.seat)?.life ?? p.life))) out.push("damage");
  return out;
}

export function soundLevel(): SoundLevel {
  const v = localStorage.getItem("sound");
  return v === "attention" || v === "full" ? v : "off";
}

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** One soft enveloped tone. */
function tone(a: AudioContext, freq: number, at: number, dur: number, gain: number, type: OscillatorType = "sine"): void {
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(a.destination);
  o.start(at);
  o.stop(at + dur + 0.02);
}

/** Filtered noise burst: card thuds and swishes. */
function noise(a: AudioContext, at: number, dur: number, gain: number, freq: number, q = 1): void {
  const buf = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const src = a.createBufferSource();
  const f = a.createBiquadFilter();
  const g = a.createGain();
  src.buffer = buf;
  f.type = "bandpass";
  f.frequency.value = freq;
  f.Q.value = q;
  g.gain.value = gain;
  src.connect(f).connect(g).connect(a.destination);
  src.start(at);
}

const VOICES: Record<Cue, (a: AudioContext, t: number) => void> = {
  "your-turn": (a, t) => { tone(a, 659, t, 0.35, 0.08); tone(a, 988, t + 0.12, 0.5, 0.07); },
  decision: (a, t) => tone(a, 880, t, 0.3, 0.07, "triangle"),
  interrupt: (a, t) => { tone(a, 740, t, 0.18, 0.07, "triangle"); tone(a, 554, t + 0.1, 0.3, 0.07, "triangle"); },
  "game-over": (a, t) => [523, 659, 784].forEach((f, i) => tone(a, f, t + i * 0.15, 0.7, 0.06)),
  land: (a, t) => noise(a, t, 0.12, 0.25, 220, 0.8),
  cast: (a, t) => noise(a, t, 0.25, 0.12, 1800, 0.6),
  resolve: (a, t) => tone(a, 523, t, 0.25, 0.035),
  attack: (a, t) => noise(a, t, 0.18, 0.15, 600, 1.2),
  damage: (a, t) => tone(a, 110, t, 0.25, 0.1, "sine"),
};

export function play(cues: Cue[], level: SoundLevel = soundLevel()): void {
  if (level === "off") return;
  const list = cues.filter((c) => level === "full" || ATTENTION.has(c)).slice(0, 3);
  if (!list.length) return;
  const a = audio();
  if (!a) return;
  list.forEach((c, i) => VOICES[c](a, a.currentTime + i * 0.08));
}

/** Settings rows for the game settings popover. */
export function soundSettings(): HTMLElement[] {
  const levels: [SoundLevel, string, string][] = [
    ["off", "Off", "No sound."],
    ["attention", "Attention", "Only when the game needs you: your turn, a choice, an interrupted pass, game over."],
    ["full", "Full", "Attention cues plus quiet table sounds: lands, spells, attacks, damage."],
  ];
  const level = soundLevel();
  const group = h("div", { class: "segmented", role: "group", "aria-label": "Sound" },
    ...levels.map(([id, label, tip]) => h("button", {
      class: level === id ? "on" : "", "aria-pressed": String(level === id), title: tip,
      onclick: () => {
        localStorage.setItem("sound", id);
        levels.forEach(([l], i) => {
          group.children[i]!.classList.toggle("on", l === id);
          group.children[i]!.setAttribute("aria-pressed", String(l === id));
        });
        play(["decision"], id); // preview, and unlocks audio on this click
      },
    }, label)));
  return [h("h4", {}, "Sound"), group];
}
