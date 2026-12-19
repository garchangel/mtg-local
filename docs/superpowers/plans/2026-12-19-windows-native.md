# Native Windows Support Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Windows players install with one PowerShell line and play by double-clicking a desktop icon, no WSL.

**Architecture:** The bash glue (`commander`, `setup.sh`, `fetch-engine.sh`) moves to Node scripts that use only
built-ins, so one copy runs on macOS, Linux and Windows. Thin wrappers (`commander`, `Commander.command`,
`Commander.cmd`) call `scripts/launch.mjs`. A new `scripts/install.ps1` does for Windows what `install.sh` does
for macOS and Linux.

**Tech Stack:** Node 22.13+ (built-ins only in scripts/), node:test, PowerShell 5.1 (ships with Windows), winget, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-19-windows-native-design.md`

## Global Constraints

- Node 22.13 or newer; the check reads `process.versions.node` (major > 22, or 22 with minor >= 13).
- `scripts/launch.mjs`, `scripts/setup.mjs`, `scripts/fetch-engine.mjs` and `scripts/lib/*.mjs` import only `node:` built-ins (they run before `npm ci`).
- Engine download: `https://github.com/${ENGINE_REPO ?? "garchangel/mtg-local"}/releases/download/engine-<commit>/phase-engine-<commit>.tar.gz` plus `.sha256` (format: `<hex>  <filename>`). No `gh`.
- macOS and Linux behavior and console output stay the same: same flags (`--update`, `--no-update`, `--help`, `--check`), same env (`PORT`, `CARD_DATA`, `REFRESH`, `BUILD_ENGINE`, `COMMANDER_LAUNCH`), same messages where they exist.
- No admin rights or Developer Mode needed beyond the Node and Git installers' own prompts.
- Docs and comments: no emoji, no em dashes, nothing about the maintainer's own machine or life.
- Windows never builds the engine from source.
- Install folder `%USERPROFILE%\mtg-commander-sim`; desktop shortcut name "MTG Commander".
- Ships as 1.1.0 (release is a separate step after the Windows tester's pass; not part of this plan).

## Review Focus

1. A Windows user name with a space (`C:\Users\Sam Lee\mtg-commander-sim`): install, shortcut, launch and the live copy all still work. Pinned in Task 1 (`openCommand` quoting), Task 5 (`Commander.cmd` quoting), Task 7 (CI runs from a path with a space).
2. Offline at launch with everything already set up: the update check says it can't reach GitHub and the game still starts. Pinned in Task 5 (`--update` with an unreachable remote).
3. Closing the console window or Ctrl+C stops the server; the next double-click starts cleanly (no "port in use"). Pinned in Task 7 smoke test (kill, then port free) and the tester checklist.
4. Node or Git just installed by winget in the same PowerShell session: the installer finds them without reopening. Pinned in Task 6 (PATH refresh from registry, dry-run prints it).
5. Rerunning the installer over an existing folder: no second clone, no error, setup skips what is current. Pinned in Task 6 (reuse check) and the checklist.

---

### Task 1: Shared platform helpers

**Files:**
- Create: `scripts/lib/platform.mjs`
- Test: `scripts/lib/platform.test.mjs`
- Modify: `package.json` (`test` script adds `"scripts/**/*.test.mjs"`)

**Interfaces:**
- Produces:
  - `nodeOk(version: string): boolean` ("22.13.0" true, "22.12.9" false, "24.0.0" true)
  - `openCommand(platform: string, url: string, has: (cmd: string) => boolean): { cmd: string; args: string[] } | null`
    darwin `open [url]`; win32 `cmd ["/c", "start", "\"\"", url]`; linux `wslview [url]` if `has("wslview")`, else `xdg-open [url]` if `has("xdg-open")`, else null.
  - `linkType(platform: string): "junction" | "dir"` (win32 junction)
  - `sha256Ok(data: Buffer, sumFile: string): boolean` (compares the first hex field of `sumFile`)
  - `has(cmd: string): boolean` (looks through `PATH` with `PATHEXT` on win32; no shell)
  - `run(cmd: string, args: string[], opts?: { cwd?: string; env?: NodeJS.ProcessEnv }): number` (spawnSync, stdio inherit, `shell: true` only when `cmd` ends in `.cmd` on win32, returns exit status, 1 on spawn error)
  - `npmCmd: string` (`npm.cmd` on win32, else `npm`)

