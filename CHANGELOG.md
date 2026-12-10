# Changelog

Versions are git tags `vX.Y.Z`. Each release names the phase.rs engine build it was tested with
(`engine.version`, prebuilt as GitHub release `engine-<commit>`). Make one with `bash scripts/release.sh X.Y.Z`.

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
