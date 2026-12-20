# Windows installer: installs what is missing (Node.js 22.13+, Git) with winget, clones the game, runs setup,
# optionally sets up Ollama for the local AI brain, and puts an "MTG Commander" shortcut on the Desktop.
# Asks before each install; safe to rerun. macOS and Linux: install.sh.
#
# Paste into PowerShell (Start, type PowerShell, Enter):
#   irm https://github.com/garchangel/mtg-local/releases/latest/download/install.ps1 | iex
#
# Or with options, from a downloaded copy:
#   powershell -ExecutionPolicy Bypass -File install.ps1 [-Yes] [-DryRun] [-Dir PATH] [-NoOllama] [-Ref BRANCH]
# -Ref (or $env:COMMANDER_REF with the pasted line) installs a branch instead of main, to test it before release.
param(
  [switch]$Yes,
  [switch]$DryRun,
  [string]$Dir = (Join-Path $env:USERPROFILE "mtg-commander-sim"),
  [switch]$NoOllama,
  [string]$Ref = $env:COMMANDER_REF
)

$Repo = "garchangel/mtg-local"

# Everything lives in this function, and it ends with return, never exit: pasted through iex, exit would
# close the player's PowerShell window before they could read what happened.
function Install-Commander {
  # Not "Stop": Windows PowerShell 5.1 would turn any native tool's stderr (a git warning) into an error.
  # Each step checks its own exit code instead.

  function Say([string]$Text) { Write-Host $Text }
  function Have([string]$Cmd) { [bool](Get-Command $Cmd -ErrorAction SilentlyContinue) }
  # Shows a command, then runs it unless -DryRun. Returns $true when it ran and succeeded (or was a dry run).
  function Run([string]$Shown, [scriptblock]$Do) {
    Say "  + $Shown"
    if ($DryRun) { return $true }
    # Out-Host: the command's output goes to the screen, not into this function's return value.
    & $Do | Out-Host
    return ($LASTEXITCODE -eq 0 -or $null -eq $LASTEXITCODE)
  }
  # winget prints its own "Successfully installed", which reads like the whole install is done. Keep its output
  # for when it fails, and say instead that there is more to come.
  # Not named Winget: PowerShell would run this function instead of the winget program (scripts/install-ps1.test.mjs).
  function Install-WithWinget([string]$Id, [string]$Name) {
    Say "  + winget install --id $Id --exact --silent"
    if ($DryRun) { return $true }
    Say "  Installing $Name (Windows may ask for permission: click Yes)..."
    $out = winget.exe install --id $Id --exact --silent --accept-source-agreements --accept-package-agreements 2>&1
    if ($LASTEXITCODE -eq 0) { Say "  $Name is installed. Not done yet: keep this window open."; return $true }
    $out | Out-Host
    return $false
  }
  function Ask([string]$Question) {
    if ($Yes) { return $true }
    if ($DryRun) { Say "  ? $Question [would ask]"; return $true }
    $a = Read-Host "  ? $Question [y/N]"
    return $a -match '^(y|yes)$'
  }
  function NodeOk {
    if (-not (Have node)) { return $false }
    & node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)" 2>$null
    return $LASTEXITCODE -eq 0
  }
  # winget installs change PATH for new windows only; read it again so this one finds the new tools.
  # The saved PATH goes first; what this window added after it opened is kept after it.
  function RefreshPath {
    $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User") + ";" + $env:Path
  }
  function Ver([string]$Cmd) { if (Have $Cmd) { (& $Cmd --version 2>$null | Select-Object -First 1) } else { "missing" } }

  # --- Detect ----------------------------------------------------------------------------------------
  # Tools installed since this window opened (from nodejs.org, say) are found too.
  RefreshPath
  $os = (Get-CimInstance Win32_OperatingSystem).Caption
  Say "System:   $os ($env:PROCESSOR_ARCHITECTURE)"
  Say "Node:     $(Ver node)$(if (-not (NodeOk)) { ' (need 22.13 or newer)' })"
  Say "Git:      $(Ver git)"
  if ($DryRun) { Say "Dry run: nothing will be changed." }
  Say ""
  Say "Installing takes a few minutes in 4 steps. Keep this window open until it says 'Installed. All done.'"
  Say ""

  if (-not (Have winget.exe)) {
    Say "winget is missing. Install 'App Installer' from the Microsoft Store, then run this again."
    return
  }

  # --- Node.js and Git -------------------------------------------------------------------------------
  Say "[1/4] Tools the game needs (Node.js, Git)"
  $installedTools = $false
  if (-not (NodeOk)) {
    Say "  Node.js runs the game."
    if (-not (Ask "Install Node.js?")) { Say "Install Node.js 22.13 or newer (https://nodejs.org), then run this again."; return }
    $done = Install-WithWinget "OpenJS.NodeJS.LTS" "Node.js"; $installedTools = $true
    RefreshPath
    # winget also reports "already installed" or "restart needed" as errors: what counts is whether Node works now.
    if (-not $done -and -not (NodeOk)) { Say "Node.js didn't install. Run this again, or install it from https://nodejs.org."; return }
  }
  if (-not (Have git)) {
    Say "  Git downloads the game and its updates."
    if (-not (Ask "Install Git?")) { Say "Install Git (https://git-scm.com), then run this again."; return }
    $done = Install-WithWinget "Git.Git" "Git"; $installedTools = $true
    RefreshPath
    if (-not $done -and -not (Have git)) { Say "Git didn't install. Run this again, or install it from https://git-scm.com."; return }
  }
  if ((NodeOk) -and (Have git) -and -not $installedTools) { Say "  Already installed." }
  if (-not $DryRun -and -not (NodeOk)) {
    if (Have node) { Say "An older Node.js ($(Ver node)) comes first on this computer. The game needs 22.13 or newer: update or remove the old one, then run this again." }
    else { Say "Node.js still isn't found. Close this window, open a new PowerShell, and run the install line again." }
    return
  }
  if (-not $DryRun -and -not (Have git)) {
    Say "Git still isn't found. Close this window, open a new PowerShell, and run the install line again."
    return
  }

  # --- The game --------------------------------------------------------------------------------------
  Say ""
  Say "[2/4] Download the game"
  $here = if (Have git) { (& git rev-parse --show-toplevel 2>$null) } else { $null }
  if ($here -and (Test-Path (Join-Path $here "scripts\setup.mjs")) -and (Select-String -Quiet -SimpleMatch '"name": "mtg-commander-sim"' (Join-Path $here "package.json"))) {
    $root = $here
  } elseif (Test-Path (Join-Path $Dir "scripts\setup.mjs")) {
    $root = $Dir
  } elseif ((Test-Path $Dir) -and (Get-ChildItem -Force $Dir | Select-Object -First 1)) {
    Say "The folder $Dir already has files but isn't a finished copy of the game (an earlier download stopped?)."
    Say "Delete that folder, then run this again."
    return
  } else {
    $branch = if ($Ref) { @("--branch", $Ref) } else { @() }
    if (-not (Run "git clone $($branch -join ' ') https://github.com/$Repo.git `"$Dir`"" { git clone @branch "https://github.com/$Repo.git" "$Dir" })) {
      Say "Couldn't download the game. Check the internet connection and run this again."; return
    }
    $root = $Dir
  }
  Say "  Game folder: $root"
  Say ""
  Say "[3/4] Set up the game (the first time downloads card data: a few minutes)"
  Push-Location -LiteralPath $(if ($DryRun -and -not (Test-Path $root)) { "." } else { $root })
  try {
    # COMMANDER_LAUNCH: setup skips its own "Setup done" line; the installer isn't done yet.
    $env:COMMANDER_LAUNCH = "1"
    if (-not (Run "node scripts\setup.mjs" { node scripts\setup.mjs })) { Say "Setup didn't finish; see above. Run this again to retry."; return }
  } finally { Pop-Location; Remove-Item Env:COMMANDER_LAUNCH -ErrorAction SilentlyContinue }

  # --- Optional: Ollama for the local AI brain and table talk -----------------------------------------
  if (-not $NoOllama) {
    Say ""
    Say "Optional: Ollama runs a language model on this computer for the local AI brain and table talk."
    Say "Without it, opponents use the engine's own AI. Free and offline either way."
    if (-not (Have ollama) -and (Ask "Install Ollama?")) {
      [void](Install-WithWinget "Ollama.Ollama" "Ollama")
      RefreshPath
    }
    if ($DryRun -or ((Have ollama) -and -not ((& ollama list 2>$null | Select-Object -Skip 1) -match '\S'))) {
      $mem = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
      Say "  This computer has $mem GB of memory. A model needs roughly its download size free while it runs."
      Say "  1) qwen3.5:9b  the model the prompts were tuned on (7.6 GB download)"
      Say "  2) qwen3.5:4b  a smaller size of the same model, faster on modest hardware"
      Say "  Enter: skip (any model you pull later works too)"
      $pick = if ($DryRun -or $Yes) { "" } else { Read-Host "  ? Model to pull [1/2/Enter]" }
      if ($pick -eq "1") { [void](Run "ollama pull qwen3.5:9b" { ollama pull qwen3.5:9b }) }
      elseif ($pick -eq "2") { [void](Run "ollama pull qwen3.5:4b" { ollama pull qwen3.5:4b }) }
    }
  }

  # --- Desktop shortcut ------------------------------------------------------------------------------
  Say ""
  Say "[4/4] Desktop shortcut"
  $desktop = [Environment]::GetFolderPath("Desktop")
  if (-not $desktop) { $desktop = Join-Path $env:USERPROFILE "Desktop" }
  $lnk = Join-Path $desktop "MTG Commander.lnk"
  Say "  + shortcut `"$lnk`" -> `"$(Join-Path $root 'Commander.cmd')`""
  if (-not $DryRun) {
    $s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
    $s.TargetPath = Join-Path $root "Commander.cmd"
    $s.WorkingDirectory = $root
    $s.Description = "Play MTG Commander (checks for updates each time)"
    $s.Save()
  }

  Say ""
  if ($DryRun) { Say "Dry run done; nothing was changed."; return }
  Say "Installed. All done. Double-click 'MTG Commander' on the Desktop to play; it checks for updates each time."
  if (Ask "Start the game now?") { Start-Process -FilePath (Join-Path $root "Commander.cmd") -WorkingDirectory $root }
}

try { Install-Commander } catch { Write-Host "Install stopped: $($_.Exception.Message)"; Write-Host "Run the install line again to retry." }
