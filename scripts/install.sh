#!/usr/bin/env bash
# Installer for a new machine: detects the OS, installs missing prerequisites (Node.js 22.13+, git, curl,
# GitHub CLI), signs in to GitHub, clones the repo if needed, runs npm run setup, optionally sets up
# Ollama for the local AI brain, and offers a shortcut that starts the game. Asks before each install; safe to rerun.
#
#   bash install.sh             interactive
#   bash install.sh --yes       answer yes to every install (gh sign-in is still interactive)
#   bash install.sh --dry-run   print the plan and the commands, change nothing
#   bash install.sh --dir PATH  where to clone (default ./mtg-commander-sim)
#   bash install.sh --no-ollama skip the optional Ollama step
set -euo pipefail

REPO="garchangel/mtg-local"
YES=0 DRY=0 OLLAMA=1 DIR="mtg-commander-sim"
while [ $# -gt 0 ]; do
  case "$1" in
    --yes|-y) YES=1 ;;
    --dry-run) DRY=1 ;;
    --no-ollama) OLLAMA=0 ;;
    --dir) DIR="${2:?--dir needs a path}"; shift ;;
    -h|--help) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $1 (see --help)"; exit 2 ;;
  esac
  shift
done

say() { printf '%s\n' "$*"; }
have() { command -v "$1" >/dev/null 2>&1; }
# Shows a command, then runs it unless --dry-run. Takes one string so pipes and && read as written.
run() { say "  + $1"; [ "$DRY" = 1 ] || eval "$1"; }
# Yes/no from the terminal, also when this script is piped into bash.
ask() {
  [ "$YES" = 1 ] && return 0
  [ "$DRY" = 1 ] && { say "  ? $1 [would ask]"; return 0; }
  [ -r /dev/tty ] || return 1
  local a; printf '  ? %s [y/N] ' "$1"; read -r a </dev/tty || return 1
  case "$a" in y|Y|yes|YES) return 0 ;; *) return 1 ;; esac
}
node_ok() {
  have node && node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' 2>/dev/null
}

# --- Detect --------------------------------------------------------------------------------------
OS="$(uname -s)" ARCH="$(uname -m)" PM="" SUDO=""
case "$OS" in
  Darwin) PM=brew; OSNAME="macOS $(sw_vers -productVersion 2>/dev/null) ($ARCH)" ;;
  Linux)
    OSNAME="$( (. /etc/os-release 2>/dev/null && echo "$PRETTY_NAME") || echo Linux) ($ARCH)"
    grep -qi microsoft /proc/version 2>/dev/null && OSNAME="$OSNAME, WSL"
    for p in apt-get dnf pacman zypper; do have "$p" && { PM="$p"; break; }; done
    [ "$(id -u)" = 0 ] || { have sudo && SUDO="sudo "; } ;;
  MINGW*|MSYS*|CYGWIN*) say "Native Windows is not supported. Install WSL (wsl --install), then run this inside it."; exit 1 ;;
  *) say "Unsupported system: $OS"; exit 1 ;;
esac
NODEMGR=""
for m in fnm volta; do have "$m" && { NODEMGR="$m"; break; }; done
[ -z "$NODEMGR" ] && [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ] && NODEMGR=nvm

ver() { have "$1" && "$1" --version 2>/dev/null | head -1 || echo missing; }
say "System:   $OSNAME, package manager: ${PM:-none found}${NODEMGR:+, Node manager: $NODEMGR}"
say "Node:     $(ver node)$(node_ok || echo ' (need 22.13 or newer)')"
say "git:      $(ver git)"
say "curl:     $(ver curl)"
say "gh:       $(ver gh)"
[ "$DRY" = 1 ] && say "Dry run: nothing will be changed."
say

