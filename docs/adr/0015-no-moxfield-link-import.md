# 0015: No Moxfield link import; Moxfield decks come in as pasted text

Date: 2026-12-17. Status: Accepted.

## Context
Archidekt decks import from a link (`server/decks/archidekt.ts`, its unofficial public API). Moxfield is the
other deck site players use most, so link import was considered for it too. Findings (December 2026, from
third-party sources; Moxfield publishes no developer documentation):
- Moxfield has no official public API for third-party tools.
- The site and its API sit behind Cloudflare, which rejects non-browser clients (403 with an HTML page).
  A community library reports that a browser User-Agent alone does not get through: the TLS fingerprint
  is checked too.
- Sign-in is protected by a single-use Turnstile token that only a person in a browser can produce.
- Fetching from the player's browser instead fails on cross-origin rules, and getting around those would
  also be circumvention.
- Moxfield's plain-text export already pastes cleanly (set codes, `*CMDR*`, sideboard commander).

Sources: github.com/MarioMH8/moxfield-api, parse.bot's Moxfield listing.

## Decision
- No Moxfield link import. Getting past Cloudflare by imitating a browser, or reusing a signed-in session,
  is bypassing a site's bot protection, which this project does not do (docs/adr/0005: no scraping).
- Moxfield decks come in through the existing paste path: on Moxfield, Export, copy as text, paste.
- Revisit only if Moxfield publishes an API or grants this tool access in writing. A module would then
  mirror `archidekt.ts`: one file, a short cache, an approved identifying header, and paste as the fallback.

## Consequences
- Moxfield users take two extra clicks (export, copy) compared with Archidekt users.
- No dependency on Moxfield staying reachable, and nothing that breaks when its protection changes.
