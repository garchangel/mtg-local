import { CircleAlert, CircleCheck, Plus, Swords, Trash2 } from "lucide";
import { api, imageUrl, type DeckSummary, type ParsePreview } from "../net/api";
import { errorText, h, pips } from "./dom";
import { icon } from "./icons";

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
  let timer: number | undefined;

  const renderPreview = (p: ParsePreview) => {
    const v = p.validation;
    const good = v.ok && !p.unresolved.length;
    preview.replaceChildren(
      h("div", { class: `summary ${good ? "ok" : "bad"}` }, icon(good ? CircleCheck : CircleAlert),
        `${v.total} cards`, pips(v.colorIdentity),
        p.inferredCommander ? h("span", { class: "muted" }, "(commander inferred from sideboard)") : null),
      ...p.unresolved.map((u) => h("div", { class: "bad" }, `Line ${u.line}: unknown card "${u.name}"`)),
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

  const tile = (d: DeckSummary) => {
    const del = h("button", { class: "ghost danger", "aria-label": `Delete ${d.name}` }, icon(Trash2));
    del.addEventListener("click", async () => {
      // Two-step delete without browser dialogs: first click arms, second deletes.
      if (!del.classList.contains("armed")) {
        del.classList.add("armed");
        del.replaceChildren(icon(Trash2), "Confirm");
        setTimeout(() => {
          del.classList.remove("armed");
          del.replaceChildren(icon(Trash2));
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
        d.notes?.startsWith("precon:") ? h("span", { class: "tag" }, "Precon") : null,
        h("div", { class: "name" }, d.name),
        h("div", { class: "meta" }, h("span", {}, d.commanders.join(" + ") || "No commander"), pips(d.colors)),
        h("div", { class: "meta" },
          h("span", { class: d.cardCount === 100 ? "" : "warn" }, `${d.cardCount} cards`),
          h("span", { class: "tile-actions" },
            h("a", { class: "btn ghost", href: "#new", "aria-label": "Play" }, icon(Swords)),
            del))));
  };

  const refresh = async () => {
    const decks = await api.decks();
    grid.replaceChildren(...decks.map(tile));
    if (!decks.length) grid.replaceWith(emptyState);
    else if (!grid.isConnected) emptyState.replaceWith(grid);
  };
  const emptyState = h("div", { class: "empty" }, "No decks yet. Paste a list, or import a recent precon from the Precons tab.");

  save.addEventListener("click", async () => {
    save.disabled = true;
    try {
      const r = await api.saveDeck(name.value, text.value);
      preview.replaceChildren(h("div", { class: `summary ${r.validation.ok ? "ok" : "warn"}` },
        icon(r.validation.ok ? CircleCheck : CircleAlert),
        r.validation.ok ? "Saved." : `Saved with problems: ${r.validation.errors.join("; ")}`));
      name.value = "";
      text.value = "";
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
        h("h3", { style: "margin-bottom:14px" }, "Add a deck"),
        h("label", { class: "field", for: "deck-name" }, "Name", name),
        h("label", { class: "field", for: "deck-text" }, "Decklist", text,
          h("div", { class: "help" }, "Moxfield, Arena, MTGO or Archidekt text. Mark the commander with *CMDR* or a Commander section.")),
        save, preview),
      h("section", {}, grid))));
  await refresh();
}