pkg() {
  case "$PM" in
    brew) run "brew install $*" ;;
    apt-get) run "${SUDO}apt-get update -qq && ${SUDO}apt-get install -y $*" ;;
    dnf) run "${SUDO}dnf install -y $*" ;;
    pacman) run "${SUDO}pacman -S --needed --noconfirm $*" ;;
    zypper) run "${SUDO}zypper install -y $*" ;;
    *) say "  No supported package manager; install $* yourself, then rerun."; exit 1 ;;
  esac
}

# --- Homebrew (macOS) ----------------------------------------------------------------------------
if [ "$PM" = brew ] && ! have brew; then
  say "Homebrew installs the other tools on macOS (it asks for your password)."
  ask "Install Homebrew from brew.sh?" || { say "Install Homebrew (https://brew.sh), then rerun."; exit 1; }
  run '/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"'
  [ "$DRY" = 1 ] || for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do [ -x "$b" ] && eval "$("$b" shellenv)" && break; done
fi

# --- git, curl -----------------------------------------------------------------------------------
missing=""
for t in git curl; do have "$t" || missing="$missing $t"; done
if [ -n "$missing" ]; then
  ask "Install$missing?" || { say "Install$missing, then rerun."; exit 1; }
  pkg $missing
fi

# --- Node.js 22.13+ ------------------------------------------------------------------------------
fnm_install() {
  [ "$OS" = Linux ] && ! have unzip && pkg unzip
  run 'curl -fsSL https://fnm.vercel.app/install | bash -s -- --skip-shell'
  run 'export PATH="$HOME/.local/share/fnm:$HOME/.fnm:$PATH" && eval "$(fnm env)" && fnm install 22 && fnm default 22'
  FNM_NOTE=1
}
if ! node_ok; then
  ask "Install Node.js 22?" || { say "Install Node.js 22.13 or newer (https://nodejs.org), then rerun."; exit 1; }
  case "$NODEMGR" in
    fnm) run 'eval "$(fnm env)" && fnm install 22 && fnm default 22' ;;
    volta) run "volta install node@22" ;;
    nvm) run '. "${NVM_DIR:-$HOME/.nvm}/nvm.sh" && nvm install 22 && nvm alias default 22' ;;
    *)
      # Homebrew, Fedora and Arch ship a current Node; apt and zypper releases are often too old.
      case "$PM" in brew) pkg node ;; dnf|pacman) pkg nodejs npm ;; *) fnm_install ;; esac
      # A distro that still ships an old one falls back to fnm (per user, no sudo).
      [ "$DRY" = 1 ] || node_ok || fnm_install ;;
  esac
  [ "$DRY" = 1 ] || node_ok || { say "Node.js is still not 22.13 or newer in this shell. Open a new terminal and rerun."; exit 1; }
fi

# --- GitHub CLI and sign-in (the repo is invite-only) --------------------------------------------
if ! have gh; then
  ask "Install the GitHub CLI (gh)?" || { say "Install gh (https://cli.github.com), then rerun."; exit 1; }
  case "$PM" in
    pacman) pkg github-cli ;;
    apt-get)
      # Older Debian and Ubuntu releases lack gh; GitHub's own apt repository has it.
      if ! { [ "$DRY" = 0 ] && ${SUDO}apt-get update -qq && ${SUDO}apt-get install -y gh >/dev/null 2>&1; }; then
        run "${SUDO}mkdir -p -m 755 /etc/apt/keyrings"
        run "curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg | ${SUDO}tee /etc/apt/keyrings/githubcli-archive-keyring.gpg >/dev/null"
        run "${SUDO}chmod go+r /etc/apt/keyrings/githubcli-archive-keyring.gpg"
        run "echo \"deb [arch=\$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main\" | ${SUDO}tee /etc/apt/sources.list.d/github-cli.list >/dev/null"
        pkg gh
      fi ;;
    *) pkg gh ;;
  esac
fi
if [ "$DRY" = 1 ]; then
  say "  + gh auth login   (if not signed in)"
