// Local API + WebSocket server. Vite proxies /api and /ws here in dev.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { WebSocketServer } from "ws";
import { ALLOWED_ORIGINS, PORT } from "./config.ts";
import { networkInterfaces } from "node:os";
import { HOST_KEY, isLoopback, KEY_COOKIE, LAN, lanAllowed, lanOrigins, sameSite } from "./lan.ts";
import { CLIENT_DIR, serveClient } from "./static.ts";
import { existsSync } from "node:fs";
import { getDb } from "./db.ts";
import { logError } from "./log.ts";
import { createLookup } from "./cards/lookup.ts";
import { contentType, getImage, SIZES, type ImageSize } from "./cards/images.ts";
import { parseDeckText, resolve } from "./decks/parse.ts";
import { inferCommander, validateDeck, type DeckCard } from "./decks/validate.ts";
import { deleteDeck, getDeck, listDecks, saveDeck, setArt, toDeckCards, type DeckRow } from "./decks/repo.ts";
import { fillReadablePrintings, knownPrinting, listPrintings } from "./cards/printings.ts";
import { deckTokens } from "./decks/tokens.ts";
import { fetchPrecon, fillMissingCards, listPrecons, mtgjsonToRows } from "./decks/precons.ts";
import { aiChoices, attachGameSockets, closeLobby, createGame, deckProblem, listGames, liveGames, lobbyById, lobbyList, lobbyViewOf, openLobbyFor, rematch, startLobby } from "./games.ts";
import { hold, leave, type GameSetup } from "./lobby.ts";
import { fetchArchidekt } from "./decks/archidekt.ts";
import { edhrecSuggestions, spellbookCombos } from "./suggest/index.ts";
import { estimateBracket } from "./engine/phase.ts";
import { HttpError } from "./http-error.ts";

const db = getDb();
/** Bracket estimates per deck id (each spins up an engine worker); dropped when the deck is edited. */
const brackets = new Map<number, Promise<unknown>>();
const lookup = createLookup(db);

async function readJson<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 2_000_000) throw new HttpError(413, "body too large");
    chunks.push(c as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as T;
  } catch {
    throw new HttpError(400, "invalid JSON");
  }
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function previewDeck(text: string) {
  const parsed = parseDeckText(text);
  const { resolved, unresolved } = resolve(parsed, lookup);
  const cards: DeckCard[] = [...resolved].sort((a, b) => a.line - b.line).map((r) => ({ card: r.card, qty: r.qty, board: r.board }));
  // Moxfield's plain-text export is one flat list with the commander first.
  const inferred = inferCommander(cards);
  const rows: DeckRow[] = cards.map((c) => ({
    oracleId: c.card.oracleId,
    name: c.card.name,
    printing: c.card.scryfallId,
    board: c.board,
    qty: c.qty,
  }));
  return {
    rows,
    unresolved: unresolved.map((u) => ({ line: u.line, name: u.name, problem: u.problem })),
    ignored: parsed.ignored,
    inferredCommander: parsed.inferredCommander || inferred,
    validation: validateDeck(cards),
  };
}

function validateStored(id: number) {
  const deck = getDeck(db, id);
  if (!deck) throw new HttpError(404, "deck not found");
  const { cards, missing } = toDeckCards(deck, lookup);
  return { deck, validation: validateDeck(cards), missing };
}

