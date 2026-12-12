# Sharing plan

Goal: invited people can clone the repo and play on their own machine with one setup command.

## Decisions (2026-12-10)

- **Access: invite-only.** The repo stays private. Collaborators are added on GitHub and use the GitHub CLI.
- **Commit identity:** the repo's git config uses the GitHub noreply address. The first 6 commits still
  carry a local machine address; rewrite them only if the repo goes public.
- **Platforms:** macOS and Linux. Windows via WSL; no native Windows setup.

## Phase 1: anyone invited can run it

| # | Item | Status |
|---|---|---|
| 1 | Prebuilt engine: `scripts/package-engine.sh` makes a ~60 MB archive with phase.rs's licence files; setup downloads release `engine-<commit>` with `gh` and checks its SHA-256; source build is the fallback | done, release `engine-6d2b1e7` published |
| 2 | Smaller card data: `oracle_cards` by default (26 MB download, ~230 MB database instead of 81 MB and ~750 MB), raw download deleted after import; stored printings missing from the data fall back to the card's default art; `CARD_DATA=default_cards` keeps every printing | done |
| 3 | AI brains auto-detect: `claude` on PATH, Ollama model pulled; missing ones are disabled in the menu with a reason, and the default falls back to one that works | done |
| 4 | Windows: WSL only | done (README) |
| 5 | `npm start`: builds the client and serves it from the API server on one port, no file watching; since 0.3.0 from a frozen copy in `.live/` so dev edits never touch it | done |
| 6 | First run: engine-missing error says to run setup; deck screen says to import a deck first | done |
| 7 | Legal: Fan Content Policy notice, Scryfall and MTGJSON credits, MIT-0 scope | done (README) |

## Phase 2: reuse and modularity

8. Local AI overrides: a git-ignored `config/ai/brains.local.json` merged over the shipped config, so prompt
   tuning survives `git pull`. Done.
9. Generic OpenAI-compatible local backend (LM Studio, llama.cpp): `server/ai/openai-compat.ts`, brain `local`. Done.
10. Document the engine adapter contract (`server/engine/adapter.ts`) so another rules engine can plug in:
    `docs/engine-adapter.md`. Done.
11. CI downloads the released engine and runs the engine integration tests; `REQUIRE_ENGINE` fails instead
    of skipping. Done.
12. Version tags and a short changelog; release notes name the engine build: `CHANGELOG.md`, `scripts/release.sh`.
    Done (0.1.0 tagged when released).

## Phase 3: optional

13. Docker image with the engine built in. Skip unless someone asks.
14. CONTRIBUTING file and issue templates once there are other users.
