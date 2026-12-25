# Architecture decision records

One file per decision that shapes the code: the context, what we chose, and what it costs. A new decision
gets the next number; a reversed one stays, marked `Superseded by NNNN`.

| # | Decision | Status |
|---|---|---|
| [0001](0001-existing-rules-engine.md) | Use an existing rules engine: phase.rs as WASM in a worker thread | Accepted |
| [0002](0002-engine-adapter.md) | Talk to the engine through one engine-neutral adapter | Accepted |
| [0003](0003-local-server.md) | A local Node server owns games and data; the browser is a client | Accepted |
| [0004](0004-pixi-board.md) | Draw the board with PixiJS; physics is cosmetic; menus are DOM | Accepted |
| [0005](0005-card-and-deck-data.md) | Scryfall bulk data, MTGJSON precons, pasted decklists | Accepted |
| [0006](0006-suggestions.md) | Deck suggestions from EDHREC and Commander Spellbook, no model of our own | Accepted |
| [0007](0007-ai-opponents.md) | The engine AI plays every seat; models only pick among legal options | Accepted |
| [0008](0008-live-and-dev-servers.md) | Separate live and dev servers | Accepted |
| [0009](0009-distribution.md) | Invite-only repo, prebuilt engine release, install script, no Docker | Accepted; invite-only part superseded by 0016 |
| [0010](0010-passing.md) | Passing uses the engine's auto-pass, behind one Skip control | Accepted |
| [0011](0011-explainability.md) | Explain the game in the server's log lines and an optional client layer | Accepted |
| [0012](0012-logging.md) | Server logs are OpenTelemetry log records, silent by default | Accepted |
| [0013](0013-lan-multiplayer.md) | LAN multiplayer behind one shared host key | Accepted |
| [0014](0014-play-styles.md) | Play styles reshape the engine's move, from its legal choices | Accepted |
| [0015](0015-no-moxfield-link-import.md) | No Moxfield link import; Moxfield decks come in as pasted text | Accepted |
| [0016](0016-public-repo.md) | Public repo: clone and engine download need no GitHub account | Accepted |
| [0017](0017-engine-default-brain.md) | Engine is the default brain; brains not set up are hidden | Accepted |
| [0018](0018-native-windows.md) | Native Windows, no WSL | Accepted |
| [0019](0019-chosen-card-art.md) | Players choose card art; their choice beats the skip rules | Accepted |
| [0020](0020-card-data-patches.md) | Fix misparsed engine cards with card-data patches | Accepted |

Reference docs that stay current with the code: [engine adapter contract](../engine-adapter.md),
[phase.rs integration notes](../engine-phase.md), [local model findings](../llm-local.md).