type Handler = (req: IncomingMessage, res: ServerResponse, m: RegExpMatchArray) => Promise<void>;
const routes: [string, RegExp, Handler][] = [
  ["GET", /^\/api\/health$/, async (_q, res) => send(res, 200, { ok: true })],

  ["GET", /^\/api\/img\/([0-9a-f-]{36})\/(\w+)(?:\/(\d))?$/, async (_q, res, m) => {
    const size = m[2] as ImageSize;
    if (!SIZES.includes(size)) throw new HttpError(400, "bad size");
    const img = await getImage(db, m[1]!, size, Number(m[3] ?? 0));
    if (!img) throw new HttpError(404, "no image");
    res.writeHead(200, { "Content-Type": contentType(size), "Cache-Control": "public, max-age=604800" });
    res.end(img);
  }],

  ["GET", /^\/api\/decks$/, async (_q, res) => send(res, 200, listDecks(db))],
  ["POST", /^\/api\/decks\/parse$/, async (req, res) => {
    const { text } = await readJson<{ text: string }>(req);
    send(res, 200, previewDeck(String(text ?? "")));
  }],
  ["POST", /^\/api\/decks$/, async (req, res) => {
    const { name, text } = await readJson<{ name: string; text: string }>(req);
    if (!name?.trim()) throw new HttpError(400, "name required");
    const p = previewDeck(String(text ?? ""));
    if (p.unresolved.length) return send(res, 422, { error: "unresolved cards", ...p });
    const id = saveDeck(db, name.trim(), p.rows);
    void fillReadablePrintings(db);
    send(res, 201, { id, validation: p.validation });
  }],
  ["GET", /^\/api\/decks\/(\d+)$/, async (_q, res, m) => send(res, 200, validateStored(Number(m[1])))],
  ["PUT", /^\/api\/decks\/(\d+)$/, async (req, res, m) => {
    const { name, text } = await readJson<{ name: string; text: string }>(req);
    if (!name?.trim()) throw new HttpError(400, "name required");
    if (!getDeck(db, Number(m[1]))) throw new HttpError(404, "deck not found");
    const p = previewDeck(String(text ?? ""));
    if (p.unresolved.length) return send(res, 422, { error: "unresolved cards", ...p });
    saveDeck(db, name.trim(), p.rows, null, Number(m[1]));
    void fillReadablePrintings(db);
    brackets.delete(Number(m[1]));
    send(res, 200, { id: Number(m[1]), validation: p.validation });
  }],
  ["GET", /^\/api\/cards\/([0-9a-f-]{36})\/printings$/, async (_q, res, m) => send(res, 200, await listPrintings(db, m[1]!))],
  ["GET", /^\/api\/decks\/(\d+)\/tokens$/, async (_q, res, m) => {
    if (!getDeck(db, Number(m[1]))) throw new HttpError(404, "deck not found");
    send(res, 200, deckTokens(db, Number(m[1])));
  }],
  // The player's art pick for one card (or token it makes) in a deck; printing null goes back to the default (docs/adr/0019).
  ["PUT", /^\/api\/decks\/(\d+)\/art$/, async (req, res, m) => {
    const { oracleId, printing } = await readJson<{ oracleId: string; printing: string | null }>(req);
    const deck = getDeck(db, Number(m[1]));
    if (!deck) throw new HttpError(404, "deck not found");
    if (!deck.cards.some((c) => c.oracleId === oracleId) && !deckTokens(db, deck.id).some((t) => t.oracleId === oracleId)) {
      throw new HttpError(400, "that card is not in this deck");
    }
    if (printing !== null && (typeof printing !== "string" || !knownPrinting(db, oracleId, printing))) throw new HttpError(400, "unknown printing for this card");
    setArt(db, Number(m[1]), oracleId, printing);
    send(res, 204, null);
  }],
  ["POST", /^\/api\/decks\/archidekt$/, async (req, res) => {
    const { link } = await readJson<{ link: string }>(req);
    send(res, 200, await fetchArchidekt(db, String(link ?? "")).catch((e: Error) => { throw new HttpError(400, e.message); }));
  }],
  ["GET", /^\/api\/decks\/(\d+)\/suggestions$/, async (_q, res, m) => {
    const deck = getDeck(db, Number(m[1]));
    if (!deck) throw new HttpError(404, "deck not found");
    const commanders = deck.cards.filter((c) => c.board === "commander").map((c) => c.name);
    const main = deck.cards.filter((c) => c.board === "main").map((c) => c.name);
    if (!commanders.length) throw new HttpError(400, "the deck has no commander");
    const have = new Set([...commanders, ...main].map((n) => n.toLowerCase()));
    // Each source fails on its own; one being down should not hide the other.
    const [cards, combos] = await Promise.allSettled([edhrecSuggestions(db, commanders[0]!, have), spellbookCombos(db, commanders, main)]);
    send(res, 200, {
      cards: cards.status === "fulfilled" ? cards.value : null,
      combos: combos.status === "fulfilled" ? combos.value : null,
      errors: [cards, combos].flatMap((r) => (r.status === "rejected" ? [String(r.reason?.message ?? r.reason)] : [])),
    });
  }],
  ["GET", /^\/api\/decks\/(\d+)\/bracket$/, async (_q, res, m) => {
    const id = Number(m[1]);
    const deck = getDeck(db, id);
    if (!deck) throw new HttpError(404, "deck not found");
    if (!brackets.has(id)) {
      const names = (b: string) => deck.cards.filter((c) => c.board === b).flatMap((c) => Array<string>(c.qty).fill(c.name));
      brackets.set(id, estimateBracket(names("commander"), names("main")).catch((e) => { brackets.delete(id); throw e; }));
    }
    send(res, 200, await brackets.get(id));
  }],
  ["DELETE", /^\/api\/decks\/(\d+)$/, async (_q, res, m) => {
    if (!deleteDeck(db, Number(m[1]))) throw new HttpError(404, "deck not found");
    brackets.delete(Number(m[1]));
    send(res, 204, null);
  }],

  ["GET", /^\/api\/precons$/, async (_q, res) => {
    const precons = await listPrecons(db);
    const imported = new Set(listDecks(db).map((d) => d.notes).filter(Boolean));
    send(res, 200, precons.map((p) => ({ ...p, imported: imported.has(`precon:${p.fileName}`) })));
  }],
  ["POST", /^\/api\/precons\/(\w+)\/import$/, async (_q, res, m) => {
    const fileName = m[1]!;
    const existing = listDecks(db).find((d) => d.notes === `precon:${fileName}`);
    if (existing) return send(res, 200, { id: existing.id, existing: true });
    const deck = await fetchPrecon(db, fileName);
    const { rows, missing: unmapped } = mtgjsonToRows(deck);
    // Newer than this install's card data: fetch just those cards so the deck imports whole.
    await fillMissingCards(db, rows).catch((e: unknown) => logError("precon card fetch failed", e));
    const id = saveDeck(db, `${deck.name} (${deck.code})`, rows, `precon:${fileName}`);
    void fillReadablePrintings(db);
    send(res, 201, { id, unmapped, ...validateStored(id) });
  }],

  ["GET", /^\/api\/ai-choices$/, async (_q, res) => send(res, 200, await aiChoices())],
  ["POST", /^\/api\/games$/, async (req, res) => {
    // A guest could only watch a game it starts, and guests never spectate.
    hostOnly(req, "Only the host starts new games. Join one from Join.");
    const body = await readJson<Parameters<typeof createGame>[2]>(req);
    send(res, 201, await createGame(db, lookup, body));
  }],
  ["GET", /^\/api\/games$/, async (_q, res) => send(res, 200, listGames(db))],
  ["GET", /^\/api\/games\/live$/, async (_q, res) => send(res, 200, liveGames())],
  ["GET", /^\/api\/lan$/, async (q, res) => {
    if (!isLoopback(q.socket.remoteAddress)) throw new HttpError(403, "only the host can see invite links");
    send(res, 200, { urls: LAN ? inviteUrls() : [] });
  }],

  // Lobbies (server/lobby.ts): the host opens, starts and closes one; guests hold a seat by polling.
  ["POST", /^\/api\/lobbies$/, async (req, res) => {
    hostOnly(req, "Only the host opens a lobby.");
    send(res, 201, openLobbyFor(db, await readJson<GameSetup>(req)));
  }],
  ["GET", /^\/api\/lobbies$/, async (_q, res) => send(res, 200, lobbyList(db))],
  ["GET", /^\/api\/lobbies\/([0-9a-f-]{36})$/, async (req, res, m) => {
    hostOnly(req, "Only the host sees a lobby this way.");
    const l = lobbyById(m[1]!);
    l.hostSeenAt = Date.now();
    send(res, 200, lobbyViewOf(db, l));
  }],
  ["POST", /^\/api\/lobbies\/([0-9a-f-]{36})\/seat$/, async (req, res, m) => {
    const b = await readJson<{ seat: number; token: string; deckId?: number; ready?: boolean }>(req);
    if (!Number.isInteger(b.seat) || typeof b.token !== "string" || b.token.length < 16 || b.token.length > 100
      || (b.deckId !== undefined && !Number.isInteger(b.deckId)) || (b.ready !== undefined && typeof b.ready !== "boolean")) {
      throw new HttpError(400, "malformed seat request");
    }
    const problem = b.deckId === undefined ? null : deckProblem(db, b.deckId);
    if (problem) throw new HttpError(400, problem);
    const l = lobbyById(m[1]!);
    hold(l, b.seat, b.token, Date.now(), { ...(b.deckId !== undefined ? { deckId: b.deckId } : {}), ...(b.ready !== undefined ? { ready: b.ready } : {}) });
    send(res, 200, lobbyViewOf(db, l, b.token));
  }],
  ["POST", /^\/api\/lobbies\/([0-9a-f-]{36})\/leave$/, async (req, res, m) => {
    const { token } = await readJson<{ token: string }>(req);
    leave(lobbyById(m[1]!), String(token ?? ""));
    send(res, 204, null);
  }],
  ["POST", /^\/api\/lobbies\/([0-9a-f-]{36})\/start$/, async (req, res, m) => {
    hostOnly(req, "Only the host starts the game.");
    send(res, 201, await startLobby(db, lookup, m[1]!));
  }],
  ["DELETE", /^\/api\/lobbies\/([0-9a-f-]{36})$/, async (req, res, m) => {
    hostOnly(req, "Only the host closes a lobby.");
    closeLobby(m[1]!);
    send(res, 204, null);
  }],
  ["POST", /^\/api\/games\/([0-9a-f-]{36})\/rematch$/, async (q, res, m) => send(res, 201, await rematch(db, lookup, m[1]!, isLoopback(q.socket.remoteAddress)))],
];

