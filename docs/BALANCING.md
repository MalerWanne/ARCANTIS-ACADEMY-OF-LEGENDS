# ARCANTIS – Balancing

> Status: Entwurf (Konzept) – Stand M1. Nichts hiervon ist über M1 hinaus implementiert, sofern nicht ausdrücklich vermerkt.

> **Geplant.** Alle Zahlen sind Startwerte für M3/M4 und müssen per Simulation bestätigt werden.
> Es gibt noch keine Kampf-Engine, keine Karten, keine Wirtschaft und keinen Befehl
> `sim:combat` (`backend/bin/arcantis` kennt heute u. a. install, doctor, migrate, seed, cron:run).

---

## 1 · Stat-Budget pro Level

Jede Schule erhält pro Level dasselbe **Gesamtbudget** an Punkten; das Rollenprofil verteilt es
unterschiedlich. So bleibt die Summe der Stärke gleich, nur die Form unterscheidet sich.

**Budget:** `budget(level) = 100 + 12 × (level − 1)` Punkte (Level 1: 100, Level 20: 328).
Umrechnung (Entwurf): 1 Punkt = 5 HP **oder** 1 % Schulschaden **oder** 1 % Heilbonus **oder**
0,5 % Krit **oder** 1 Resistenz **oder** 1 Initiative **oder** 2 Mana.

| Schule | HP | Schaden | Heilung | Krit | Resistenz | Mana | Initiative |
|---|---|---|---|---|---|---|---|
| Inferno | 25 % | 35 % | 0 % | 10 % | 10 % | 15 % | 5 % |
| Frost | 40 % | 15 % | 5 % | 0 % | 25 % | 10 % | 5 % |
| Tempest | 25 % | 25 % | 0 % | 25 % | 5 % | 10 % | 10 % |
| Nature | 35 % | 10 % | 30 % | 0 % | 10 % | 10 % | 5 % |
| Umbra | 30 % | 25 % | 10 % | 5 % | 10 % | 15 % | 5 % |
| Celestial | 35 % | 10 % | 20 % | 0 % | 20 % | 10 % | 5 % |
| Astral | 25 % | 25 % | 0 % | 15 % | 10 % | 15 % | 10 % |
| Chronos | 30 % | 15 % | 5 % | 5 % | 15 % | 15 % | 15 % |

Ausrüstung addiert maximal **+40 %** des Level-Budgets (Seltenheitsstufen staffeln innerhalb
dieses Rahmens). Kosmetik und Premium addieren **0**.

## 2 · XP-Kurve

Tabellarisch in `system_settings` (kein Multiplikator). Startvorschlag: XP für Level n→n+1 =
`80 × n + 20 × n²` (L1→2: 100, L10→11: 2.800, L19→20: 8.740). Ziel: Level 20 nach ca. 25–30
Spielstunden, ~70 % der XP aus Questketten (GAME_DESIGN.md §5).

## 3 · Schulen-Kreis-Modifikatoren

Ring (Vorschlag, GAME_DESIGN.md §6.1):
`Inferno → Frost → Tempest → Nature → Umbra → Astral → Chronos → Celestial → Inferno`

| Paarung | Modifikator `kreis` |
|---|---|
| Angreifer ist stark gegen Ziel-Schule | **+15** (Schaden), Effektdauer von Kontrolle +0 |
| Angreifer ist verwundbar gegen Ziel-Schule | **−15** (Schaden) |
| alle anderen Paarungen und Spiegel | 0 |

Regeln:
- Der Modifikator gilt nur für Schaden, nicht für Heilung oder Schilde.
- Die Gesamtsumme additiver Boni bleibt auf +150 begrenzt (COMBAT_SYSTEM.md §8).
- Gegner haben eine Schule (oder „neutral“ ohne Kreis-Modifikator).
- Ziel: ein Kreisvorteil soll ein Duell auf gleichem Level spürbar verschieben (Zielquote
  55–60 %), aber nicht entscheiden.

## 4 · Kartenbudget

Jede Karte hat einen **Wert** in Budgetpunkten, der zu ihren Kosten passen muss. Der Validator im
Content-Editor (M8) prüft die Toleranz.

```
budget(karte) = 20 + 22 × energie + 3 × mana + seltenheitsbonus
```

| Seltenheit | Bonus |
|---|---|
| Gewöhnlich | 0 |
| Ungewöhnlich | +5 |
| Selten | +10 |
| Episch | +16 |
| Legendär | +24 |
| höhere Stufen | nur für Ausrüstung/Kosmetik, nicht für Karten in der Alpha |

**Wert der Bausteine (Entwurf):**

| Baustein | Kosten in Budgetpunkten |
|---|---|
| `damage` | 1 je Basisschaden-Punkt; Flächenschaden × 1,8 |
| `heal` | 1,1 je Punkt; Gruppe × 1,8 |
| `dot` / `hot` | 0,8 je Punkt und Runde |
| `shield` | 0,9 je Punkt |
| `ward` | 1,5 je % und Runde |
| `sigil` | 1 je % Verstärkung |
| `curse` | 2 je % und Runde |
| `drain` | Schaden × 1 + Heilanteil × 0,6 |
| `summon` | Summe der Beschwörungswerte × 1,2 |
| `cleanse` | 15 je entferntem Effekt |
| `counter` | Wert des Gegeneffekts × 0,8 |
| `modify_duration` | 12 je Runde |
| `energy` | 25 je Energiepunkt |
| `draw` | 18 je Karte |

