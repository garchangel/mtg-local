// Game sessions: builds seats from stored decks, drives AI seats, and pushes
// engine-view snapshots to connected clients over WebSocket.
import { randomUUID } from "node:crypto";
import { log, logError } from "./log.ts";
import type { DatabaseSync } from "node:sqlite";
import type { WebSocket, WebSocketServer } from "ws";
import type { CardLookup } from "./cards/types.ts";
import { getDeck } from "./decks/repo.ts";
import { pickFor, tokenPicks } from "./decks/tokens.ts";
import type { DieRoll, EngineAdapter, GameView, LogEntry, OpeningRoll, PassingRequest, SeatConfig } from "./engine/adapter.ts";
import { tokenArtResolver } from "./cards/tokens.ts";
import { lossNote } from "./engine/log-lines.ts";
import { rollForFirst } from "./opening-roll.ts";
import { createPhaseAdapter } from "./engine/phase.ts";
import { advisorFor, isLocalBackend, loadAiConfig, type AiConfig, type BrainSpec, type TalkSpec } from "./ai/index.ts";
import { aiNames } from "./ai/names.ts";
import { ollamaTalk, warmOllama } from "./ai/ollama.ts";
import { publicSituation, tableContext, talkProblem, type TableContext } from "./ai/table-context.ts";
import { brainProblems, ollamaModel, runnable, usableDefault } from "./ai/availability.ts";
import type { SeatBrain } from "./engine/phase.ts";
import { isLoopback } from "./lan.ts";
import { HttpError } from "./http-error.ts";
import { claimSeat, undoAllowed } from "./seats.ts";
import { HEARTBEAT_MS, sweep } from "./heartbeat.ts";
import { expire, lobbyView, openLobby, stale, startProblem, type GameSetup, type Lobby, type LobbyView } from "./lobby.ts";
import type { GameRecord, LiveGame } from "./api-types.ts";
export type { GameRecord, LiveGame };

/** Config lookup by a name from a request; ignores inherited keys like "constructor". */
function own<T>(table: Record<string, T>, key: string | undefined): T | undefined {
  return key !== undefined && Object.hasOwn(table, key) ? table[key] : undefined;
}

export const SKILLS = ["VeryEasy", "Easy", "Medium", "Hard", "VeryHard", "CEDH"];

/** Per AI seat settings from the new-game screen; anything missing falls back to config/ai/brains.json. */
export interface SeatAi {
  brain?: string;
  style?: string;
  skill?: string;
}

export interface BrainChoice {
  id: string;
  /** Short menu text; `detail` (description, local model, fallback) is the tooltip. */
  label: string;
  detail: string;
  /** Why this brain can't run here, or null when it can. */
  problem: string | null;
}

/** Menu choices for the new-game screen, from config/ai/brains.json and what this machine can run. */
export async function aiChoices(): Promise<{ brains: BrainChoice[]; styles: { id: string; label: string }[]; skills: string[]; defaultBrain: string }> {
  const c = loadAiConfig();
  const list = Object.values(c.brains);
  const problems = await brainProblems(list);
  return {
    brains: list.map((b) => {
      const run = runnable(b, c.brains, problems);
      // Say which local model will play, and when a brain will run as its fallback.
      const model = run?.backend === "ollama" ? `: ${ollamaModel(run.model)}` : "";
      const via = run && run !== b ? ` (using ${run.label}: ${problems[b.id]})` : "";
      return { id: b.id, label: b.label, detail: `${b.description}${model}${via}`, problem: run ? null : problems[b.id] ?? null };
    }),
    styles: Object.entries(c.styles).map(([id, v]) => ({ id, label: v.label })),
    skills: SKILLS,
    defaultBrain: usableDefault(c.defaultBrain, list, problems),
  };
}

/** Delay between AI actions so a human can follow along. */
const AI_STEP_MS = Number(process.env.AI_STEP_MS ?? 250);
/** A game nobody is watching is kept this long, so a page reload can rejoin it. */
const IDLE_MS = Number(process.env.GAME_IDLE_MS ?? 10 * 60_000);

interface Session {
  id: string;
  seats: SeatConfig[];
  adapter: EngineAdapter;
  brains: (SeatBrain | null)[];
  /** Brain label per seat ("you" for the human). */
  brainNames: string[];
  talk: TalkSpec;
  /** Per seat: advised decisions, LLM answers, overrides of the engine's pick, and interaction used. */
  advice: { asked: number; llm: number; overrides: number; blocks: number; responses: number }[];
  lastTalk: number[];
  clients: Map<WebSocket, number | null>;
  /** Clients that show AI reasoning; models are asked for a reason only while one is connected. */
  reasons: Set<WebSocket>;
  log: LogEntry[];
  /** Next log sequence number; the log is trimmed, so its length can't be used. */
  nextSeq: number;
  opening: OpeningRoll;
  tokens: ReturnType<typeof tokenArtResolver>;
  /** Per seat: the deck's token art picks (tokenKey to printing), for tokens that seat owns. */
  tokenPicks: Map<string, string>[];
  /** Set when card effects rolled dice, so the AI pauses long enough for the animation. */
  rolled: boolean;
  status: "running" | "waiting-human" | "over" | "error";
  /** Pause between shown AI moves; the player can change it in settings. */
  stepMs: number;
  db: DatabaseSync;
  driving: boolean;
  idleTimer?: ReturnType<typeof setTimeout>;
}

