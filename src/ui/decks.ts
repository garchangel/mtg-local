import { Check, CircleAlert, CircleCheck, Download, Images, Lightbulb, Pencil, Plus, Swords, Trash2 } from "lucide";
import { api, BRACKET_NAME, BRACKET_NUMBER, deckText, imageUrl, type Combo, type DeckSummary, type ParsePreview } from "../net/api";
import { errorText, h, pips } from "./dom";
import { DECK_SORTS, listDecks, type DeckSort } from "./deck-list";
import { icon } from "./icons";
import { openArtPicker } from "./art-picker";

export async function decksScreen(root: HTMLElement): Promise<void> {
  const grid = h("div", { class: "grid" });
  const name = h("input", { id: "deck-name", placeholder: "e.g. Atraxa Superfriends" });
  const text = h("textarea", {
    id: "deck-text",
    rows: 14,
    placeholder: "1 Atraxa, Praetors' Voice *CMDR*\n1 Sol Ring\n1 Command Tower\n...",
  });
  const preview = h("div", { class: "preview", "aria-live": "polite" });
  const save = h("button", { class: "primary lg" }, icon(Plus), "Save deck");
  const cancelEdit = h("button", { class: "ghost hidden" }, "Cancel edit");
  // Art picks save at once and survive the list edit (docs/adr/0019).
  const chooseArt = h("button", { class: "ghost hidden", title: "Pick the printing each card shows" }, icon(Images), "Choose art");
  chooseArt.addEventListener("click", () => { if (editing !== null) openArtPicker(editing, () => void refresh()); });
  const formTitle = h("h3", { style: "margin-bottom:14px" }, "Add a deck");
  const link = h("input", { id: "deck-link", placeholder: "https://archidekt.com/decks/..." });
  const fetchBtn = h("button", {}, icon(Download), "Fetch");
  const details = h("section", { class: "panel deck-details hidden", "aria-live": "polite" });
  /** The deck being edited; null when adding a new one. */
  let editing: number | null = null;
  let timer: number | undefined;

  const setEditing = (id: number | null) => {
    editing = id;
    formTitle.textContent = id === null ? "Add a deck" : "Edit deck";
    save.replaceChildren(icon(Plus), id === null ? "Save deck" : "Update deck");
    cancelEdit.classList.toggle("hidden", id === null);
    chooseArt.classList.toggle("hidden", id === null);
    if (id === null) { name.value = ""; text.value = ""; preview.replaceChildren(); }
  };
  cancelEdit.addEventListener("click", () => setEditing(null));
  const fill = (n: string, t: string) => {
    name.value = n;
    text.value = t;
    text.dispatchEvent(new Event("input"));
  };
  fetchBtn.addEventListener("click", async () => {
    fetchBtn.disabled = true;
    try {
      const d = await api.archidekt(link.value);
      setEditing(null);
      fill(d.name, d.text);
      link.value = "";
    } catch (e) {
      preview.replaceChildren(h("div", { class: "bad" }, errorText(e)));
    } finally {
      fetchBtn.disabled = false;
    }
  });

  const renderPreview = (p: ParsePreview) => {
    const v = p.validation;
    const good = v.ok && !p.unresolved.length;
    preview.replaceChildren(
      h("div", { class: `summary ${good ? "ok" : "bad"}` }, icon(good ? CircleCheck : CircleAlert),
        `${v.total} cards`, pips(v.colorIdentity),
        p.inferredCommander ? h("span", { class: "muted" }, `(commander inferred: ${p.rows.filter((r) => r.board === "commander").map((r) => r.name).join(" and ")}. Mark another with *CMDR* if that's wrong)`) : null),
      ...p.unresolved.map((u) => h("div", { class: "bad" }, `Line ${u.line}: ${u.problem ?? `unknown card "${u.name}"`}`)),
      ...v.errors.map((e) => h("div", { class: "bad" }, e)),
      ...v.warnings.map((w) => h("div", { class: "warn" }, w)),
      ...p.ignored.map((i) => h("div", { class: "warn" }, `Line ${i.line} ignored: ${i.text}`)),
    );
  };

  text.addEventListener("input", () => {
    clearTimeout(timer);
    timer = window.setTimeout(async () => {
      if (!text.value.trim()) return preview.replaceChildren();
      try {
        renderPreview(await api.parse(text.value));
      } catch (e) {
        preview.textContent = errorText(e);
      }
    }, 300);
  });

  const edit = async (d: DeckSummary) => {
    const { deck } = await api.deck(d.id);
    setEditing(d.id);
    fill(deck.name, deckText(deck.cards));
    name.focus();
  };

  const comboRow = (c: Combo) => h("li", {},
    h("b", {}, c.uses.join(" + ")), h("span", { class: "muted" }, ` : ${c.produces.join(", ")}`),
    c.missing.length ? h("span", { class: "warn" }, ` (add ${c.missing.join(", ")})`) : null);

  const showDetails = async (d: DeckSummary) => {
    details.classList.remove("hidden");
    const bracket = h("div", { class: "muted" }, "Estimating bracket...");
    const sugg = h("div", { class: "muted" }, "Loading suggestions from EDHREC and Commander Spellbook...");
    details.replaceChildren(
      h("div", { class: "details-head" }, h("h3", {}, d.name), h("button", { class: "ghost", onclick: () => details.classList.add("hidden") }, "Close")),
      bracket, sugg);
    details.scrollIntoView({ behavior: "smooth", block: "nearest" });
    api.bracket(d.id).then((b) => {
      if (!b) return void (bracket.textContent = "No bracket estimate (the engine needs a commander).");
      const fired = b.checks.filter((c) => c.outcome.kind === "fired");
      bracket.className = "bracket-box";
      bracket.replaceChildren(h("div", { class: "bracket-tier" }, `Bracket ${BRACKET_NUMBER[b.tier]}`, h("span", { class: "muted" }, ` ${BRACKET_NAME[b.tier]} (engine estimate)`)),
        ...fired.map((c) => h("div", { class: "small" }, c.official_line, c.evidence.length ? h("span", { class: "muted" }, ` ${c.evidence.join(", ")}`) : null)));
    }).catch((e) => (bracket.textContent = errorText(e)));
    try {
      const s = await api.suggestions(d.id);
      sugg.className = "suggestions";
      sugg.replaceChildren(
        h("h4", {}, "Popular with this commander (EDHREC)"),
        s.cards ? h("ul", { class: "sugg-list" }, ...s.cards.map((c) => h("li", { title: c.list },
          c.name, h("span", { class: "muted" }, ` ${Math.round(c.inclusion * 100)}% of decks, synergy ${Math.round(c.synergy * 100)}%`)))) : h("p", { class: "muted" }, "EDHREC unavailable."),
        h("h4", {}, "Combos in this deck (Commander Spellbook)"),
        s.combos ? (s.combos.included.length ? h("ul", { class: "combo-list" }, ...s.combos.included.map(comboRow)) : h("p", { class: "muted" }, "None found.")) : h("p", { class: "muted" }, "Commander Spellbook unavailable."),
        ...(s.combos?.almost.length ? [h("h4", {}, "One card away"), h("ul", { class: "combo-list" }, ...s.combos.almost.map(comboRow))] : []),
        ...s.errors.map((e) => h("p", { class: "warn small" }, e)));
    } catch (e) {
      sugg.textContent = errorText(e);
    }
  };

  const tile = (d: DeckSummary) => {
    const del = h("button", { class: "ghost danger", "aria-label": `Delete ${d.name}`, title: "Delete" }, icon(Trash2));
    del.addEventListener("click", async () => {
      // Two-step delete without browser dialogs: first click arms, second deletes.
      if (!del.classList.contains("armed")) {
        del.classList.add("armed");
        // Icon only: the tile's four buttons share one row, so a text label would overflow it.
        del.replaceChildren(icon(Check));
        del.title = del.ariaLabel = `Click again to delete ${d.name}`;
        setTimeout(() => {
          del.classList.remove("armed");
          del.replaceChildren(icon(Trash2));
          del.title = "Delete";
          del.ariaLabel = `Delete ${d.name}`;
        }, 3000);
        return;
      }
      await api.deleteDeck(d.id);
      await refresh();
    });
    const imgs = d.commanderImages.map((id) => h("img", { src: imageUrl(id, "normal"), alt: "", loading: "lazy" }));
    return h("article", { class: "deck-tile" },
      h("div", { class: `art${imgs.length > 1 ? " split" : ""}` }, ...imgs),
      h("div", { class: "info" },
        // Always present (empty for your own decks) so names and buttons line up across tiles.
        h("span", { class: "tag" }, d.notes?.startsWith("precon:") ? "Precon" : ""),
        h("div", { class: "name" }, d.name),
        h("div", { class: "meta" }, h("span", {}, d.commanders.join(" + ") || "No commander"), pips(d.colors)),
        h("div", { class: "meta" },
          h("span", { class: `count${d.cardCount === 100 ? "" : " warn"}` }, `${d.cardCount} cards`),
          h("span", { class: "tile-actions" },
            h("button", { class: "ghost", "aria-label": `Suggestions for ${d.name}`, title: "Bracket, suggestions and combos", onclick: () => void showDetails(d) }, icon(Lightbulb)),
            h("button", { class: "ghost", "aria-label": `Edit ${d.name}`, title: "Edit", onclick: () => void edit(d) }, icon(Pencil)),
            h("a", { class: "btn ghost", href: `#new/${d.id}`, "aria-label": `Play ${d.name}`, title: "Play this deck" }, icon(Swords)),
            del))));
  };

  // Search and sort, for players with many decks. The sort choice is kept between visits.
  let all: DeckSummary[] = [];
  const search = h("input", { type: "search", placeholder: "Search name or commander, or colors like ub", "aria-label": "Search decks" });
  const sortBy = h("select", { "aria-label": "Sort decks" }, ...DECK_SORTS.map((o) => h("option", { value: o.id }, o.label)));
  sortBy.value = DECK_SORTS.some((o) => o.id === localStorage.getItem("deckSort")) ? localStorage.getItem("deckSort")! : "recent";
  const count = h("span", { class: "muted small" });
  const toolbar = h("div", { class: "deck-toolbar" }, search, sortBy, count);
  const noMatch = h("div", { class: "empty hidden" }, "No deck matches that search.");
  const render = () => {
    const shown = listDecks(all, search.value, sortBy.value as DeckSort);
    grid.replaceChildren(...shown.map(tile));
    count.textContent = shown.length === all.length ? `${all.length} deck${all.length === 1 ? "" : "s"}` : `${shown.length} of ${all.length} decks`;
    noMatch.classList.toggle("hidden", shown.length > 0);
  };
  search.addEventListener("input", render);
  sortBy.addEventListener("change", () => { localStorage.setItem("deckSort", sortBy.value); render(); });

  const refresh = async () => {
    all = await api.decks();
    render();
    toolbar.classList.toggle("hidden", !all.length);
    if (!all.length) grid.replaceWith(emptyState);
    else if (!grid.isConnected) emptyState.replaceWith(grid);
  };
  const emptyState = h("div", { class: "empty" }, "No decks yet. Paste a list, or import a precon from the Precons tab.");

  save.addEventListener("click", async () => {
    save.disabled = true;
    try {
      const r = editing === null ? await api.saveDeck(name.value, text.value) : await api.updateDeck(editing, name.value, text.value);
      setEditing(null);
      preview.replaceChildren(h("div", { class: `summary ${r.validation.ok ? "ok" : "warn"}` },
        icon(r.validation.ok ? CircleCheck : CircleAlert),
        r.validation.ok ? "Saved." : `Saved with problems: ${r.validation.errors.join("; ")}`));
      await refresh();
    } catch (e) {
      preview.replaceChildren(h("div", { class: "bad" }, errorText(e)));
    } finally {
      save.disabled = false;
    }
  });

  root.replaceChildren(h("div", { class: "page" },
    h("div", { class: "page-head" },
      h("div", {}, h("h2", {}, "Your decks"), h("p", {}, "Paste a decklist to add it. Precons you import show up here too."))),
    h("div", { class: "two-col" },
      h("section", { class: "panel" },
        formTitle,
        h("label", { class: "field", for: "deck-link" }, "Archidekt link (optional)", h("div", { class: "row" }, link, fetchBtn)),
        h("label", { class: "field", for: "deck-name" }, "Name", name),
        h("label", { class: "field", for: "deck-text" }, "Decklist", text,
          h("div", { class: "help" }, "Moxfield, Arena, MTGO or Archidekt text. Moxfield's plain export works as is (its first card is the commander); otherwise mark the commander with *CMDR* or a Commander section. A Maybeboard section is kept but not played.")),
        h("div", { class: "row" }, save, chooseArt, cancelEdit), preview),
      h("section", {}, details, toolbar, noMatch, grid))));
  await refresh();
}
