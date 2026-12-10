#!/usr/bin/env bash
# One-time setup for a fresh clone: checks prerequisites, installs packages,
# downloads card data, and builds the rules engine. Safe to rerun; finished
# steps are skipped.
#
#   npm run setup            full setup
#   npm run setup -- --check only check prerequisites
#   REFRESH=1 npm run setup  re-download Scryfall data and re-import cards
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

ok=1
need() {
  if command -v "$1" >/dev/null 2>&1; then
    printf '  ok       %s\n' "$1"
  else
    printf '  MISSING  %s  (%s)\n' "$1" "$2"
    ok=0
  fi
}

echo "Checking prerequisites"
need node "Node.js 22.13 or newer: https://nodejs.org"
need npm "ships with Node.js"
need git "https://git-scm.com"
need curl "usually preinstalled"
# The engine normally comes prebuilt (GitHub CLI); Rust and jq are only needed to build it yourself.
for opt in gh rustup jq; do
  command -v "$opt" >/dev/null 2>&1 && printf '  ok       %s\n' "$opt" || printf '  optional %s\n' "$opt"
done

if command -v node >/dev/null 2>&1; then
  # node:sqlite is available without flags from Node 22.13.
  if ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)'; then
    echo "  Node $(node -v) is too old; need 22.13 or newer."
    ok=0
  fi
fi
if [ "$ok" != 1 ]; then
  echo "Install the missing tools above, then rerun npm run setup."
  exit 1
fi
[ "${1:-}" = "--check" ] && { echo "All prerequisites found."; exit 0; }

echo
echo "[1/4] npm packages"
[ -d node_modules ] || npm ci

echo
echo "[2/4] Scryfall card data (about 650 MB download)"
if [ ! -f data/default_cards.jsonl ] || [ "${REFRESH:-0}" = 1 ]; then
  npm run fetch:scryfall
else
  echo "  data/default_cards.jsonl present; skipping (REFRESH=1 to update)"
fi

echo
echo "[3/4] Import cards into data/app.sqlite"
cards="$(node -e '
  const { DatabaseSync } = require("node:sqlite");
  try { console.log(new DatabaseSync("data/app.sqlite").prepare("SELECT count(*) n FROM cards").get().n); }
  catch { console.log(0); }' 2>/dev/null || echo 0)"
if [ "$cards" -lt 1000 ] || [ "${REFRESH:-0}" = 1 ]; then
  npm run import:cards
else
  echo "  $cards cards already imported; skipping (REFRESH=1 to redo)"
fi

echo
echo "[4/4] phase.rs rules engine"
want="$(cat engine.version)"
have="$(cat engine/build/VERSION 2>/dev/null || git -C engine/phase rev-parse --short=7 HEAD 2>/dev/null || true)"
if [ -f engine/build/engine_wasm.js ] && [ -f engine/phase/client/public/card-data.json ] && [ "$have" = "$want" ]; then
  echo "  engine $want present; skipping (rm -rf engine to reinstall)"
elif [ "${BUILD_ENGINE:-0}" != 1 ] && bash scripts/fetch-engine.sh; then
  :
else
  echo "  Building from source instead (20+ minutes, ~15 GB disk; needs rustup and jq)."
  command -v rustup >/dev/null && command -v jq >/dev/null || { echo "  Install rustup (https://rustup.rs) and jq, or sign in with gh auth login, then rerun."; exit 1; }
  npm run build:engine
fi

echo
echo "Setup done. Start the app with: npm start   then open http://127.0.0.1:5174"
