#!/usr/bin/env bash
# Downloads the prebuilt engine for engine.version from this repo's GitHub Releases.
# The repo is invite-only, so this uses the GitHub CLI (gh auth login). Exits 1 if unavailable,
# and setup falls back to building from source.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
COMMIT="$(cat engine.version)"
NAME="phase-engine-$COMMIT.tar.gz"

command -v gh >/dev/null && gh auth status >/dev/null 2>&1 || { echo "  GitHub CLI not signed in (gh auth login); can't download the prebuilt engine"; exit 1; }
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
gh release download "engine-$COMMIT" --pattern "$NAME*" --dir "$TMP" || { echo "  no prebuilt engine release for $COMMIT"; exit 1; }
(cd "$TMP" && shasum -a 256 -c "$NAME.sha256" >/dev/null) || { echo "  checksum mismatch; not installing"; exit 1; }
mkdir -p engine
tar -xzf "$TMP/$NAME" -C engine
echo "  prebuilt engine $COMMIT installed"
