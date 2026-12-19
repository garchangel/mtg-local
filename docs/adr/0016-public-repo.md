# 0016: Public repository

Date: 2026-12-19. Status: Accepted. Supersedes the invite-only parts of [0009](0009-distribution.md).

## Context
0009 kept the repo private, so setup needed a signed-in GitHub CLI to clone it and to download the prebuilt
engine. The project is opening up so anyone can play; an account and a sign-in just to install would be the
first thing a new player hits.

## Decision
- The repo is public. Players clone it with plain `git` over HTTPS and update with `git pull` (or `./commander`,
  which offers it).
- `scripts/fetch-engine.sh` downloads the engine release over plain HTTPS and checks its SHA-256. The GitHub
  CLI is only a fallback (a private fork, or CI before the switch); `ENGINE_REPO=owner/name` points a fork at
  its own releases. (Now `scripts/fetch-engine.mjs`, without the CLI fallback: see [0018](0018-native-windows.md).)
- `scripts/install.sh` no longer installs the GitHub CLI or asks for a sign-in. The CLI stays a maintainer
  tool for `scripts/release.sh` and `scripts/package-engine.sh`.
- Before going public, history was rewritten once to drop personal details (commit author addresses and a
  hardware note); tags and releases were moved to the rewritten commits.

## Consequences
- Anyone can install and play; contributions come through pull requests from forks.
- The engine release is a public download, so it keeps shipping phase.rs's LICENSE-MIT, LICENSE-APACHE and
  NOTICE.
- Clones made before the rewrite have to be cloned again.
