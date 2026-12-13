---
name: combat-simulation-testing
description: Prüft Kampfregeln und Balancing von ARCANTIS durch deterministische Tests der PHP-Kampf-Engine und – sobald vorhanden – Massensimulationen per `sim:combat`; beschreibt bis dahin das manuelle Ersatzverfahren. Wird ausgelöst bei Änderungen an Kampfformeln, Effekt-Bausteinen, Karten, Gegnern, Schulen-Kreis oder Rundenablauf.
---

# Kampfsimulation und Kampftests

## Ist-Stand (ehrlich)
- Die Kampf-Engine (`backend/src/Domain/Combat`) ist **noch nicht implementiert** (geplant M3).
- Der Befehl `php backend/bin/arcantis sim:combat` existiert **noch nicht** (`php backend/bin/arcantis help` listet ihn nicht). Nicht aufrufen, nicht als ausgeführt melden.
- Es gibt keine Kampftests in `backend/tests/`.
Dieser Skill beschreibt daher (A) das Zielverfahren und (B) das Ersatzverfahren bis dahin.

## Unverrückbare Regeln
1. Es gibt **eine** Kampf-Engine, in PHP. Keine TypeScript-Nachbildung zum Simulieren – sonst Logik-Drift.
2. Determinismus: Zufall nur über einen Seed-basierten RNG der Engine; gleicher Seed + gleiche Aktionen = gleiches Ereignisprotokoll.
3. Alle Werte ganzzahlig; Caps: Resistenz ≤ 60 %, Krit ≤ 50 %.
4. Ergebnisse immer kennzeichnen: „simuliert (n Kämpfe, Seeds …)“ oder „analytisch berechnet“.

## (B) Ersatzverfahren, solange `sim:combat` fehlt
1. **Formel-Unit-Tests** in `backend/tests/Unit/Combat/` (sobald Engine-Klassen existieren): je Baustein (`damage`, `heal`, `dot`, `shield`, …) Grenzwerte testen – 0, Maximum, Caps, Resistenz > Durchdringung, negative Ergebnisse ausgeschlossen.
2. **Deterministischer Rundentest**: festen Seed setzen, Aktionsfolge vorgeben, erwartetes Ereignisprotokoll (`cast`, `hit`, `damage`, …) vollständig vergleichen.
3. **Analytische Balancing-Tabelle** (bis Engine existiert): pro Schule erwarteter Schaden/Runde bei Energie 1–10, Time-to-Kill in Runden gegen Referenzgegner, Spiegel-Matchup. Rechenweg offenlegen, als „analytisch, nicht simuliert“ markieren.
4. **Kleine Testschleife** statt Simulator: Ein PHPUnit-Test darf z. B. 1 000 Kämpfe mit Seeds 1…1000 gegen die echte Engine laufen lassen und Siegquoten per Assertion prüfen – das ist zulässig, weil dieselbe Engine genutzt wird. Laufzeit < 10 s halten.

Ausführen:
```bash
cd backend && php tools/phpunit.phar -c phpunit.xml --testsuite unit
cd backend && php tools/phpstan.phar analyse -c phpstan.neon
```

## (A) Zielverfahren, sobald `sim:combat` gebaut ist
Geplante Schnittstelle (Vorschlag, beim Bau festlegen und hier aktualisieren):
```bash
php backend/bin/arcantis sim:combat --a=inferno --b=frost --runs=5000 --seed=1
```
Erwartete Ausgabe: Siegquote je Seite, mittlere/Median-Rundenzahl, Verteilung, Abbrüche.
Schwellen:
- Keine Schule > 58 % Siegquote im Spiegel-Matchup.
- Kampfdauer Ziel 2–4 Minuten (bei 30 s Rundendeadline ≈ Rundenzahl im Rahmen halten).
- Kein Kampf endet durch Rundenlimit-Überlauf ohne definierte Regel.

## Pflicht-Testfälle für Kampflogik (Server)
- [ ] Aktion mit falscher `round`/`stateVersion` → abgelehnt
- [ ] Doppelte `idempotency_key` → gleiche Antwort, keine zweite Wirkung
- [ ] Karte nicht auf der Hand / nicht genug Energie oder Mana → abgelehnt
- [ ] Ziel ungültig (fremder Kampf, besiegter Teilnehmer) → abgelehnt
- [ ] Deadline abgelaufen → Standardaktion „Passen“, Auflösung durch ersten Poll
- [ ] Zwei gleichzeitige Resolver → genau einer gewinnt (`FOR UPDATE` + Version)
- [ ] Belohnung genau einmal (`combat_rewards` unique), auch bei parallelem Poll
- [ ] Gepinnte `spell_version_id`: Content-Änderung während des Kampfes wirkt nicht
- [ ] Reconnect: `combat/state` liefert Zustand + Events seit `lastEventSeq`

## Client-Seite
Der Client spielt nur das Ereignisprotokoll ab. Testen mit Vitest: Reihenfolge, Kürzung (1×/2×/Kurz), „Reduzierte Effekte“. `npm test`.

## Bericht
1. Was wurde geprüft (Tests/Simulation/Analyse) – mit Kennzeichnung.
2. Tabelle Matchups/Siegquoten bzw. analytische Werte.
3. Abweichungen von Schwellen und Vorschlag (Wertänderung in Daten, nicht Sonderregel im Code).
4. Was nicht geprüft werden konnte (z. B. „sim:combat fehlt noch“).
