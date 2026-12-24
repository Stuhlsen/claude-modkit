# Eigene Mods für Claude Code

- **[auto-modell](auto-modell/README.md)** wählt automatisch Modell und Effort.

## Installieren

Das Repo ist privat. Der Rechner braucht Zugriff auf GitHub, zum Beispiel mit `gh auth login` und danach `gh auth setup-git`.

```sh
claude plugin marketplace add Stuhlsen/claude-eigene-mods
claude plugin install auto-modell@eigene-mods --scope user
```

## Aktualisieren

```sh
claude plugin marketplace update eigene-mods
claude plugin update auto-modell@eigene-mods
```
