# AI configuration

Everything about how AI seats think lives here, outside the code. The server rereads these files
when a game starts, so edits apply to the next game without a restart.

- `brains.json`
  - `brains`: each choice in the new-game "Brain" menu.
    - `backend`: `cli` (Claude Code CLI, your subscription), `api` (Anthropic API key), `ollama` (local model) or `off` (engine only).
    - `model`, `timeoutMs`, `maxCallsPerGame` (seats sharing a brain share the budget, except `ollama` brains which get one each).
    - `askOn`: decision kinds the model is asked about (`cast`, `attack`, `block`, `target`); the engine decides the rest alone, which is faster and uses fewer tokens.
    - `showEngineChoice`: `true` shows the model the engine's preferred move and lets it agree or override; `false` makes it decide on its own.
    - `options`: passed to Ollama as is (`temperature`, `num_ctx`, ...); `think` turns the model's reasoning mode on or off.
    - `prompts`: template files, relative to this folder.
  - `defaultBrain`: used when a game is created without a brain for a seat (`AI_DEFAULT_BRAIN` overrides it).
  - `styles`: the "Style" menu; `persona` is the text the model sees.
  - `tableTalk`: in-character lines for engine-only seats, written in the background by a local model.
    It is skipped in games with an `ollama` brain seat, since Ollama answers one request at a time.
- `prompts/*.md`: prompt templates. `{{name}}` is replaced with a value:
  - advisor user prompt: `persona`, `seat`, `kind`, `situation`, `options`, `engineChoice` (empty when hidden).
  - table talk user prompt: `persona`, `situation`, `move`.

The model's answer is always held to a JSON schema of the options actually offered, and an invalid
or late answer falls back to the engine's move, so a prompt edit can never make a seat play illegally.
