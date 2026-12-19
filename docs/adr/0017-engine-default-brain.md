# 0017: Engine is the default brain; brains not set up are hidden

Date: 2026-12-19. Status: Accepted. Changes the default and menu parts of [0007](0007-ai-opponents.md).

## Context
Ollama was the default brain, and the New game menu listed every brain, with the ones this machine can't run
disabled and a reason in brackets. A new player without Ollama or any API key saw a list of greyed-out choices
before their first game, and model-assisted turns are slower than engine-only ones.

## Decision
- `defaultBrain` in `config/ai/brains.json` is `engine`. Players who want a model pick it per seat, or set
  `defaultBrain` in `brains.local.json` or `AI_DEFAULT_BRAIN`.
- The menu lists only brains this machine can run. The server still reports each brain's problem
  (`/api/ai-choices`), and the README says what each brain needs.

## Consequences
- A fresh install plays at engine speed with no setup, and the menu shows only real choices.
- A player who expected a brain no longer sees why it is missing in the menu; the README troubleshooting entry
  covers it.
