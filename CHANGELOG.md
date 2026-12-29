# Changelog

Versions are git tags `vX.Y.Z`. Each release names the phase.rs engine build it was tested with
(`engine.version`, prebuilt as GitHub release `engine-<commit>`). Make one with `bash scripts/release.sh X.Y.Z`.

## 1.11.0 (2026-12-29)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`), with card-data patches (docs/adr/0020).

- Choices of several modes ("choose three, the same mode more than once") open one list with a count per mode
  instead of a button per combination; modes the rules don't allow right now are greyed out.
- A knocked-out player's nameplate says why ("Out: 21 commander damage from your Kotis, the Fangkeeper").
- Transformed Incubator tokens show their Phyrexian art.

## 1.10.1 (2026-12-28)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`), with card-data patches (docs/adr/0020).

- Hotfix: attacks start with nothing selected again (1.9.0 pre-selected last turn's attackers).
- The deck art picker scrolls cards and tokens as one list; tokens were squeezed into a single row.

## 1.10.0 (2026-12-27)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`), with card-data patches (docs/adr/0020).

- Coin flips show on the board like dice rolls: a coin per flip that lands on Won or Lost (a long run shows its
  last 8 flips).
- Library searches with a rule across the chosen cards say it ("choose up to 2 cards that share a land type"),
  and a refused pick names the rule.
- Optional replacement effects name their card and quote its text (Pavel Chekov: "If you would draw a card, you
  may instead..."), with "Yes, use <card>" and "No, draw normally".

## 1.9.0 (2026-12-27)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`), with card-data patches (docs/adr/0020).

- Attacking: choose a target (its button, its nameplate or a planeswalker), then click creatures to send them at
  it. Changing the target never moves creatures already sent; arrows show each one's target while you pick; a
  creature that can't attack the chosen target says so instead of going elsewhere.
- Last turn's attack is offered again ("Attack with N" confirms it; Space still means No attack).
- Choices with one possibility are made for you: the only creature a cost can sacrifice, the only legal target
  when it isn't yours. Combat damage split among several blockers is assigned by the engine.
- Triggers resolve in default order with Space; "Order triggers..." opens the list, which now scrolls, and
  identical triggers skip it.
- Fewer stops is the default passing mode (saved choices stay). Pass stays the main button unless a land or spell
  is playable; Enter takes the highlighted choice where there is nothing to pass.

## 1.8.1 (2026-12-27)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`), with card-data patches (docs/adr/0020).

- Hotfix: games on the live server failed to start in 1.8.0 (missing engine.version in the live copy).

## 1.8.0 (2026-12-27)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`), with card-data patches (docs/adr/0020).

- Witherbloom Command can be cast again (it crashed the engine). The land to return is picked when you cast it,
  up to one already in your graveyard.
- An engine crash stops the game with its reason on screen instead of leaving a player "deciding" forever, and
  writes a report to data/crashes/ that `npm run replay:crash` replays in a fresh engine (docs/engine-phase.md).
- Importing a precon released after your card data was installed fetches its new cards from Scryfall.
- Tap-to-pay buttons name the keyword (improvise, delve) instead of always "convoke"; a miracle reveal says it
  reveals, with the cast offered when its trigger resolves.

## 1.7.0 (2026-12-25)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`), with card-data patches (docs/adr/0020).

- Choose art lists the tokens the deck's cards make (Food, Treasure, Spider...). A pick shows on the tokens that
  seat creates in game and beats the engine's own token art.
- SOLDIER Military Program puts counters on up to two Soldiers (picked as the trigger goes on the stack).
- Meatsqueak, Hoard Lord gives Squirrels you control +3/+3 for every seven Foods, instead of always +3/+3 to itself.
- Fixes for misparsed engine cards are patches to its card data that turn themselves off once phase.rs fixes the
  card; `npm run check:patches -- --latest` shows whether each is still needed upstream.
- Theme cards (Spider-Verse from Marvel Super Heroes) no longer replace the real card of the same name; decks
  that imported one are moved to the real card the first time the server starts.
- Optional targets say "Skip this target" instead of "Target nothing".

## 1.6.0 (2026-12-24)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`).

- Ordering triggers opens a list with up and down buttons (top resolves first) instead of one button per order.
- "May" choices show Yes, No and Let the AI decide; the "Always yes/no" answers sit behind "Remember my answer...".
- Choosing X is one number field, starting at the most you can pay, instead of a button per value.
- Library searches accept any cards, like discards: the engine lists only some combinations of a big library.
- Extended-art and full-art printings are skipped like borderless ones. A deck card stored only in hard-to-read
  printings uses a readable one looked up on Scryfall once one exists.
- Local-model AI turns are faster: the model gives a reason only while a player shows AI reasoning, is not asked
  for a line once its seat spoke this round, and gets a shorter game summary.
- An AI seat taking a while over its move shows a spinning "thinking" tag on its name plate.

## 1.5.0 (2026-12-24)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`).

- AI players get random first names each game (Mae, Otto, Wren...), used on the board, in the log and in table talk.
- Talk at the table: seated players type in the Table talk tab ("Say something to the table"). AI players see the
  line and can answer it the next time they speak; in LAN games players talk to each other.
- Discarding down to hand size (and other "discard N" choices) accepts any cards. The engine lists only 64
  combinations from the first 12 cards, so most picks from a big hand were refused.
- Rooms, split and adventure cards show their art when their second half is in play (Prop Room was a blank tile).

## 1.4.0 (2026-12-23)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`).

- Choose the art for each card: "Choose art" in the deck editor shows the deck's cards, then every printing of the
  clicked one (from Scryfall, cached for a week). Your pick beats the skip rules and survives decklist edits;
  "Default art" removes it (docs/adr/0019).
- Paying mana by hand works again: lands and other per-card mana sources glow and can be clicked while paying.
  The engine renamed the list they come in, so only "Activate" sources (Arcane Signet) were offered.
- Graveyard casts say so and name what allows them ("Cast Rampaging Baloths from your graveyard (Exploration
  Broodship)"), and the permanent that allows them (Exploration Broodship) lists them in its own menu.
- Textless promos (Festival and similar printings with no rules text) are skipped like borderless ones.

## 1.3.0 (2026-12-21)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`).

- AIs no longer pile on you: ties between opponents go around the table instead of to seat 0, and each AI moves
  its attacks to the opponent it has hurt least once one is 8 damage ahead (lethal swings and payback still go).
- Very Easy and Easy attack less: Very Easy sends at most half its attackers and only ones that survive the
  defender's biggest blocker; Easy keeps one creature home.
- Clicking a hand card casts or plays it; cycling, channel and other abilities used from hand ask first and name
  the keyword, cost and effect ("Cycle Gempalm Incinerator ({1}{R}, discard): draw a card"). Hovering a playable
  card says what a click does.
- Modal spells say the target comes after the mode.
- A refused attack says why: "Psychosis Crawler, 2 Wizards and Trance Kuja must attack this combat if able (AI 3's
  Kardur, Doomscourge).", a required attack at the wrong player names the allowed ones, and can't-attack creatures
  name their cause. While building the attack, the bar lists the creatures that still must attack.
- Escape and other costs that exile several cards from a graveyard (Kroxa, Titan of Death's Hunger) open the card
  picker; before, the engine listed no choices and the cost could not be paid.
- Cards show English, bordered printings: borderless and non-English printings are skipped while another exists.
- Card pickers with many cards (a library search) scroll inside the window, so Confirm stays on screen.

## 1.2.0 (2026-12-20)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`).

- Graveyard effects that reach each opponent or each player (Kefka, Dancing Mad; Espers to Magicite) say whose
  graveyards were empty, so a player with nothing to take doesn't look skipped. Free-cast windows list the cards on
  offer and whose they are.
- AI loop guard covers attacks and blocks: an AI seat whose attack keeps coming back (an attack tax such as Ghostly
  Prison or Propaganda it cannot pay, often after its play style redirected the attack) now declares no attack after
  two tries, and blocks likewise, instead of deciding forever.
- Modal double-faced cards: the cast buttons name each face and its cost ("Cast Tergrid's Lantern ({4}{B}), the back
  face"), and hovering a button shows that face of the card.
- Card art: "poster" printings (Secret Lair and The Lord of the Rings cards whose title and rules text are drawn
  into the art, such as Displacer Kitten SLD 2506) are skipped like hand-drawn ones, also in decks already saved.
- Attacking: creatures picked before the target now follow it. Before, they stayed on the first opponent (AI 2)
  even after you chose another. To split an attack, pick creatures, then a target, then more creatures and another.
- Number and other named choices no longer read "Choose a [object Object]": Expert-Level Safe asks "Expert-Level
  Safe: choose a number from 1 to 3". Choice kinds sent in the engine's other JSON form are read the same way
  everywhere (stack keywords, cast offers, extra costs, zones).
- Decks page: a search box (deck name, commander, "precon", or colors like `ub`) and a sort menu (recently
  changed, name, commander, most colors, remembered), with a count such as "12 of 40 decks".
- Choices that showed the engine's own names now say what they do:
  - A creature that enters attacking (Rootha's Elemental tokens and the like): "Elemental enters the battlefield
    attacking. Choose who it attacks." with buttons "Attack AI 2", "Attack Jace (AI 3's planeswalker)".
  - Free casting from a list (Abstract Performance, Invoke Calamity): "Cast Twinflame for free" per card and
    "Done: cast nothing more", instead of "Free Cast Window Choice: 34".
  - Unless costs, attack taxes (Ghostly Prison), top or bottom, the legend rule, exert, untap choices, equip,
    crew, saddle, enlist, gift, votes, proliferate, populate, explore and pay-an-amount prompts.
  - Copies that may get new targets ("New targets: AI 3" or "Keep the same targets"), dividing damage or counters
    ("2 to Elemental, 1 to AI 2"), combat damage among blockers and trample, cascade and discover ("Don't cast it
    (it goes to the bottom of your library)"), modal double-faced cards and other casting variants, "choose one"
    effects (the branch's own text), ward costs, "an opponent may" offers, mulligan bottoms, reveal, library
    ordering, copy targets, counter removal and moving, coin flips and die rolls.
  - Any other unnamed choice names the player or card it points at instead of an id number.

## 1.1.2 (2026-12-20)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`).

- Windows installer: installing Node.js or Git no longer fails with "call depth overflow" (1.1.1 named a helper
  after winget, so it called itself).

## 1.1.1 (2026-12-19)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`).

- The Windows installer numbers its 4 steps and says to keep the window open until "Installed. All done.":
  winget's own "Successfully installed" after Git no longer reads like the end, and setup's "Setup done" line is
  left out while the installer still has steps to go (macOS and Linux too).

## 1.1.0 (2026-12-19)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`).

- Windows without WSL: paste one line into PowerShell (README, Getting started) to install Node.js and Git,
  download the game and get an "MTG Commander" Desktop icon that updates and starts it. The launcher, setup and
  engine download are now Node scripts (`scripts/launch.mjs`, `setup.mjs`, `fetch-engine.mjs`) shared by every
  system; `./commander` and `Commander.command` work as before. Setup no longer needs curl or the GitHub CLI.
- The play log says when an AI seat uses or skips a "may" effect ("AI 3 skips Foundation Breaker: destroy target
  artifact or enchantment"), so a targeted card that survives has a reason.
- Ricardo Cavolo's hand-drawn Secret Lair printings (the *Odds and Ends* precon) are skipped like MSCHF's: the
  card shows its regular art when another printing exists.
- AI seats default to the *Engine* brain. The New game menu lists only brains this machine can run, instead of
  greyed-out ones with a reason; the README says what each brain needs.
- The play log names the monarch's end-step draw ("The Monarch's trigger resolves") instead of "a card's trigger".
- Several lifelink creatures hitting at once each get their own "gains N life (lifelink, ...)" line, instead of
  "gains 6 life (x2)" with no source.
- An activated ability is logged before the lines saying what it targets, as spells already were.
- The Precons tab lists every Commander precon released so far, not only the last 12 months. Use the filter to
  find one by name, set or set code.
- Choices where you pick which player chooses ("an opponent chooses", or whose cards are chosen from next) say so
  and name each player, instead of "Choose Zone Opponent Chooser: 0".
- Deleting a deck no longer pushes the confirm button out of its tile: the second click is a red check mark.

## 1.0.0 (2026-12-19)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`).

The first public release: anyone can install and play, no GitHub account needed.

- The repo is public (docs/adr/0016). The installer clones with plain git, and the prebuilt engine downloads
  over HTTPS (still checked against its SHA-256), with the GitHub CLI only as a fallback. Clones made before
  2026-12-19 must be cloned again: history was rewritten once to remove personal details.
- SECURITY.md says how to report a vulnerability privately; CODE_OF_CONDUCT.md, bug and idea forms for issues,
  and a pull request checklist are in place for contributors.
- Vite 8 (from 5) fixes GitHub's 10 Dependabot alerts (1 critical), all in the dev server and its esbuild; the
  game server players run was never exposed. The next start reinstalls packages on its own. The dev server no
  longer reloads when the live server rebuilds `.live/`.

## 0.10.0 (2026-12-18)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`).

- `./commander` starts the game without npm: it offers new changes from GitHub (`git pull --ff-only`), catches
  up packages, card data and the engine only when they changed, starts the live server and opens the browser.
  On macOS, double-click `Commander.command`. The installer offers a Desktop shortcut (macOS) or an
  applications menu entry (Linux).
- AI turns with a local model are faster on big boards: the board sent to the model groups identical
  creatures ("Vampire 5/5 x45 (12 tapped)"), the engine searches once per AI move instead of twice, and the
  model is not asked when a seat's only play is one spell or pass. With `OTEL_LOGS_EXPORTER=console` each AI
  step logs its engine time, model time and prompt size.
- Rebuilding the engine no longer changes a running live server's next game (live copies the engine build).
  A card image that failed to load is retried instead of staying blank; joining another game leaves the
  previous one; the card importer runs from any folder.
- `npm run setup` reinstalls packages when the locked packages changed since the last install; before, it only
  installed them when `node_modules` was missing, so a pull that added a package broke the next start.
- Splitting cards into piles (Fact or Fiction and other pile effects) opens the card picker: pick the
  cards for pile 1, the rest are pile 2, each card tagged with its pile. Any split can be made, not only
  the engine's four sample splits.
- MSCHF's hand-drawn Secret Lair printings are never shown when another printing exists, even if a
  pasted list named one. Saved decks are unchanged on disk.
- The emblem art in the hover tip keeps its card shape.
- Choosing how to cast a card (Morph, Evoke, Dash, Blitz, Bestow and the other alternative costs) says what
  each option does: "Cast normally for {2}{B}" or "Cast face down as a 2/2 ... for {3}", under the title
  "Grim Haruspex: choose how to cast it".
- AI seats no longer spend Basalt Monolith's (or Grim Monolith's) own mana to untap it, which gained
  nothing and repeated up to four times a turn.
- An AI seat that starts the same spell or ability twice from the same spot without it happening (a spell
  it cannot pay for, then backs out of) passes instead of trying forever, which froze a game.
- AI model seats: "agrees" log lines name the move actually played after the seat's style; a model target on
  the other side from the engine's (removal aimed at its own permanent) is not taken; reasons are written in
  the first person, so "you" never seems to mean the human; no double period after ability text; a table-talk
  line the seat already said this game is dropped.
- A trigger whose source has left the game still names that card instead of "a card".
- The Fair fight checkbox sits on one line next to Start game.
- Moxfield's plain-text export imports as is. When a list marks no commander, the first card becomes the
  commander if it can lead the deck and covers its colors (two partners at the top become a pair); failing
  that, the only card that could lead it. The preview names the inferred commander so a wrong guess is easy
  to fix with *CMDR*.
- Decided against Moxfield link import (docs/adr/0015): Moxfield blocks non-browser clients, and getting
  past that would bypass its bot protection. Moxfield decks keep coming in as pasted text.

## 0.9.0 (2026-12-16)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`).

- AI play styles now change how the AI plays, not just what it says. The engine still plans each move;
  the style picks who to attack, which blocks to add and which target to hit, from the engine's legal
  choices. Aggressive hits the weakest, Political the leader, Controlling the biggest board (and removes
  the biggest creature), Combo whoever has the least mana open.
- New styles: Grudge (hits back at whoever hurt it most), Defender (keeps blockers home, blocks to survive
  or trade, chumps only when an attack would be lethal) and Battlecruiser (builds for two rounds, never wipes
  the board unless it is losing, swings at the biggest board).
- Fair fight, on the new-game screen: AI opponents don't pile on a player who is already far behind.

## 0.8.0 (2026-12-16)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`).

- Table talk can no longer reveal a card in the speaker's hand or mention a player who is not at the table:
  the talk model no longer sees the hand, and a line that names a hand card or a made-up seat is dropped.
  The prompt also asks for plain words and only plays that happened.
- The log no longer says a search "finds nothing" before the found card arrives. A double-faced card is
  named by the face it had in play. Equipment and Auras attaching, a targeted creature being tapped, and
  cards exiled from a graveyard now get a line, so a "targeted by" line is followed by what happened.
- Prompts name the card asking: "Dispatch: choose a target", "Unexpected Windfall: to pay its cost, discard
  1 card" (options read "Discard ..."), "Adventure: cast Bonecrusher Giant now?". Effect text is cut at a
  word, trigger prompts show the whole effect, mode names drop "{0}" and long dashes, and identical options
  for different cards are numbered ("Target AI 3's Myr (2 of 3)").

- The top card of a library shows when you may see it (Summoning Materia, Future Sight, Courser of
  Kruphix), left of the graveyard and labeled "Library top". Hover it to read it; it glows when you can
  cast or play it, and you click or drag it like a card in hand.

- Spells on the stack show their card. The stack panel has the art and the hover preview for spells,
  not only abilities, and the board shows the spells at the right edge of the table, newest in front.

- Sharper card images. A card named without a set uses its newest high-res scan instead of the newest
  printing, which is often a low-res preview. Card pickers, graveyard and exile lists and effect chips load
  the normal size instead of the small one.
- Table talk: each AI player says at most one line per round, about what just happened to it, what it did
  on its turn, or what it plans next, naming the real card or player. It stays quiet when it has nothing
  to say.

- Mana payment says what each choice does. Sources read "Sacrifice Treasure: add {R} (red)" or
  "Tap City of Brass: add {U} (blue) (deals 1 damage to you)" and glow on the board, so you click the
  card you want to pay with. Color choices read "Add {G} (green)". During a payment the pass button
  reads "Finish paying". Lands and Treasures now appear as choices while you pay (they were missing,
  leaving only Back when picking a Treasure), and identical sources show one button.

- Auras and Equipment sit tucked behind the permanent they are attached to, peeking out up and to the
  right, instead of in the back row. Hovering either one outlines the whole group. An equipped creature
  no longer shares a pile with an unequipped twin.
- Card choices say what they do. Scry, surveil, look-at-the-top (Impulse and the like), manifest dread
  and connive get a plain title ("Scry 2: pick the cards to keep on top of your library. The rest go to
  the bottom."), and every card in the picker shows where it will go (Top, Bottom, Hand, Graveyard,
  Discard, Keep), updating as you pick. A selection the engine doesn't offer now says so.
- Bracket names follow the December 14, 2026 update: Exhibition, Battlecruiser, Clash, High-Power,
  Unlimited. The estimate itself still uses the engine's older rules until phase.rs updates them.

## 0.7.1 (2026-12-14)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`).

- LAN guests no longer get a blank screen on taking a lobby seat (the page used a browser call that plain-http
  pages lack). A screen that fails to load now says why.
- Double-faced cards show the side in play: a modal card played as its back (Kazandu Valley) or a transformed
  card shows its back face on the board, in the zoom and on the stack.
## 0.7.0 (2026-12-14)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`).

- The Play button on a deck opens New game with that deck in seat 1 (it used to pick the first deck).
- LAN play fixes from a full review. A guest can no longer take the host's seat while the host is on another
  screen. Invite links clicked in webmail or a web chat work the first time. A refused join shows the real
  reason. Rematch puts the whole table in one new game instead of one game per player. Guests can't start
  games they could only watch. Invite links keep working if the host's network address changes. With several
  players, the turn recap, knockout panel and log highlights find your own lines again. A closed connection no
  longer stays in memory.
- The host can take seat 1 again from the Join screen after leaving a shared game.
- LAN lobby: a game with Player seats opens a lobby first. Each friend takes a seat from Join, picks their own
  deck (or adds one in a new tab) and presses Ready; the host starts the game when everyone is ready.

## 0.6.0 (2026-12-13)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`).

- New game: choose 2, 3 or 4 players. Engine test covers a three-player game.
- LAN multiplayer: `LAN=1 npm start` lets friends on your network join with an invite link that carries a
  shared host key. Seats can be set to Player; a new Join screen lists open seats. With several players, undo
  is off and other machines can't spectate. See docs/adr/0013.
- Audit fixes. A deck line with a quantity over 100 is refused instead of hanging the server. A non-JSON
  reply (an EDHREC block page) no longer replaces the cached copy. Outside requests time out after 15 s.
  Bad game requests answer 400, not 500. `HOST_KEY` must be letters, digits, `-` and `_`. A player whose
  seat was taken while disconnected sees why instead of retrying forever.
- Play-test fixes (persona round 5). A seat whose engine AI finds no move now passes (or takes its first legal
  option) instead of freezing the game; a game that does stop says so in the hint line. The play log reads in
  order within a turn and adds what was missing: creatures that die, permanents exiled or bounced, searches
  (with their source, or "finds nothing"), extra draws, poison counters, triggers resolving alone, control
  changes (owner kept), life paid to cast a spell, and the main damage source in knockouts. Opponents' card
  text on the stack reads in the third person ("AI 2 loses 1 life"), not as if it meant you. The explain notes
  show combat notes in combat (not main phases) and are corrected against the rules. Nameplates sit above the
  cards, count untapped mana rocks and Treasures in Open, and name the commander behind Cmdr damage. Your own
  targetable permanents glow blue; real targets come before "Target nothing". Knocked-out players show no
  piles. Readable prompts for X costs, cast offers and Adventures; "multikicker"; the pass button no longer
  says Resolve; a spell being cast shows its name, not "a face-down card"; the creature-type window closes
  when its prompt ends.
- Docs: architecture decision records in `docs/adr/` replace the spike, research, decision and plan docs and
  the play-test feedback docs; CONTRIBUTING.md; README covers the explain notes and links both.

## 0.5.0 (2026-12-13)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`).

- An explain layer, on by default (Settings > Help, or the `?` key): a short rules note under the hint line
  for what the game is asking (blocking, the stack, your main phase, mulligans, discarding to seven) and the
  commander rules in the commander's hover. Off, the hover keeps one line. The turn header shows the round
  (the active player's own turn count). Nameplates show untapped lands ("Open 3") and turn red near 21 commander
  damage or 10 poison; their hover adds creature count and total power. Commander casts say what the next one
  costs. Fact or Fiction style piles list their cards, and an opponent's tax (Jace, Rhystic Study) is worded to
  the player paying it. The opening roll gives way to your first decision if it ever stalls.
- The server no longer writes game messages or errors to the terminal. Logs are OpenTelemetry log records, off
  unless `OTEL_LOGS_EXPORTER` asks: `console` for JSON lines on stdout, `otlp` to send them to a collector
  (standard `OTEL_EXPORTER_OTLP_*` variables). Only the startup line with the app's address is still printed.
- The play log says why (docs/explainability-feedback.md): life changes name their source ("You, AI 3 and
  AI 4 lose 1 life (AI 2's Psychosis Crawler)", "lifelink, your Sunblast Angel"), one line per drain; knockouts
  say why and name the last hit; lines about a permanent name its controller ("AI 2's Mountain is destroyed")
  and take that player's colour; abilities resolve as "X's trigger" instead of looking like a new cast; monarch
  changes, mills and cards returning from a graveyard or exile are logged; repeats and board wipes collapse into
  one line. Target choices name the owner ("Target AI 2's Mountain"). Optional prompts ask a plain question,
  "Move to the command zone" comes first, and the monarch and initiative hovers no longer say "you" on an
  opponent. The hint line says why nothing glows ("your cheapest spell costs 3 and you have 2 untapped lands"),
  the recap names what cost you life, the stack panel keeps the chain that just resolved, knocked-out players
  read "Out of the game", and the game-over summary lists the knockouts.
- `install.sh` sets up a new machine in one go: detects macOS or Linux (WSL on Windows), installs missing
  prerequisites (Homebrew, git, curl, Node.js 22, GitHub CLI) after asking, signs in to GitHub, clones, runs
  `npm run setup`, and offers Ollama with a model. `--dry-run` shows the plan. Attached to each release.
- Passing reworked into one Skip turn button (End turn on your own turn, `Enter`): it passes everything
  until the turn ends, opponents' spells included, even when you hold an answer. Press it again, or
  `To my turn` on the banner, to keep skipping until your next turn (`Shift+Enter` goes straight there).
  Your stops and required choices (blockers, discards, targets) still stop it, and the skip resumes after
  a required choice.
- Cards you can choose in a graveyard or exile (a Reanimate target, a flashback cast) are highlighted and
  clickable in the pile window, and the pile on the board gets a gold outline when it holds one.

## 0.4.0 (2026-12-12)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`).

- The local brain works with any Ollama chat model: it uses `model` from `brains.local.json`, else
  `OLLAMA_MODEL`, else the most recently pulled chat model. The menu and log name the model. Brain id `qwen` is
  now `ollama` (rename it in your `brains.local.json`). README: Ollama setup and test steps, with links.
- Claude: the *Claude* brain uses the Anthropic API (`ANTHROPIC_API_KEY` or `ant auth login`) and falls back to
  Claude Code when neither is set. Brains can name a `fallback`.
- Face-down permanents show Wizards' printed reminder card (Morph, Manifest, A Mysterious Creature for disguise
  and cloak) with a chip naming the cause, instead of a blank white card; foretold cards get a FORETOLD chip.
  Hover explains how to turn it face up; your own show the card underneath. The log says "a face-down card".
- Table talk and LLM brains react to the game: prompts get a game summary (attacks, eliminations, big
  moments), this turn's plays and what other seats said, and the seat's strategy (style, grudges, its own
  recent lines). Each style has a table-talk voice. Repeated lines from a seat are dropped.
- Abilities that ask you to name something (a card type, a creature type) open a choice window; short lists
  are buttons (1-9 keys), long ones a search box.
- Hover zoom no longer shows board cards behind an open window (mulligan, choices, piles, menus).
- An open window owns the keyboard: 1-9 press its numbered buttons, Space/Enter its primary one; nothing
  reaches the board underneath.
- The action bar's scrollbar no longer covers the bottom of its buttons and eats the first click.
- The app opens at http://commander.localhost:5174 (dev: :5173); 127.0.0.1 and localhost still work.
- Deck tiles line up whether or not they are precons, and color pips no longer get cut off.
- The brain menu shows short names ("Local (Ollama)"); the description, local model and fallback are its tooltip.
- End-of-game text reads naturally: "You win!" (not "You wins"), and the summary says how each AI played.
- Bedrock uses the global cross-region inference profile (`global.anthropic.claude-haiku-5-5`) through the
  Bedrock Runtime endpoint; a regional profile (`us.`, `eu.`, ...) can be set as the model. No console access
  request is needed for current Claude models.

## 0.3.1 (2026-12-12)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`).

- Docs: README "Live and dev servers" section (ports, what each runs, shared data, `DB_PATH` for throwaway
  data, the restart workflow); current AI brains, settings, environment variables and troubleshooting.

## 0.3.0 (2026-12-12)

Engine: phase.rs `6d2b1e7` (release `engine-6d2b1e7`).

- Live and dev servers: `npm start` serves a frozen copy of the app on :5174, so code edits and dev restarts
  never end a game there. The dev API moved to :5176 (Vite stays on :5173).
- Play log: each turn's header sits above that turn's own lines; casts come before what they target; tokens
  name their source; Ring temptations, responses ("in response to") and resolutions on a busy stack are logged;
  lines about you or your cards are highlighted; a "since your last turn" recap opens your turn.
- Being knocked out opens a panel with what hit you and Watch fast, Rematch or Leave.
- No more "stale action" bounces from the server auto-passing a priority window it had just shown you.
- Faster turns: steps where nothing happens no longer pause; a Fast button skips all pauses between AI moves;
  the turn header says how many turns until yours.
- Prompts say what they ask: "Vanquisher's Banner: choose a creature type", "Fleshbag Marauder: sacrifice 1
  permanent", discards with their source. Token abilities read "Sacrifice this token", not the source's name.
  Keyword abilities on the stack read "(crew)" or "(equip)".
- Long named choices (creature types, card names) open a search box with your own cards' types first.
- Harmful targeted effects list opponents first; your own targets read "yourself" or "(yours)", with
  graveyard sizes when the effect is about graveyards.
- Declare blockers shows incoming unblocked damage against your life, red when lethal.
- The mulligan opens your hand large with Keep and Mulligan; the opening roll skips on any key.
- Step tracker: upkeep, draw, main, combat, attack, block, damage, main 2 and end, with a dot where you stop.
- Number keys show on action buttons; Undo shows `Z`.
- Nameplates: commander damage reads `Cmdr 9/21`; hovering a plate lists damage per commander and explains
  the labels. Lands sit in a tight fan, so boards stay readable.
- Stack entries list their targets and full text.
- Casting a commander says "from the command zone (tax +N)".
- End-of-game summary counts each AI's blocks and instant-speed plays.

- The local Qwen model (Ollama) is now the default brain. When it can't run, seats use another local brain or
  the engine alone, never a paid service.
- New hosted brains, each enabled by its key: Claude through the Anthropic API, Claude on Amazon Bedrock
  (a Bedrock API key in `AWS_BEARER_TOKEN_BEDROCK`, or AWS credentials), OpenAI, Google Gemini and OpenRouter.
- Breaking: the local OpenAI-compatible server's key moved from `OPENAI_API_KEY` to `LOCAL_API_KEY`, so an
  OpenAI key is never sent to a local server.

- Fixes: the live and dev servers wait for each other's database writes instead of failing with "database is
  locked", and a game that fails to start no longer leaves its engine running; bracket estimates run one at a
  time instead of one engine per deck at once; leaving a game while it loads closes it; the server refuses
  requests for any other host name (DNS rebinding).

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