const sessions = new Map<string, Session>();

/** Why a deck can't be played (missing, no commander), or null. */
export function deckProblem(db: DatabaseSync, deckId: number): string | null {
  return problemOf(getDeck(db, deckId), deckId);
}

function problemOf(deck: ReturnType<typeof getDeck>, deckId: number): string | null {
  if (!deck) return `deck ${deckId} not found`;
  return deck.cards.some((c) => c.board === "commander") ? null : `${deck.name} has no commander`;
}

/** The seat's style (the one asked for, else the next in the list) and its talk persona. */
function styleOf(styles: AiConfig["styles"], asked: string | undefined, i: number): { style?: string; persona?: string } {
  const ids = Object.keys(styles);
  const id = asked !== undefined && own(styles, asked) ? asked : ids[i % Math.max(1, ids.length)];
  return id === undefined ? {} : { style: id, persona: styles[id]!.persona };
}

function seatFromDeck(db: DatabaseSync, lookup: CardLookup, deckId: number, i: number, human: boolean, styles: AiConfig["styles"], ai: SeatAi = {}): SeatConfig {
  const deck = getDeck(db, deckId);
  const problem = problemOf(deck, deckId);
  if (!deck || problem) throw new HttpError(400, problem ?? `deck ${deckId} not found`);
  const commander: string[] = [];
  const mainDeck: string[] = [];
  const printings: Record<string, string> = {};
  for (const c of deck.cards) {
    if (c.board === "maybe") continue;
    const printing = c.printing ?? lookup.byOracleId(c.oracleId)?.scryfallId;
    if (printing) printings[c.oracleId] = printing;
    if (c.board === "commander") commander.push(c.name);
    else for (let n = 0; n < c.qty; n++) mainDeck.push(c.name);
  }
  return {
    name: human ? "You" : `AI ${i + 1}`,
    deckName: deck.name,
    commander,
    mainDeck,
    printings,
    controller: human ? "human" : "ai",
    ...(human ? {} : styleOf(styles, ai.style, i)),
    ...(!human && ai.skill && SKILLS.includes(ai.skill) ? { difficulty: ai.skill } : {}),
  };
}

/** Human seats of a game setup; rows stored before LAN play hold a single `humanSeat`. */
export function humanSeatsOf(setup: { humanSeats?: number[]; humanSeat?: number | null }): number[] {
  return setup.humanSeats ?? (setup.humanSeat === undefined || setup.humanSeat === null ? [] : [setup.humanSeat]);
}

/** The human seats of a game request, after checking its shape: 2 to 4 decks, distinct seats in range. */
function checkSetup(body: { deckIds: number[]; humanSeats?: number[]; humanSeat?: number | null }): number[] {
  if (!Array.isArray(body.deckIds) || body.deckIds.length < 2 || body.deckIds.length > 4) {
    throw new HttpError(400, "choose 2 to 4 decks");
  }
  const humanSeats = humanSeatsOf(body);
  if (!Array.isArray(humanSeats) || new Set(humanSeats).size !== humanSeats.length
    || !humanSeats.every((n) => Number.isInteger(n) && n >= 0 && n < body.deckIds.length)) {
    throw new HttpError(400, "malformed human seats");
  }
  return humanSeats;
}

