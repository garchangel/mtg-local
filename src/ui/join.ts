// Join: games running on this server with open player seats (LAN play), and for the host the invite links.
import { Copy, LogIn } from "lucide";
import { api, type LiveGame, type LobbyView } from "../net/api";
import { errorText, h } from "./dom";
import { icon } from "./icons";

/** Returns a cleanup that stops the refresh. */
/** The host's invite links, each with a Copy button. */
export function inviteRows(urls: string[]): HTMLElement[] {
  return [h("h3", {}, "Invite"), h("p", { class: "muted" }, "Share a link with players on your network. It carries the host key."),
    ...urls.map((u) => {
      const btn = h("button", { class: "ghost" }, icon(Copy), "Copy");
      btn.addEventListener("click", () => void navigator.clipboard.writeText(u).then(() => (btn.lastChild!.textContent = "Copied")));
      return h("div", { class: "invite-row" }, h("code", {}, u), btn);
    })];
}

export async function joinScreen(root: HTMLElement): Promise<() => void> {
  const invite = h("section", { class: "invite" });
  const waiting = h("section");
  const list = h("section");
  root.replaceChildren(h("div", { class: "page" },
    h("div", { class: "page-head" }, h("div", {}, h("h2", {}, "Join a game"),
      h("p", {}, "Take an open player seat in a game on this server. AI plays the other seats."))),
    invite, waiting, list));

  // Only the host machine may read the invite links, so this also says whether seat 1 (the host's) is ours to take.
  const lan = await api.lan().catch(() => null);
  const isHost = lan !== null;
  if (lan?.urls.length) invite.replaceChildren(...inviteRows(lan.urls));

  // Lobbies: games still waiting for their players, where each guest picks a deck (src/ui/lobby.ts).
  const paintLobbies = (lobbies: LobbyView[]) => {
    waiting.replaceChildren(...(!lobbies.length ? [] : [h("h3", {}, "Waiting to start"), h("table", { class: "join-list" },
      h("tr", {}, h("th", {}, "Players"), h("th", {})),
      ...lobbies.map((l) => {
        const open = l.seats.flatMap((s, i) => s.human && !s.host && !s.taken ? [i] : []);
        return h("tr", {},
          h("td", {}, l.seats.map((s) => `${s.name}${s.human ? "" : " (AI)"}: ${s.human && !s.host ? (s.taken ? s.deck : "open seat") : s.deck}`).join(", ")),
          h("td", {}, ...(isHost
            ? [h("button", { class: "primary", onclick: () => (location.hash = `lobby/${l.id}`) }, icon(LogIn), "Open lobby")]
            : open.length
              ? open.map((i) => h("button", { class: "primary", onclick: () => (location.hash = `lobby/${l.id}/${i}`) }, icon(LogIn), `Take seat ${i + 1}`))
              : [h("span", { class: "muted" }, "Every seat is taken.")])));
      }))]));
  };

  const paint = (games: LiveGame[]) => {
    if (!games.length) {
      list.replaceChildren(waiting.childElementCount ? "" : h("div", { class: "empty" }, "No games yet. The host sets a seat to Player in New game and opens a lobby."));
      return;
    }
    list.replaceChildren(h("h3", {}, "Running"), h("table", { class: "join-list" },
      h("tr", {}, h("th", {}, "Players"), h("th", {})),
      ...games.map((g) => {
        const open = g.players.flatMap((p, i) => p.human && !p.taken && (isHost || !p.host) ? [i] : []);
        return h("tr", {},
          h("td", {}, g.players.map((p) => `${p.name}${p.human ? "" : " (AI)"}: ${p.deck}`).join(", ")),
          h("td", {}, ...(open.length
            ? open.map((i) => h("button", { class: "primary", onclick: () => (location.hash = `game/${g.id}/${i}`) }, icon(LogIn), `Take seat ${i + 1}`))
            : [h("span", { class: "muted" }, "No open seats: every player seat is taken or played by AI.")])));
      })));
  };
  const refresh = () => Promise.all([api.lobbies(), api.liveGames()])
    .then(([lobbies, games]) => (paintLobbies(lobbies), paint(games)))
    .catch((e) => list.replaceChildren(h("div", { class: "empty" }, errorText(e))));
  await refresh();
  const timer = setInterval(() => void refresh(), 3000);
  return () => clearInterval(timer);
}
