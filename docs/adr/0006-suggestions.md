# 0006: Deck suggestions from EDHREC and Commander Spellbook

Date: 2026-12-10, revised 2026-12-13. Status: Accepted.

## Context
Players want popular cards for their commander and combos their deck has or is close to. EDHREC has no
official API. Commander Spellbook has a public backend API.

## Decision
- `server/suggest/` wraps both behind one module, through a SQLite HTTP cache kept for 7 days.
- EDHREC's JSON pages are unofficial and expected to break; a failure hides the panel, not the deck.
- No suggestion model of our own (embeddings and co-occurrence). Decided 2026-12-13: it would need
  retraining as sets release, which costs more than it gives a personal project.

## Consequences
- Suggestions are only as fresh as the cache and the outside sites.
- The bracket estimate comes from the engine, not from these services.
