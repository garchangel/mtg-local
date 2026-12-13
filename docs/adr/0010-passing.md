# 0010: Passing uses the engine's auto-pass, behind one Skip control

Date: 2026-12-10, revised 2026-12-13. Status: Accepted.

## Context
Holding any instant makes almost every priority window meaningful, so a player pressed Pass 30 or more
times a round. A first fix (Pass turn and Pass to my turn buttons) still stopped on every opponent spell
the player could answer.

## Decision
- Use phase.rs's `SetAutoPass` sessions (`UntilTurnBoundary`, `first_pass: Unconditional`) rather than
  passing step by step.
- One control: **Skip turn** (or **End turn** on your own turn), `Enter`. Pressed again, or `Shift+Enter`,
  it skips to your next turn. `Esc` stops.
- The server keeps the player's skip (`server/engine/phase.ts`) and re-installs the engine session after it
  ends, because any player choice (a discard, blockers) ends it. Phase stops the player sets, and choices
  only they can make, still stop a skip.

## Consequences
- A skipping player can miss a chance to respond. That is the point; stops are how to keep one.
- The engine refuses `SetAutoPass` without priority, so a skip starts at the player's next priority.
