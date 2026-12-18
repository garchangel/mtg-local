#!/usr/bin/env bash
# macOS: double-click in Finder to play (it opens in Terminal). Same as running ./commander.
here="$0"
if link="$(readlink "$here")"; then case "$link" in /*) here="$link" ;; *) here="$(dirname "$here")/$link" ;; esac; fi
exec "$(cd "$(dirname "$here")" && pwd)/commander" "$@"
