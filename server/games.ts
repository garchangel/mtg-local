// Game sessions: builds seats from stored decks, drives AI seats, and pushes
// engine-view snapshots to connected clients over WebSocket.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { WebSocket, WebSocketServer } from "ws";
import type { CardLookup } from "./cards/types.ts";
import { getDeck } from "./decks/repo.ts";
import type { DieRoll, EngineAdapter, GameView, LogEntry, OpeningRoll, SeatConfig } from "./engine/adapter.ts";
import { tokenArtResolver } from "./cards/tokens.ts";
import { rollForFirst } from "./opening-roll.ts";
import { createPhaseAdapter } from "./engine/phase.ts";
import { configFromEnv, createAdvisor, GameAdvisor } from "./ai/index.ts";

const PERSONAS = [
  "Aggressive: pressures the weakest opponent, attacks whenever it is favorable.",
  "Political: targets whoever is ahead, avoids becoming the archenemy, makes deals in table talk.",
  "Controlling: holds up interaction, removes the biggest threat, wins late.",
  "Combo-minded: protects its engine, races to assemble its win condition.",
];

/** Delay between AI actions so a human can follow along. */
const AI_STEP_MS = Number(process.env.AI_STEP_MS ?? 250);
/** A game nobody is watching is kept this long, so a page reload can rejoin it. */
const IDLE_MS = Number(process.env.GAME_IDLE_MS ?? 10 * 60_000);

interface Session {
  id: string;
  seats: SeatConfig[];
  adapter: EngineAdapter;
  advisor: GameAdvisor;
  clients: Map<WebSocket, number | null>;
  log: LogEntry[];
  opening: OpeningRoll;
  tokens: ReturnType<typeof tokenArtResolver>;
  /** Set when card effects rolled dice, so the AI pauses long enough for the animation. */
  rolled: boolean;
  status: "running" | "waiting-human" | "over" | "error";
  driving: boolean;
  idleTimer?: ReturnType<typeof setTimeout>;
}

const sessions = new Map<string, Session>();

export function listGames() {
  return [...sessions.values()].map((s) => ({
    id: s.id,
    status: s.status,
    seats: s.seats.map((x) => ({ name: x.name, deckName: x.deckName, controller: x.controller })),
    llmCalls: s.advisor.callsUsed,
  }));
}

function seatFromDeck(db: DatabaseSync, lookup: CardLookup, deckId: number, i: number, human: boolean): SeatConfig {
  const deck = getDeck(db, deckId);
  if (!deck) throw new Error(`deck ${deckId} not found`);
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
  if (!commander.length) throw new Error(`${deck.name} has no commander`);
  return {
    name: human ? "You" : `AI ${i + 1}`,
    deckName: deck.name,
    commander,
    mainDeck,
    printings,
    controller: human ? "human" : "ai",
    persona: human ? undefined : PERSONAS[i % PERSONAS.length],
  };
}

export async function createGame(
  db: DatabaseSync,
  lookup: CardLookup,
  body: { deckIds: number[]; humanSeat?: number | null },
): Promise<{ id: string }> {
  if (!Array.isArray(body.deckIds) || body.deckIds.length < 2 || body.deckIds.length > 4) {
    throw new Error("choose 2 to 4 decks");
  }
  const humanSeat = body.humanSeat ?? null;
  const seats = body.deckIds.map((id, i) => seatFromDeck(db, lookup, Number(id), i, i === humanSeat));
  const id = randomUUID();
  const cfg = configFromEnv();
  const advisor = new GameAdvisor(createAdvisor(cfg), cfg);
  const session: Session = {
    id,
    seats,
    adapter: undefined as unknown as EngineAdapter,
    advisor,
    clients: new Map(),
    log: [],
    opening: rollForFirst(seats.map((_, i) => i)),
    tokens: tokenArtResolver(db),
    rolled: false,
    status: "running",
    driving: false,
  };
  session.adapter = await createPhaseAdapter({
    advisor,
    onLog: (seat, text, source) => addLog(session, seat, text, source),
    onDice: (rolls) => sendDice(session, rolls),
  });
  try {
    await session.adapter.newGame({ gameId: id, seats });
  } catch (e) {
    await session.adapter.dispose();
    throw e;
  }
  sessions.set(id, session);
  addLog(session, null, `Game started. LLM advisor: ${cfg.backend}${cfg.model ? ` (${cfg.model})` : ""}.`, "system");
  void drive(session);
  return { id };
}

/** Each game owns an engine worker (hundreds of MB); free it once nobody needs the game. */
async function endSession(s: Session): Promise<void> {
  if (!sessions.delete(s.id)) return;
  clearTimeout(s.idleTimer);
  for (const ws of s.clients.keys()) ws.close();
  await s.adapter.dispose().catch(() => undefined);
  console.log(`[game ${s.id.slice(0, 8)}] closed (${s.status})`);
}

