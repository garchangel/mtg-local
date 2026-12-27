# phase.rs integration notes

Repo: github.com/phase-rs/phase, cloned to `engine/phase` (gitignored). License MIT OR Apache-2.0.
Toolchain: pinned nightly (`rust-toolchain.toml`), installed by rustup on first cargo call.

## Build

```
cd engine/phase
./scripts/gen-card-data.sh            # MTGJSON AtomicCards -> client/public/card-data.json (needs cargo, curl, jq)
cargo build -p engine-wasm --target wasm32-unknown-unknown --profile wasm-dev
wasm-bindgen --target nodejs --out-dir ../build --out-name engine_wasm \
  target/wasm32-unknown-unknown/wasm-dev/engine_wasm.wasm
```

`wasm-bindgen` CLI must match the crate version in `Cargo.lock` (0.2.121 for the pinned commit):
`cargo install wasm-bindgen-cli --version 0.2.121 --locked`.

`scripts/build-engine.sh` in this repo runs all of the above.

## How we drive it

The engine-wasm module runs inside a Node `worker_thread` (`server/engine/phase-worker.ts`) so AI search
never blocks the HTTP/WebSocket event loop. One worker per game: the WASM module holds a single global game.

Calls used (see `engine/phase/client/src/wasm/engine_wasm.d.ts` for full docs):

| Purpose | Call |
|---|---|
| Load cards | `load_card_database(bytes of card-data.json)` |
| Commander format | `getFormatRegistry()` entry for Commander |
| Start game | `initialize_game(DeckList, seed, formatConfig, null, playerCount, null)` (the engine then asks who goes first) |
| State | `get_game_state()` / `get_filtered_game_state(viewer)` -> `{ state, derived }` |
| Legal actions | `get_legal_actions_for_viewer_js(seat)` -> `{ actions: GameAction[], ... }` |
| Human action | `submit_action(seat, action)` |
| AI action (authority-checked) | `get_ai_action_proposal(difficulty, seat)` then `submit_ai_action_proposal(token, seat, action)` |
| Undo | `capture_local_checkpoint(null)`, then `undo_to_checkpoint(json, scope)` |
| Bracket estimate | `estimate_bracket_for_deck({ deck })` |

`DeckList` is name-based: `{ player, opponent, ai_decks: [...] }`, each `{ main_deck: string[], commander: string[] }`.

## Card-data patches
Cards the engine parses wrong are fixed in its card data before it loads (`server/engine/card-patches.ts`,
docs/adr/0020). Each patch checks that the bug is still there and turns itself off once upstream fixes it.
After updating the engine or its card data, run `npm test` and `npm run check:patches -- --latest`.

## Engine crashes

A Rust panic inside the engine (an internal assertion, not a refused action) leaves the WASM instance unusable,
so that game stops for good. The worker (server/engine/phase-worker.ts, crash-report.ts) then:

- fails every later call with the same `engine crashed (a rules engine bug): <panic>` message, which the table
  shows as the stop reason (the server sends it without a game view, since the engine cannot make one);
- writes `data/crashes/<time>-<game>.json`: the panic, the call and its arguments, seats and commanders, the
  card patches in use, the engine build, and the engine state (`export_game_state_json`, about 4 MB);
- logs it at ERROR (visible with `OTEL_LOGS_EXPORTER=console`).

The state is saved before each call that can change the game, except priority passes (an export costs about
30 ms). A crash without a saved state exports the state afterwards; the report's `stateTaken` says which.

`npm run replay:crash [-- <report>]` (newest by default) loads the state into a fresh engine and repeats the
call. Use it to confirm a crash, to test a card patch (docs/adr/0020) or a newer engine against it, and to
attach the state to an upstream issue. AI calls search with some randomness, so one may not reproduce.

## LLM augmentation

phase.rs ships its own LLM path (`phase_llm`, raw provider HTTP with an API key). We don't use it because it
can't run through the Claude Code CLI or a local Ollama model. Instead:

1. `get_ai_action_proposal` gives the engine AI's move at the seat's skill level.
2. If the seat has a model brain and the decision kind is in its `askOn` list (cast, attack, block,
   target) with more than one real option, `server/ai` asks the model to pick among the legal options,
   with a board summary and the seat's persona. Brains with `showEngineChoice` see the engine's move.
3. The pick is submitted as that legal action. A bad, slow or missing answer falls back to the engine's
   move; it can never produce an illegal action.

The engine's proposal and its legal-action list serialize the same action with keys in a different order,
so `phase-worker.ts` compares actions canonically (sorted keys). Before that fix the model was never told
the engine's move, and every answer was logged as an override.
