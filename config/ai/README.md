# AI configuration

Everything about how AI seats think lives here, outside the code. The server rereads these files
when a game starts, so edits apply to the next game without a restart.

- `brains.json`
  - `brains`: each choice in the new-game "Brain" menu.
    - `backend`: `cli` (Claude Code CLI, your subscription), `api` (Anthropic API key), `bedrock` (Claude on Amazon
      Bedrock: `AWS_BEARER_TOKEN_BEDROCK` or AWS credentials, plus `AWS_REGION`), `ollama` (local model),
      `openai` (anything with the OpenAI chat API: local servers like LM Studio, llama.cpp `llama-server`, vLLM, and
      hosted ones like OpenAI, Google Gemini, OpenRouter) or `off` (engine only).
    - `baseUrl` (`openai` only): the server, e.g. `http://127.0.0.1:8080/v1` for llama-server. Default `OPENAI_BASE_URL`,
      else `http://127.0.0.1:1234/v1` (LM Studio). No `model` means whichever model the server has loaded.
      A `baseUrl` that is not on this machine makes it a hosted brain: one shared advisor and call budget per game.
    - `apiKeyEnv` (`openai` only): the environment variable holding this brain's key, sent only to its `baseUrl`.
      A hosted brain whose variable is unset is disabled in the menu.
    - `model`: for `ollama`, leave it out to use `OLLAMA_MODEL`, else the most recently pulled chat model; set it to
      pin one (`"gemma3:12b"`). For `bedrock`, an inference profile id: `global.anthropic.claude-haiku-5-5` (shipped)
      or a regional one such as `us.anthropic.claude-haiku-5-5`.
    - `fallback`: another brain's id, used when this one can't run here. The shipped `anthropic` brain (Anthropic
      API) falls back to `haiku` (Claude Code) when there is no `ANTHROPIC_API_KEY` or `ant auth login` profile.
    - `timeoutMs`, `maxCallsPerGame` (seats sharing a brain share the budget, except local `ollama` and `openai` brains which get one each).
    - `askOn`: decision kinds the model is asked about (`cast`, `attack`, `block`, `target`); the engine decides the rest alone, which is faster and uses fewer tokens.
      Within `cast`, the model is not asked when only land drops are on offer, when an opponent's turn has nothing
      on the stack outside the end step, or when the same question repeats in the same step (its last answer is reused).
      In 26-turn four-seat test games this cut calls from 10 to 17 per turn to 3 to 5.
    - `showEngineChoice`: `true` shows the model the engine's preferred move and lets it agree or override; `false` makes it decide on its own.
    - `options`: passed to Ollama as is (`temperature`, `num_ctx`, ...); `think` turns the model's reasoning mode on or off.
      For `openai` they go into the request body (`temperature`, `max_tokens`, ...).
    - `prompts`: template files, relative to this folder: `system`, `user`, and optional `reason`.
  - `defaultBrain`: used when a game is created without a brain for a seat (`AI_DEFAULT_BRAIN` overrides it).
    Shipped as `ollama`. If it can't run here, seats use the first working local brain, else engine only; never a hosted one.
  - `styles`: the "Style" menu; `persona` is the text the model sees: how the seat plays, then its table-talk voice.
  - `tableTalk`: in-character lines for engine-only seats, written in the background by a local model.
    It uses Ollama (same model rule as the `ollama` brain), and is skipped in games with a local-model seat, since local servers answer one request at a time.
- `prompts/*.md`: prompt templates. `{{name}}` is replaced with a value:
  - advisor system prompt: `reason`, the `reason` file's text, only while a player at the table shows AI reasoning
    (Settings). Otherwise the model gives no reason, which saves about a second per local-model call. A seat that
    already spoke this round is not asked for a line.
  - advisor user prompt: `persona`, `seat`, `kind`, `situation`, `options`, `engineChoice` (empty when hidden),
    plus `strategy`, `game`, `turn` below.
  - table talk user prompt: `persona`, `situation`, `move`, `strategy`, `game`, `turn`.
  - `strategy`: the seat's style persona, who has attacked it most, who it has attacked most, and its own last
    three lines (so it doesn't repeat itself). `game`: who attacked whom, eliminations, recent removal and
    other big moments (this turn's are under `turn` only; the turn number is on the board's first line). `turn`: this turn's public plays and what other seats said. All three come
    from the public game log (`server/ai/table-context.ts`), never hidden information.

## Your own changes

Put them in `brains.local.json` next to `brains.json`, and your own prompt files in `prompts/local/`. Both are
git-ignored, so `git pull` never conflicts with them. The local file is merged over the shipped one entry by
entry: set only what you change. Example, a faster local model and a new brain with its own prompt:

```json
{
  "defaultBrain": "ollama",
  "brains": {
    "ollama": { "model": "qwen3.5:4b" },
    "haiku-blocks-only": {
      "label": "Haiku (blocks)", "description": "Engine + Haiku on blocks only", "backend": "cli", "model": "haiku",
      "askOn": ["block"],
      "prompts": { "system": "prompts/local/my-system.md", "user": "prompts/advisor-user.md" }
    }
  }
}
```

The model's answer is always held to a JSON schema of the options actually offered, and an invalid
or late answer falls back to the engine's move, so a prompt edit can never make a seat play illegally.
