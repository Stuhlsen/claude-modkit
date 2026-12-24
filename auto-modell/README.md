# auto-modell

Wählt in Claude Code automatisch das passende Modell und den passenden Effort. Vor jeder Nachricht schätzt Haiku über den eigenen Claude-Login ein, wie schwer die ausgelöste Arbeit ist.

- **Neuer Chat:** Die erste aussagekräftige Nachricht legt das Modell fest. Es ist nie größer als das in der App eingestellte.
- **Jede weitere Nachricht:** Nur der Effort wechselt, denn das hält den Prompt-Cache warm. Braucht eine Aufgabe ein größeres Modell, erscheint ein Vorschlag.
- **Subagents:** Eingebaute Subagents bekommen Modell und Effort passend zur Teilaufgabe. Ein ausdrücklich genanntes Modell oder ein eigener Effort bleibt.
- **Vorrang:** Wer in der App Modell oder Effort ändert, behält diese Wahl im Chat.
- **Unsicher oder keine Antwort:** Es gilt das Modell der App. Ohne Antwort gilt auch der Effort der App.

Befehle: `/auto-modell` zeigt den Stand, dazu `an`, `aus`, `wechseln`, `protokoll`, `statistik`, `auswertung` und `test`.

**Bewerten:** `/auto-modell zu-schwach` oder `/auto-modell zu-stark` vermerkt, dass die letzte Wahl nicht gepasst hat, auf Wunsch mit einem kurzen Grund dahinter.

## Was gespeichert wird

Nur lokal, für etwa 90 Tage (bei sehr viel Nutzung kürzer): Zeitpunkt, Session-ID, die ersten 60 Zeichen der Nachricht, Wahl, Begründung, Verbrauch, deine Bewertung und Anzeichen für Fehlgriffe (Modell oder Effort von Hand geändert, nachgehakt, abgebrochen). Was wie ein Zugangsdatum aussieht, wird vorher verdeckt; das erkennt nicht jede Form.

Zur Einschätzung gehen die Nachricht und der letzte Austausch an Haiku, an sonst niemanden.
