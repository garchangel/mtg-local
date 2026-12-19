#!/usr/bin/env bash
# Tags a version and publishes a GitHub release whose notes are the CHANGELOG section plus the engine build.
#   bash scripts/release.sh 0.1.0
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION="${1:?usage: release.sh X.Y.Z}"
TAG="v$VERSION"
ENGINE="$(tr -d '[:space:]' < engine.version)"

[ "$(git branch --show-current)" = main ] || { echo "release from main"; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "commit or stash your changes first"; exit 1; }
[ "$(node -p 'require("./package.json").version')" = "$VERSION" ] || { echo "package.json version is not $VERSION (npm version $VERSION --no-git-tag-version)"; exit 1; }
git rev-parse -q --verify "refs/tags/$TAG" >/dev/null && { echo "$TAG already exists"; exit 1; }

# The section from "## X.Y.Z" up to the next "## ".
NOTES="$(awk -v v="## $VERSION" 'index($0, v) == 1 { on = 1; next } /^## / && on { exit } on' CHANGELOG.md)"
[ -n "$NOTES" ] || { echo "CHANGELOG.md has no '## $VERSION' section"; exit 1; }
grep -q "$ENGINE" <<<"$NOTES" || { echo "the $VERSION changelog section must name engine $ENGINE"; exit 1; }
gh release view "engine-$ENGINE" >/dev/null 2>&1 || { echo "no prebuilt engine release engine-$ENGINE (scripts/package-engine.sh)"; exit 1; }

npm run typecheck
npm test
git tag -a "$TAG" -m "$TAG (engine $ENGINE)"
git push origin "$TAG"
# install.sh and install.ps1 ride along so new players can start from one file, before they have a clone.
gh release create "$TAG" --title "$TAG" --notes "$NOTES" scripts/install.sh scripts/install.ps1
echo "Released $TAG"