- [ ] **Step 1: Write the failing tests** in `scripts/lib/platform.test.mjs`:
  `nodeOk` on "22.13.0", "22.12.9", "23.0.0", "24.1.0"; `openCommand("win32", "http://x", () => false)` deep-equals `{ cmd: "cmd", args: ["/c", "start", "\"\"", "http://x"] }`; `openCommand("linux", u, () => false)` is null; `openCommand("linux", u, (c) => c === "xdg-open").cmd === "xdg-open"`; `linkType("win32") === "junction"`, `linkType("darwin") === "dir"`; `sha256Ok(Buffer.from("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  x.tar.gz\n")` true, with one hex digit changed false.
- [ ] **Step 2:** `node --test scripts/lib/platform.test.mjs` fails (module missing).
- [ ] **Step 3:** Implement `scripts/lib/platform.mjs`.
- [ ] **Step 4:** `npm test` passes, including the new file.
- [ ] **Step 5:** Commit `Scripts: shared platform helpers for the Node launcher`.

### Task 2: Engine download in Node

**Files:**
- Create: `scripts/fetch-engine.mjs`
- Delete: `scripts/fetch-engine.sh`
- Modify: `.github/workflows/ci.yml` (`run: node scripts/fetch-engine.mjs`, drop `GH_TOKEN`), `scripts/build-engine.sh` comment naming fetch-engine.sh, `docs/adr/0016-public-repo.md` mention (leave history, add "now scripts/fetch-engine.mjs")

**Interfaces:**
- Consumes: `sha256Ok`, `run` from Task 1.
- Produces: `fetchEngine(root: string): Promise<boolean>` (true when installed; prints the same three messages as the bash script: `  prebuilt engine <c> installed`, `  couldn't download the prebuilt engine <c> from <url>`, `  checksum mismatch; not installing`). Run as a CLI it exits 0 or 1.

- [ ] **Step 1:** Implement: read `engine.version`, `fetch` both files into `os.tmpdir()` (a `mkdtempSync` dir, removed in `finally`), verify with `sha256Ok`, `mkdirSync("engine", { recursive: true })`, then `run("tar", ["-xzf", file, "-C", "engine"])` (Windows 10 1803+ ships `tar.exe`).
- [ ] **Step 2:** Verify in a throwaway worktree: `git worktree add /tmp/wt-fe HEAD && cd /tmp/wt-fe && node scripts/fetch-engine.mjs` prints `prebuilt engine <commit> installed` and `engine/build/engine_wasm.js` exists. Then corrupt check: `ENGINE_REPO=garchangel/does-not-exist node scripts/fetch-engine.mjs` exits 1 with the "couldn't download" line. Remove the worktree.
- [ ] **Step 3:** Commit `Engine download in Node (no gh, works on Windows)`.

### Task 3: Setup in Node

**Files:**
- Create: `scripts/setup.mjs`
- Delete: `scripts/setup.sh`
- Modify: `package.json` (`"setup": "node scripts/setup.mjs"`), `scripts/install.sh` (lines 118, 120, 131, 172: `scripts/setup.mjs`, run with `node`)

**Interfaces:**
- Consumes: `nodeOk`, `has`, `run`, `npmCmd` (Task 1); `fetchEngine` (Task 2).
- Produces: CLI `node scripts/setup.mjs [--check]`, exit 0 on success. Same four steps, same skip rules and messages as `setup.sh` (read it before deleting). Prerequisites checked: node, npm, git (required); curl no longer required. Final line unchanged on macOS and Linux; on Windows: `Setup done. Start the game with Commander.cmd or the MTG Commander desktop icon.` Skipped when `COMMANDER_LAUNCH=1`.

- [ ] **Step 1:** Implement. Card count via `node:sqlite` directly (no child node). The `rm -f data/<CARD_DATA>.jsonl` becomes `rmSync(..., { force: true })`. Engine step: present and current, skip; else `BUILD_ENGINE !== "1"` and `await fetchEngine(root)`; else on win32 print `  Couldn't download the prebuilt engine. Check the internet connection and run this again.` and exit 1; else the existing rustup/jq message and `run(npmCmd, ["run", "build:engine"])`.
- [ ] **Step 2:** `node scripts/setup.mjs --check` prints the prerequisite lines and `All prerequisites found.`; `node scripts/setup.mjs` in this repo prints `up to date`, `... cards already imported; skipping`, `engine <c> present; skipping`, exit 0.
- [ ] **Step 3:** `bash scripts/install.sh --dry-run` shows `node scripts/setup.mjs`.
- [ ] **Step 4:** Commit `Setup in Node`.

### Task 4: Live and dev servers start on Windows

**Files:**
- Modify: `scripts/live.mjs:37-40` and the symlink line; `scripts/dev-all.mjs`

