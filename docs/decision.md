# Engine decision (2026-12-09)

**Decision: phase.rs**, running as WASM inside a Node worker thread. Forge and XMage were not needed.

## Spike result

Four Foundations Commander precons (Calling All Angels, Keen Engineering, Reign of Dragons, Wretched Ranks),
all seats driven by phase.rs's own AI via `get_ai_action_proposal` + `submit_ai_action_proposal`:

| Seed / difficulty | Deck order | Result | Turns | Engine time | Slowest AI decision |
|---|---|---|---|---|---|
| 42 Medium | 1,2,3,4 | Giada wins | 40 | 20.7 s | 310 ms |
| 7 Medium | 1,2,3,4 | Giada wins | 36 | 20.3 s | 207 ms |
| 99 Medium | 1,2,3,4 | Giada wins | 37 | 20.5 s | 220 ms |
| 1234 Hard | 1,2,3,4 | Giada wins | 46 | 29.4 s | 300 ms |
| 42 Medium | 2,3,4,1 | Sai wins | 56 | 62.2 s | 648 ms |
| 42 Medium | 3,4,1,2 | Sai wins | 43 | 29.7 s | 666 ms |
| 42 Medium | 4,1,2,3 | Giada wins | 38 | 17.0 s | 210 ms |

- Every game finished. No stuck states, no rejected AI actions, zero cards hitting unimplemented effects.
- No seat bias: the winner follows the deck (Giada and Sai), not the seat.
- AI is fast enough that LLM latency (about 4 s per call via the Claude Code CLI) will dominate, not the engine.

## Caveats

- Engine build is heavy: about 2.5 M lines of Rust; first WASM build took about 3 hours on this machine
  (incremental rebuilds are much faster). Output is a 287 MB unoptimized `.wasm`.
- Card pool: we use the published `card-data-<hash>.json` from data.phase-rs.dev (commit 6abacef) rather than
  compiling the native generator. It loads fine with our checkout (6d2b1e7). If a future engine update rejects
  it, run `engine/phase/scripts/gen-card-data.sh`.
- phase.rs is young and moves fast (many commits per day). Pin the commit we build against; update deliberately.
- Rules accuracy for our own decks is not yet measured. Next: run each of the user's decks through the same
  harness and check `unimplemented_oracle_ids`.

## Reproduce

```
npm run build:engine
node --stack-size=60000 --import tsx scripts/spike-run.mts 42 Medium
```
