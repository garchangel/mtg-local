# Research summary (2026-12-09)

## Rules engine options
| Engine | Lang | License | Notes |
|---|---|---|---|
| phase.rs (github.com/phase-rs/phase) | Rust | check repo | Compiles to WASM, Tauri app, WebSocket multiplayer, 34,300+ cards, search-based AI. Young; rules accuracy unverified. |
| XMage (github.com/magefree/mage) | Java | MIT | Server + client, up to 10 players, local AI server, Commander. |
| Forge (github.com/Card-Forge/forge) | Java | GPLv3 | Strongest AI and Commander support; headless sim CLI (`forge.sh sim -d deck1 deck2 deck3 -f commander`). Third-party UIs have been built on its engine. |

Plan: spike phase.rs first, fall back to headless Forge or XMage.

## Card data
- Scryfall bulk files: daily, served from *.scryfall.io with no rate limit. api.scryfall.com card endpoints: 2 req/s hard limit.
- Requirements: User-Agent and Accept headers, no watermarks, no repackaging without added value, cache 24h+.
- Alternative: MTGJSON (JSON/CSV/SQLite).

## Deck import
- Pasted text (Moxfield/Arena/MTGO style) is the reliable path. Moxfield blocks other sites importing by link.
- Archidekt public API (`/api/decks/<id>/`) works but is undocumented and has changed before.

## Suggestions
- EDHREC: no official API; json.edhrec.com endpoints may break.
- Commander Spellbook: backend REST API (combos, bracket estimate).
- Later: own model (oracle-text embeddings + co-occurrence).

## Physics UI
- PixiJS for rendering; Rapier (WASM) for physics if springs are not enough; Matter.js degrades past ~500 moving bodies.
- Physics is cosmetic: drag spring, velocity tilt, settle, tap rotation, hand fan.

## Arena play-interface features to copy
- Auto-tap with hover preview of which lands will tap; undo a wrong tap.
- Full Control toggle to override automation.
- Stack on the right, hover shows targets, right-click zooms; a big stack expands to the centre.
- Auto-ordered triggers.

## Sources
- https://github.com/Card-Forge/forge
- https://github.com/magefree/mage
- https://scryfall.com/docs/api
- https://scryfall.com/docs/api/rate-limits
- https://mtgjson.com/faq/
- https://mtgazone.com/playing-a-match/
- https://github.com/Card-Forge/forge/wiki/ai