Genauigkeit unter 100 % senkt die Kosten proportional (`× genauigkeit / 100`). Toleranz:
Kartenwert muss im Bereich **90–105 %** des Budgets liegen; Abweichungen nur mit Begründung im
Content-Review.

Beispiel „Glutpfeil“ (2 Energie, 0 Mana, gewöhnlich): Budget 64. Effekt 70 Schaden + bedingter
DoT 15×2 (Bedingung: −50 %) → (70 + 12) × 0,9 Genauigkeit ≈ 74 → zu teuer; Basisschaden auf
58 senken.

## 5 · Simulationsansatz

**Geplant:** `php backend/bin/arcantis sim:combat` nutzt **dieselbe** PHP-Engine wie der Live-Server
(keine Logik-Drift).

- **Matchups:** jede Schule gegen jede (8 × 8, inkl. Spiegel), außerdem gegen die Gegnerliste
  eines Gebiets; Level 1, 5, 10, 15, 20.
- **KI-Profile:** „gierig“ (größte verfügbare Karte), „Kurve“ (Energie optimal nutzen),
  „zufällig“ (Untergrenze).
- **Umfang:** ≥ 2.000 Kämpfe je Paarung, feste Seeds → reproduzierbar.
- **Ausgabe:** Siegquote, Ø Rundenzahl, Ø Restleben, Karteneinsatzquote, Resonanz-Häufigkeit
  (CSV + Konsolenzusammenfassung).

**CI-Schwellen (geplant):**

| Kennzahl | Schwelle |
|---|---|
| Siegquote im Spiegel-Matchup (A vs. A, Seiten getauscht) | keine Schule > **58 %** |
| Siegquote Kreisvorteil | 52–65 % |
| Ø Kampfdauer Solo-PvE | 5–9 Runden (≈ 2–4 Min.) |
| ungenutzte Karten (Einsatz < 3 %) | Warnung |

Hinweis: Im Plan heißt es „keine Schule > 58 % Siegquote im Spiegel-Matchup“. Da ein echtes
Spiegel-Matchup per Definition um 50 % liegt, misst diese Schwelle in der Praxis den **Vorteil des
Anziehenden bzw. der Initiative**. Ergänzend wird empfohlen, die **Gesamtsiegquote jeder Schule
gegen alle anderen** ebenfalls auf ≤ 58 % zu begrenzen.

## 6 · Wirtschaft

Währungen (Entwurf): **Goldkronen** (Spielwährung, `BIGINT UNSIGNED`, `CHECK ≥ 0`),
**Arkanstaub** (aus Zerlegen, für Verbesserungen). Jede Buchung läuft über das Journal
`currency_transactions` mit eindeutigem `idempotency_key`.

### 6.1 Quellen

| Quelle | Anteil (Ziel) |
|---|---|
| Questbelohnungen | ~55 % |
| Gegnerbeute (Münzen) | ~25 % |
| Verkauf an Händler | ~15 % |
| Events | ~5 % |

### 6.2 Senken

| Senke | Zweck |
|---|---|
| Kartenslots / Deck-Erweiterungen (teilweise per Level) | Fortschritt |
| Ausrüstung beim Händler, Reparatur entfällt bewusst (kein Frust) | Fortschritt |
| Verbesserung mit Arkanstaub + Gold | Fortschritt |
| Respec der Nebenschule | Flexibilität |
| Kosmetik gegen Spielwährung | Prestige |
| Auktionshausgebühr 5 % (M9) | Inflationsbremse |
| Handelssteuer 2 % (M9) | Inflationsbremse |
| Housing-Dekoration (M9) | Langzeitsenke |

### 6.3 Leitplanken
- Ziel: Ø Goldmenge pro Spieler auf Level 20 im Bereich der Kosten von zwei Ausrüstungsstufen.
- Monitoring (M8): Geldmenge gesamt, Median je Level, Ausreißer gegen Journal (Anti-Cheat-Signal).
- Keine Echtgeld-Konvertierung in Spielwährung (kein Pay-to-win, GAME_DESIGN.md §8).
- Belohnungen entstehen nur serverseitig in Transaktionen; doppelte Auszahlung verhindern
  Unique-Constraints.

## 7 · Balancing-Prozess

1. Werte im Content (JSON/Editor) ändern, nie im Code.
2. `sim:combat` lokal + in CI.
3. Review: Kartenbudget, Simulationsbericht, Begründung.
4. Veröffentlichung als neue Content-Version; laufende Kämpfe behalten ihre gepinnte Version.
5. Nach Live-Gang: Kennzahlen beobachten, Patchnotes in den Neuigkeiten.
