# 0002: Talk to the engine through one adapter

Date: 2026-12-10. Status: Accepted.

## Context
phase.rs is young, and its state format is large and changes between commits. The UI, the AI advisors and
the game loop should not depend on it, and another engine (Forge, XMage) should be able to plug in.

## Decision
`server/engine/adapter.ts` defines an engine-neutral model: a `GameView` per viewer (players, cards, stack,
what the engine is waiting for), `ActionOption`s with stable ids, and log lines. Only
`server/engine/phase.ts` and `phase-worker.ts` know phase.rs types. The contract is in
[engine-adapter.md](../engine-adapter.md).

## Consequences
- The client and `server/ai` only see adapter types, so an engine update touches one module.
- The adapter is a translation layer we maintain: every new engine prompt kind needs a label and a view.
- Display-only extras (mana value, owner names, reminder text) are computed in the worker from engine state,
  never kept as separate game state.