export async function createGame(
  db: DatabaseSync,
  lookup: CardLookup,
  body: { deckIds: number[]; humanSeats?: number[]; humanSeat?: number | null; ai?: (SeatAi | null)[]; fairFight?: boolean },
): Promise<{ id: string; humanSeats: number[] }> {
  const humanSeats = checkSetup(body);
  const cfg = loadAiConfig();
  const aiCfg = (i: number): SeatAi => body.ai?.[i] ?? {};
  const seats = body.deckIds.map((id, i) => seatFromDeck(db, lookup, Number(id), i, humanSeats.includes(i), cfg.styles, aiCfg(i)));
  // With one human the seat is "You"; with several, each needs its own name.
  if (humanSeats.length > 1) for (const i of humanSeats) seats[i]!.name = `Player ${i + 1}`;
  const names = aiNames(seats.length);
  for (const x of seats) if (x.controller === "ai") x.name = names.pop()!;
  const id = randomUUID();
  const list = Object.values(cfg.brains);
  const problems = await brainProblems(list);
  const fallback = own(cfg.brains, usableDefault(cfg.defaultBrain, list, problems)) ?? null;
  // Ollama brains name no model by default: pin the one picked from what is pulled on this machine.
  // The log then names the model ("gemma3:12b (Ollama) overrides: ...").
  const withModel = (b: BrainSpec | null): BrainSpec | null => {
    const model = b?.backend === "ollama" ? ollamaModel(b.model) : null;
    return b && model ? { ...b, model, label: `${model} (Ollama)` } : b;
  };
  const notes: string[] = [];
  const specs = seats.map((x, i): BrainSpec | null => {
    if (x.controller === "human") return null;
    const asked = own(cfg.brains, aiCfg(i).brain);
    if (!asked) return withModel(fallback);
    const run = runnable(asked, cfg.brains, problems);
    if (run === asked) return withModel(asked);
    notes.push(`${x.name}: ${asked.label} unavailable (${problems[asked.id]}), using ${(run ?? fallback)?.label ?? "engine"}.`);
    return withModel(run ?? fallback);
  });
  // Seats on a hosted model share one advisor (and its call budget); local models get one each.
  const shared = new Map<string, SeatBrain>();
  const brains = specs.map((b): SeatBrain | null => {
    if (!b || b.backend === "off") return null;
    const make = (): SeatBrain => ({ label: b.label, advisor: advisorFor(b), askOn: b.askOn });
    if (isLocalBackend(b)) return make();
    if (!shared.has(b.id)) shared.set(b.id, make());
    return shared.get(b.id)!;
  });
  // Local servers answer one request at a time, so table talk would make a local-model seat wait.
  const localSeat = specs.some((b) => isLocalBackend(b));
  const talkModel = ollamaModel(cfg.tableTalk.model);
  const talk = { ...cfg.tableTalk, model: talkModel ?? "", enabled: cfg.tableTalk.enabled && !localSeat && talkModel !== null };
  const talks = talk.enabled && specs.some((b) => b?.backend === "off");
  for (const m of new Set([...specs.filter((b) => b?.backend === "ollama").map((b) => b!.model!), ...(talks ? [talk.model] : [])])) warmOllama(m);
  const session: Session = {
    id,
    seats,
    adapter: undefined as unknown as EngineAdapter,
    brains,
    brainNames: specs.map((b) => b?.label ?? "you"),
    talk,
    advice: seats.map(() => ({ asked: 0, llm: 0, overrides: 0, blocks: 0, responses: 0 })),
    lastTalk: seats.map(() => 0),
    clients: new Map(),
    reasons: new Set(),
    log: [],
    nextSeq: 0,
    opening: rollForFirst(seats.map((_, i) => i)),
    tokens: tokenArtResolver(db),
    tokenPicks: body.deckIds.map((d) => tokenPicks(db, Number(d))),
    rolled: false,
    status: "running",
    stepMs: AI_STEP_MS,
    db,
    driving: false,
  };
  session.adapter = await createPhaseAdapter({
    brainFor: (seat) => session.brains[seat] ?? null,
    onAdvice: (seat, source, overrode) => {
      const a = session.advice[seat]!;
      a.asked++;
      if (source === "llm") a.llm++;
      if (overrode) a.overrides++;
    },
    onAiPlay: (seat, play) => void (play === "block" ? session.advice[seat]!.blocks++ : session.advice[seat]!.responses++),
    onEngineMove: (seat, persona, situation, move) => engineTalk(session, seat, persona, situation, move),
    onLog: (seat, text, source) => addLog(session, seat, text, source),
    context: (seat, persona) => contextFor(session, seat, persona),
    wantsReasons: () => session.reasons.size > 0,
    spokeThisRound: (seat) => spokeThisRound(session.log, seat),
    onDice: (rolls) => sendDice(session, rolls),
  });
  try {
    await session.adapter.newGame({ gameId: id, seats, fairFight: body.fairFight === true });
    db.prepare("INSERT INTO games (id, setup, players) VALUES (?, ?, ?)").run(id,
      JSON.stringify({ deckIds: body.deckIds, humanSeats, ai: body.ai ?? null, ...(body.fairFight === true ? { fairFight: true } : {}) }),
      JSON.stringify(seats.map((x) => ({ name: x.name, deck: x.deckName, human: x.controller === "human" }))));
  } catch (e) {
    await session.adapter.dispose();
    throw e;
  }
  sessions.set(id, session);
  addLog(session, null, `Game started. ${seats.map((x, i) => x.controller === "human" ? `${x.name}: ${humanSeats.length > 1 ? "player" : "you"}` : `${x.name}: ${session.brainNames[i]}, ${x.difficulty ?? process.env.AI_DIFFICULTY ?? "Medium"}, ${(x.persona ?? "").split(":")[0]}`).join("; ")}.`, "system");
  for (const n of notes) addLog(session, null, n, "system");
  void drive(session);
  return { id, humanSeats };
}

