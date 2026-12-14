// Lobby: a game with Player seats waits here for its players (server/lobby.ts). The host sees who has
// joined with what deck and starts the game; a guest picks a deck and says ready (guestLobby).
import { Check, Play, Plus, X } from "lucide";
import { api, type LobbyView } from "../net/api";
import { errorText, h } from "./dom";
import { icon } from "./icons";
import { inviteRows } from "./join";
import { newToken } from "../net/token";

const POLL_MS = 2000;
const RETRYING = "Connection lost, retrying...";

export async function lobbyScreen(root: HTMLElement, id: string, seat: number | null): Promise<() => void> {
  return seat === null ? hostLobby(root, id) : guestLobby(root, id, seat);
}

/** The lobby is gone (closed, or the server restarted): say so, with the way back. */
function gone(root: HTMLElement, message: string, back: string, label: string): void {
  root.replaceChildren(h("div", { class: "page" }, h("div", { class: "empty" }, message, " ", h("a", { href: back }, label))));
}

function seatStatus(s: LobbyView["seats"][number]): string {
  if (!s.human) return "AI";
  if (s.host) return "Host";
  return !s.taken ? "Waiting for a player" : s.ready ? "Ready" : "Choosing a deck";
}

function seatTable(v: LobbyView): HTMLElement {
  return h("table", { class: "join-list" },
    h("tr", {}, h("th", {}, "Seat"), h("th", {}, "Deck"), h("th", {}, "Status")),
    ...v.seats.map((s) => h("tr", { class: s.mine ? "mine" : "" }, h("td", {}, s.name), h("td", {}, s.deck), h("td", {}, seatStatus(s)))));
}

async function hostLobby(root: HTMLElement, id: string): Promise<() => void> {
  const invite = h("section", { class: "invite" });
  const seats = h("section");
  const status = h("span", { class: "muted", "aria-live": "polite" });
  const start = h("button", { class: "primary lg", disabled: true }, icon(Play), "Start game");
  const close = h("button", { class: "ghost" }, icon(X), "Close lobby");
  root.replaceChildren(h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", {}, h("h2", {}, "Lobby"),
      h("p", {}, "Friends take a seat from their Join screen, pick a deck and press Ready. Start when everyone is ready."))),
    invite, seats, h("div", { class: "start-row" }, start, close, status)));
  void api.lan().then(({ urls }) => urls.length && invite.replaceChildren(...inviteRows(urls))).catch(() => undefined);

  let timer: ReturnType<typeof setInterval> | undefined;
  let stopped = false;
  const stop = () => (stopped = true, clearInterval(timer));
  const refresh = async () => {
    try {
      const v = await api.lobby(id);
      if (v.gameId) return void (stop(), (location.hash = `game/${v.gameId}/0`));
      if (status.textContent === RETRYING) status.textContent = "";
      seats.replaceChildren(seatTable(v));
      start.disabled = !v.seats.every((s) => !s.human || s.ready);
    } catch (e) {
      // A dropped connection keeps trying, so the lobby doesn't time out; a refusal (lobby gone) ends the screen.
      if (e instanceof TypeError) return void (status.textContent = RETRYING);
      stop();
      gone(root, errorText(e), "#new", "Back to New game");
    }
  };
  start.addEventListener("click", async () => {
    start.disabled = true;
    status.textContent = "Shuffling up...";
    try {
      const g = await api.startLobby(id);
      stop();
      location.hash = `game/${g.id}/0`;
    } catch (e) {
      status.textContent = errorText(e);
      start.disabled = false;
    }
  });
  close.addEventListener("click", async () => {
    stop();
    await api.closeLobby(id).catch(() => undefined);
    location.hash = "new";
  });
  await refresh();
  // The first poll may already have left (game started, lobby gone).
  if (!stopped) timer = setInterval(() => void refresh(), POLL_MS);
  return stop;
}

/** This tab's claim on a seat; kept in sessionStorage so a reload keeps the seat. */
function tokenFor(id: string): string {
  const key = `lobby:${id}`;
  const held = sessionStorage.getItem(key);
  if (held) return held;
  const t = newToken();
  sessionStorage.setItem(key, t);
  return t;
}

