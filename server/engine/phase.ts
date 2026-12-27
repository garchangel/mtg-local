// EngineAdapter for phase.rs. The engine lives in a worker thread (see
// phase-worker.ts); this side handles RPC and LLM advice for AI seats.
import type { CrashReport } from "./crash-report.ts";
import { forcedChoice } from "./forced.ts";
import { talkProblem } from "../ai/table-context.ts";
import { Worker } from "node:worker_threads";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { ENGINE_DIR } from "../config.ts";
import { log } from "../log.ts";
import type { DecisionKind, GameAdvisor } from "../ai/index.ts";
import type { TableContext } from "../ai/table-context.ts";
import type { ActionOption, EngineAdapter, GameView, NewGameConfig, DieRoll } from "./adapter.ts";

const WASM = join(ENGINE_DIR, "build", "engine_wasm.js");
export const CARD_DATA = join(ENGINE_DIR, "phase", "client", "public", "card-data.json");
const DIFFICULTY = process.env.AI_DIFFICULTY ?? "Medium";
/** Options shown to the LLM per decision; keeps prompts small. */
const MAX_LLM_OPTIONS = 12;

/** How one AI seat decides: the engine alone, or the engine plus an LLM advisor. */
export interface SeatBrain {
  /** Shown in the log, e.g. "Haiku" or "Qwen". */
  label: string;
  advisor: GameAdvisor;
  /** Decision kinds worth a model call; others go straight to the engine (faster, fewer tokens). */
  askOn: DecisionKind[];
}

export interface PhaseAdapterOptions {
  /** The advisor for an AI seat, or null for engine-only play. */
  brainFor: (seat: number) => SeatBrain | null;
  /** Engine-only seats: called after a contested move so table talk can be written in the background. */
  onEngineMove?: (seat: number, persona: string, situation: string, move: string) => void;
  /** Each advised decision, for the end-of-game comparison. */
  onAdvice?: (seat: number, source: "llm" | "heuristic", overrode: boolean) => void;
  onLog: (seat: number | null, text: string, source: "engine" | "llm" | "system") => void;
  /** Game, turn and strategy summaries for a seat's advisor prompt. */
  context?: (seat: number, persona: string) => TableContext;
  /** Whether anyone watching shows AI reasoning; models skip the reason otherwise. */
  wantsReasons?: () => boolean;
  /** The seat already spoke this round (one table-talk line per seat per round). */
  spokeThisRound?: (seat: number) => boolean;
  /** Dice rolled by card effects, for the roll animation. */
  onDice?: (rolls: DieRoll[]) => void;
  /** An AI seat blocked, or cast or activated outside its own main-phase flow, for the end-of-game summary. */
  onAiPlay?: (seat: number, play: "block" | "response") => void;
}

type Logs = { logs: { seat: number | null; text: string }[]; rolls?: DieRoll[] };

/** Where a decision happens, for the rules that skip model calls. `phase` is the engine's name (End, PreCombatMain, ...). */
export interface DecisionContext {
  ownTurn: boolean;
  stack: number;
  phase: string;
  turn: number;
}

interface Preview {
  ok: boolean;
  kind: string;
  options: ActionOption[];
  heuristicId: string | null;
  heuristicLabel: string;
  situation: string;
  context: DecisionContext;
}

class Rpc {
  private next = 0;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  readonly ready: Promise<void>;
  /** Set once the worker has crashed or exited; later calls fail at once instead of waiting forever. */
  private dead: Error | null = null;

  constructor(private worker: Worker) {
    this.ready = new Promise((resolve, reject) => {
      // Kept for the worker's whole life: an "error" event with no listener would crash the server.
      worker.on("error", (e: Error) => {
        this.dead ??= e;
        reject(e);
      });
      worker.on("message", (m: { ready?: boolean; id?: number; result?: unknown; error?: string }) => {
        if (m.ready) return resolve();
        const p = this.pending.get(m.id!);
        if (!p) return;
        this.pending.delete(m.id!);
        if (m.error) p.reject(new Error(m.error));
        else p.resolve(m.result);
      });
    });
    worker.on("exit", (code) => {
      this.dead ??= new Error(`engine worker exited (${code})`);
      for (const p of this.pending.values()) p.reject(new Error(`engine worker exited (${code})`));
      this.pending.clear();
    });
  }

