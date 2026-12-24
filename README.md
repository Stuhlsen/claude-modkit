# Mods für Claude Code

| Mod | Zweck | Herkunft |
|---|---|---|
| [auto-modell](auto-modell/README.md) | wählt automatisch Modell und Effort | eigener Mod, liegt in diesem Repo |
| [plan-progress](https://github.com/zycck/claude-mods) | Fortschrittsbalken über dem Eingabefeld | zycck, MIT, Commit `aa1c260` |
| [flightdeck](https://github.com/scasella/claude-flightdeck) | Seitenfenster mit Modell, Kosten und Subagents | scasella, MIT, Version 0.6.2, Commit `626cc0b` |

Fremde Mods sind nicht kopiert, sondern in `.claude-plugin/marketplace.json` auf genau den geprüften Commit festgelegt. Neue Versionen kommen erst nach einer Prüfung dazu.

## Einrichten

Der Rechner braucht Claude Code und das GitHub-Programm `gh`, denn das Repo ist privat.

```sh
gh auth login
gh auth setup-git
gh repo clone Stuhlsen/claude-eigene-mods ~/claude-eigene-mods
bash ~/claude-eigene-mods/einrichten.sh
```

Das Skript installiert alle drei Mods und ergänzt die [Balken-Regel](regeln/fortschrittsbalken.md) in `~/.claude/CLAUDE.md`.

## Aktualisieren

```sh
bash ~/claude-eigene-mods/einrichten.sh
```

## Einen fremden Mod auf eine neue Version heben

1. Änderungen seit dem festgelegten Commit lesen: Netzwerk, Prozesse, Dateizugriffe, Eingriffe in Prompts und Berechtigungen.
2. `claude plugin validate` auf den neuen Stand ausführen.
3. `sha` und Prüfdatum in `.claude-plugin/marketplace.json` und die Tabelle oben anpassen, dann committen und pushen.
