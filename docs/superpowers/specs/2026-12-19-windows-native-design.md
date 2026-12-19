# Native Windows support (no WSL)

Status: draft, 2026-12-19

## Why

Non-technical players on Windows want to play. Today the README says "On Windows, use WSL", which means
enabling a Linux subsystem, a terminal, and bash commands: a wall for these players. Success: a Windows
player pastes one line, answers a couple of Windows prompts, and from then on double-clicks a desktop icon
that updates and starts the game. They never type npm, git or bash.

## Goals

- One-step install on Windows 10 and 11 from a single PowerShell line in the README.
- A desktop icon that does what `./commander` does on macOS and Linux: offer updates (git pull), catch up
  setup, start the live server, open the browser.
- Updates stay `git pull` (the launcher does it), same as every other platform.
- One copy of the launch and setup logic for all three systems.

## Non-goals

- A bundled zip or installer with Node inside (approach B below). Possible later on top of this.
- Building the engine from source on Windows. Windows always uses the prebuilt engine release; building
  stays a contributor task (macOS, Linux, or WSL).
- Code signing, an MSI, the Microsoft Store.
- Contributor tooling parity on Windows beyond what falls out for free (`npm run dev:all` should work;
  `release.sh`, `package-engine.sh`, `build-engine.sh` stay bash).

## Anti-goals (failure even if it technically works)

- The player sees a stack trace, an npm error wall, or a bash prompt during a normal install or launch.
- Two copies of the launch or setup logic (bash and PowerShell) that drift apart.
- Anything that needs admin rights or Developer Mode beyond the Node and Git installers' own prompts.
- macOS or Linux behavior changes for existing players (same commands, same double-click, same output).

## Constraints

- Node 22.13+ (node:sqlite). Everything at runtime is already portable: Node, node:sqlite, the WASM engine.
- Users update with git; the repo is public, so downloads need no GitHub account or `gh`.
- CLAUDE.md style: small modules, TypeScript strict where TS, no emoji or em dashes in docs or comments,
  an ADR when a decision changes (this supersedes the "Windows through WSL only" parts of ADR 0009 and 0016).
- The only machine-specific glue today is about 300 lines of bash: `commander`, `scripts/setup.sh`,
  `scripts/fetch-engine.sh`, `scripts/install.sh`.

## Approaches considered

- **A. Port the launch and setup glue to Node, plus a PowerShell installer (chosen).** One cross-platform
  copy of the logic; Windows installs Node and Git with winget (built into Windows 10 1809+ and 11) and gets
  a desktop shortcut. Keeps git-pull updates. Cost: one pasted PowerShell line and two admin prompts (Node,
  Git installers).
- B. Downloadable zip with a portable Node. No PowerShell or admin prompts, but updates would switch from
  git pull to downloading releases, and every release needs a Windows package (~80 MB). Rejected for now.
- C. Require Git for Windows and keep the bash scripts. Little code, but players run bash and install Node
  and Git by hand. Rejected: fails the non-technical goal.

## Design

### 1. Launcher and setup in Node

- `scripts/launch.mjs`: everything `commander` does today, in Node built-ins only (it runs before
  `npm ci`): the "already running" check (open the browser and exit), the update offer (`git fetch`,
  count, show up to 10 subjects, ask Y/n, `git pull --ff-only`, then re-run itself with `--no-update`),
  setup, opening the browser once the port answers, then running `scripts/live.mjs`. Flags unchanged:
  `--update`, `--no-update`, `--help`. Opening the browser: `open` (macOS), `cmd /c start "" <url>`
  (Windows), `wslview` or `xdg-open` (Linux), else print the URL.
- `scripts/setup.mjs`: what `setup.sh` does today, same four steps, same skip-when-current checks, same
  `--check` flag and messages. Built-ins only. `npm run setup` points to it.
- `scripts/fetch-engine.mjs`: download `phase-engine-<commit>.tar.gz` and its `.sha256` with `fetch`,
  verify with `node:crypto`, extract with the system `tar` (macOS, Linux, and Windows 10 1803+ all ship
  one). The `gh` fallback goes: the repo is public. CI calls this instead of the bash script.
- Source-build fallback: on macOS and Linux, setup still offers `npm run build:engine` (bash) when the
  download fails. On Windows it stops with a plain message: the prebuilt engine could not be downloaded,
  check the internet connection, rerun.
- The bash files shrink to thin wrappers so existing habits keep working: `commander` becomes
  `exec node "$ROOT/scripts/launch.mjs" "$@"` (keeping its symlink resolution), `Commander.command` is
  unchanged, `scripts/setup.sh` and `scripts/fetch-engine.sh` are deleted (their callers move to the
  `.mjs` files; grep `install.sh`, `release.sh`, README, CONTRIBUTING, CI for references).
