# Persona play-test feedback (2026-12-11)

Three recorded four-player games on 0.2.0 plus the table talk change, each reviewed by a persona:

- **Maya**: MTG Arena player, new to Commander. Giada precon vs three precons, AI Easy.
- **Dev**: ten-year Commander brewer, rules-literate. His Smeagol Landfall deck vs three precons, AI Medium.
- **Rook**: cEDH and MTGO grinder, keyboard player. A Smeagol Ring deck vs three precons, AI Hard.

A script played the human seat through the real WebSocket API: lands, first castable spell, attacks with power 3+,
no blocks, first option elsewhere. It answered 0.3 s after each prompt. A browser tab on the same seat took
screenshots. Engine-only AI seats; each game was capped at 10 minutes and none finished (turns 33 to 35).

Status (2026-12-11): all 18 stories are addressed in the Unreleased changes (see CHANGELOG.md), except the
AI strength in story 10, which belongs to phase.rs: the app now reports each AI's blocks and instant-speed
plays so levels can be compared. Story 17 (Metalwork Colossus) is still unverified. A rerun of the
competitive game had 0 stale-action errors (was 17) and about 10.5 s per turn (was 18).

Evidence and priorities below are the personas', merged and checked where cheap: "(confirmed)" means
checked against the code or logs, "(unverified)" means it still needs a look. Stories are loose on purpose.

## P1

### 1. The play log reads in the right turn (all three)
As a player reconstructing what happened, I want each turn's events under that turn's own header, so I never
think I cast spells on someone else's turn.
- Today the feed is newest first and the "Turn N" header lands above the previous turn's events, so every
  group reads one turn off. All three personas misread it.
- Also: "X is targeted by Y" is logged before "You cast Y". Cast first, then targets.

### 2. Being eliminated is a clear moment with a way out (Maya)
As a player who just lost, I want to be told who and what eliminated me, then choose Watch (fast), Leave or
Rematch, instead of silently watching the AIs play on.
- In the newcomer game the player was eliminated on turn 27 and the game ran to the cap with only "(out)" on
  the nameplate.

### 3. A fast click never bounces with "stale action" (all three)
As a fast or keyboard player, I want my input to count when I act on a prompt I was shown, so I never lose a
response window to an error message.
- 12 to 17 "stale action" errors per game against 39 to 209 decisions (the script was fast, but Rook plays at
  that speed). Absorb or retarget the click, or grey out a prompt the moment it is superseded.
- In full control, no window the player was shown should close until they act.

### 4. Prompt and stack text is accurate and plain (Dev, Maya, Rook)
As a rules-literate player, I want every prompt to say what I'm choosing, for which card, in Oracle-accurate words.
- (confirmed) Token abilities inside trigger text get the source's name: Awakening Zone's Spawn token reads
  "Sacrifice Awakening Zone: Add {C}." (`server/engine/triggers.ts:12` replaces every `~`).
- (confirmed) Stack entries can show engine words: "Royal Talon Fighter Jet (keywordaction)" (`phase-worker.ts:308`).
- Generic titles: "Named Choice", "Effect Zone Choice", "Discard Choice". Want "Vanquisher's Banner: choose a
  creature type", "Fleshbag Marauder: sacrifice a creature".
- "#/#" left in a prompt where the token's size belongs.

### 5. Far less waiting (all three)
As any player, I want AI turns that do little to be over quickly, and an obvious fast-forward, so a four-player
game fits an evening and I'm not idle for a minute and a half.
- About 18 s per turn; longest wait between own decisions 72 to 87 s; no game finished in 10 minutes.
- Ideas: pace by what happens (a land-and-pass turn is near instant), a turbo pace, a fast-forward control on the
  board (the AI pace setting is hidden in Settings), "your turn in N" hint.

## P2

### 6. A searchable picker for naming things (Maya)
As a player naming a creature type or card, I want a search box with my deck's likely answers first, not 408 buttons.

### 7. A readable board mid-game (Maya, Dev)
As a player assessing threats, I want lands compact, creatures in a readable row with upright P/T, tapped cards
clearly at 90 degrees, and nothing covering a nameplate's life, library or commander damage.
- Opponent areas became overlapping piles; nameplate text clipped ("Hanc", "Cmd..."); the hand overlapped the
  battlefield in one shot. Tilted lands made tapped state ambiguous (possibly mid-animation captures).

### 8. The log names sources and tells the stack story (Dev, Rook)
As a brewer auditing the engine, I want every line to name its source and controller and what it did.
- Unattributed: "Vibranium token is created", "AI 4 gains 3 life", repeated "activates ability: X" with no result.
- (confirmed) Ring tempts and Ring-bearer choices are not logged at all.
- Mark "in response to" and "resolves" so stack order can be read back.

### 9. Warnings and recaps for big swings (Maya)
As a newcomer, I want "Incoming: 30 damage, you have 33" at declare blockers, and a short recap of what hit me
since my last turn, so I learn from losing.
- Also: highlight every log line that affects my cards, not only damage to me.

### 10. AI opponents that play like a real pod (Rook, Dev)
As a player testing against Hard, I want AIs that hold up and use interaction, aim removal at the biggest
threat, attack planeswalkers and block when it pays.
- Hard: no instant, response or counter in 33 turns; one block all game. Medium: Generous Gift on a 1/1 ramp
  creature with a 6/6 out; an untouched planeswalker for 13 turns; a controlling AI discarding to hand size for
  12 turns.
- The heuristic AI is phase.rs's. Options: compare skill levels, let model brains (now default local Qwen) take
  more decisions, report concrete cases upstream. A post-game "AI used: counters, removal, blocks" line would
  show whether a level is doing anything.

### 11. A clean opening (Maya, Rook)
As a player starting a game, I want the d20 result shown briefly and gone by itself, then my opening hand front
and center for the mulligan.
- The "Who goes first?" modal still said "Click to continue" on turn 2 while the game ran behind it.

### 12. A step-level phase tracker (Rook)
As a priority-minded player, I want upkeep, draw, beginning of combat, attackers, blockers, damage and end step
on the tracker, with my stops marked on it.

### 13. Harmful choices don't default to me (Maya)
As a newcomer, I want harmful targets listed opponents first, with my own name marked "(you)", so I don't exile
my own graveyard by accident.

## P3

### 14. Key hints on every button (Rook)
Show 1-9, Z, Space and Esc on the buttons they press.

### 15. Commander terms explained (Maya, Rook)
"Cmdr 9" should say whose commander and out of 21 ("9 of 21 from Zul Ashur"), tracked per commander; tooltips for
TAX, Lib, Ex.

### 16. Stack entries show full text and targets (Rook)
Full text on hover or focus, targets listed on the entry, not only as an arrow.

### 17. Check Metalwork Colossus dealing 10 (Dev, unverified)
It dealt 10 combat damage; printed 11/11. Could be a -1/-1 effect the log never shows, or card data. Check
before reporting upstream. Either way, story 8's "why is its power different" would have answered it.

### 18. Make the commander cast obvious (Dev)
The commander in the command zone should glow like any castable card, with the tax on the action.
- Not a bug: the competitive game cast Smeagol; the deckbuilder's script just picked other spells first.

## What the personas liked
- Arena-style board, attack and target arrows, the stack panel with gold target arrows.
- Nameplates with life, hand, library, graveyard, exile and commander damage; the "deciding" and YOUR MOVE badges.
- Life totals and commander damage reconciled exactly with the log (Dev checked every line).
- "Let the AI decide" on every prompt, "always yes / always no" for recurring triggers, Undo, the TAX chip,
  Ring-bearer badge, full card names on reveals.
