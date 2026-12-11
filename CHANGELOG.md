# Changelog

Versions are git tags `vX.Y.Z`. Each release names the phase.rs engine build it was tested with
(`engine.version`, prebuilt as GitHub release `engine-<commit>`). Make one with `bash scripts/release.sh X.Y.Z`.

## Unreleased

- Table talk shows the AI players' spoken lines only; their reasoning appears if you turn on
  "Show AI reasoning in table talk" in Settings.

## 0.2.0 (2026-12-11)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`).

- Undo: take back your last action (button or `Z`) until another player acts, using the engine's checkpoints.
- Card picker: discard and choose-N prompts open one picker with the cards instead of a button per combination.
- Hotkeys: `Enter` confirms attackers and blockers, `Esc` clears a half-built attack or block, `1`-`9` pick
  the nth button or menu entry.
- Auto-pass no longer passes over an opponent's spell or ability that targets you or your permanents.
- Combat view: attackers step forward with arrows to what they attack; blockers get lines to their attackers.
- Targeting arrows from spells and abilities on the stack to their targets; target choices glow on the board.
- Hover preview lists current and printed power/toughness, damage, counters, attachments, combat and control.
- Opponents' hands show as a fan of card backs under their nameplates.
- Settings: card size, animation speed (or off) and AI pace, next to sound and passing.
- Rematch button at game over; recent games with results and a Rematch button on the New game screen.
- Decks: edit name and list, fetch a deck by Archidekt link, keep a maybeboard.
- Deck details: the engine's bracket estimate (also shown per seat on New game), EDHREC suggestions and
  Commander Spellbook combos.

- Squad: paying more times than you can afford no longer traps the cast; only Cancel casting is left,
  with a prompt saying to cast again with fewer payments. Multikicker and Replicate were already safe.
- Refused blocks now show why (menace, must block, must be blocked) instead of an error that vanished at once.
- Trigger ordering shows what resolves first and merges identical orders; stack entries show what a trigger does.
- Clearer prompts: Ring-bearer (with the Ring's level and abilities), "always yes / always no" choices,
  mode choices, replacement effects, trigger targets, discarding to hand size.
- Battlefield: creatures (creature lands too) in the front row; identical lands and tokens pile up with a count;
  rows sorted by name; hovered permanents lift and grow.
- Player effects: chips by each nameplate for the Ring (level, tempts, bearer), emblems, monarch, initiative,
  dungeon, city's blessing, energy and other player counters, and speed. Hover for the text, click for the list.
  The Ring-bearer gets a gold ring badge; day/night shows next to the turn. An emblem with an activated ability
  glows gold and clicking it opens its actions.
- Emblems are no longer drawn as commander cards in the command zone.
- A Declare Blockers stop (on by default for opponents' turns) no longer asks you to block when nothing can block;
  you still get priority in that step.
- A click that lands while the server is auto-passing or an AI seat is choosing no longer stops the game with
  "Engine error: stale action".
- An engine crash (out of memory, say) now fails that game with an error instead of taking down the server or
  hanging the game.
- The game page reconnects by itself after the connection drops (laptop sleep, network blip).
- Deck check: "up to nine/seven" cards (Nazgul, Seven Dwarves) are limited to that many copies.

## 0.1.0 (2026-12-10)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`).

First tagged version for invited players.

- Play Commander against 1 to 3 AI opponents with your own pasted decks or recent precons (MTGJSON).
- AI brains per seat: engine only, engine + Haiku (Claude Code CLI), local Qwen (Ollama), or any
  OpenAI-compatible local server (LM Studio, llama.cpp). Brains and prompts live in `config/ai/`, with
  git-ignored local overrides. Models are skipped on low-stakes windows and repeated questions (about 3x fewer calls).
- Board: Pixi card sprites with cosmetic physics, opening d20 roll, dice, token art, graveyard and exile piles,
  play log and table talk feeds, hover previews on cards, stack entries and the current prompt.
- Combat: build attacks (several attackers, per-target) and blocks by clicking creatures.
- Priority passing: Pass turn (Enter), Pass to my turn (Shift+Enter), Esc to stop, Full control (F), phase stops
  and a passing mode, saved in the browser.
- Optional sound cues: Attention only, or Full table sounds. Off by default.
- One-command setup (`npm run setup`) with a prebuilt engine download; `npm start` serves everything on one port.
- Engine adapter contract documented in `docs/engine-adapter.md`.