**Interfaces:**
- Consumes: `linkType` (Task 1).

- [ ] **Step 1:** `live.mjs`: replace `npx` with `process.execPath` plus entry points `node_modules/vite/bin/vite.js` (build) and `node_modules/tsx/dist/cli.mjs` (server), both resolved against `live`. Links: `symlinkSync(target, path, linkType(process.platform))`.
- [ ] **Step 2:** `dev-all.mjs`: same approach: `process.execPath` with `node_modules/tsx/dist/cli.mjs watch server/index.ts` and `node_modules/vite/bin/vite.js`.
- [ ] **Step 3:** Verify on macOS with a scratch port (never 5174): `PORT=5199 node scripts/live.mjs` builds, serves; `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:5199/` prints 200; Ctrl+C stops it. Stop only that PID.
- [ ] **Step 4:** Commit `Live and dev servers start without npx or symlink rights (Windows)`.

Note: `server/ai/claude-cli.ts` and `availability.ts` need no change. Without a shell, Windows finds `claude.exe` (native install) and reports a `claude.cmd`-only install as not installed, which hides that brain. A shell is not an option there: the system prompt is an argument.

### Task 5: Launcher

**Files:**
- Create: `scripts/launch.mjs`, `Commander.cmd`
- Modify: `commander` (becomes a wrapper), `.gitattributes`

**Interfaces:**
- Consumes: `openCommand`, `has`, `run` (Task 1); setup via `run(process.execPath, ["scripts/setup.mjs"], { env: { ...process.env, COMMANDER_LAUNCH: "1" } })`; then `run(process.execPath, ["scripts/live.mjs"])` and exit with its status.
- Produces: `node scripts/launch.mjs [--update|--no-update|-h|--help]`, same output as today's `commander`.

- [ ] **Step 1:** Implement `launch.mjs`, following `commander` line by line: already-running check (`fetch` `http://127.0.0.1:<PORT>/` with a 2 s timeout, then open and exit 0); update (no upstream, return; `git fetch --quiet` failing prints `  Can't reach GitHub; starting the current version.`; count `HEAD..@{u}`; show up to 10 subjects; ask `  Update now? [Y/n] ` with readline only when `process.stdin.isTTY`, else treat as no; `git pull --ff-only --quiet`, then re-run `launch.mjs --no-update` and exit with its status); setup (on failure print `Setup failed; see above.` and exit 1); poll the port each second for 300 s in the background (`setInterval`, cleared once open) and open the browser; print `Starting the game at <URL> (Ctrl+C or close this window to stop).`; run `live.mjs`.
- [ ] **Step 2:** `commander` becomes: shebang, the existing comment block and symlink resolution, then `exec node "$ROOT/scripts/launch.mjs" "$@"`. `Commander.command` unchanged.
- [ ] **Step 3:** `Commander.cmd`, CRLF:
  ```bat
  @echo off
  node "%~dp0scripts\launch.mjs" %*
  if errorlevel 1 pause
  ```
  `.gitattributes`: add `*.cmd text eol=crlf` and `*.ps1 text eol=crlf` after the `* text=auto eol=lf` line.
- [ ] **Step 4:** Verify on macOS: `./commander --help` prints the usage; `PORT=5199 ./commander --no-update` starts and opens the browser; with it running, a second `PORT=5199 ./commander --no-update` prints `The game is already running; opening ...` and exits. Offline case: in a worktree with an upstream pointing at an unreachable remote (`git remote set-url origin https://127.0.0.1:9/x.git`), `PORT=5199 ./commander --update` prints the "Can't reach GitHub" line and still starts.
- [ ] **Step 5:** Commit `Launcher in Node; Commander.cmd for Windows`.

### Task 6: Windows installer

**Files:**
- Create: `scripts/install.ps1`
- Modify: `scripts/release.sh:25-26` (attach `scripts/install.ps1` too; comment says both)

**Interfaces:**
- Consumes: `scripts/setup.mjs` (Task 3), `Commander.cmd` (Task 5).
- Produces: `install.ps1 [-Yes] [-DryRun] [-Dir <path>] [-NoOllama]`, safe to rerun.

