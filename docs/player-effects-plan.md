# Plan: showing emblems, the Ring and other player effects

Status: built. Differences: chips sit beside opponent plates and above yours (no extra plate height), overflow by width rather than a fixed 3; clickable emblem activation (step 3) is built but dormant: in this engine build only the Momir format emblem has an activated ability; card emblems (81 planeswalkers) carry static and triggered abilities only.

## Problem

Some game state belongs to a player, not to a card on the battlefield, and the board shows none of it:

- The Ring (CR 701.54): level 0 to 4, how many times it tempted you, and which creature is the Ring-bearer.
  It is not an object; the engine keeps `ring_level`, `ring_tempt_count` and `ring_bearer` per player.
- Emblems (CR 114): real objects in the command zone with `is_emblem: true`, an `emblem_source`
  (the planeswalker or card that made it) and ability definitions that carry `description` text.
- Designations: monarch, initiative (plus dungeon progress), the city's blessing, day/night (game-wide).
- Player counters: energy, experience, rad and others (`player_counters`), and speed.

Bug found while planning: `phase-worker.ts` treats every command-zone object as a commander
(`o.is_commander || command_zone.includes(id)`), so an emblem would be drawn as a commander card
with a TAX badge and no art.

## Design

### 1. Adapter (server/engine)

The engine owns the data; the adapter only reads it and turns it into display text.

- `PlayerView.effects: PlayerEffect[]`, one entry per thing to show:
  ```ts
  interface PlayerEffect {
    kind: "ring" | "emblem" | "monarch" | "initiative" | "city-blessing" | "counter" | "speed";
    label: string;      // short chip text: "Ring 2", "Monarch", "Energy 4", "Emblem"
    detail: string;     // full text for the hover popover
    sourceId?: number;  // emblem: the emblem object; ring: the bearer
    scryfallId?: string; // emblem: art of the source card, from emblem_source
    count?: number;     // identical emblems grouped
  }
  ```
- Ring detail reuses `RING_LEVELS` (already in `phase-worker.ts` for the Ring-bearer prompt):
  "Level 2 of 4. Ring-bearer: Sméagol. It is legendary and can't be blocked by creatures with
  greater power. When it attacks, draw a card, then discard a card."
- Emblem text: join the `description` of the emblem's static, trigger and activated definitions;
  label it with the source name ("Emblem: Chandra, Torch of Defiance"). Group identical emblems with a count.
- Initiative detail names the dungeon and room from `dungeon_progress`.
- `CardView.ringBearer?: boolean` on the bearer, so the board can mark it.
- `GameView.dayNight?: "day" | "night"`.
- Fix the commander check: a command-zone object is a commander only if it is not an emblem,
  and emblems are left out of `cards` (they show as chips, not sprites).
- Pure helper in its own module (`server/engine/effects.ts`), like `blocks.ts` and `triggers.ts`,
  so it has a unit test without the worker.

### 2. Board (src/render)

- Effect chips: a row of small rounded chips under each nameplate (Pixi, like the pile count chip).
  One icon colour per kind: Ring gold, emblem violet, monarch/initiative amber, counters cyan.
  Opponent plates are narrow, so at most 3 chips then "+N".
- Hover a chip: the existing card-preview popover shows `detail` (and the source art for emblems).
  Clicking "+N" or any chip opens the full list in the same DOM panel the graveyard browser uses.
- Ring-bearer marker: a small gold ring badge on the bearer's sprite (same slot style as the pile chip),
  and the bearer is never piled with identical creatures.
- Emblems with an activated ability (rare, such as the Momir emblem) still need a way to activate.
  The engine lists the action with the emblem as `cardId`; the chip becomes clickable when an action
  names it, the same rule the board uses for glowing cards.
- Day/night: a small sun/moon next to "Turn N" in the side panel.

### 3. Not in scope

- Planechase planes, conspiracies, attractions, contraptions: not used in Commander here.
- Changing the engine. Everything above is already in its state.

## Steps

1. `effects.ts` + test: build `PlayerEffect[]` from engine JSON fixtures (Ring at levels 0 to 4,
   two identical emblems, monarch + initiative, energy).
2. Worker: fill `effects`, `ringBearer`, `dayNight`; fix the emblem-as-commander check.
3. Board: chip row under plates, Ring-bearer badge, hover detail, "+N" list.
4. Check in the browser with the Sméagol deck (Ring) and a game that makes an emblem
   (a planeswalker deck run until an ultimate, or a card that creates one directly).
5. CHANGELOG entry.

## Risks

- Emblem `description` text may be missing for some cards; fall back to "Emblem from <source>".
- Chip rows add height to opponent plates; check at 1024 px wide.
