# Spike plan (about one week)

Goal: decide the engine. Success = a 4-player Commander game (me + 3 AI) runs end to end and a bare board renders its state.

1. Clone candidate engines into ./engine (gitignored). Start with phase.rs.
2. Build it, load a precon decklist for each seat, run a headless game, record: does it finish, how long, any stuck states, AI quality.
3. If phase.rs fails, repeat with headless Forge (`sim` mode, then its server/GUI protocol) and then XMage.
4. Define `src/engine/adapter.ts`: a small interface (`newGame`, `getState`, `submitAction`, `onEvent`) so the UI never depends on one engine.
5. Wire WebSocket state to src/main.ts: draw battlefield rows, hand, stack, graveyard counts for 4 players.
6. Load card images from Scryfall (cached to data/images) and replace placeholder rectangles.

Decide and write the outcome in docs/decision.md.
