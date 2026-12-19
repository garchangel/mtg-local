#!/usr/bin/env bash
# Downloads the prebuilt engine for engine.version from this repo's GitHub Releases and checks its SHA-256.
# Plain HTTPS needs no account; the GitHub CLI (signed in) is the fallback, for a private fork or CI.
# ENGINE_REPO=owner/name picks another repo's releases. Exits 1 if unavailable, and setup falls back to
# building from source.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
COMMIT="$(cat engine.version)"
NAME="phase-engine-$COMMIT.tar.gz"
REPO="${ENGINE_REPO:-garchangel/mtg-local}"
URL="https://github.com/$REPO/releases/download/engine-$COMMIT"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
if curl -fsSL -o "$TMP/$NAME" "$URL/$NAME" 2>/dev/null && curl -fsSL -o "$TMP/$NAME.sha256" "$URL/$NAME.sha256" 2>/dev/null; then
  :
elif command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then
  gh release download "engine-$COMMIT" --repo "$REPO" --pattern "$NAME*" --dir "$TMP" --clobber || { echo "  no prebuilt engine release for $COMMIT"; exit 1; }
else
  echo "  couldn't download the prebuilt engine $COMMIT from $URL"
  exit 1
fi
(cd "$TMP" && shasum -a 256 -c "$NAME.sha256" >/dev/null) || { echo "  checksum mismatch; not installing"; exit 1; }
mkdir -p engine
tar -xzf "$TMP/$NAME" -C engine
echo "  prebuilt engine $COMMIT installed"
