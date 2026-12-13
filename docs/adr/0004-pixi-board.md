# 0004: Draw the board with PixiJS

Date: 2026-12-09. Status: Accepted.

## Context
A four-player Commander board can hold hundreds of permanents, and the table should feel like MTG Arena's
match screen: cards that drag, tilt and settle. Hundreds of animated DOM nodes are slow.

## Decision
- The board is PixiJS sprites (`src/render/`). Menus, side panels and windows are plain DOM (`src/ui/`).
- Physics (drag springs, velocity tilt, settle, tap rotation) is cosmetic only. It animates toward the
  position the engine state implies and never writes back.
- Card images come from Scryfall, shown whole: never cropped or watermarked.

## Consequences
- Accessibility work goes into the DOM parts (hint line, log, buttons, keyboard); the canvas is mouse-first.
- Rapier (WASM physics) was the upgrade path if springs were not enough; it has not been needed.
