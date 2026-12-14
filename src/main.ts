// App shell: top bar with tabs for decks, precons, new game, and the game screen.
import "./style.css";
import { Crown, Layers, LogIn, Package, Swords } from "lucide";
import { decksScreen } from "./ui/decks";
import { preconsScreen } from "./ui/precons";
import { newGameScreen } from "./ui/new-game";
import { gameScreen } from "./ui/game";
import { joinScreen } from "./ui/join";
import { lobbyScreen } from "./ui/lobby";
import { h } from "./ui/dom";
import { icon } from "./ui/icons";

const main = h("main");
let cleanup: (() => void) | null = null;
/** Bumped on every route; a screen that finishes loading after the user left is closed at once. */
let routeId = 0;

const tabs = [
  { key: "decks", label: "Decks", icon: Layers },
  { key: "precons", label: "Precons", icon: Package },
  { key: "new", label: "New game", icon: Swords },
  { key: "join", label: "Join", icon: LogIn },
] as const;

function nav(active: string, inGame: boolean): HTMLElement {
  return h("nav", { class: "top" },
    h("a", { class: "brand", href: "#decks" }, icon(Crown), "Commander Sim"),
    ...tabs.map((t) => h("a", { class: `tab${t.key === active ? " active" : ""}`, href: `#${t.key}` }, icon(t.icon), t.label)),
    h("span", { class: "spacer" }),
    inGame ? h("span", { class: "crumb" }, "Game in progress. Leaving keeps it running on the server.") : null);
}

async function route(): Promise<void> {
  const my = ++routeId;
  cleanup?.();
  cleanup = null;
  const hash = location.hash.slice(1) || "decks";
  const game = /^game\/([\w-]+)(?:\/(\d+|watch))?$/.exec(hash);
  const newGame = /^new(?:\/(\d+))?$/.exec(hash);
  const lobby = /^lobby\/([0-9a-f-]{36})(?:\/(\d+))?$/.exec(hash);
  document.body.replaceChildren(nav(game ? "" : newGame ? "new" : lobby ? "join" : hash, !!game), main);
  main.replaceChildren();
  if (game) {
    const seat = game[2] === undefined || game[2] === "watch" ? null : Number(game[2]);
    const close = await gameScreen(main, game[1]!, seat);
    if (my === routeId) cleanup = close;
    else close();
  } else if (lobby) {
    const close = await lobbyScreen(main, lobby[1]!, lobby[2] === undefined ? null : Number(lobby[2]));
    if (my === routeId) cleanup = close;
    else close();
  } else if (hash === "join") {
    const close = await joinScreen(main);
    if (my === routeId) cleanup = close;
    else close();
  } else if (hash === "precons") await preconsScreen(main);
  else if (newGame) {
    const deck = newGame[1] === undefined ? undefined : Number(newGame[1]);
    await newGameScreen(main, (id, seat) => (location.hash = `game/${id}/${seat ?? "watch"}`), deck);
  } else await decksScreen(main);
}

// A screen that fails to load says so, instead of leaving a blank page.
const show = () => route().catch((e: unknown) => main.replaceChildren(h("div", { class: "page" },
  h("div", { class: "empty" }, `This screen failed to load: ${e instanceof Error ? e.message : String(e)}. `, h("a", { href: "#join" }, "Back to Join")))));
window.addEventListener("hashchange", () => void show());
void show();
