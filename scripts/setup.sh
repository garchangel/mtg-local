#!/usr/bin/env bash
# Setup for a fresh clone, and catch-up after a git pull (./commander runs it on every start): checks
# prerequisites, installs packages, downloads card data, and gets the rules engine. Finished steps are skipped.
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
# The engine normally comes prebuilt from Releases (gh is a fallback); Rust and jq are only needed to build it yourself.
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
# Reinstalled when the locked packages changed since the last install (a git pull added or updated one).
# Only the packages count: a version bump of the app itself rewrites package-lock.json too.
locked() { node -e 'const p = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).packages; delete p[""]; console.log(JSON.stringify(p))' "$1" 2>/dev/null; }
if [ -f node_modules/.installed-lock ] && [ "$(locked package-lock.json)" = "$(locked node_modules/.installed-lock)" ]; then
  echo "  up to date"
else
  npm ci && cp package-lock.json node_modules/.installed-lock
fi

echo
# oracle_cards: one printing per card (26 MB download, ~230 MB database).
# CARD_DATA=default_cards keeps every printing for exact precon art (81 MB download, ~750 MB database).
CARD_DATA="${CARD_DATA:-oracle_cards}"
cards="$(node -e '
  const { DatabaseSync } = require("node:sqlite");
  try { console.log(new DatabaseSync("data/app.sqlite").prepare("SELECT count(*) n FROM cards").get().n); }
  catch { console.log(0); }' 2>/dev/null || echo 0)"
echo "[2/4] Scryfall card data ($CARD_DATA)"
if [ "$cards" -ge 1000 ] && [ "${REFRESH:-0}" != 1 ]; then
  echo "  $cards cards already imported; skipping (REFRESH=1 to update)"
else
  npm run fetch:scryfall -- "$CARD_DATA"
  echo
  echo "[3/4] Import cards into data/app.sqlite"
  npm run import:cards -- "$CARD_DATA"
  # The raw download is only needed for the import.
  rm -f "data/$CARD_DATA.jsonl"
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
  command -v rustup >/dev/null && command -v jq >/dev/null || { echo "  Install rustup (https://rustup.rs) and jq, then rerun; or check https://github.com/garchangel/mtg-local/releases opens."; exit 1; }
  npm run build:engine
fi

echo
# The launcher starts the game itself right after.
[ "${COMMANDER_LAUNCH:-0}" = 1 ] || echo "Setup done. Start the game with ./commander (macOS: double-click Commander.command)."
