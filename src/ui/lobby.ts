// Lobby: a game with Player seats waits here for its players (server/lobby.ts). The host sees who has
// joined with what deck and starts the game; a guest picks a deck and says ready (guestLobby).
import { Play, X } from "lucide";
import { api, type LobbyView } from "../net/api";
import { errorText, h } from "./dom";
import { icon } from "./icons";
import { inviteRows } from "./join";

const POLL_MS = 2000;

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
  const stop = () => clearInterval(timer);
  const refresh = async () => {
    try {
      const v = await api.lobby(id);
      if (v.gameId) return void (stop(), (location.hash = `game/${v.gameId}/0`));
      seats.replaceChildren(seatTable(v));
      start.disabled = !v.seats.every((s) => !s.human || s.ready);
    } catch (e) {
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
  timer = setInterval(() => void refresh(), POLL_MS);
  return stop;
}

async function guestLobby(root: HTMLElement, id: string, seat: number): Promise<() => void> {
  gone(root, `Seat ${seat + 1}: guest lobby comes next.`, "#join", "Back to Join");
  void id;
  return () => undefined;
}