  call<T>(method: string, ...args: unknown[]): Promise<T> {
    if (this.dead) return Promise.reject(new Error(`engine stopped: ${this.dead.message}`));
    const id = this.next++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.worker.postMessage({ id, method, args });
    });
  }
}

function decisionKind(kind: string): DecisionKind | null {
  switch (kind) {
    case "Priority": return "cast";
    case "DeclareAttackers": return "attack";
    case "DeclareBlockers": return "block";
    case "TargetSelection":
    case "ChooseTarget": return "target";
    default: return null;
  }
}

/** Decides whether a decision is worth an LLM call. Pure; exported for tests. */
export function worthAsking(kind: string, options: ActionOption[], ctx?: DecisionContext): boolean {
  if (options.length < 2 || !decisionKind(kind)) return false;
  if (kind === "Priority") {
    // Only when there is a choice between plays: with one spell or ability (or only land drops), cast-or-pass
    // goes to the engine. Each model call costs seconds, and these windows come up several times a turn per seat.
    if (options.filter((o) => o.kind === "CastSpell" || o.kind === "ActivateAbility").length < 2) return false;
    // An opponent's turn with nothing on the stack: an instant here is rarely right except in the
    // end step (CR 513), the classic window. Responses (stack not empty) are still asked.
    if (ctx && !ctx.ownTurn && ctx.stack === 0 && ctx.phase !== "End") return false;
  }
  return true;
}

/** A target on the seat's own side: "Target yourself", "Target your X", "Target X in your graveyard". */
const OWN_TARGET = /^Target (yourself\b|your |.+ in your )/;

/**
 * True when the model's target is on the other side from the engine's (own vs an opponent's). Small models aim
 * removal at their own permanents; the engine knows whether an effect helps or harms. Pure; exported for tests.
 */
export function sideSwap(engineLabel: string, modelLabel: string): boolean {
  return /^Target /.test(engineLabel) && /^Target /.test(modelLabel) && OWN_TARGET.test(engineLabel) !== OWN_TARGET.test(modelLabel);
}

/** Same seat, same step, same stack and the same options: the model already answered this one. */
export function decisionKey(ctx: DecisionContext, options: ActionOption[]): string {
  return `${ctx.turn}|${ctx.phase}|${ctx.stack}|${options.map((o) => o.label).sort().join("\n")}`;
}

/** Trims options to a prompt-sized list that always contains the heuristic pick. */
export function pickOptions(options: ActionOption[], heuristicId: string | null): ActionOption[] {
  if (options.length <= MAX_LLM_OPTIONS) return options;
  const head = options.slice(0, MAX_LLM_OPTIONS);
  const h = options.find((o) => o.id === heuristicId);
  if (h && !head.includes(h)) head[head.length - 1] = h;
  return head;
}

function startWorker(): { worker: Worker; rpc: Rpc } {
  if (!existsSync(WASM)) throw new Error("Rules engine not installed. Run `npm run setup`.");
  const worker = new Worker(new URL("./phase-worker.ts", import.meta.url), {
    workerData: { wasmPath: WASM, cardDataPath: CARD_DATA },
    // AI search recurses deeply; phase.rs runs its own games on a 32 MB stack.
    resourceLimits: { stackSizeMb: 64 },
  });
  return { worker, rpc: new Rpc(worker) };
}

/** Repeats a crash report's call on its saved state in a fresh engine (scripts/replay-crash.mts). */
export async function replayCrash(report: CrashReport): Promise<{ crashed: boolean; message: string }> {
  const { worker, rpc } = startWorker();
  try {
    await rpc.ready;
    await rpc.call("restore", report);
    await rpc.call(report.method, ...report.args);
    return { crashed: false, message: `${report.method} ran without a crash` };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return { crashed: message.startsWith("engine crashed"), message };
  } finally {
    await worker.terminate();
  }
}

/** The engine's Commander bracket estimate (1-4) for a deck, by card names. Null without a commander. */
export function estimateBracket(commander: string[], mainDeck: string[]): Promise<unknown> {
  // Each estimate loads a whole engine (~400 MB of files); run them one at a time.
  const run = bracketQueue.then(() => bracketOnce(commander, mainDeck));
  bracketQueue = run.catch(() => undefined);
  return run;
}
let bracketQueue: Promise<unknown> = Promise.resolve();

