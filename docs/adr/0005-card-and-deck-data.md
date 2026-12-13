# 0005: Card and deck data

Date: 2026-12-09. Status: Accepted.

## Context
Card data and images must be free, legal to use and polite to fetch. Decks come from many sites, and some
of them block automated imports.

## Decision
- Card data comes from Scryfall's bulk files, imported into SQLite. The default is `oracle_cards` (one
  printing per card); `default_cards` keeps every printing.
- Scryfall requests send a User-Agent and Accept header. Images are fetched on demand, cached locally and
  reused for 24 hours or more, with card endpoints kept to about 2 requests per second.
- Decks are pasted as text (Moxfield, Arena, MTGO, Archidekt formats). Moxfield blocks other sites
  importing by link. Archidekt's undocumented public API is used for links, wrapped in one module.
- Official precons come from MTGJSON's static deck files, cached for a day.

## Consequences
- No scraping. Outside APIs that break degrade one feature, not the app.
- Printing art for pasted set codes needs `default_cards`, a larger download.
