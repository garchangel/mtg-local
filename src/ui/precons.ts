import { Check, Download, LoaderCircle } from "lucide";
import { api } from "../net/api";
import { errorText, h } from "./dom";
import { icon } from "./icons";

export async function preconsScreen(root: HTMLElement): Promise<void> {
  const body = h("div", { class: "empty" }, "Loading precons from MTGJSON...");
  root.replaceChildren(h("div", { class: "page" },
    h("div", { class: "page-head" },
      h("div", {}, h("h2", {}, "Recent Commander precons"),
        h("p", {}, "Official preconstructed decks released in the last 12 months. Import one to play it or face it."))),
    body));
  try {
    const precons = await api.precons();
    if (!precons.length) return void (body.textContent = "No Commander precons released in the last 12 months.");
    const cards = precons.map((p) => {
      const btn = h("button", { class: p.imported ? "" : "primary" }, icon(p.imported ? Check : Download), p.imported ? "Imported" : "Import");
      btn.disabled = p.imported;
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        btn.replaceChildren(icon(LoaderCircle), "Importing...");
        try {
          await api.importPrecon(p.fileName);
          btn.className = "";
          btn.replaceChildren(icon(Check), "Imported");
        } catch (e) {
          btn.disabled = false;
          btn.replaceChildren(icon(Download), "Retry");
          btn.title = errorText(e);
        }
      });
      return h("article", { class: "precon" },
        h("div", { class: "set" }, h("span", { class: "code" }, p.setCode.toUpperCase()), h("span", {}, p.releaseDate)),
        h("div", { class: "title" }, p.name),
        p.setName ? h("div", { class: "muted", style: "font-size:13px" }, p.setName) : null,
        btn);
    });
    const grid = h("div", { class: "grid" }, ...cards);
    const search = h("input", { type: "search", placeholder: "Filter by name or set code, e.g. Star Trek, Borg, TRC", "aria-label": "Filter precons" });
    // Deck names often omit the set (e.g. "Klingon Fury"), so the set name is matched too.
    search.addEventListener("input", () => {
      const q = search.value.trim().toLowerCase();
      precons.forEach((p, i) => {
        const hay = `${p.name} ${p.setCode} ${p.setName ?? ""}`.toLowerCase();
        cards[i]!.classList.toggle("hidden", !!q && !hay.includes(q));
      });
    });
    body.replaceWith(h("div", {}, h("div", { style: "max-width:480px;margin-bottom:18px" }, search), grid));
  } catch (e) {
    body.textContent = `Could not load precons: ${errorText(e)}`;
  }
}