- New `Commander.cmd` at the repo root: `@node "%~dp0scripts\launch.mjs" %*` with a `pause` on a
  non-zero exit so a failure stays readable instead of the window vanishing.

### 2. Windows fixes in existing code

- `scripts/live.mjs`: the `node_modules` and `data` links use `symlinkSync(..., "junction")` on Windows
  (a "dir" symlink needs admin or Developer Mode; a junction does not). Spawning `npx.cmd` needs
  `shell: true` on Windows (Node refuses to spawn `.cmd` files without it since 20.12); simpler, run
  vite and tsx through `process.execPath` with their JS entry points, which needs no shell anywhere.
- `scripts/dev-all.mjs`: same fix for `npm`.
- `server/ai/claude-cli.ts` and `server/ai/availability.ts`: the `claude` CLI on Windows may be
  `claude.cmd`; resolve it the same way (`shell: true` on win32, arguments passed safely) or report it
  unavailable. Low priority: the brain is hidden when not set up.
- `.gitattributes`: keep `eol=lf` for everything (bash still needs it), add `*.cmd text eol=crlf` and
  `*.ps1 text eol=crlf`.
- Ctrl+C or closing the console window must stop the server (the child dies with the console). Verify.

### 3. Windows installer: `scripts/install.ps1`

Published as a release asset next to `install.sh` (`release.sh` attaches both). README line:
`irm https://github.com/garchangel/mtg-local/releases/latest/download/install.ps1 | iex`
(running from a pipe sidesteps the script execution policy; nothing to change in Windows settings).

Steps, each said in plain words before it happens, asking Y/n before each install:
1. Check Windows version and that `winget` exists; if not, point to "App Installer" in the Microsoft Store.
2. Node 22.13+ missing or old: `winget install OpenJS.NodeJS.LTS`. Git missing: `winget install Git.Git`.
   Refresh PATH in this session from the registry so the new tools are found without reopening.
3. Clone into `%USERPROFILE%\mtg-commander-sim` (same default name as `install.sh`), or reuse it if present.
4. `node scripts\setup.mjs`.
5. Optional Ollama: `winget install Ollama.Ollama`, then the same two-model pick as `install.sh`.
6. Desktop shortcut "MTG Commander" to `Commander.cmd` (WScript.Shell .lnk), working directory the repo,
   with a game icon if one ships in the repo (else the default).
7. Offer to start the game now.

Flags mirror `install.sh` where they apply: `-Yes`, `-DryRun`, `-Dir`, `-NoOllama`. Safe to rerun.

### 4. Docs and records

- README: Windows install section written for someone who has never opened PowerShell (press Start, type
  PowerShell, open it, paste the line, press Enter; what the two Windows permission prompts look like and
  that saying yes is expected), drop "use WSL" from the
  platform line, Windows notes for LAN play (the firewall prompt on first `LAN=1` start) and Ollama.
- ADR 0018 "Native Windows": supersedes the WSL-only lines of 0009 and 0016; records approach A and why.
- CLAUDE.md commands list: `Commander.cmd`, `install.ps1`, `npm run setup` now Node.
- CHANGELOG Unreleased entry.

### 5. Verification

- CI: add a `windows-latest` job: `npm ci`, typecheck, `node scripts/fetch-engine.mjs`, `npm test` with
  `REQUIRE_ENGINE=1`, `node scripts/setup.mjs --check`, and a smoke test that starts `live.mjs`, waits for
  the port, fetches `/`, and stops it. Keep the ubuntu job; add the same smoke test there.
- `install.ps1 -DryRun` in the Windows job (prints the plan, changes nothing).
- A real Windows install by a person on a Windows PC, end to end, before the release is
  announced. The builder writes a short checklist for the tester in plain words: paste the line, accept the
  prompts, see the desktop icon, double-click it, play a game against AI, close the window and check the
  server stopped, double-click again (no reinstall), and, after a new commit lands, see the update offer
  and accept it. They report anything confusing, not only what breaks.
- macOS: `./commander` and double-clicking `Commander.command` behave as before.

## Calls made in this design (not asked)

- Shortcut name "MTG Commander" (matches the macOS Desktop shortcut).
- Install folder `%USERPROFILE%\mtg-commander-sim` (matches `install.sh`'s default name).
- Ollama offered on Windows too, same model pick as `install.sh`.
- `gh` dropped from engine download (the repo is public).
- Ships as the next minor release (1.1.0).
- Card image cache file names are Scryfall ids (`<uuid>.jpg`), already safe on Windows: no change.

## Left to the builder

- Exact console wording (match the current bash output where it exists).
- How the launcher reads Y/n (readline on stdin is fine; with no TTY, treat as "no update").
- Whether `launch.mjs` and `setup.mjs` share a small helper module for "run a command and stream output".
- The order of commits.