/** One fire-and-forget line of table talk from the local model, at most one per seat per cooldown. */
function engineTalk(s: Session, seat: number, persona: string, situation: string, move: string): void {
  if (!s.talk.enabled || s.talk.backend !== "ollama" || s.clients.size === 0 || Date.now() - s.lastTalk[seat]! < s.talk.cooldownMs || spokeThisRound(s.log, seat)) return;
  s.lastTalk[seat] = Date.now();
  ollamaTalk(s.talk, { persona, situation: publicSituation(situation), move, ...contextFor(s, seat, persona) }, AbortSignal.timeout(s.talk.timeoutMs))
    // A small model still invents now and then; a line that leaks or makes up a player is dropped, not shown.
    .then((line) => sessions.has(s.id) && !talkProblem(line, situation) && addLog(s, seat, `"${line}"`, "llm"))
    .catch(() => undefined); // table talk is optional; the move already happened
}

const TALK = /^".*"$/;
const SAY_MAX = 200;

/** One line of table talk per seat per round: false until the seat speaks, then again from its next turn. */
export function spokeThisRound(log: readonly LogEntry[], seat: number): boolean {
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i]!;
    if (e.seat !== seat) continue;
    if (e.source === "engine" && /^Turn \d+/.test(e.text)) return false;
    if (e.source === "llm" && TALK.test(e.text)) return true;
  }
  return false;
}

