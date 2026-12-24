#!/usr/bin/env bash
# Installs all mods of this catalog, or brings them up to date. Safe to run more than once.
set -euo pipefail

main() {
  local here config installed
  here="$(cd "$(dirname "$0")" && pwd)"
  config="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
  command -v claude >/dev/null || { echo "The claude command was not found. See https://code.claude.com/docs/en/quickstart"; exit 1; }

  git -C "$here" pull --ff-only -q 2>/dev/null || echo "Note: could not update this folder, going on with what is here."

  if claude plugin marketplace list 2>/dev/null | grep -q "stuhlsen-mods"; then
    claude plugin marketplace update stuhlsen-mods
  else
    claude plugin marketplace add Stuhlsen/claude-modkit
  fi

  installed="$(claude plugin list 2>/dev/null || true)"
  mod "$installed" auto-model
  mod "$installed" plan-progress
  mod "$installed" flightdeck --config openOnStart=false --config statusLine=false
  mod "$installed" catch-me-up --config open_on_start=false

  mkdir -p "$config"
  if [ -f "$config/CLAUDE.md" ] && grep -q "plan_progress" "$config/CLAUDE.md"; then
    echo "Progress bar rule: already in $config/CLAUDE.md"
  else
    [ -s "$config/CLAUDE.md" ] && printf '\n' >> "$config/CLAUDE.md"
    cat "$here/rules/progress-bars.md" >> "$config/CLAUDE.md"
    echo "Progress bar rule: added to $config/CLAUDE.md"
  fi
  echo "Done. Open sessions pick up the changes with /reload-plugins."
}

# mod <installed plugins> <name> [options for the first install only]
mod() {
  local installed="$1" name="$2"
  shift 2
  if grep -q "$name@stuhlsen-mods" <<< "$installed"; then
    claude plugin update "$name@stuhlsen-mods"
  elif grep -q "$name@" <<< "$installed"; then
    echo "$name: already installed from another source, left as it is"
  else
    claude plugin install "$name@stuhlsen-mods" --scope user "$@"
  fi
}

main "$@"