async function bracketOnce(commander: string[], mainDeck: string[]): Promise<unknown> {
  const { worker, rpc } = startWorker();
  try {
    await rpc.ready;
    return await rpc.call("bracket", commander, mainDeck);
  } finally {
    await worker.terminate();
  }
}

type Skip = "end-of-turn" | "my-turn";

export async function createPhaseAdapter(opts: PhaseAdapterOptions): Promise<EngineAdapter> {
  const { worker, rpc } = startWorker();
  await rpc.ready;
  let personas: (string | undefined)[] = [];
  let gameId = "";
  // Per seat: the last question asked and the label the model picked, to answer repeats without a call.
  const answered = new Map<number, { key: string; label: string }>();
  let skills: (string | undefined)[] = [];
  // Per human seat: "skip this turn" or "skip to my turn". The engine's session pauses at every opposing
  // object the seat could answer (CR 117.3d); a skip is the player's word that they won't, so we pass
  // through those pauses. `installed` is the engine session last set for it.
  const skips = new Map<number, { until: Skip; turn: number; installed: Skip | null }>();

  const emit = (r: Logs) => {
    for (const l of r.logs) opts.onLog(l.seat, l.text, "engine");
    if (r.rolls?.length) opts.onDice?.(r.rolls);
  };

  return {
    async newGame(cfg: NewGameConfig) {
      gameId = cfg.gameId;
      personas = cfg.seats.map((s) => s.persona);
      skills = cfg.seats.map((s) => s.difficulty);
      // Printings keyed by oracle id so engine objects map to images.
      const printings: Record<string, string> = {};
      for (const s of cfg.seats) Object.assign(printings, s.printings);
      emit(await rpc.call<Logs>("newGame", {
        gameId: cfg.gameId,
        seats: cfg.seats.map((s) => ({ name: s.name, commander: s.commander, mainDeck: s.mainDeck, human: s.controller === "human", ...(s.style ? { style: s.style } : {}) })),
        printings,
        fairFight: !!cfg.fairFight,
        seed: cfg.seed ?? Math.floor(Math.random() * 2 ** 31),
      }));
    },

    async view(viewer) {
      const v = await rpc.call<GameView>("view", viewer);
      const skip = viewer === null ? undefined : skips.get(viewer);
      if (skip && v.passing) v.passing.until = skip.until;
      return v;
    },

    async legalActions(seat) {
      const { options } = await rpc.call<{ options: ActionOption[] }>("legal", seat);
      if (options.length > 1) options.push({ id: "ai", label: "Let the AI decide", kind: "Auto" });
      return options;
    },

    async submit(seat, actionId) {
      chose(seat);
      if (actionId === "ai") {
        const r = await rpc.call<Logs & { acted: boolean }>("aiAct", seat, DIFFICULTY, null);
        emit(r);
        return;
      }
      emit(await rpc.call<Logs>("submit", seat, actionId));
    },

    async declareAttacks(seat, revision, attacks) {
      chose(seat);
      emit(await rpc.call<Logs>("declareAttacks", seat, revision, attacks));
    },

    async declareBlocks(seat, revision, blocks) {
      chose(seat);
      emit(await rpc.call<Logs>("declareBlocks", seat, revision, blocks));
    },

    async chooseCards(seat, revision, cards) {
      chose(seat);
      emit(await rpc.call<Logs>("chooseCards", seat, revision, cards));
    },

    async orderTriggers(seat, revision, order) {
      chose(seat);
      emit(await rpc.call<Logs>("orderTriggers", seat, revision, order));
    },

    async setPassing(seat, req) {
      if (req.type === "pass-turn" || req.type === "pass-to-my-turn") {
        const v = await rpc.call<GameView>("view", seat);
        const until = req.type === "pass-turn" ? "end-of-turn" : "my-turn";
        const old = skips.get(seat);
        skips.set(seat, { until, turn: old?.turn ?? v.turn, installed: old?.installed ?? null });
        // Without priority (asked mid-skip) the engine refuses a session; autoPass sets it at the next window.
        if (v.waiting.seat === seat && v.waiting.kind === "Priority") await install(seat);
        return;
      }
      if (req.type === "cancel") skips.delete(seat);
      emit(await rpc.call<Logs>("setPassing", seat, req));
    },

    async undo(seat) {
      emit(await rpc.call<Logs>("undo", seat));
    },

    async chooseStartingPlayer(seat) {
      const r = await rpc.call<Logs & { ok: boolean }>("startWith", seat);
      emit(r);
      return r.ok;
    },

    async autoPass(seat) {
      try {
        return await autoPassOnce(seat);
      } catch (e) {
        // Another submit (a click, a pass setting) changed the state first; the caller re-reads it.
        if (isStale(e)) return true;
        throw e;
      }
    },

    async stepAi(seat) {
      try {
        return await stepAiOnce(seat);
      } catch (e) {
        // The state moved while the AI was choosing (a human click or pass setting); the caller re-reads it.
        if (isStale(e)) return "acted";
        throw e;
      }
    },

    async dispose() {
      await worker.terminate();
    },
  };

  /** A choice by the seat (discard, blockers, a trigger's target) ends the engine's session; the skip goes on. */
  function chose(seat: number): void {
    const skip = skips.get(seat);
    if (skip) skip.installed = null;
  }

  /** Sets the engine session for the seat's skip; its first pass is immediate. */
  async function install(seat: number): Promise<void> {
    const skip = skips.get(seat)!;
    emit(await rpc.call<Logs>("setPassing", seat, { type: skip.until === "my-turn" ? "pass-to-my-turn" : "pass-turn" }));
    skip.installed = skip.until;
  }

  /** True when a skip passed this priority window for the seat. Clears a skip that is done. */
  async function skipOnce(seat: number, passId: string): Promise<boolean> {
    const skip = skips.get(seat);
    if (!skip) return false;
    const v = await rpc.call<GameView>("view", seat);
    const done = v.turn > skip.turn && (skip.until === "end-of-turn" || v.activePlayer === seat);
    if (!done) {
      // Not set, extended, or ended by a choice the player made: set it. A session that ended on its own hit a stop.
      if (skip.installed !== skip.until) {
        await install(seat);
        return true;
      }
      // The session paused for an object we could answer: pass it, as the player asked.
      if (v.passing?.until) {
        emit(await rpc.call<Logs>("submit", seat, passId, false));
        return true;
      }
    }
    skips.delete(seat);
    return false;
  }

  async function autoPassOnce(seat: number): Promise<boolean> {
    const { options, autoPass, waiting } = await rpc.call<{ options: ActionOption[]; autoPass: boolean; waiting?: string }>("legal", seat);
    const pass = options.find((o) => o.kind === "PassPriority");
    if (pass && (await skipOnce(seat, pass.id))) return true;
    const onlyPass = options.length === 1 && pass;
    if (pass && (autoPass || onlyPass)) {
      emit(await rpc.call<Logs>("submit", seat, pass.id, false));
      return true;
    }
    const forced = forcedChoice(waiting, options);
    if (forced) {
      chose(seat);
      emit(forced === "ai" ? await rpc.call<Logs>("aiAct", seat, DIFFICULTY, null) : await rpc.call<Logs>("submit", seat, forced, false));
      return true;
    }
    // A Declare Blockers phase stop makes the engine ask even with nothing able to block (CR 509.1);
    // that is no choice, so declare no blocks. The stop's priority window in the step still follows.
    const noBlocks = options.find((o) => o.kind === "DeclareBlockers" && o.label === "No blocks");
    if (!noBlocks || ((await rpc.call<GameView>("view", seat)).waiting.block?.blockers.length ?? 1) > 0) return false;
    chose(seat);
    emit(await rpc.call<Logs>("submit", seat, noBlocks.id, false));
    return true;
  }

  async function stepAiOnce(seat: number): Promise<"acted" | "passed" | null> {
    const skill = skills[seat] ?? DIFFICULTY;
    const started = performance.now();
    const pre = await rpc.call<Preview>("aiPreview", seat, skill);
    const previewMs = performance.now() - started;
    if (!pre.ok) return null;
    let modelMs: number | undefined;
    let contextChars = 0;
    let choice: string | null = null;
    const kind = decisionKind(pre.kind);
    const brain = opts.brainFor(seat);
    const persona = personas[seat] ?? "Balanced.";
    const key = decisionKey(pre.context, pre.options);
    const repeat = answered.get(seat)?.key === key ? pre.options.find((o) => o.label === answered.get(seat)!.label) : undefined;
    if (kind && worthAsking(pre.kind, pre.options, pre.context) && !brain) {
      opts.onEngineMove?.(seat, persona, pre.situation, pre.heuristicLabel);
    } else if (repeat && brain) {
      // A repeat of a question the model just answered (the step came round again unchanged).
      if (repeat.id !== pre.heuristicId) choice = repeat.id;
    } else if (kind && brain && brain.askOn.includes(kind) && worthAsking(pre.kind, pre.options, pre.context)) {
      const options = pickOptions(pre.options, pre.heuristicId);
      const context = opts.context?.(seat, persona);
      contextChars = pre.situation.length + (context ? context.game.length + context.turn.length + context.strategy.length : 0);
      const asked = performance.now();
      const d = await brain.advisor.decide({
        seat,
        persona,
        kind,
        situation: pre.situation,
        ...(context ? { context } : {}),
        options: options.map((o) => ({ id: o.id, label: o.label })),
        ...(pre.heuristicId ? { heuristicChoice: pre.heuristicId } : {}),
        ...(opts.wantsReasons?.() ? { reasons: true } : {}),
        ...(opts.spokeThisRound?.(seat) ? { quiet: true } : {}),
      });
      modelMs = performance.now() - asked;
      if (d.source === "llm") {
        const label = options.find((o) => o.id === d.choice)?.label ?? d.choice;
        const engineLabel = options.find((o) => o.id === pre.heuristicId)?.label;
        const wrongSide = d.choice !== pre.heuristicId && engineLabel !== undefined && sideSwap(engineLabel, label);
        answered.set(seat, { key, label: wrongSide ? engineLabel : label });
        const overrode = d.choice !== pre.heuristicId && !wrongSide;
        opts.onAdvice?.(seat, "llm", overrode);
        // Agreeing plays the engine's move after the seat's style (heuristicLabel), which can differ from the option.
        const shown = (overrode ? label : pre.heuristicLabel).replace(/\.+$/, "");
        opts.onLog(seat, wrongSide
          ? `${brain.label} picked ${label.replace(/\.+$/, "")}, aimed at the other side from the engine's choice; keeping ${shown}.`
          : `${brain.label} ${overrode ? "overrides" : "agrees"}: ${shown}.${d.reason ? ` ${d.reason}` : ""}`, "llm");
        if (d.say && !talkProblem(d.say, pre.situation)) opts.onLog(seat, `"${d.say}"`, "llm");
        if (overrode) choice = d.choice;
      } else if (d.error && d.error !== "call budget exhausted") {
        opts.onLog(seat, `LLM unavailable (${brain.label}: ${d.error}); using heuristic.`, "system");
      }
      if (d.source === "heuristic") opts.onAdvice?.(seat, "heuristic", false);
    }
    const acting = performance.now();
    const r = await rpc.call<Logs & { acted?: boolean; passed?: boolean; play?: "block" | "response" | null }>("aiAct", seat, skill, choice);
    const actMs = performance.now() - acting;
    // Where an AI step's time goes; silent unless OTEL_LOGS_EXPORTER is set (server/log.ts).
    log("DEBUG", "ai step", {
      "game.id": gameId, "game.seat": seat, "ai.decision": pre.kind, "ai.options": pre.options.length, "ai.asked_model": modelMs !== undefined,
      "ai.preview_ms": Math.round(previewMs), "ai.model_ms": modelMs === undefined ? undefined : Math.round(modelMs), "ai.act_ms": Math.round(actMs), "ai.context_chars": contextChars,
    });
    emit(r);
    if (r.play) opts.onAiPlay?.(seat, r.play);
    if (r.acted === false) return null;
    return r.passed ? "passed" : "acted";
  }
}

/** The worker refuses an action id from an older state with this message. */
function isStale(e: unknown): boolean {
  return e instanceof Error && e.message.startsWith("stale action");
}
