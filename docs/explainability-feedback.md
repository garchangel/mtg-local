# Persona play-test: explainability (2026-12-13)

Four recorded four-player games on 0.4.0 plus the unreleased Skip turn change, each reviewed by a persona for one
question: can a player follow what is happening, and why, as the game goes on?

| Persona | Background | Deck, AI level | Result |
|---|---|---|---|
| Sam | never played Magic; board games, a little Hearthstone | Calling All Angels, Very easy | won, turn 41 |
| Jo | two months of MTG Arena, new to Commander and multiplayer | Keen Engineering, Easy | unfinished at turn 51 (10 min cap) |
| Dev | ten-year Commander brewer, teaches at the store | Smeagol Landfall, Medium | AI 4 won, turn 33 |
| Rook | cEDH and MTGO, keyboard player | Sauron precon, Hard | AI 3 won, turn 46 |

As before, a script played the human seat through the WebSocket API (lands, first castable spell, attacks with
power 3+, no blocks, first option elsewhere, 0.3 s after each prompt) and a browser on the same seat took
screenshots. Engine-only AI seats. 0 stale-action errors in all four games (was 12 to 17 per game in round one).
Prompt screenshots show the board just after the script answered, so prompt wording was judged from the log and code.

Dev checked every life total and commander damage line against the log: all four players reconcile exactly.
The gap is not accuracy but cause: the app says what changed far more often than why.

"(confirmed)" means checked against the code.

Status (2026-12-13): all stories are addressed in Unreleased. 11: commander hover and "next cast costs N more"
in the log. 12: "Turn 12 · round 3". 13: full step names in the hint line, nameplate hover, red stats near 21
commander damage. 16: "Open N" untapped lands on nameplates, creature count and power in the hover (hand counts
covered by permanents were not changed). 17: the explain layer (Settings > Help, ? key), on by default. 18: pile
choices list their cards, opponent taxes are worded to the payer, and the d20 overlay closes for your first
decision if it stalls. "Always yes" is still offered for an opponent's tax (the engine's option).

## P1: every change names its cause (all four)

### 1. Life changes say where they came from
As any player, I want each life change to name its source, so a total moving from 37 to 96 or a slow drain to 1
makes sense.
- Dozens of bare "You lose 1 life" lines (drains from Ayara and Sai over turns 17 to 40); two "gains 3 life"
  lines with no cause (a double-striking lifelinker); "AI 2 loses 12 life" logged before "casts Toxic Deluge".
- Suggestion: one line per effect resolution, with source, controller and every affected player:
  "Ayara (AI 4): you -1, AI 2 -1; AI 4 +1". Name the keyword when one is the cause (lifelink, double strike).

### 2. Eliminations and the win have a story
As a player, I want "AI 3 is out: life 0 (last: Castle Locthwain, its own)" in the log, and two or three lines at
game over saying how the game was decided.
- AI 3 left on turn 33 with nobody attacking it; AI 4 lost 8 to its own land; AI 2's death is credited to its
  Talisman though an attack took it from 17 to 1 the turn before. The game-over line counts "instant-speed
  plays", which means nothing to a newcomer (and counts only off-turn plays: 1 where the log shows 3).

### 3. Owners on every permanent in the log and in target lists
As a player, I want "AI 2's Mountain" and "your Dryad Arbor", so I know whose card was destroyed or targeted.
- (confirmed) Only the viewer's own permanents get " (yours)" (`server/engine/phase-worker.ts`, target labels);
  Assassin's Trophy offered 38 "Target Mountain"-style options. Log lines name no owner.

### 4. Triggers and abilities read as triggers, not casts
As a player, I want "Scourge of Valkas trigger (Lathliss entered): 2 damage to W'Kabi", not "Lathliss resolves".
- (confirmed) `server/engine/story.ts` logs "<name> resolves" for every stack item, so abilities look like the card
  was cast again. Raw ids leak when the source is gone: "#557 resolves". "Disallow counters Ginger" followed by
  "Ginger resolves" (counters an ability, not the spell) reads as a contradiction.
- The stack panel already has the trigger text; reuse it for the resolve line.

