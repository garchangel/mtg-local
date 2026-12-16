# 0014: Play styles reshape the engine's move, from its legal choices

Date: 2026-12-16. Status: Accepted.

## Context
A seat's style (Aggressive, Political, ...) only changed its table talk: the engine AI takes a difficulty,
nothing else, so every engine seat played the same way. Play-tests also showed no AI ever blocked, and three
AIs could pile on the weakest player.

## Decision
- The engine still plans each AI move. `server/engine/styles.ts` reshapes that plan before it is submitted,
  using only choices the engine listed as legal: who each attacker hits (`valid_attack_targets_by_attacker`),
  which blocks to add (`valid_block_targets`), which listed target a harmful effect takes, and whether to
  cast a board wipe (passing instead).
- If the engine refuses the reshaped move, the seat plays the engine's own move. Rules stay the engine's.
- Styles: Aggressive (weakest), Political (leader), Controlling (biggest board, biggest creature), Combo
  (least open mana), Grudge (whoever hurt it most), Defender (keeps half home, blocks to survive or trade,
  chumps when lethal), Battlecruiser (no attacks in rounds 1 and 2, no wipe unless losing, biggest board).
- Fair fight, a table option: no AI picks on a player at 60% or less of the healthiest opponent's life.
- Seats with a language-model brain keep its choices; the layer reshapes only the engine's own proposals.

## Consequences
- Styles are visible in play and in the log, and the talk describes the reshaped move.
- The rules are simple heuristics; the engine's evaluation (which creatures attack, when to cast) stays.
- Custom styles in config/ai/brains.json change talk only.