/** This machine's network origins, read per request so a new address (Wi-Fi joined late, DHCP) works at once. */
function lanNow(): string[] {
  return LAN ? lanOrigins(PORT, networkInterfaces()) : [];
}

/** Refuses a request from another machine: some actions belong to the host. */
function hostOnly(req: IncomingMessage, message: string): void {
  if (!isLoopback(req.socket.remoteAddress)) throw new HttpError(403, message);
}

/** Links that let another machine on the network in: they carry the host key. */
function inviteUrls(): string[] {
  return lanNow().map((o) => `${o}/?key=${HOST_KEY}`);
}

/** Origins allowed to call the API: the configured ones plus, in LAN mode, this machine's addresses now. */
function origins(): string[] {
  return [...ALLOWED_ORIGINS, ...lanNow()];
}

function requestAllowed(req: IncomingMessage): boolean {
  return sameSite(req.headers, origins()) && lanAllowed(req);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  try {
    // An invite link (?key=) sets the key cookie once, then drops the key from the address bar.
    if (LAN && req.method === "GET" && url.searchParams.get("key") === HOST_KEY && sameSite({ host: req.headers.host }, origins())) {
      res.writeHead(302, { "Set-Cookie": `${KEY_COOKIE}=${HOST_KEY}; HttpOnly; SameSite=Lax; Path=/`, Location: "/#join" });
      return void res.end();
    }
    if (!lanAllowed(req)) throw new HttpError(403, "host key needed: open the invite link from the host");
    if (!requestAllowed(req)) throw new HttpError(403, "origin not allowed");
    for (const [method, re, handler] of routes) {
      const m = url.pathname.match(re);
      if (m && req.method === method) return await handler(req, res, m);
    }
    if (req.method === "GET" && !url.pathname.startsWith("/api/") && (await serveClient(url.pathname, res))) return;
    throw new HttpError(404, "not found");
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) logError("request failed", e, { "http.request.method": req.method, "url.path": url.pathname });
    if (!res.headersSent) send(res, status, { error: e instanceof Error ? e.message : String(e) });
  }
});

attachGameSockets(new WebSocketServer({ server, path: "/ws", verifyClient: ({ req }: { req: IncomingMessage }) => requestAllowed(req) }));

// Loopback only unless LAN mode is on; then other machines need the host key (server/lan.ts).
server.listen(PORT, LAN ? "0.0.0.0" : "127.0.0.1", () => {
  console.log(`API on http://127.0.0.1:${PORT}${existsSync(CLIENT_DIR) ? ` (app: open http://commander.localhost:${PORT})` : ""}`);
  if (LAN) for (const u of inviteUrls()) console.log(`LAN invite: ${u}`);
  void fillReadablePrintings(db);
});
