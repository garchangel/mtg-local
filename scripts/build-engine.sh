#!/usr/bin/env bash
# Clones (if needed) and builds the phase.rs engine for Node. See docs/engine-phase.md.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENGINE="$ROOT/engine/phase"
OUT="$ROOT/engine/build"
# Pinned: phase.rs moves fast. Bump deliberately and rerun scripts/spike-run.mts.
PHASE_COMMIT="${PHASE_COMMIT:-$(cat "$ROOT/engine.version")}"

# A prebuilt install (fetch-engine.mjs) leaves a plain folder, not a checkout: move it aside.
if [ -d "$ENGINE" ] && [ ! -d "$ENGINE/.git" ]; then
  rm -rf "$ENGINE.prebuilt" && mv "$ENGINE" "$ENGINE.prebuilt"
fi
if [ ! -d "$ENGINE" ]; then
  git clone https://github.com/phase-rs/phase "$ENGINE"
fi
cd "$ENGINE"
git fetch --quiet origin || true
git checkout --quiet "$PHASE_COMMIT"

WB_VERSION="$(grep -A1 '^name = "wasm-bindgen"$' Cargo.lock | sed -n 's/version = "\(.*\)"/\1/p')"
if ! command -v wasm-bindgen >/dev/null || [ "$(wasm-bindgen --version | awk '{print $2}')" != "$WB_VERSION" ]; then
  echo "Installing wasm-bindgen-cli $WB_VERSION"
  (cd "$ROOT" && cargo install wasm-bindgen-cli --version "$WB_VERSION" --locked)
fi

# Card pool: download the published content-addressed pool (fast). Set
# GEN_CARDS=1 to compile and run the native generator instead (slow, exact match).
if [ ! -f client/public/card-data.json ] || [ "${REFRESH_CARDS:-0}" = 1 ]; then
  if [ "${GEN_CARDS:-0}" = 1 ]; then
    ./scripts/gen-card-data.sh
  else
    UA="mtg-commander-sim/0.0.1 (personal local project)"
    file="$(curl -fsSL -A "$UA" https://data.phase-rs.dev/card-data-meta.json | jq -er '.data_filename | select(test("^card-data-[0-9a-f]{16}\\.json$"))')"
    curl -fsSL -A "$UA" --compressed -o client/public/card-data.json "https://data.phase-rs.dev/$file"
  fi
fi

cargo build --package engine-wasm --target wasm32-unknown-unknown --profile wasm-dev
mkdir -p "$OUT"
wasm-bindgen --target nodejs --out-dir "$OUT" --out-name engine_wasm \
  target/wasm32-unknown-unknown/wasm-dev/engine_wasm.wasm
echo '{"type":"commonjs"}' > "$OUT/package.json"  # bindgen emits CommonJS
echo "Engine built to $OUT"
