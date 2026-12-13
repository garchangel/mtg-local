# Engine adapter contract

The game server never talks to a rules engine directly. It talks to one `EngineAdapter`
(`server/engine/adapter.ts`), and the client only ever sees the neutral types in that file
(re-exported to the client by `src/shared/game-types.ts`). Swapping phase.rs for Forge, XMage or
anything else means writing one new adapter module. The client and `server/games.ts` stay as they are.

Today's adapter: `server/engine/phase.ts` (RPC side) plus `server/engine/phase-worker.ts` (runs the
phase.rs WASM in a worker thread). Read them as the reference implementation.

## Rules every adapter keeps

1. **The engine decides.** The adapter never judges legality, resolves effects or computes game
   values. It translates engine state into `GameView` and engine actions into `ActionOption`, and
   passes the player's choice back. If the engine has no answer for something, the adapter shows less.
2. **One game per adapter instance.** `newGame` starts it and `dispose` frees everything (worker,
   process, socket). The server calls `dispose` when the game ends or is abandoned.
3. **Calls are serialized per game.** The server awaits each call before making the next one, but
   a client message can arrive while the AI loop runs. The adapter must be safe under that
   interleaving. Revision-guarded ids (rule 5) are how phase.ts makes it safe.
4. **Seats are numbers 0..n-1**, in the order of `NewGameConfig.seats`. Card ids are the engine's
   object ids, stable while the object stays in one zone.
5. **Stale input fails loudly.** An action id, attack or block declaration made against an older
   state must be rejected with an error whose message contains `stale action`, never applied to a
   newer state. phase.ts puts the engine's state revision into every id (`r{revision}a{index}`).
6. **Errors are plain `Error`s with a readable message.** The server sends the message to the
   player, then resends the current state.
7. **Log lines and dice go through the callbacks** given at construction (`onLog`, `onDice`), not
   through return values. Only public information goes in the log.

## Methods

| Method | Called when | Must do |
|---|---|---|
| `newGame(cfg)` | once, after construction | Start the game with these decklists (card names) and seat controllers. Throw if the engine refuses a deck. |
| `view(viewer)` | before every broadcast and on each AI-loop step | Return `GameView` as `viewer` may see it. `null` means spectator: no hands, no `passing`, but otherwise the engine's unfiltered state (face-down cards keep `hiddenName`), so the server sends it only to the host's Watch mode. `waiting.seat` is whoever the engine waits on, or `null` when it waits on no one. |
| `legalActions(seat)` | when `seat` is the one being waited on | Labelled legal options. Empty if that seat is not being asked. Card-specific options set `cardId` so the board can make the card glow. A choose-cards option sets `cardIds` (every card it picks) and the view lists those cards in `pick`, so the client shows one picker. Adding `{ id: "ai", kind: "Auto" }` lets the player hand the choice to the AI. |
| `submit(seat, id)` | the player clicked an option | Apply exactly that option. Reject stale or unknown ids. |
| `declareAttacks(seat, revision, pairs)` | declare attackers, built on the board | `pairs` are `[attacker card id, index into waiting.attack.targets]`. The engine validates the whole declaration. |
| `declareBlocks(seat, revision, pairs)` | declare blockers, built on the board | `pairs` are `[blocker card id, attacker card id]`. |
| `setPassing(seat, req)` | the player changes passing | See "Passing" below. |
| `chooseStartingPlayer(seat)` | the engine asks who goes first | Answer with `seat`, the winner of the server's opening d20 roll. Return false if the engine is not asking. |
| `undo(seat)` | the player asks to take back their last action | Restore the state from before that seat's last own action, if no other seat has acted since; throw otherwise. Set `view.canUndo` for that viewer while it is possible. An engine without checkpoints throws and never sets `canUndo`. |
| `autoPass(seat)` | a human seat is being waited on | Pass priority for the human only when the engine says nothing useful can be done, and never over an opponent's stack object that targets the human or their permanents. Return true if it passed. |
| `stepAi(seat)` | an AI seat is being waited on | Make exactly one decision for that seat. `"passed"` if it only passed priority, `"acted"` otherwise, `null` if that seat is not being asked (the server then pauses the game). |
| `dispose()` | game over or abandoned | Free the engine. Idempotent. |

Optional view fields for the board: `CardView.attackTarget`, `blocking` and `attachedTo`, and
`StackItem.targets` (players or cards). Leaving them out only removes the arrows. `StackItem.text` (full ability
text) and `CardView.subtypes` (suggestions when a prompt asks to name a creature type) are optional too.

`view.waiting.attack` and `view.waiting.block` are filled only for the seat being asked, and only
when the viewer is that seat. Without them the client falls back to the engine's sample
declarations in `legalActions`. An adapter that cannot list per-attacker targets can leave them out.

## Passing

`PassingRequest` maps onto MTGA-style priority passing (CR 117.4). An engine without these
features may implement `pass-turn`, `pass-to-my-turn` and `resolve` in the adapter by
passing for the seat until the boundary. It must still stop when an opponent's object goes on
the stack, and it must report the live session in `view.passing.until`.

| Request | Meaning |
|---|---|
| `pass-turn` | pass every priority window until the current turn ends |
| `pass-to-my-turn` | pass until this seat's next turn starts |
| `resolve` | pass until the stack is empty, stop if it grows |
| `cancel` | end the session |
| `stops` | phases (engine names, with turn scope) that interrupt a session |
| `mode` | standing preference: `Standard`, `SkipLowUseWindows`, `AutoPass`, `FullControl` |

The server validates request shape (`checkPassing` in `server/games.ts`). The adapter may still
reject a request the engine refuses, such as `pass-turn` from a seat without priority.

## The view model

See the doc comments in `adapter.ts`. The fields the client relies on most:

- `cards`: battlefield, command zone, graveyards, exile, and the viewer's own hand. Never another
  seat's hand or library. `scryfallId` picks the image. Leave it unset when unknown and the client
  shows a text card. Tokens without an exact printing set `tokenArt` and the server matches Scryfall art.
- `stack`: bottom first. `sourceId` links an entry to its card for hover previews.
- `phase`: display text. The client groups it loosely (Begin, Main 1, Combat, Main 2, End) by keyword.
- `waiting.prompt`: one short sentence naming the card and the choice.

## Plugging in a new engine

1. Write `server/engine/<engine>.ts` exporting `create<Engine>Adapter(opts: PhaseAdapterOptions)`
   that returns an `EngineAdapter`. `PhaseAdapterOptions` (in phase.ts) carries the log, dice and
   LLM-advisor hooks. Reuse it so the AI brains keep working: `stepAi` offers the model only
   the engine's legal options and falls back to the engine's own pick.
2. Point `createGame` in `server/games.ts` at it (one line).
3. Copy `server/engine/phase.test.ts` for the new engine. Its tests cover stale ids,
   multi-creature attack and block declarations, and pass-to-my-turn. Each is a contract check,
   not a phase.rs detail.
