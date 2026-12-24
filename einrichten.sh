#!/usr/bin/env bash
# Installiert alle Mods aus diesem Repo oder bringt sie auf den Stand des Katalogs.
# Mehrfach ausführen schadet nicht.
set -euo pipefail

main() {
  local ordner ziel liste
  ordner="$(cd "$(dirname "$0")" && pwd)"
  ziel="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
  command -v claude >/dev/null || { echo "Claude Code (claude) wurde nicht gefunden."; exit 1; }

  git -C "$ordner" pull --ff-only -q 2>/dev/null || echo "Hinweis: Dieser Ordner ließ sich nicht aktualisieren, es geht mit dem vorhandenen Stand weiter."

  if claude plugin marketplace list 2>/dev/null | grep -q "eigene-mods"; then
    claude plugin marketplace update eigene-mods
  else
    claude plugin marketplace add Stuhlsen/claude-eigene-mods
  fi

  liste="$(claude plugin list 2>/dev/null || true)"
  mod "$liste" auto-modell
  mod "$liste" plan-progress
  mod "$liste" flightdeck --config openOnStart=false --config statusLine=false

  mkdir -p "$ziel"
  if [ -f "$ziel/CLAUDE.md" ] && grep -q "plan_progress" "$ziel/CLAUDE.md"; then
    echo "Balken-Regel: steht schon in $ziel/CLAUDE.md"
  else
    [ -s "$ziel/CLAUDE.md" ] && printf '\n' >> "$ziel/CLAUDE.md"
    cat "$ordner/regeln/fortschrittsbalken.md" >> "$ziel/CLAUDE.md"
    echo "Balken-Regel: in $ziel/CLAUDE.md ergänzt"
  fi
  echo "Fertig. Offene Chats übernehmen Änderungen mit /reload-plugins."
}

# mod <installierte Mods> <Name> [Optionen nur für die Erstinstallation]
mod() {
  local liste="$1" name="$2"
  shift 2
  if grep -q "$name@eigene-mods" <<< "$liste"; then
    claude plugin update "$name@eigene-mods"
  elif grep -q "$name@" <<< "$liste"; then
    echo "$name: schon aus einer anderen Quelle installiert, bleibt unverändert"
  else
    claude plugin install "$name@eigene-mods" --scope user "$@"
  fi
}

main "$@"