async function guestLobby(root: HTMLElement, id: string, seat: number): Promise<() => void> {
  const token = tokenFor(id);
  const deck = h("select", { "aria-label": "Your deck" });
  const ready = h("button", { class: "primary lg" }, icon(Check), "Ready");
  const leaveBtn = h("button", { class: "ghost" }, icon(X), "Leave");
  // A new tab, so this one keeps the seat: the lease outlasts a paused tab, and it checks in again on return.
  const add = h("a", { class: "btn ghost", href: "#decks", target: "_blank", rel: "noopener" }, icon(Plus), "Add a deck");
  const seats = h("section");
  const status = h("span", { class: "muted", "aria-live": "polite" });
  root.replaceChildren(h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", {}, h("h2", {}, `Lobby: seat ${seat + 1}`),
      h("p", {}, "Pick your deck and press Ready. The game starts when the host starts it."))),
    h("div", { class: "start-row" }, h("label", {}, "Your deck ", deck), add),
    seats, h("div", { class: "start-row" }, ready, leaveBtn, status)));

  let timer: ReturnType<typeof setInterval> | undefined;
  let stopped = false;
  let isReady = false;
  /** Fetch the library again: at first, and when the guest comes back to this tab (after Add a deck). */
  let reloadDecks = true;
  /** Library decks as options, never rebuilt under an open menu; a picked deck since deleted shows as such. */
  const fillDecks = async (current: number, currentName: string) => {
    if (document.activeElement === deck) return;
    if (reloadDecks) {
      const ds = await api.decks().catch(() => null);
      if (ds) {
        reloadDecks = false;
        deck.replaceChildren(...ds.map((d) => h("option", { value: d.id }, d.name)));
      }
    }
    deck.querySelector("option[data-gone]")?.remove();
    if (!Array.from(deck.options).some((o) => o.value === String(current))) {
      deck.prepend(h("option", { value: current, "data-gone": "", disabled: true }, `${currentName}: pick another deck`));
    }
    deck.value = String(current);
  };
  // Back from another tab or app: phones pause this one, so check in at once and pick up new decks.
  const onVisible = () => {
    if (document.visibilityState !== "visible") return;
    reloadDecks = true;
    void poll();
  };
  // Closing the tab gives the seat up at once rather than after the lease (a reload takes it straight back).
  const onHide = () => void navigator.sendBeacon(`/api/lobbies/${id}/leave`, new Blob([JSON.stringify({ token })], { type: "text/plain" }));
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("pagehide", onHide);
  const stop = () => {
    stopped = true;
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("pagehide", onHide);
  };
  const show = (v: LobbyView) => {
    if (v.gameId) return void (stop(), (location.hash = `game/${v.gameId}/${seat}`));
    const me = v.seats[seat]!;
    isReady = me.ready;
    ready.lastChild!.textContent = isReady ? "Not ready" : "Ready";
    seats.replaceChildren(seatTable(v));
    void fillDecks(me.deckId, me.deck);
  };
  const poll = async () => {
    try {
      show(await api.holdSeat(id, { seat, token }));
      status.textContent = "";
    } catch (e) {
      // A dropped connection keeps trying; a refusal (seat taken, lobby closed) ends the screen.
      if (e instanceof TypeError) return void (status.textContent = RETRYING);
      stop();
      gone(root, errorText(e), "#join", "Back to Join");
    }
  };
  const change = async (c: { deckId?: number; ready?: boolean }) => {
    try {
      show(await api.holdSeat(id, { seat, token, ...c }));
      status.textContent = "";
    } catch (e) {
      status.textContent = errorText(e);
    }
  };
  deck.addEventListener("change", () => void change({ deckId: Number(deck.value) }));
  ready.addEventListener("click", () => void change({ ready: !isReady }));
  leaveBtn.addEventListener("click", async () => {
    stop();
    await api.leaveLobby(id, token).catch(() => undefined);
    location.hash = "join";
  });
  await poll();
  // The first poll may already have left (game started, lobby gone).
  if (!stopped) timer = setInterval(() => void poll(), POLL_MS);
  // Leaving this screen in the app (say for the Decks tab) gives the seat up, so Join can offer it straight
  // back; otherwise this tab's own seat would look taken for the whole lease. Not after the game started.
  return () => {
    if (!stopped) void api.leaveLobby(id, token).catch(() => undefined);
    stop();
  };
}
