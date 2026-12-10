# Plan: pass priority by the turn, not by the step

Status: done (2026-12-10). Built as planned, with these differences:
- `first_pass` is `Unconditional`: pressing Pass turn means "I'm done now". `UnlessResponse` would hold
  the very window the player just chose to leave.
- The engine refuses `SetAutoPass` from a seat without priority, so the pass buttons and Enter keys only
  work while you hold priority. Stops, mode and Esc (cancel) work any time.
- The stop ladder and passing mode live in the Settings popover on the action bar, next to Sound.
  Default stops: blockers on opponents' turns only (more stops would break "pass whole turns" in 4-player games).
- Full control is F, not Ctrl+F (that is the browser's find).
- Code: `server/engine/phase-worker.ts` (`setPassing`, `passingView`), `server/games.ts` (`checkPassing`),
  `src/ui/passing.ts`. Tests: `phase.test.ts` (pass to my turn), `games.test.ts`, `src/ui/passing.test.ts`.

## Problem
Holding an instant or an activated ability makes nearly every priority window "meaningful",
so the engine stops recommending auto-pass and the human presses Pass on every step of every
player's turn. In a 4-player game that is 30+ clicks per round for nothing.

## What the engine already gives us (phase.rs, read only)
Our `autoPass` (server/engine/phase.ts) only follows `autoPassRecommended` per window.
The engine has a full MTGA-style system we do not use yet:

- `GameAction::SetAutoPass { mode }` (types/actions.rs):
  - `UntilStackEmpty`: "Resolve". Passes until the stack empties; bails if it grows.
  - `UntilTurnBoundary { until: EndOfCurrentTurn | MyNextTurnStart, first_pass }`: "Pass turn" /
    "Pass to my turn". `first_pass: UnlessResponse` holds the first window if we can respond.
  - Interrupts (game/engine.rs, run_auto_pass_loop): an opponent object on top of the stack,
    our own held object, or a phase listed in our phase stops. So we still get to answer
    a removal spell aimed at us.
- `GameAction::CancelAutoPass`.
- `GameAction::SetPhaseStops { stops }`: per-player list of phases that end a turn session
  and stop empty blocker declarations from being auto-submitted.
- `GameAction::SetPriorityPassingMode { mode }`: standing preference,
  `Standard | SkipLowUseWindows | AutoPass | FullControl`. Engine-authoritative, so passes
  happen inside the engine and never round-trip to the client.

These three preference actions are legal in any WaitingFor state and are not in the legal
action list, so they need a direct submit path.

## UX (modern client conventions: Arena, Forge, MTGO)
Action bar, right side, replacing today's single Pass button:

| Control | Key | Effect |
|---|---|---|
| Pass / Resolve / Next (as today) | Space | one `PassPriority` |
| Pass turn | Enter | `UntilTurnBoundary{EndOfCurrentTurn, UnlessResponse}` |
| Pass to my turn | Shift+Enter | `UntilTurnBoundary{MyNextTurnStart, UnlessResponse}` |
| Full control toggle | Ctrl+F | `SetPriorityPassingMode(FullControl)` / back to saved mode |
| Cancel auto-pass | Esc | `CancelAutoPass` |

- While a session runs: a slim banner over the action bar, "Passing until your turn ·
  Esc to stop", in the seat color, and the pass buttons show a pressed state.
  When the engine interrupts, the banner says why ("Opponent cast Swords to Plowshares") and a
  short chime/pulse draws the eye; the session is gone, matching the engine.
- Phase stops: the existing phase indicator becomes a clickable ladder (Upkeep, Draw, Main 1,
  Begin combat, Attackers, Blockers, Damage, Main 2, End). Two rows: "my turn" and "opponents'
  turns". A lit pip is a stop. Defaults: my Main 1, Main 2, Blockers on opponents' turns,
  opponents' End step (the classic instant-speed window). Hover shows a tooltip.
- Settings popover (gear on the action bar): passing mode as a 3-way segmented control,
  Standard / Skip low-use / Auto, with one-line explanations. Full control lives on the hotkey
  and an indicator, not in the popover, since it is a temporary state.
- Stops and mode persist per user in localStorage and are re-sent on join, so they survive
  reloads and new games.
- Accessibility: every control is a real button with a label; the banner is `aria-live="polite"`;
  hotkeys are listed in the existing key hints.

## Implementation
1. Spike (half hour): in phase-worker, submit `SetAutoPass{UntilTurnBoundary MyNextTurnStart}`
   for the human seat while an AI holds priority; check `submit_action` accepts it from a
   non-acting seat, that the AI turns run without stopping at the human, and that an opponent
   spell aimed at the human interrupts. Find the `PhaseStop` serde shape (types/phase*).
2. Worker: `prefs(seat, action)` submits the preference action directly (no legal-list id).
   `view` reports the viewer's live session and stops from engine state.
3. Adapter (`adapter.ts`): `setPassing(seat, req: PassingRequest)` with a neutral
   `PassingRequest` union (`pass-turn`, `pass-to-my-turn`, `resolve`, `cancel`, `stops`, `mode`);
   `GameView` gains `autoPass?: { until: string; }` for the viewer only.
4. Server: new `ClientMessage {type:"passing", req}` in src/shared; games.ts forwards it, then
   calls `drive()` (a session may unblock the human immediately).
5. Client: action bar buttons and hotkeys, banner, phase-stop ladder, settings popover,
   localStorage persistence, re-send on join.
6. Tests: worker-level test, engine required (same skip rule as phase.test.ts):
   pass-to-my-turn from turn N returns control on the human's next turn with no human input;
   an opponent spell on the stack interrupts it. Pure test for prefs storage round trip.

## Open questions
- Does `UnlessResponse` count "can respond" as any castable instant (would re-create the
  problem on the first window)? If so, use `Unconditional` for the first pass.
- Should Pass turn also cover combat damage triggers we control? Engine "yields" exist for
  specific triggers; skip unless it hurts in play.
- Interaction with the AI-plays-for-me option (`id: "ai"`): none expected, but check.