/** Schedules cleanup when the last client leaves: right away for finished games, after IDLE_MS otherwise. */
function maybeEnd(s: Session): void {
  clearTimeout(s.idleTimer);
  if (s.clients.size > 0) return;
  const done = s.status === "over" || s.status === "error";
  // A game with no human seat keeps playing out; it ends when it finishes.
  if (!done && s.driving) return;
  s.idleTimer = setTimeout(() => void endSession(s), done ? 0 : IDLE_MS);
}

function addLog(s: Session, seat: number | null, text: string, source: LogEntry["source"]): void {
  const entry: LogEntry = { seq: s.log.length, seat, text, source };
  s.log.push(entry);
  if (source !== "engine") console.log(`[game ${s.id.slice(0, 8)}] ${seat === null ? "" : `${s.seats[seat]?.name}: `}${text}`);
  if (s.log.length > 2000) s.log.splice(0, s.log.length - 2000);
}

async function broadcast(s: Session): Promise<void> {
  for (const [ws, seat] of s.clients) await sendState(s, ws, seat);
}

function sendDice(s: Session, rolls: DieRoll[]): void {
  s.rolled = true;
  const msg = JSON.stringify({ type: "dice", rolls });
  for (const ws of s.clients.keys()) ws.send(msg);
}

/** Fills in Scryfall token art the engine could not pin to one printing. */
function withTokenArt(s: Session, view: GameView): GameView {
  for (const c of view.cards) {
    if (!c.tokenArt) continue;
    if (c.scryfallId && !s.tokens.has(c.scryfallId)) delete c.scryfallId;
    if (!c.scryfallId) {
      const id = s.tokens.find(c.tokenArt);
      if (id) c.scryfallId = id;
    }
  }
  return view;
}

async function sendState(s: Session, ws: WebSocket, seat: number | null): Promise<void> {
  const view = withTokenArt(s, await s.adapter.view(seat));
  const actions = seat !== null && view.waiting.seat === seat ? await s.adapter.legalActions(seat) : [];
  ws.send(JSON.stringify({ type: "state", view, actions, log: s.log.slice(-100), opening: s.opening }));
}

/** Runs AI seats until the game ends or a human must act. Re-entrant safe. */
async function drive(s: Session): Promise<void> {
  if (s.driving) return;
  s.driving = true;
  try {
    // Only real AI actions, stack resolutions and step changes are shown and paced. Plain priority
    // passes (AI or auto-passed human) resolve without a broadcast, so the "deciding" marker does
    // not flicker around the table.
    let unseen = false;
    let last = "";
    for (;;) {
      const view = await s.adapter.view(null);
      const mark = `${view.turn}|${view.phase}|${view.stack.length}`;
      if (mark !== last) unseen ||= last !== "";
      last = mark;
      if (view.over) {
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
      if (unseen || s.rolled) {
        // Dice animations take about two seconds; let them finish before the next AI move.
        const pause = s.rolled ? Math.max(AI_STEP_MS, 2200) : AI_STEP_MS;
        unseen = false;
        s.rolled = false;
        await broadcast(s);
        if (pause > 0 && s.clients.size > 0) await new Promise((r) => setTimeout(r, pause));
      }
      s.status = "running";
      const step = await s.adapter.stepAi(seat);
      if (!step) {
        addLog(s, seat, "AI could not act; game paused.", "system");
        s.status = "error";
        break;
      }
      if (step === "acted") unseen = true;
    }
  } catch (e) {
    s.status = "error";
    addLog(s, null, `Engine error: ${e instanceof Error ? e.message : String(e)}`, "system");
    console.error(e);
  } finally {
    s.driving = false;
    await broadcast(s).catch(() => undefined);
    maybeEnd(s);
  }
}

export function attachGameSockets(wss: WebSocketServer): void {
  wss.on("connection", (ws) => {
    let session: Session | undefined;
    ws.on("message", async (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as
          | { type: "join"; gameId: string; seat: number | null }
          | { type: "action"; actionId: string };
        if (msg.type === "join") {
          session = sessions.get(msg.gameId);
          if (!session) throw new Error("game not found");
          // Only the human seat can be claimed; anything else is spectator view.
          const seat = msg.seat !== null && session.seats[msg.seat]?.controller === "human" ? msg.seat : null;
          session.clients.set(ws, seat);
          clearTimeout(session.idleTimer);
          await sendState(session, ws, seat);
        } else if (msg.type === "action") {
          if (!session) throw new Error("join a game first");
          const seat = session.clients.get(ws);
          if (seat === null || seat === undefined) throw new Error("spectators can't act");
          await session.adapter.submit(seat, msg.actionId);
          await broadcast(session);
          void drive(session);
        }
      } catch (e) {
        ws.send(JSON.stringify({ type: "error", message: e instanceof Error ? e.message : String(e) }));
        // Resend current state so the client drops any outdated options.
        if (session) await sendState(session, ws, session.clients.get(ws) ?? null).catch(() => undefined);
      }
    });
    ws.on("close", () => {
      if (!session) return;
      session.clients.delete(ws);
      maybeEnd(session);
    });
  });
}
