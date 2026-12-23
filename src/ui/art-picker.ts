// "Choose art" in the deck editor: the deck's cards, then every printing of the clicked one (docs/adr/0019).
import { api, imageUrl, type DeckCardRow, type Printing } from "../net/api";
import { errorText, h } from "./dom";

/** `onClose`: refresh what shows the art (deck tiles show the commander's). */
export function openArtPicker(deckId: number, onClose: () => void): void {
  const title = h("h2", {});
  const back = h("button", { class: "ghost hidden" }, "Back");
  const body = h("div", { class: "art-body" });
  const close = () => { overlay.remove(); removeEventListener("keydown", onKey); onClose(); };
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
  const overlay = h("div", { class: "pile-overlay", role: "dialog", "aria-label": "Choose card art" },
    h("div", { class: "pile-panel" },
      h("div", { class: "pile-head" }, title, h("div", { class: "row" }, back, h("button", { class: "ghost", onclick: close }, "Close"))),
      body));
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
  addEventListener("keydown", onKey);
  document.body.append(overlay);

  const choice = (img: string | null, alt: string, caption: (Node | string)[], on: boolean, pick: () => void) =>
    h("div", { class: "art-choice" },
      h("button", { class: `pile-card pick${on ? " on" : ""}`, "aria-label": alt, title: alt, onclick: pick },
        img ? h("img", { src: imageUrl(img, "small"), alt, loading: "lazy" }) : h("span", {}, alt)),
      h("div", { class: "small" }, ...caption));

  const showDeck = async () => {
    title.textContent = "Choose art: pick a card";
    back.classList.add("hidden");
    body.replaceChildren(h("p", { class: "muted" }, "Loading..."));
    try {
      const { deck } = await api.deck(deckId);
      const cards = deck.cards.filter((c) => c.board !== "maybe");
      body.replaceChildren(h("div", { class: "pile-grid" }, ...cards.map((c) =>
        choice(c.image, c.name, [c.name, c.chosen ? h("span", { class: "muted" }, " (your pick)") : ""], c.chosen, () => void showCard(c)))));
    } catch (e) {
      body.replaceChildren(h("p", { class: "bad" }, errorText(e)));
    }
  };

  const showCard = async (c: DeckCardRow) => {
    title.textContent = `Choose art: ${c.name}`;
    back.classList.remove("hidden");
    back.onclick = () => void showDeck();
    body.replaceChildren(h("p", { class: "muted" }, "Loading printings from Scryfall..."));
    const pick = async (printing: string | null) => {
      try {
        await api.setArt(deckId, c.oracleId, printing);
        await showDeck();
      } catch (e) {
        body.prepend(h("p", { class: "bad" }, errorText(e)));
      }
    };
    try {
      const list: Printing[] = await api.printings(c.oracleId);
      const label = (p: Printing) => `${p.setName} #${p.number}${p.released ? `, ${p.released.slice(0, 4)}` : ""}`;
      body.replaceChildren(
        h("div", { class: "row art-tools" },
          h("button", { class: "ghost", disabled: !c.chosen, onclick: () => void pick(null) }, "Default art"),
          h("span", { class: "muted small" }, "Printings marked \"hard to read\" are skipped unless you pick them.")),
        h("div", { class: "pile-grid" }, ...list.map((p) => choice(p.id, label(p),
          [label(p), p.hardToRead ? h("span", { class: "warn" }, " hard to read") : ""], c.chosen && c.image === p.id, () => void pick(p.id)))));
    } catch (e) {
      body.replaceChildren(h("p", { class: "bad" }, `Could not load printings: ${errorText(e)}`));
    }
  };

  void showDeck();
}
