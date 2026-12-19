# 0007: The engine AI plays every seat; models only pick

Date: 2026-12-10. Status: Accepted.

## Context
Language models can give opponents personality and table talk, but they are slow, sometimes wrong, and
some cost money. The game must never stall or play illegally because of a model.

## Decision
- phase.rs's heuristic AI plays every AI seat at the seat's skill level.
- Per seat, a brain may be asked about contested decisions (cast, attack, block, target) with more than one
  real option. It picks among the engine's legal options only; a bad, late or missing answer falls back to
  the engine's move. Each game caps calls per brain.
- Brains, prompts, play styles and inference settings live in `config/ai/` (`brains.json`,
  `prompts/*.md`), never in code. Local overrides go in git-ignored `brains.local.json`.
- Backends: Ollama, any OpenAI-compatible local server, the Anthropic API with Claude Code as
  fallback, Claude Code, Bedrock, OpenAI, Gemini, OpenRouter, or engine only (the default since
  [0017](0017-engine-default-brain.md), which also hides brains that are not set up); seats never fall back to a
  paid service.
- Table talk runs in the background and never delays a move.

## Consequences
- AI seats are always legal and the game always progresses.
- A model's strength is capped by the options the engine lists. Whether a model ever beats the engine at
  the same skill is open ([llm-local.md](../llm-local.md)).
