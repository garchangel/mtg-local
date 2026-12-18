# Local model findings (Ollama + Qwen)

The local brain runs any Ollama chat model (README "Local model setup"). These findings are for the model it was
tuned on, `qwen3.5:9b`; other models may answer faster or slower and agree with the engine more or less often.

Date: 2026-12-10. Ollama 0.40.21, `qwen3.5:9b` (7.6 GB download). Latencies below are from one development
machine; yours depend on your hardware and model.

## Benchmark

38 real advisor requests recorded from an all-AI game (12 cast, 12 attack, 12 block, 2 target), replayed
with the production prompts and a JSON schema limited to the offered option ids.

| | Thinking off | Thinking on |
|---|---|---|
| Valid, schema-conforming answers | 38 / 38 | first call over 5 minutes, aborted |
| Latency | median 5.6 s, p90 7.7 s, first call ~10 s (model load) | unusable |
| Kept the engine's move (when shown it) | 38 / 38 | |

- Ollama issue #14645 (schema ignored with thinking off) did not reproduce on this version.
- Shown the engine's move, the 9b model never disagreed, so it added latency and nothing else.
- Its stated reasons are fluent but often wrong on rules (for example "cannot block with no untapped
  lands"). Its in-character table talk is good.

## Decisions

- The local brain runs **independent** (`showEngineChoice: false`) so it can be compared with Claude.
- Engine-only seats get background table talk from the local model: the move never waits on the model.
- Thinking stays off for decisions.

## Using models only where needed

Every model call costs time (local) or tokens (Haiku). Levers, cheapest first:

1. `askOn` per brain in `config/ai/brains.json`: drop decision kinds where the engine is already good
   (for example blocks), so the engine decides those alone.
2. `worthAsking` in `server/engine/phase.ts` already skips forced and land-only decisions, and priority
   windows with a single spell or ability (cast or pass is left to the engine).
3. Raise the engine skill (`Hard`, `VeryHard`) for engine-only seats instead of adding a model.
4. `maxCallsPerGame` caps a hosted brain's spend per game.

Call time grows with the prompt: in one 4-player game, calls went from about 3 s to 9 s as boards filled up,
mostly from a creature list with 45 identical tokens. The board summary now groups identical creatures
(`server/engine/board-text.ts`). To see where an AI step's time goes, run with `OTEL_LOGS_EXPORTER=console`:
each `ai step` record has `ai.preview_ms` (engine), `ai.model_ms`, `ai.act_ms` and `ai.context_chars`.

Open question: whether an independent model ever beats the engine at the same skill. Measure with the
end-of-game summary line over several games before adding rules-based shortcuts.