elif ! gh auth status >/dev/null 2>&1; then
  say "Sign in to GitHub (the repository is invite-only):"
  [ -r /dev/tty ] || { say "No terminal to sign in from. Run gh auth login, then rerun."; exit 1; }
  gh auth login </dev/tty
fi

# --- Repository ----------------------------------------------------------------------------------
here="$(git rev-parse --show-toplevel 2>/dev/null || true)"
if [ -n "$here" ] && [ -f "$here/scripts/setup.sh" ] && grep -q '"name": "mtg-commander-sim"' "$here/package.json" 2>/dev/null; then
  ROOT="$here"
elif [ -f "$DIR/scripts/setup.sh" ]; then
  ROOT="$DIR"
else
  run "gh repo clone $REPO \"$DIR\""
  ROOT="$DIR"
fi
say
say "Project: $ROOT"
[ "$DRY" = 1 ] || cd "$ROOT"

# --- App setup (packages, card data, engine) -----------------------------------------------------
run "bash scripts/setup.sh"

# --- Optional: Ollama for the local AI brain and table talk --------------------------------------
if [ "$OLLAMA" = 1 ]; then
  say
  say "Optional: Ollama runs a language model on this machine for the local AI brain and table talk."
  say "Without it, opponents use the engine's own AI. Free and offline either way."
  if ! have ollama; then
    if ask "Install Ollama?"; then
      if [ "$OS" = Darwin ]; then run "brew install ollama && brew services start ollama"
      else run "curl -fsSL https://ollama.com/install.sh | sh"; fi
    fi
  fi
  if [ "$DRY" = 1 ] || { have ollama && ! ollama list 2>/dev/null | awk 'NR>1' | grep -q .; }; then
    mem=""
    if [ "$OS" = Darwin ]; then mem=$(( $(sysctl -n hw.memsize) / 1073741824 ))
    else mem=$(( $(awk '/MemTotal/ {print $2}' /proc/meminfo) / 1048576 )); fi
    say "  This machine has ${mem} GB of memory. A model needs roughly its download size free while it runs."
    say "  1) qwen3.5:9b  the model the prompts were tuned on (7.6 GB download)"
    say "  2) qwen3.5:4b  a smaller size of the same model, faster on modest hardware"
    say "  Enter: skip (any model you pull later works too)"
    pick=""
    [ "$DRY" = 1 ] || { [ -r /dev/tty ] && { printf '  ? Model to pull [1/2/Enter] '; read -r pick </dev/tty || pick=""; }; }
    case "$pick" in 1) run "ollama pull qwen3.5:9b" ;; 2) run "ollama pull qwen3.5:4b" ;; esac
  fi
fi

# --- Optional: a shortcut that starts the game ------------------------------------------------------
say
if [ "$OS" = Darwin ]; then
  if ask "Put a shortcut on the Desktop that starts the game?"; then
    run "ln -sf \"$ROOT/Commander.command\" \"$HOME/Desktop/MTG Commander.command\""
  fi
elif ask "Add the game to the applications menu?"; then
  # bash -l reads the shell profile, so a Node from fnm, nvm or volta is found.
  run "mkdir -p \"$HOME/.local/share/applications\" && printf '%s\\n' '[Desktop Entry]' 'Type=Application' 'Name=MTG Commander Sim' 'Exec=bash -l \"$ROOT/commander\"' 'Terminal=true' 'Categories=Game;' > \"$HOME/.local/share/applications/mtg-commander-sim.desktop\""
fi

# --- Done ----------------------------------------------------------------------------------------
say
[ "$DRY" = 1 ] && { say "Dry run done; nothing was changed."; exit 0; }
bash scripts/setup.sh --check
say "Installed. Start the game with: \"$ROOT/commander\" (it checks for updates each time)."
[ "${FNM_NOTE:-0}" = 1 ] && say "Node came from fnm. Add this line to your shell profile so new terminals find it: eval \"\$(fnm env --use-on-cd)\""
exit 0
