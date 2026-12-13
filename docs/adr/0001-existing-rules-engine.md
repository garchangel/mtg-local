# 0001: Use an existing rules engine

Date: 2026-12-09. Status: Accepted.

## Context
Magic's comprehensive rules are too large to implement for a personal project. Three open-source engines
support Commander: phase.rs (Rust, MIT OR Apache-2.0, compiles to WASM, search-based AI), XMage (Java, MIT)
and Forge (Java, GPLv3, the strongest AI, a headless simulation CLI).

## Decision
Use phase.rs, compiled to WASM and run in a Node `worker_thread`, one worker per game. Forge, then XMage,
were the fallbacks; the spike did not need them.

The spike ran seven all-AI four-player games with four Foundations precons. Every game finished (36 to 56
turns, 17 to 62 s of engine time, slowest AI decision 666 ms), with no stuck states, no rejected AI actions
and no unimplemented effects. The winner followed the deck, not the seat.

## Consequences
- The engine's state is the source of truth. We never decide what is legal.
- The worker keeps AI search off the HTTP and WebSocket event loop. The WASM module holds one global game,
  hence one worker per game.
- phase.rs moves fast. We pin a commit in `engine.version` and update deliberately.
- A full build is heavy (hours the first time, about 15 GB). Users download a prebuilt engine instead (0009).
- Build steps and the calls we use: [engine-phase.md](../engine-phase.md).
