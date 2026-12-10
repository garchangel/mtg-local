#!/usr/bin/env bash
# Packages the local engine build for a GitHub Release, so other people can skip the Rust build.
# Output: dist-engine/phase-engine-<commit>.tar.gz and its .sha256. Publish with:
#   gh release create "engine-<commit>" dist-engine/* --title "phase.rs engine <commit>" --notes "Prebuilt phase.rs (MIT OR Apache-2.0)."
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
COMMIT="$(cat engine.version)"
HEAD="$(git -C engine/phase rev-parse --short=7 HEAD)"
[ "$HEAD" = "$COMMIT" ] || { echo "engine/phase is at $HEAD, engine.version says $COMMIT; run npm run build:engine first"; exit 1; }
[ -f engine/build/engine_wasm.js ] || { echo "engine/build missing; run npm run build:engine first"; exit 1; }

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE/build" "$STAGE/phase/client/public"
cp engine/build/* "$STAGE/build/"
cp engine/phase/client/public/card-data.json "$STAGE/phase/client/public/"
# phase.rs is MIT OR Apache-2.0; its licence and notice travel with the binary.
cp engine/phase/LICENSE-MIT engine/phase/LICENSE-APACHE engine/phase/NOTICE "$STAGE/phase/"
echo "$COMMIT" > "$STAGE/build/VERSION"

mkdir -p dist-engine
OUT="dist-engine/phase-engine-$COMMIT.tar.gz"
tar -czf "$OUT" -C "$STAGE" build phase
(cd dist-engine && shasum -a 256 "phase-engine-$COMMIT.tar.gz" > "phase-engine-$COMMIT.tar.gz.sha256")
ls -lh "$OUT"
