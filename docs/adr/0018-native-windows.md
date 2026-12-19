# 0018: Native Windows, no WSL

Date: 2026-12-19. Status: Accepted. Supersedes the "Windows through WSL only" parts of
[0009](0009-distribution.md) and [0016](0016-public-repo.md).

## Context
Players who don't use a terminal want to play on Windows. WSL meant enabling a Linux subsystem and typing bash
commands. The game itself was already portable (Node, `node:sqlite`, the WebAssembly engine); only about 300
lines of bash glue (`commander`, `setup.sh`, `fetch-engine.sh`, `install.sh`) tied it to macOS and Linux.

## Decision
- The launcher, setup and engine download are Node scripts using only built-ins (`scripts/launch.mjs`,
  `scripts/setup.mjs`, `scripts/fetch-engine.mjs`, helpers in `scripts/lib/`). One copy runs on all three
  systems. `commander` and `Commander.command` stay as thin wrappers; `Commander.cmd` is the Windows one.
- `scripts/install.ps1`, attached to each release like `install.sh`, installs Node and Git with winget,
  clones, runs setup, offers Ollama and puts an "MTG Commander" shortcut on the Desktop. Players paste one line
  into PowerShell (`irm ... | iex`). Updates stay `git pull`, offered by the launcher.
- Windows never builds the engine from source: it always downloads the prebuilt release.
- The engine download no longer falls back to the GitHub CLI: the repo is public.
- CI runs a Windows job (from a folder with a space in its name) with a live-server smoke test and an
  installer dry run.

## Alternatives
- A zip with a portable Node inside: no PowerShell or admin prompts, but updates would switch from git pull to
  release downloads, and each release would need an ~80 MB Windows package. Possible later on top of this.
- Requiring Git for Windows and keeping the bash scripts: little code, but players would still install tools by
  hand and run bash.

## Consequences
- Windows players paste one line, answer two Windows permission prompts, then double-click an icon.
- Contributor scripts that build or publish the engine and releases (`build-engine.sh`, `package-engine.sh`,
  `release.sh`) stay bash: macOS, Linux or WSL.
- The Claude Code brain works on Windows only with its native installer (`claude.exe`); an npm-installed
  `claude.cmd` would need a shell, which is unsafe with the prompt passed as an argument, so that brain is hidden.
