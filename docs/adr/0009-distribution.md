# 0009: Invite-only distribution with a prebuilt engine

Date: 2026-12-10, revised 2026-12-13 and 2026-12-18. Status: Accepted; the invite-only parts are superseded by [0016](0016-public-repo.md).

## Context
Invited friends should be able to play with one setup step. Building the engine takes hours and about
15 GB, and the repo is private.

## Decision
- The repo stays private; collaborators are added on GitHub and use the GitHub CLI.
- `scripts/package-engine.sh` publishes the built engine as GitHub release `engine-<commit>` (about 60 MB,
  with phase.rs's licence files). `npm run setup` downloads it with `gh` and checks its SHA-256; building
  from source is the fallback.
- `scripts/install.sh` sets up a new machine: it detects the OS and package manager, installs what is
  missing (asking first), signs in to GitHub, clones, runs setup and offers Ollama. It is attached to every
  app release.
- Platforms: macOS and Linux. Windows through WSL only. (Superseded by [0018](0018-native-windows.md): native Windows.)
- App releases are tags `vX.Y.Z` made by `scripts/release.sh`; each names the engine build in
  `CHANGELOG.md`. CI downloads the released engine and runs the engine tests.
- Players start the game with `./commander` (macOS: double-click `Commander.command`), not npm. It offers
  `git pull --ff-only`, reruns setup (which skips what is current) and opens the browser, so updates stay plain
  git pulls and nothing is compiled or packaged. Decided 2026-12-18; an in-app update button could later
  re-run it.
- No Docker image. Decided 2026-12-13: the install script covers the need without the overhead.

## Consequences
- Setup needs `gh` signed in, or a Rust toolchain for the source build.
- The install script is only tested by dry runs and on macOS; a fresh Linux machine is the risk.