### 5. Status changes are logged
- (confirmed) Monarch moves are never logged; the chip just jumps between nameplates. Its hover text is always
  second person ("You are the monarch") even on an opponent's plate (`server/engine/effects.ts:86`).
- Public zone changes are missing: a card returned from a graveyard by Sauron's trigger, mills, a search that
  found nothing, a public draw (Relic of Sauron). Rise of the Dark Realms stealing Rook's creatures never
  appears, and those creatures then killed him.

### 6. Log colour follows who acted
- (confirmed) A line takes the seat of the first player it names (`logsFrom` in `phase-worker.ts`), so
  "W'Kabi attacks You" is drawn in your colour. Colour by the acting player; mark lines that hit you separately.

## P1: why am I (not) being asked (Sam, Jo, Rook)

### 7. Say why nothing is playable
As Sam, with 1 land and 7 cards and nothing glowing for five turns, I want the hint line to say
"You have 1 mana; your cheapest card costs 2."

### 8. Prompts ask a question in plain words
- (confirmed) Optional prompts print the effect text and end in ".?" ("Assassin's Trophy: ... then shuffle.?").
- An opponent's tax ("Jace: they may pay {2}") is worded from its controller's side and offers "Always yes".
- Fact or Fiction showed two identical "Choose pile" buttons without the cards; opponents listed as
  "Opponent: 1/2/3"; "Pay composite" is a raw engine cost string; "choose 4" never says it means tapping four
  angels; target labels omit the zone.

### 9. The command-zone choice is safe
- The script took "Leave Sai in the graveyard" because it came first, and lost its commander for the rest of the
  game. Offer "Move to the command zone" first, with one line on why (you can cast it again for 2 more).

### 10. The stack stays readable
As Rook, I want the last resolved chain and pending triggers to stay visible for a moment, so a 250 ms AI step
doesn't make a response chain invisible.
- The STACK panel read "Empty" in several shots taken while spells were in play (partly screenshot timing).

## P2: Commander and multiplayer concepts (Jo, Sam)

### 11. Explain the commander in place
Command zone card hover: "Your commander. Cast it from here; each recast costs 2 more (tax 0)." Log commander
casts as "from the command zone (tax 2)". Turn "Cmdr 20/21" red near 21, with whose commander.

### 12. Round, not only turn
"Turn 12" with 3 lands reads as broken to an Arena player. Show "Turn 12 (round 3)" with a hover: every player's
turn counts.

### 13. Full names for shorthand
Upk, M1, Cmbt, Blk, Dmg, GY, Ex, Lib, TAX: show the current step's full name in the hint line and make the
nameplate hovers discoverable. Eliminated players show "Ex 100" when their cards left the game.

### 14. Quieter log
Collapse repeats ("+1/+1 counter on Plant" x14) and board wipes (17 "X is destroyed" lines from one Join the
Collective) into one expandable line, your losses first.

### 15. Recap and death screen name sources
"Since your last turn: lost Dryad Arbor (fight, Fight for the Throne, AI 3)"; "Last hit: AI 4 attacked with 15
creatures for 69" instead of "Last hit: Wraith".

## P3

### 16. Threat and open information on nameplates (Rook, Dev, Jo)
Untapped mana sources (already computed for the AI's prompt context in `phase-worker.ts`), hand count never
covered by permanents, board power in the nameplate hover.

### 17. An optional explain layer (Rook's condition)
Keyword and rule notes, "why do I have priority" sentences, first-time hints: behind a Settings toggle and a
hotkey, on by default for new players, off for experts. Always on for everyone: sources, owners, causes,
card hover on log names. The short "why priority" tag (stop: Blk, resp: X) can stay always on.

### 18. Small bugs to check
- The d20 overlay stayed up into turn 2 or 3 and covered the mulligan in two games (the script never clicked it;
  check whether it closes on its own and always when a prompt is yours). Its rolls did not match the log once.
- Third-person and truncated prompts (Jace tax, a Dragon trigger).

## What the personas want kept
The "Since your last turn" recap, "yours in N", attack and target arrows, the stack panel with effect text when
it has items, "in response to" lines, commander damage and tax chips, the phase tracker with stops, "deciding"
tags, "Let the AI decide", clickable graveyards, hidden face-down cards, hotkeys.
