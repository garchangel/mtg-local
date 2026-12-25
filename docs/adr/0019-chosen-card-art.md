# 0019: Players choose card art; their choice beats the skip rules

Date: 2026-12-23. Status: Accepted. Amends the printing choice in `server/cards/lookup.ts` (skip rules).

## Context
Each deck card shows one printing: the one a pasted list or import named, else a default. Hard-to-read
printings (borderless, textless, poster, non-English, hand-drawn) are skipped even when a list names them,
because imports carry printings nobody picked. Players want to pick the art themselves. Fresh installs load
Scryfall's oracle_cards file, one printing per card, so the local card table cannot list the alternatives.

## Decision
- The deck editor has a "Choose art" button: the deck's cards as a grid, then every printing of the clicked card.
- Printings come from Scryfall's search (`unique=prints`), fetched on demand and cached for a week. Each one is
  stored in a `card_prints` table (not `cards`), so browsing never changes another card's default art. Images
  resolve from `cards`, then `card_prints`.
- The pick is stored in `card_art (deck_id, oracle_id, printing)`. Saving the deck list replaces `deck_cards`
  but leaves `card_art` alone, so picks survive edits without set codes in the text.
- A player's pick wins over the skip rules. Hard-to-read printings are still offered, listed last and marked.
  Printings from pasted lists and imports keep the skip rules.
- "Default art" removes the pick.

## Alternatives
- Local printings only: no network, but the picker is empty on a default install.
- A flag on `deck_cards`: needs a column migration, and the text-based edit path would drop it.

## Consequences
- Opening a card's printings costs one to three Scryfall API requests, once a week per card.
- A pick for a card later removed from the deck stays in `card_art` and comes back if the card is re-added.

## Tokens (added in 1.7)
The picker also lists the tokens the deck's cards make (Scryfall `all_parts`), and a pick is stored in `card_art`
under the token's oracle id like any card. In a game, a token the seat owns takes the pick when its name, power,
toughness and colors match the picked printing (name and colors alone for tokens printed without power and
toughness, such as Food). The pick beats the engine's own token printing. Double-faced tokens are not matched.