function contextFor(s: Session, seat: number, persona: string): TableContext {
  return tableContext(s.log, s.seats.map((x) => x.name), seat, persona);
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** End-of-game result and how each AI seat's brain played. */
export function brainSummary(s: Pick<Session, "seats" | "advice" | "brainNames" | "log">, winner: number | null): string {
  const result = winner === null ? "The game is a draw." : s.seats[winner]!.controller === "human" && s.seats.filter((x) => x.controller === "human").length === 1 ? "You win!" : `${s.seats[winner]!.name} wins.`;
  // The knockout lines already say why; repeat them so the game's story is in one place.
  const kos = s.log.filter((e) => e.source === "engine" && / loses? the game\b/.test(e.text)).map((e) => e.text.replace(/ loses? the game:? ?/, " out: "));
  const head = kos.length ? `${result} Knockouts: ${kos.join(". ")}.` : result;
  const rows = s.seats.flatMap((x, i) => {
    if (x.controller === "human") return [];
    const a = s.advice[i]!;
    const used = `${plural(a.blocks, "block")} and ${plural(a.responses, "play")} on other players' turns or in response`;
    const model = a.asked ? `; its model answered ${a.llm} of ${plural(a.asked, "decision")} and overrode the engine ${plural(a.overrides, "time")}` : "";
    return [`${x.name} with ${s.brainNames[i]} made ${used}${model}`];
  });
  return rows.length ? `${head} How the AI played: ${rows.join(". ")}.` : head;
}

/** Each game owns an engine worker (hundreds of MB); free it once nobody needs the game. */
async function endSession(s: Session): Promise<void> {
  if (!sessions.delete(s.id)) return;
  clearTimeout(s.idleTimer);
  for (const ws of s.clients.keys()) ws.close();
  await s.adapter.dispose().catch(() => undefined);
  log("INFO", `game closed (${s.status})`, { "game.id": s.id });
}

/** Schedules cleanup when the last client leaves: right away for finished games, after IDLE_MS otherwise. */
function maybeEnd(s: Session): void {
  clearTimeout(s.idleTimer);
  if (s.clients.size > 0) return;
  const done = s.status === "over" || s.status === "error";
  s.idleTimer = setTimeout(() => void endSession(s), done ? 0 : IDLE_MS);
}

function addLog(s: Session, seat: number | null, text: string, source: LogEntry["source"]): void {
  // Small models repeat themselves despite the prompt; drop a table-talk line this seat already said (the log keeps 2000 lines).
  // Advisor brains offer a line with every decision; keep the first of each round.
  if (source === "llm" && TALK.test(text) && seat !== null && (spokeThisRound(s.log, seat) || s.log.some((e) => e.seat === seat && e.source === "llm" && e.text.toLowerCase() === text.toLowerCase()))) return;
  const entry: LogEntry = { seq: s.nextSeq++, seat, text, source };
  s.log.push(entry);
  if (source !== "engine") log("INFO", text, { "game.id": s.id, "game.seat": seat === null ? undefined : s.seats[seat]?.name, "log.source": source });
  if (s.log.length > 2000) s.log.splice(0, s.log.length - 2000);
}

/** Why an errored game stopped, from its log. */
function stopReason(s: Session): string {
  return [...s.log].reverse().find((l) => l.source === "system" && /could not act|Engine error/.test(l.text))?.text ?? "The game stopped.";
}

/** A player's action crashed the engine: the game is over for good, as when an AI move does (drive). */
function noteCrash(s: Session, e: unknown): void {
  const text = e instanceof Error ? e.message : String(e);
  if (!text.startsWith("engine crashed") || s.status === "error") return;
  s.status = "error";
  addLog(s, null, `Engine error: ${text}`, "system");
}

async function broadcast(s: Session): Promise<void> {
  for (const [ws, seat] of s.clients) await sendState(s, ws, seat);
}

function sendAll(s: Session, m: { type: "dice"; rolls: DieRoll[] } | { type: "thinking"; seat: number | null }): void {
  const msg = JSON.stringify(m);
  for (const ws of s.clients.keys()) ws.send(msg);
}

function sendDice(s: Session, rolls: DieRoll[]): void {
  s.rolled = true;
  sendAll(s, { type: "dice", rolls });
}

/** An AI step past this long shows a thinking spinner on the seat (a model call or a long engine search). */
const THINKING_MS = 700;

async function thinking<T>(s: Session, seat: number, work: Promise<T>): Promise<T> {
  let shown = false;
  const timer = setTimeout(() => {
    shown = true;
    sendAll(s, { type: "thinking", seat });
  }, THINKING_MS);
  try {
    return await work;
  } finally {
    clearTimeout(timer);
    if (shown) sendAll(s, { type: "thinking", seat: null });
  }
}

/** The printed reminder card Wizards makes for each face-down cause; Ixidron-style face-down has none. */
const FACE_DOWN_MARKERS: Record<string, string> = { Morph: "Morph", Manifest: "Manifest", Cloak: "A Mysterious Creature", Disguise: "A Mysterious Creature" };

/** Fills in Scryfall token art the engine could not pin to one printing, and face-down reminder cards. */
function withTokenArt(s: Session, view: GameView): GameView {
  for (const c of view.cards) {
    const marker = c.faceDownCause && Object.hasOwn(FACE_DOWN_MARKERS, c.faceDownCause) ? FACE_DOWN_MARKERS[c.faceDownCause]! : null;
    if (marker) {
      const id = s.tokens.find({ name: marker, colors: [] });
      if (id) c.markerId = id;
    }
    if (!c.tokenArt) continue;
    // The player's pick for this token in the deck art picker beats the engine's printing (docs/adr/0019).
    const picks = s.tokenPicks[c.owner];
    const picked = picks && pickFor(picks, c.tokenArt);
    if (picked) {
      c.scryfallId = picked;
      continue;
    }
    if (c.scryfallId && !s.tokens.has(c.scryfallId)) delete c.scryfallId;
    if (!c.scryfallId) {
      const id = s.tokens.find(c.tokenArt);
      if (id) c.scryfallId = id;
    }
  }
  return view;
}

function humansOf(s: Session): number[] {
  return s.seats.flatMap((x, i) => x.controller === "human" ? [i] : []);
}

async function sendState(s: Session, ws: WebSocket, seat: number | null): Promise<void> {
  let viewed;
  try {
    viewed = await s.adapter.view(seat);
  } catch (e) {
    // A crashed engine has no view to send; the stop reason still has to reach the table.
    if (s.status !== "error") throw e;
    ws.send(JSON.stringify({ type: "error", message: `This game has stopped: ${stopReason(s)} Leave it, then use Rematch on New game to play the same decks again.` }));
    return;
  }
  const raw = withTokenArt(s, viewed);
  for (const p of raw.players) {
    const note = p.lost ? lossNote(s.log, p.seat) : undefined;
    if (note) p.lostNote = note;
  }
  const view = raw.canUndo && !undoAllowed(humansOf(s)) ? { ...raw, canUndo: false } : raw;
  const actions = seat !== null && view.waiting.seat === seat ? await s.adapter.legalActions(seat) : [];
  // An errored game stops for good; say so instead of leaving a seat "deciding" forever.
  const stalled = s.status === "error" ? stopReason(s) : undefined;
  ws.send(JSON.stringify({ type: "state", view, actions, log: s.log.slice(-100), opening: s.opening, ...(stalled ? { stalled } : {}) }));
}

/**
 * Runs AI seats until the game ends or a human must act. Re-entrant safe. `show`: a player just acted,
 * so show the result before the first AI move. State goes out only after the human's auto-pass check,
 * so a client is never shown a priority window the server is about to pass ("stale action" clicks).
 */
async function drive(s: Session, show = false): Promise<void> {
  if (s.driving) return;
  s.driving = true;
  try {
    // Only real AI actions, stack changes and new turns are shown and paced. Plain priority passes
    // and empty steps resolve without a broadcast, so a land-and-pass turn goes by quickly and the
    // "deciding" marker does not flicker around the table.
    let unseen = show;
    let last = "";
    for (;;) {
      const view = await s.adapter.view(null);
      const mark = `${view.turn}|${view.stack.length}`;
      if (mark !== last) unseen ||= last !== "";
      last = mark;
      if (view.over) {
        if (s.status !== "over") {
          addLog(s, null, brainSummary(s, view.winner), "system");
          s.db.prepare("UPDATE games SET ended_at = CURRENT_TIMESTAMP, winner = ?, turns = ? WHERE id = ?")
            .run(view.winner === null ? null : s.seats[view.winner]!.name, view.turn, s.id);
        }
        s.status = "over";
        break;
      }
      const seat = view.waiting.seat;
      if (seat === null) break;
      // The opening d20 roll decides who starts, whoever the engine asked.
      if (view.waiting.kind === "ChooseStartingPlayer" && (await s.adapter.chooseStartingPlayer(s.opening.winner))) {
        const rolls = s.opening.rounds.map((round) => round.map((r) => `${s.seats[r.seat]!.name} ${r.roll}`).join(", "));
        addLog(s, null, `Opening d20: ${rolls.join("; reroll: ")}. ${s.seats[s.opening.winner]!.name} goes first.`, "system");
        continue;
      }
      if (s.seats[seat]?.controller === "human") {
        if (await s.adapter.autoPass(seat)) continue;
        s.status = "waiting-human";
        break;
      }
      // Nobody watching: pause instead of spending model calls. Joining resumes the game.
      if (s.clients.size === 0) break;
      if (unseen || s.rolled) {
        // Dice animations take about two seconds; let them finish before the next AI move.
        const pause = s.rolled ? Math.max(s.stepMs, 2200) : s.stepMs;
        unseen = false;
        s.rolled = false;
        await broadcast(s);
        if (pause > 0 && s.clients.size > 0) await new Promise((r) => setTimeout(r, pause));
      }
      s.status = "running";
      const step = await thinking(s, seat, s.adapter.stepAi(seat));
      if (!step) {
        addLog(s, seat, "AI could not act, so the game stopped.", "system");
        s.status = "error";
        break;
      }
      if (step === "acted") unseen = true;
    }
  } catch (e) {
    s.status = "error";
    addLog(s, null, `Engine error: ${e instanceof Error ? e.message : String(e)}`, "system");
    logError("engine error", e, { "game.id": s.id });
  } finally {
    s.driving = false;
    await broadcast(s).catch(() => undefined);
    maybeEnd(s);
  }
}

const PHASES = new Set(["Upkeep", "Draw", "PreCombatMain", "BeginCombat", "DeclareAttackers", "DeclareBlockers", "CombatDamage", "EndCombat", "PostCombatMain", "End"]);
const SCOPES = new Set(["AllTurns", "OwnTurn", "OpponentsTurns"]);
const MODES = new Set(["Standard", "SkipLowUseWindows", "AutoPass", "FullControl"]);

/** Validates a passing request from a client; rebuilds it so no extra fields reach the engine. */
export function checkPassing(req: unknown): PassingRequest {
  const r = (req ?? {}) as Record<string, unknown>;
  switch (r.type) {
    case "pass-turn": case "pass-to-my-turn": case "resolve": case "cancel":
      return { type: r.type };
    case "mode":
      if (typeof r.mode === "string" && MODES.has(r.mode)) return { type: "mode", mode: r.mode as never };
      break;
    case "stops": {
      const list = Array.isArray(r.stops) ? r.stops as Record<string, unknown>[] : null;
      if (list && list.length <= 30 && list.every((x) => PHASES.has(String(x?.phase)) && SCOPES.has(String(x?.scope)))) {
        return { type: "stops", stops: list.map((x) => ({ phase: String(x.phase), scope: x.scope as never })) };
      }
    }
  }
  throw new Error("malformed passing request");
}

/** The latest games, newest first. */
export function listGames(db: DatabaseSync, limit = 50): GameRecord[] {
  const rows = db.prepare("SELECT id, started_at, ended_at, players, winner, turns FROM games ORDER BY started_at DESC, rowid DESC LIMIT ?").all(limit) as Record<string, string | number | null>[];
  return rows.map((r) => ({
    id: String(r.id), startedAt: String(r.started_at), endedAt: r.ended_at === null ? null : String(r.ended_at),
    players: JSON.parse(String(r.players)), winner: r.winner === null ? null : String(r.winner), turns: r.turns === null ? null : Number(r.turns),
  }));
}

/** Games still being played, for the Join screen. A human seat is taken while a socket holds it. */
export function liveGames(list: Iterable<Pick<Session, "id" | "status" | "seats"> & { clients: Map<unknown, number | null> }> = sessions.values()): LiveGame[] {
  return [...list].filter((s) => s.status !== "over" && s.status !== "error").map((s) => {
    const held = new Set(s.clients.values());
    const host = s.seats.findIndex((x) => x.controller === "human");
    return { id: s.id, players: s.seats.map((x, i) => ({ name: x.name, deck: x.deckName, human: x.controller === "human", taken: held.has(i), host: i === host })) };
  });
}

/**
 * `make()` once per key while its result is still `good`; callers asking at the same time share it.
 * A failure is dropped, so the next caller tries again.
 */
export async function shareOnce<T>(cache: Map<string, Promise<T>>, key: string, make: () => Promise<T>, good: (v: T) => boolean): Promise<T> {
  const held = cache.get(key);
  if (held) {
    const v = await held.catch(() => undefined);
    if (v !== undefined && good(v)) return v;
    if (cache.get(key) !== held) return shareOnce(cache, key, make, good);
  }
  const p = make();
  cache.set(key, p);
  p.catch(() => cache.get(key) === p && cache.delete(key));
  return p;
}

/** Rematches by the game they follow, so every player who presses Rematch lands in the same new game. */
const rematches = new Map<string, Promise<{ id: string; humanSeats: number[] }>>();

/**
 * A new game with the same decks, seats and AI settings as an earlier one. Other machines may only
 * rematch games they can sit in: ones with a seat besides the host's.
 */
export async function rematch(db: DatabaseSync, lookup: CardLookup, gameId: string, local = true): Promise<{ id: string; humanSeats: number[] }> {
  const row = db.prepare("SELECT setup FROM games WHERE id = ?").get(gameId) as { setup: string } | undefined;
  if (!row) throw new HttpError(404, "game not found");
  const setup = JSON.parse(row.setup) as Parameters<typeof createGame>[2];
  if (!local && humanSeatsOf(setup).length < 2) throw new HttpError(403, "Only the host can rematch this game.");
  const live = (r: { id: string }) => { const s = sessions.get(r.id); return !!s && s.status !== "over" && s.status !== "error"; };
  return shareOnce(rematches, gameId, () => createGame(db, lookup, setup), live);
}

/** Games with Player seats wait here until every guest is ready (server/lobby.ts). */
const lobbies = new Map<string, Lobby>();
/** The start in flight per lobby: a second press of Start game shares it, success or failure. */
const lobbyStarts = new Map<string, Promise<{ id: string; humanSeats: number[] }>>();
setInterval(() => {
  const now = Date.now();
  for (const [id, l] of lobbies) if (stale(l, now)) closeLobby(id);
}, 30_000).unref();

const deckNameIn = (db: DatabaseSync) => (id: number): string =>
  String((db.prepare("SELECT name FROM decks WHERE id = ?").get(id) as { name: string } | undefined)?.name ?? "a deleted deck");

/** Opens a lobby for a game request with a Player seat, checked like createGame; the engine starts later. */
export function openLobbyFor(db: DatabaseSync, body: GameSetup): { id: string } {
  const humanSeats = checkSetup(body);
  // The lobby can't change the host's or the AI seats' decks, so a bad one must be caught now, not at Start.
  for (const deckId of body.deckIds) {
    const problem = deckProblem(db, Number(deckId));
    if (problem) throw new HttpError(400, problem);
  }
  const l = openLobby(randomUUID(), { deckIds: body.deckIds.map(Number), humanSeats, ...(body.ai ? { ai: body.ai } : {}), ...(body.fairFight === true ? { fairFight: true } : {}) }, Date.now());
  lobbies.set(l.id, l);
  return { id: l.id };
}

export function lobbyById(id: string, now = Date.now()): Lobby {
  const l = lobbies.get(id);
  if (!l || stale(l, now)) throw new HttpError(404, "The host closed this lobby.");
  expire(l, now);
  return l;
}

/** Lobbies not yet started, for the Join screen. */
export function lobbyList(db: DatabaseSync, now = Date.now()): LobbyView[] {
  return [...lobbies.values()].filter((l) => !l.gameId && !stale(l, now)).map((l) => (expire(l, now), lobbyView(l, deckNameIn(db))));
}

export function lobbyViewOf(db: DatabaseSync, l: Lobby, token?: string): LobbyView {
  return lobbyView(l, deckNameIn(db), token);
}

/** Starts the game once every guest is ready; returns the game id. */
export async function startLobby(db: DatabaseSync, lookup: CardLookup, id: string): Promise<{ id: string }> {
  const l = lobbyById(id);
  if (l.gameId) return { id: l.gameId };
  let start = lobbyStarts.get(id);
  if (!start) {
    const problem = startProblem(l);
    if (problem) throw new HttpError(409, problem);
    // Freeze the seats now: creating the game takes seconds (model checks), and a change then would be lost.
    l.startedAt = Date.now();
    start = createGame(db, lookup, l.setup).then(
      (game) => (l.gameId = game.id, game),
      (e: unknown) => {
        // A failed start unfreezes the seats; the next press re-checks them and tries again.
        l.startedAt = null;
        lobbyStarts.delete(id);
        throw e;
      });
    lobbyStarts.set(id, start);
  }
  return { id: (await start).id };
}

export function closeLobby(id: string): void {
  lobbies.delete(id);
  lobbyStarts.delete(id);
}

export function attachGameSockets(wss: WebSocketServer): void {
  const answered = new Set<WebSocket>();
  const beat = setInterval(() => sweep(wss.clients, answered), HEARTBEAT_MS);
  beat.unref();
  wss.on("close", () => clearInterval(beat));
  wss.on("connection", (ws, req) => {
    const local = isLoopback(req.socket.remoteAddress);
    answered.add(ws);
    ws.on("pong", () => answered.add(ws));
    let session: Session | undefined;
    const joined = (): Session => {
      if (!session) throw new Error("join a game first");
      return session;
    };
    /** The human seat this socket claimed; spectators can't act. */
    const seatOf = (s: Session): number => {
      const seat = s.clients.get(ws);
      if (seat === null || seat === undefined) throw new Error("spectators can't act");
      return seat;
    };
    let lastSay = 0;
    ws.on("message", async (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as
          | { type: "join"; gameId: string; seat: number | null; reasons?: boolean }
          | { type: "reasons"; on: boolean }
          | { type: "action"; actionId: string }
          | { type: "attack"; revision: number; attacks: [number, number][] }
          | { type: "block"; revision: number; blocks: [number, number][] }
          | { type: "pick"; revision: number; cards: number[] }
          | { type: "passing"; req: PassingRequest }
          | { type: "undo" }
          | { type: "pace"; ms: number }
          | { type: "say"; text: string }
          | { type: "order"; revision: number; order: number[] };
        if (msg.type === "join") {
          const found = sessions.get(msg.gameId);
          if (!found) throw new Error("game not found");
          // Set the session only once the seat is granted: the error path resends state to it.
          const seat = claimSeat(found.clients, humansOf(found), ws, msg.seat, local);
          // Leaving another game frees its seat there; close only cleans up the game the socket is in.
          if (session && session !== found) {
            session.clients.delete(ws);
            session.reasons.delete(ws);
            maybeEnd(session);
          }
          session = found;
          session.clients.set(ws, seat);
          if (msg.reasons === true) session.reasons.add(ws);
          clearTimeout(session.idleTimer);
          await sendState(session, ws, seat);
          void drive(session);
        } else if (msg.type === "action") {
          const s = joined();
          await s.adapter.submit(seatOf(s), msg.actionId);
          void drive(s, true);
        } else if (msg.type === "attack" || msg.type === "block") {
          const s = joined();
          const seat = seatOf(s);
          const pairs = msg.type === "attack" ? msg.attacks : msg.blocks;
          if (!Number.isInteger(msg.revision) || !Array.isArray(pairs) || !pairs.every((a) => Array.isArray(a) && a.length === 2 && a.every(Number.isInteger))) {
            throw new Error(`malformed ${msg.type}`);
          }
          if (msg.type === "attack") await s.adapter.declareAttacks(seat, msg.revision, pairs);
          else await s.adapter.declareBlocks(seat, msg.revision, pairs);
          void drive(s, true);
        } else if (msg.type === "pick") {
          const s = joined();
          if (!Number.isInteger(msg.revision) || !Array.isArray(msg.cards) || !msg.cards.every(Number.isInteger)) throw new Error("malformed pick");
          await s.adapter.chooseCards(seatOf(s), msg.revision, msg.cards);
          void drive(s, true);
        } else if (msg.type === "order") {
          const s = joined();
          if (!Number.isInteger(msg.revision) || !Array.isArray(msg.order) || !msg.order.every(Number.isInteger)) throw new Error("malformed order");
          await s.adapter.orderTriggers(seatOf(s), msg.revision, msg.order);
          void drive(s, true);
        } else if (msg.type === "passing") {
          const s = joined();
          await s.adapter.setPassing(seatOf(s), checkPassing(msg.req));
          void drive(s, true);
        } else if (msg.type === "undo") {
          const s = joined();
          if (!undoAllowed(humansOf(s))) throw new Error("Undo is off with several players.");
          await s.adapter.undo(seatOf(s));
          void drive(s, true);
        } else if (msg.type === "say") {
          const s = joined();
          const seat = seatOf(s);
          // Control characters out, one line, short; a second's gap so a held Enter can't flood the table.
          const text = String(msg.text ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, SAY_MAX);
          if (!text || Date.now() - lastSay < 1000) return;
          lastSay = Date.now();
          addLog(s, seat, `"${text}"`, "player");
          await broadcast(s);
        } else if (msg.type === "reasons") {
          // Ignored before a join, like pace: the client sends it on opening a game.
          if (!session) return;
          if (msg.on === true) session.reasons.add(ws);
          else session.reasons.delete(ws);
        } else if (msg.type === "pace") {
          // Spectators may set it too: watching four AIs is where pace matters most. Only the host, though.
          // Ignored, not refused: every client sends its pace on opening a game, and an error here would
          // replace the reason a join was refused.
          if (!local || !session) return;
          const s = session;
          if (!Number.isFinite(msg.ms)) throw new Error("malformed pace");
          s.stepMs = Math.min(3000, Math.max(0, Math.round(msg.ms)));
        }
      } catch (e) {
        if (session) noteCrash(session, e);
        ws.send(JSON.stringify({ type: "error", message: e instanceof Error ? e.message : String(e) }));
        // Resend current state so the client drops any outdated options.
        if (session) await sendState(session, ws, session.clients.get(ws) ?? null).catch(() => undefined);
      }
    });
    ws.on("close", () => {
      answered.delete(ws);
      if (!session) return;
      session.clients.delete(ws);
      session.reasons.delete(ws);
      maybeEnd(session);
    });
  });
}
