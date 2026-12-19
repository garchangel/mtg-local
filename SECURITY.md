# Security policy

## Reporting a vulnerability

Report it privately through GitHub: the repository's **Security** tab, then **Report a vulnerability**.
Please don't open a public issue for it.

Say what an attacker can do, what they need (same machine, same network, a crafted deck list, a link the
player opens) and how to reproduce it. This is a free hobby project maintained in spare time: expect a reply
within a couple of weeks, and a fix in the next release once the problem is confirmed.

Only the latest release is supported. Fixes are not backported.

## What counts

The app runs on the player's own machine. By default the server listens on 127.0.0.1 only, and it checks
the Host and Origin headers of every request. In scope, for example:

- A web page the player visits can drive or read the local server (DNS rebinding, cross-site requests).
- In LAN mode (`LAN=1`), another machine on the network gets in without the host key, takes the host's seat,
  starts games, or sees hidden information such as other players' hands
  ([docs/adr/0013](docs/adr/0013-lan-multiplayer.md)).
- A pasted deck list, a deck link or data from a card or suggestion source can write files outside `data/`,
  run code, or inject script into the page.
- API keys for hosted AI brains reach anyone other than the provider they belong to.

## What doesn't

- LAN mode is plain HTTP for a trusted home network. Someone who can watch that network's traffic can read
  the host key. Serving it over the internet is not supported.
- Anyone with access to the host machine can read its data and API keys.
- AI opponents, including model brains, may play badly or say odd things. Models only pick among the rules
  engine's legal moves.
- Rules engine bugs belong to [phase.rs](https://github.com/phase-rs/phase/blob/main/SECURITY.md) unless this
  project's adapter causes them. Scryfall, EDHREC, Commander Spellbook, Archidekt and MTGJSON problems belong
  to those services.
