# 0020: Fix misparsed engine cards with card-data patches

Date: 2026-12-25. Status: Accepted. Amends docs/adr/0001 and 0002 (the engine is used as is).

## Context
phase.rs parses each card's Oracle text into JSON card data, which the engine loads at start. Some cards parse
wrong, and an upstream fix can take months: SOLDIER Military Program's "each of up to two Soldiers" asks for one
Soldier (phase-rs/phase#7872, open since August 2026), and Meatsqueak, Hoard Lord's "for every seven Foods you
control, Squirrels you control get +3/+3" became an unconditional +3/+3 on itself. Players see wrong games now.

## Decision
- `server/engine/card-patches.ts` lists patches. The engine worker applies them to the card data in memory before
  `load_card_database`. Nothing under `engine/` is edited, so the prebuilt engine download keeps working.
- A patch rewrites one card's record using shapes the engine already supports for other cards (stack-time
  targets, `AddDynamicPower` with `Multiply` and `DivideRounded`). Only patched records are re-serialized:
  other records hold 64-bit numbers that a JSON round trip in JavaScript would round, which the engine rejects.
- Each patch carries `broken(record)`, a check that the engine's record still has the bug. When the engine or its
  card data no longer matches (fixed or reworked upstream), the patch is skipped and the worker logs a warning,
  so an upstream fix is never overwritten.
- Monitoring: a test fails when a patch no longer applies to the local card data (an engine or card-data update),
  and `npm run check:patches [-- --latest]` shows each patch, its upstream issue's state, and whether phase.rs's
  newest card data still has the bug.

## Alternatives
- Patching the Rust source: fixes runtime bugs too, but needs our own engine builds and releases, and conflicts
  on every engine update. Kept for a bug no card-data change can work around.
- Waiting for upstream: wrong games until then, with no date.

## Consequences
- A patch can change how a card plays beyond the fix: SOLDIER now targets its Soldiers when the trigger goes on
  the stack instead of choosing at resolution, which only differs for a Soldier with shroud.
- Only card-data bugs can be patched this way; engine logic bugs still need upstream fixes.
- A card-data change can also steer a card around an engine crash: Witherbloom Command (phase-rs/phase#8488)
  panicked on every cast, and choosing its land at casting instead of resolution avoids the crashing path at the
  cost of not returning a land it mills. Crashes themselves are recorded and replayable (docs/engine-phase.md).
