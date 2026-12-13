# 0011: Explain the game in log lines and an optional layer

Date: 2026-12-13. Status: Accepted.

## Context
Persona play-tests found new players could not tell why life changed, why a player was knocked out, who
owned a card, or why nothing in hand could be played. The engine's log has the facts but not in one place.

## Decision
- The server shapes the play log (`server/engine/log-lines.ts`, `story.ts`) from the engine's log entries
  and events: life changes name their source and merge simultaneous drains, knockouts give the reason and
  the last hit, cards carry their owner, repeats collapse. Pure functions with unit tests.
- The client explains the current moment: the hint line says why nothing is playable, the recap names life
  sources, the stack panel keeps the last chain.
- An explain layer (`src/ui/explain.ts`) adds a short rules note for the current decision and the
  commander rules on hover. On by default; Settings or the `?` key turns it off for experienced players.

## Consequences
- Log wording depends on the engine's log text; an engine update can change it. The tests pin the shapes.
- Explain notes are hand-written rules summaries and must stay accurate to the comprehensive rules.