- [ ] **Step 1:** Implement, mirroring `install.sh`'s order and wording: header comment with usage and the one-liner `irm https://github.com/garchangel/mtg-local/releases/latest/download/install.ps1 | iex`; a `Run` helper that prints `  + <command>` and skips execution under `-DryRun`; an `Ask` helper (`Read-Host`, `[y/N]`, true under `-Yes`); detect `winget` (missing: say to install "App Installer" from the Microsoft Store, exit 1); Node check via `node -e` with the 22.13 rule, install `winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements`; Git same with `Git.Git`; after any install, refresh `$env:Path` from `[Environment]::GetEnvironmentVariable("Path","Machine")` and `"User"`; repo reuse (current folder is a clone of this project, or `-Dir` default `"$env:USERPROFILE\mtg-commander-sim"` contains `scripts\setup.mjs`) else `git clone`; `node scripts\setup.mjs`; Ollama unless `-NoOllama`: `winget install --id Ollama.Ollama -e`, then the same two-model pick (memory from `Get-CimInstance Win32_ComputerSystem`); shortcut via `WScript.Shell` `CreateShortcut("$([Environment]::GetFolderPath('Desktop'))\MTG Commander.lnk")`, TargetPath the full `Commander.cmd`, WorkingDirectory the repo; offer to start now (`Start-Process` the shortcut). All paths quoted. Use `$ErrorActionPreference = "Stop"` and catch to print a plain one-line message instead of a red stack.
- [ ] **Step 2:** Verified in CI (Task 7) with `-DryRun -Yes`: prints every `+` line and `Dry run done; nothing was changed.`
- [ ] **Step 3:** Commit `install.ps1: one-line Windows install`.

### Task 7: CI on Windows and a smoke test

**Files:**
- Create: `scripts/smoke-live.mjs`
- Modify: `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: `live.mjs` (Task 4), `fetch-engine.mjs`, `setup.mjs --check`, `install.ps1`.
- Produces: `node scripts/smoke-live.mjs` exits 0 when the live server on `PORT` (default 5199) answers `/` with 200 within 120 s, then stops it and confirms the port is free within 10 s; else exits 1 with the reason.

- [ ] **Step 1:** Implement `smoke-live.mjs` (spawn `process.execPath scripts/live.mjs` with `PORT`, poll with `fetch`, `child.kill()`, poll that a connect now fails).
- [ ] **Step 2:** Run it locally on macOS: exit 0.
- [ ] **Step 3:** CI: keep the ubuntu job, add `node scripts/smoke-live.mjs` after `npm run build`. Add a `windows` job (`runs-on: windows-latest`, node 24) that checks out into a path with a space (`actions/checkout` `path: "app dir"`, every step `working-directory: "app dir"`), then `npm ci`, `npm run typecheck`, `node scripts/fetch-engine.mjs`, `npm test` with `REQUIRE_ENGINE=1`, `node scripts/setup.mjs --check`, `npm run build`, `node scripts/smoke-live.mjs`, and `powershell -File scripts/install.ps1 -DryRun -Yes -NoOllama`.
- [ ] **Step 4:** Push a branch (with the user's go-ahead) and confirm both jobs pass. Fix anything Windows-only that shows up in the task that owns the file.
- [ ] **Step 5:** Commit `CI: Windows job and a live-server smoke test`.

### Task 8: Docs, records and the tester checklist

**Files:**
- Create: `docs/adr/0018-native-windows.md`, `docs/windows-test.md`
- Modify: `README.md` (line 25 platform line, lines 63-83 install and start, 161-162 Ollama, 260-262 LAN, 315 and 327 command table), `docs/adr/README.md` (0018 row), `docs/adr/0009-distribution.md` and `0016-public-repo.md` (a "Superseded in part by 0018" line), `CLAUDE.md` (commands: `Commander.cmd`, `install.ps1`, `npm run setup` is Node), `CHANGELOG.md` Unreleased, `CONTRIBUTING.md` if it names the bash scripts

- [ ] **Step 1:** README Windows section for someone who has never opened PowerShell: press Start, type PowerShell, open it, paste the line, press Enter; two Windows permission prompts (Node, Git) are expected, say Yes; the desktop icon starts the game and checks for updates. LAN: Windows Firewall asks on the first `LAN=1` start; allow private networks. Ollama: the installer offers it; no WSL.
- [ ] **Step 2:** ADR 0018: context (non-technical Windows players), decision (approach A), consequences (scripts are Node, bash wrappers stay, no engine source build on Windows), alternatives B and C with why not.
- [ ] **Step 3:** `docs/windows-test.md`: the checklist from the spec's Verification section, in plain words, with a line to note anything confusing.
- [ ] **Step 4:** `grep -rn "setup.sh\|fetch-engine.sh\|use WSL" README.md CLAUDE.md CONTRIBUTING.md docs/*.md scripts .github` finds no stale references (CHANGELOG history may keep them).
- [ ] **Step 5:** `npm run typecheck && npm test` pass. Commit `Docs: native Windows install, ADR 0018, Windows test checklist`.
