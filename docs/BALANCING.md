# ARCANTIS – Balancing

> Status: Stand M1 war Entwurf; **seit M3-B** sind §8 (Zauber, Status, Reaktionen) und §9 (Simulation) umgesetzt und per `sim:combat` bestätigt. Übrige Abschnitte: Startwerte.

> **Geplant.** Alle Zahlen sind Startwerte für M3/M4 und müssen per Simulation bestätigt werden.
> (Stand M1, historisch.) Seit M3-B gibt es Kampf-Engine und `sim:combat`; eine Wirtschaft gibt es weiterhin nicht.
>
> **Ausnahme ab M3-B:** §8 „Zauberübersicht M3“ ist als geprüfter Inhalt angelegt (24 Zauber, Status,
> Reaktionen, Kampfkonstanten); die ausführende Engine und `sim:combat` sind seit M3-B umgesetzt, die
> PvE-Werte sind per Simulation abgestimmt (§9 „Simulation M3“).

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

**Umgesetzt in M3 (nur Lebenspunkte, `shared/data/stats.json`):** Die Kampf-Engine liest bisher nur LP, Mana
und Initiative; die übrigen Profilwerte (Krit, Resistenz, Heilbonus) sind noch nicht angebunden (§9.6). Weil
die Stufe-1-Decks innerhalb eines Partnerpaars identisch sind, entschieden die LP-Unterschiede allein über
die Spanne zwischen den Schulen; sie wurden deshalb per Simulation abgestimmt (§9.4, Stand Fix-Runde 1; Grundwert
für Stufe 1–2, Zuwachs je Stufe für Stufe 3 gegen Runengolem und Boss):

| Schule | LP Basis (Task 12) | LP je Stufe (Task 12) | LP Stufe 1 / 2 / 3 |
|---|---|---|---|
| Inferno | 101 (100) | 11 (9) | 101 / 112 / 123 |
| Frost | 112 (120) | 7 (12) | 112 / 119 / 126 |
| Tempest | 92 (95) | 14 (8) | 92 / 106 / 120 |
| Nature | 103 (110) | 6 (10) | 103 / 109 / 115 |
| Umbra | 96 (105) | 10 (10) | 96 / 106 / 116 |
| Celestial | 106 (100) | 7 (9) | 106 / 113 / 120 |
| Astral | 112 (90) | 10 (8) | 112 / 122 / 132 |
| Chronos | 111 (100) | 8 (9) | 111 / 119 / 127 |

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
- **Genau einmal je Paarung (M3-C Task 6, §11):** Der Modifikator gilt für Schaden, den ein Charakter verursacht.
  Schaden von Gegnern und Beschwörungen (`content/enemies.json`) bekommt keinen Kreis, auch wenn er elementar ist
  (`Formulas::circleOnce`); sonst wirkte ein Kreisvorteil doppelt (mehr Schaden geben, weniger erleiden).
  Charakter gegen Charakter (PvP, ab M9) wendet den Kreis weiter in beiden Richtungen an.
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
(keine Logik-Drift). **Stand M3-B:** umgesetzt für Schule × PvE-Gegner, Boss und Kampftutorial mit einer
einfachen Strategie; Methode, Zielwerte und Ergebnisse in §9. Schule gegen Schule ist nur informativ (PvP ab M9).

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

## 8 · Zauberübersicht M3

> **Stand M3-B, Aufgabe 1.** Die 24 Zauber, 18 Status und 4 Reaktionen existieren als geprüfter Inhalt
> (`content/spells/*.json`, `content/statuses.json`, `content/reactions.json`, Kampfkonstanten in
> `shared/data/combat.json`). Die Kampf-Engine, die sie ausführt, entsteht erst in den folgenden Aufgaben;
> alle Zahlen sind **Startwerte**, die `sim:combat` (Aufgabe 13) gegen die PvE-Zielwerte prüft und
> nachstellt. `backend/tests/Unit/SpellContentTest.php` vergleicht jede Zelle der beiden ersten Tabellen
> mit dem JSON – wer einen Wert ändert, ändert beide.

Lesart der Zellen: Angaben in Klammern nennen das Ziel des einzelnen Bausteins und ggf. seine Bedingung.
„Rd.“ = Runden. „Verbündeter“ schließt den Wirker ein; im Solo-Kampf ist es immer der Wirker. Effekt-Werte ohne „%“ sind
LP (Verbrennung, Gift, Regeneration, Fluch, Zeitrunen) bzw. Initiativepunkte (Unterkühlt, Verlangsamung).
Status ohne Wert (Betäubung) haben nur eine Dauer.

### 8.1 Die 24 Zauber

| Zauber | Schaden | Heilung | Essenz | Mana | Trefferchance | Tempo | Effekte | Effektdauer | Zieltyp | Freischaltstufe | Seltenheit | Taktischer Zweck |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Glutfunke (`inferno.glutfunke`) | 28 (Gegner) | – | 1 | 0 | 95 % | normal | Verbrennung 6 (Gegner) | Verbrennung 2 Rd. | Gegner | Stufe 1 | Gewöhnlich | Günstiger Brandstarter: legt Verbrennung für Wildfeuer und für Ruf des Feuerwyrms. |
| Flammensturm (`inferno.flammensturm`) | 45 (alle Gegner) | – | 3 | 0 | 90 % | langsam | Verbrennung 6 (alle Gegner) | Verbrennung 2 Rd. | alle Gegner | Stufe 2 | Selten | Flächenschaden gegen Gruppen: setzt alle Gegner in Brand. |
| Ruf des Feuerwyrms (`inferno.ruf_des_feuerwyrms`) | 205 (Gegner) + 40 (Gegner, wenn Ziel Verbrennung trägt) | – | 7 | 25 | 95 % | langsam | Verbrennung 8, 2 Stapel (Gegner) | Verbrennung 3 Rd. | Gegner | Stufe 3 | Legendär | Explosiver Abschluss nach dem Ansparen: höchster Einzelschaden, stärker gegen brennende Ziele. |
| Eissplitter (`frost.eissplitter`) | 24 (Gegner) | – | 1 | 0 | 95 % | normal | Unterkühlt 3 (Gegner) | Unterkühlt 2 Rd. | Gegner | Stufe 1 | Gewöhnlich | Kühlt das Ziel ab: senkt seine Initiative und bereitet Kristallentladung vor. |
| Kristallschild (`frost.kristallschild`) | – | – | 2 | 0 | 100 % | schnell | Schild 62 (selbst); Elementarresistenz 25 %, nur Elementarschaden (selbst) | Schild 2 Rd.; Elementarresistenz 2 Rd. | selbst | Stufe 2; Lehrkarte für alle nach dem Kampftutorial | Selten | Schutz vor einem angekündigten Schlag: Schild gegen jeden Treffer plus Elementarschutz gegen Schaden der acht Schulen (nicht neutral), wirkt vor dem Gegner. |
| Zorn des Frosttitans (`frost.zorn_des_frosttitans`) | 140 (Gegner) | – | 7 | 20 | 90 % | langsam | Betäubung (Gegner); Unterkühlt 3 (Gegner); Schild 60 (selbst) | Betäubung 1 Rd.; Unterkühlt 3 Rd.; Schild 2 Rd. | Gegner | Stufe 3 | Legendär | Kontrolle und Sicherheit: betäubt das Ziel und schützt dich, während der Titan zuschlägt. |
| Blitzschlag (`tempest.blitzschlag`) | 36 (Gegner) | – | 1 | 0 | 85 % | schnell | Kritischer Treffer 6 % (selbst) | Kritischer Treffer 2 Rd. | Gegner | Stufe 1 | Gewöhnlich | Schneller, riskanter Treffer: hoher Schaden, geringere Trefferchance, löst Kristallentladung aus. |
| Donnerkette (`tempest.donnerkette`) | 46 (Gegner) + 26 (zufälliger Gegner) + 26 (zufälliger Gegner) | – | 3 | 0 | 90 % | normal | – | – | Gegner | Stufe 2 | Selten | Kettenblitz: drei Treffer mit eigenem Kritwurf, springt auf zufällige Gegner. |
| Auge des Sturms (`tempest.auge_des_sturms`) | 105 (alle Gegner) | – | 6 | 25 | 95 % | schnell | Kritischer Treffer 25 % (selbst) | Kritischer Treffer 2 Rd. | alle Gegner | Stufe 3 | Legendär | Burst auf alle Gegner und danach zwei Runden stark erhöhte Krit-Chance. |
| Lebensfunke (`nature.lebensfunke`) | 12 (alle Gegner) | 13 (selbst) | 1 | 0 | 100 % | normal | Regeneration 3 (selbst) | Regeneration 2 Rd. | selbst | Stufe 1; Lehrkarte für alle nach dem Kampftutorial | Gewöhnlich | Heilkarte: heilt dich und regeneriert; der Funkenregen streift alle Gegner mit Naturschaden und löst so Wildfeuer aus. |
| Heilende Wurzeln (`nature.heilende_wurzeln`) | – | 30 (Verbündeter) | 3 | 0 | 100 % | normal | Regeneration 6 (Verbündeter); Reinigung 1 (Verbündeter) | Regeneration 3 Rd. | Verbündeter | Stufe 2 | Selten | Heilung mit Nachwirkung: Sofortheilung, drei Runden Regeneration, entfernt eine Schwächung. |
| Wächter des Weltenbaums (`nature.waechter_des_weltenbaums`) | 55 (alle Gegner) | 20 (selbst) | 6 | 25 | 100 % | normal | Regeneration 4 (selbst); Schadensreduktion 15 % (selbst) | Regeneration 3 Rd.; Schadensreduktion 2 Rd. | alle Gegner | Stufe 3 | Legendär | Wende im Dauerkampf: Wurzeln treffen alle Gegner, der Wächter heilt und schützt dich. |
| Schattenklinge (`umbra.schattenklinge`) | 26 (Gegner) | – | 1 | 0 | 95 % | schnell | Umbra-Schleier 5 % (Gegner) | Umbra-Schleier 2 Rd. | Gegner | Stufe 1 | Gewöhnlich | Schneller Schnitt: hüllt das Ziel in Umbra-Schleier (Trefferchance −) für Arkane Finsternis. |
| Seelenraub (`umbra.seelenraub`) | 58 (Gegner, Entzug 15 %) | – | 3 | 0 | 95 % | normal | Schwächung 5 % (Gegner) | Schwächung 2 Rd. | Gegner | Stufe 2 | Selten | Lebensraub: Schaden, ein Teil davon heilt dich, und das Ziel wird geschwächt. |
| Fluch der Finsternis (`umbra.fluch_der_finsternis`) | 40 (Gegner) | – | 6 | 25 | 95 % | normal | Fluch 12 (Gegner); Schwächung 20 % (Gegner) | Fluch 4 Rd.; Schwächung 3 Rd. | Gegner | Stufe 3 | Legendär | Zermürbung: steigender Fluchschaden ohne Schule (umgeht den Runenschild) und starke Schwächung. |
| Lichtstrahl (`celestial.lichtstrahl`) | 30 (Gegner) | – | 1 | 0 | 95 % | normal | Reinigung 1 (selbst) | – | Gegner | Stufe 1 | Gewöhnlich | Treffer, der dich zugleich von einer Schwächung reinigt; löst Arkane Finsternis aus. |
| Himmlischer Segen (`celestial.himmlischer_segen`) | – | 20 (Verbündeter) | 3 | 0 | 100 % | schnell | Schadensverstärkung 15 % (Verbündeter); Schild 30 (Verbündeter); Reinigung 1 (Verbündeter) | Schadensverstärkung 2 Rd.; Schild 2 Rd. | Verbündeter | Stufe 2 | Selten | Verstärkung vor dem großen Schlag: Schadensplus, Schild, Reinigung und etwas Heilung. |
| Ruf des Sonnenphönix (`celestial.ruf_des_sonnenphoenix`) | 110 (Gegner) | 25 (selbst) + 30 (selbst, wenn LP unter 35 %) | 7 | 25 | 95 % | normal | Reinigung 2 (selbst); Schild 40 (selbst) | Schild 2 Rd. | Gegner | Stufe 3 | Legendär | Wiedergeburt: Schaden plus Heilung, Reinigung und Schild; in Not heilt der Phönix doppelt. |
| Sternenfunke (`astral.sternenfunke`) | 26 (Gegner) + 16 (Gegner, ab Resonanz 1) | – | 1 | 0 | 90 % | normal | Elementare Verwundbarkeit 6 %, alle Schulen (Gegner) | Elementare Verwundbarkeit 2 Rd. | Gegner | Stufe 1 | Gewöhnlich | Kombinationsstarter: macht das Ziel verwundbar, stärker in Resonanz; löst Raumzeitbruch aus. |
| Kosmische Verzerrung (`astral.kosmische_verzerrung`) | 44 (Gegner) | – | 3 | 0 | 95 % | normal | Elementare Verwundbarkeit 15 %, alle Schulen (Gegner); Karte ziehen 1 (selbst) | Elementare Verwundbarkeit 2 Rd. | Gegner | Stufe 2 | Selten | Illusion und Vorbereitung: starke Verwundbarkeit für den nächsten Zauber und eine Karte mehr. |
| Sternenkatastrophe (`astral.sternenkatastrophe`) | 122 (alle Gegner) + 70 (alle Gegner, wenn Ziel Elementare Verwundbarkeit trägt) | – | 8 | 25 | 95 % | langsam | – | – | alle Gegner | Stufe 3 | Legendär | Kombinationsfinale: teuerster Zauber, verheerend gegen verwundbare Ziele. |
| Zeitimpuls (`chronos.zeitimpuls`) | 24 (Gegner) | – | 1 | 0 | 95 % | schnell | Zeitrunen 20 (Gegner) | Zeitrunen 2 Rd. | Gegner | Stufe 1 | Gewöhnlich | Verzögerter Schaden: Zeitrunen explodieren bei Ablauf oder werden per Raumzeitbruch gezündet. |
| Zeitgefängnis (`chronos.zeitgefaengnis`) | 45 (Gegner) | – | 4 | 0 | 90 % | normal | Betäubung (Gegner); Verlangsamung 4 (Gegner); Dauer Schwächungen +1 (Gegner) | Betäubung 1 Rd.; Verlangsamung 2 Rd. | Gegner | Stufe 2 | Selten | Tempokontrolle: betäubt, verlangsamt und verlängert alle Schwächungen des Ziels. |
| Zerbrochene Ewigkeit (`chronos.zerbrochene_ewigkeit`) | 135 (Gegner) | – | 6 | 25 | 95 % | normal | Dauer Schwächungen +2 (Gegner); Dauer Stärkungen +1 (selbst); Essenz +2 (selbst); Karte ziehen 1 (selbst) | – | Gegner | Stufe 3 | Legendär | Zeitbruch: großer Schaden, verlängert Schwächungen und eigene Stärkungen, gibt 2 Essenz und eine Karte zurück. |

### 8.2 Budget je Zauber

Budget nach §4 (`20 + 22 × Essenz + 3 × Mana + Seltenheitsbonus`), Wert nach den Bausteinwerten in 8.5,
Anteil = Wert / Budget (abgerundet). Zielkorridor 90–105 %; eine Abweichung braucht das Feld `budgetNote`
im JSON und steht dann in der Spalte „Begründung“.

| Zauber | Budget | Wert | Anteil | Begründung |
|---|---|---|---|---|
| Glutfunke (`inferno.glutfunke`) | 42 | 35 | 83 % | Simulation M3: mit 32 Schaden lagen Inferno und Nature (Wildfeuer) gegen Feuergeist und Boss deutlich vor den übrigen Schulen; 28 hält die Spanne je Gegner unter 15 Prozentpunkten. |
| Flammensturm (`inferno.flammensturm`) | 96 | 88 | 91 % | – |
| Ruf des Feuerwyrms (`inferno.ruf_des_feuerwyrms`) | 273 | 250 | 91 % | – |
| Eissplitter (`frost.eissplitter`) | 42 | 39 | 92 % | – |
| Kristallschild (`frost.kristallschild`) | 74 | 93 | 125 % | Ruling 9 (M3-C Task 6): Elementarschutz 25 % statt 10 % gegen alle Schulen; er wirkt nicht mehr gegen neutralen Schaden (Boss, Urteil). Simulation M3: mit Schild 50 fiel Frost gegen den Boss auf 45,9 % (Spanne 16,5); Schild 62 hält die Boss-Spanne bei 14,0 und alle Zielwerte (BALANCING §11). Bewusst über dem Budget. |
| Zorn des Frosttitans (`frost.zorn_des_frosttitans`) | 258 | 234 | 90 % | – |
| Blitzschlag (`tempest.blitzschlag`) | 42 | 40 | 95 % | – |
| Donnerkette (`tempest.donnerkette`) | 96 | 88 | 91 % | – |
| Auge des Sturms (`tempest.auge_des_sturms`) | 251 | 227 | 90 % | – |
| Lebensfunke (`nature.lebensfunke`) | 42 | 40 | 95 % | – |
| Heilende Wurzeln (`nature.heilende_wurzeln`) | 96 | 62 | 64 % | Simulation M3: bei einer Karte je Runde ist Heilung mehr wert als ihr Bausteinpreis; mit 56 + 4 × 12 gewann Nature nahezu jeden Kampf ab Stufe 2. Deshalb 30 + 3 × 6 und ohne Manakosten. |
| Wächter des Weltenbaums (`nature.waechter_des_weltenbaums`) | 251 | 175 | 69 % | Simulation M3: die volle Heilung (60 + 3 × 10) trug Nature gegen den Boss weit über die übrigen Schulen; Heilung 20, Regeneration 4. |
| Schattenklinge (`umbra.schattenklinge`) | 42 | 38 | 90 % | – |
| Seelenraub (`umbra.seelenraub`) | 96 | 79 | 82 % | Simulation M3: mit 50 % Lebensraub gewann Umbra jeden Kampf ab Stufe 2 zu über 95 %; Entzug 15 %. |
| Fluch der Finsternis (`umbra.fluch_der_finsternis`) | 251 | 243 | 96 % | – |
| Lichtstrahl (`celestial.lichtstrahl`) | 42 | 42 | 100 % | – |
| Himmlischer Segen (`celestial.himmlischer_segen`) | 96 | 94 | 97 % | – |
| Ruf des Sonnenphönix (`celestial.ruf_des_sonnenphoenix`) | 273 | 209 | 76 % | Simulation M3: die Heilung 50 + 60 hielt Celestial gegen den Boss deutlich über den übrigen Schulen; 25 + 30. |
| Sternenfunke (`astral.sternenfunke`) | 42 | 41 | 97 % | – |
| Kosmische Verzerrung (`astral.kosmische_verzerrung`) | 96 | 87 | 90 % | – |
| Sternenkatastrophe (`astral.sternenkatastrophe`) | 295 | 268 | 90 % | – |
| Zeitimpuls (`chronos.zeitimpuls`) | 42 | 39 | 92 % | – |
| Zeitgefängnis (`chronos.zeitgefaengnis`) | 118 | 108 | 91 % | – |
| Zerbrochene Ewigkeit (`chronos.zerbrochene_ewigkeit`) | 251 | 227 | 90 % | – |

### 8.3 Statuseffekte (`content/statuses.json`)

Die 15 Effekte aus §12 der Direktive plus die drei reaktionsfähigen Zustände Unterkühlt, Umbra-Schleier und
Zeitrunen. Das Feld `school` markiert, welche Status Reaktionen verbrauchen können (Verbrennung = Inferno).
Unabhängig davon trägt jeder Schadensstatus das Feld `tickSchool`: Verbrennung, Gift und Fluch ticken
**ohne Schule** (`tickSchool: null`) – sie ignorieren Kreis-Modifikator, Elementarresistenz und den
Runenschild des Bosses (Spec §14.6); nur der Ablaufschaden der Zeitrunen ist Chronosschaden.
Reinigung ist kein Dauerstatus (`instant: true`), sondern wirkt sofort über den Baustein `cleanse`.
Reihenfolge in der Engine: Auslöser → Priorität (kleiner zuerst) → Slot → Einfügereihenfolge.

| Schlüssel | Name | Kategorie | Seite | Schule | Stapelregel | Priorität | Auslöser | Wirkung |
|---|---|---|---|---|---|---|---|---|
| `burn` | Verbrennung | Schaden | Schwächung | Inferno | stapelt bis 3 | 10 | Rundenbeginn | Verliert zu Rundenbeginn Wert × Stapel LP. Der Schaden hat keine Schule (zählt voll gegen den Runenschild). Auslöser für Wildfeuer. |
| `poison` | Vergiftung | Schaden | Schwächung | – | stapelt bis 5 | 11 | Rundenbeginn | Verliert zu Rundenbeginn Wert × Stapel LP, bis zu 5 Stapel. Schaden ohne Schule. |
| `regeneration` | Regeneration | Heilung | Stärkung | – | erneuert Dauer | 20 | Rundenbeginn | Heilt zu Rundenbeginn um den Wert. |
| `shield` | Schild | Schutz | Stärkung | – | stärkerer Wert bleibt | 30 | bei Treffer | Absorbiert Schaden vor den LP bis zum Wert; der größere Schild bleibt. |
| `empower` | Schadensverstärkung | Modifikator | Stärkung | – | stärkerer Wert bleibt | 41 | beim Wirken | Ausgeteilter Schaden + Wert % (additiver Bonus, Summe ≤ +150). |
| `damage_reduction` | Schadensreduktion | Schutz | Stärkung | – | stärkerer Wert bleibt | 31 | bei Treffer | Erlittener Schaden jeder Art − Wert %, nach der Resistenz. |
| `weaken` | Schwächung | Modifikator | Schwächung | – | stärkerer Wert bleibt | 40 | beim Wirken | Ausgeteilter Schaden − Wert %. |
| `lifesteal` | Lebensraub | Modifikator | Stärkung | – | stärkerer Wert bleibt | 44 | bei Treffer | Heilt um Wert % des eigenen ausgeteilten Schadens. |
| `stun` | Betäubung | Kontrolle | Schwächung | – | ignoriert neue | 1 | Rundenbeginn | Die nächste Aktion entfällt; danach eine Runde immun gegen Betäubung. |
| `slow` | Verlangsamung | Kontrolle | Schwächung | – | erneuert Dauer | 50 | Rundenbeginn | Initiative − Wert. |
| `curse` | Fluch | Schaden | Schwächung | – | erneuert Dauer | 12 | Rundenende | Verliert zum Rundenende Wert × n LP in der n-ten Runde (steigend). Schaden ohne Schule. |
| `cleanse` | Reinigung | Schutz | Stärkung | – | ignoriert neue | 2 | beim Wirken (sofortig) | Sofortig, kein Dauerstatus: entfernt die n zuletzt erhaltenen Schwächungen des Ziels (Baustein cleanse). |
| `crit_up` | Kritischer Treffer | Modifikator | Stärkung | – | stärkerer Wert bleibt | 43 | beim Wirken | Krit-Chance + Wert (gedeckelt auf 50 %). |
| `elemental_resist` | Elementarresistenz | Schutz | Stärkung | – | stärkerer Wert bleibt | 32 | bei Treffer | Resistenz + Wert gegen Schaden der angegebenen Schule, der acht Elementarschulen (`elemental`, nicht neutral) oder aller Schulen (`all`, auch neutral), gedeckelt auf 60 %; Schaden ohne Schule bleibt unberührt. |
| `elemental_vulnerability` | Elementare Verwundbarkeit | Modifikator | Schwächung | – | stärkerer Wert bleibt | 42 | bei Treffer | Erlittener Schaden der angegebenen Schule oder aller Schulen + Wert % (additiver Bonus des Angreifers, Summe ≤ +150). |
| `chilled` | Unterkühlt | Kontrolle | Schwächung | Frost | erneuert Dauer | 51 | Rundenbeginn | Initiative − Wert. Frost-Zustand, Auslöser für Kristallentladung. |
| `umbral_veil` | Umbra-Schleier | Kontrolle | Schwächung | Umbra | erneuert Dauer | 52 | beim Wirken | Trefferchance des Ziels − Wert. Umbra-Zustand, Auslöser für Arkane Finsternis. |
| `time_runes` | Zeitrunen | Schaden | Schwächung | Chronos | erneuert Dauer | 25 | bei Ablauf | Bei Ablauf Chronosschaden in Höhe des Werts. Chronos-Zustand, Auslöser für Raumzeitbruch (dann verbraucht, ohne Ablaufschaden). |

### 8.4 Elementarreaktionen (`content/reactions.json`)

Genau ein Paar je Partnerschule; jede Schule gehört zu genau einem Paar, alle anderen Kombinationen lösen
nichts aus. Reaktionsschaden hat keine Schule (`damageSchool: null`) und zählt damit voll gegen den
Runenschild. Solo erreichbar (Spec §14.3), mit den Grundzaubern, die jeder Charakter nach dem Tutorial
besitzt (eigener + Partner-Grundzauber):

- **Wildfeuer:** Glutfunke legt Verbrennung; Lebensfunke (Zauberziel selbst) trifft mit seinem Funkenregen
  (Naturschaden auf alle Gegner, Bausteinziel `all_enemies`) auch das brennende Ziel und löst aus.
- **Kristallentladung:** Eissplitter legt Unterkühlt, Blitzschlag löst aus.
- **Arkane Finsternis:** Schattenklinge legt Umbra-Schleier, Lichtstrahl löst aus.
- **Raumzeitbruch:** Zeitimpuls legt Zeitrunen, Sternenfunke löst aus.

| Reaktion | Paar | Verbrauchter Status | Wirkung |
|---|---|---|---|
| Wildfeuer | Inferno + Nature | Verbrennung | Ein Naturzauber trifft ein brennendes Ziel: die Verbrennung wird verbraucht, das Ziel erleidet 10 Schaden, und eine Verbrennung (3 je Stapel, 2 Runden, mit der verbrauchten Stapelzahl) springt auf alle Gegner des Wirkers über – das Ziel eingeschlossen. |
| Kristallentladung | Frost + Tempest | Unterkühlt | Ein Tempestzauber trifft ein unterkühltes Ziel: Unterkühlt wird verbraucht, 29 Zusatzschaden, mit 50 % Chance (Seed) Betäubung für 1 Runde. |
| Arkane Finsternis | Umbra + Celestial | Umbra-Schleier | Ein Celestialzauber trifft ein Ziel im Umbra-Schleier: der Schleier wird verbraucht, bis zu 2 Stärkungen des Ziels werden entfernt, 24 Schaden, der Wirker heilt um ein Viertel des verursachten Schadens (Lebensraub). |
| Raumzeitbruch | Astral + Chronos | Zeitrunen | Ein Astralzauber trifft ein Ziel mit Zeitrunen: die Runen werden ohne Ablaufschaden verbraucht, 27 Schaden, alle Schwächungen des Ziels +1 Runde, alle Stärkungen −1 Runde. |

### 8.5 Bausteinwerte für das Kartenbudget

Umsetzung: `SpellValidator::budget()`. Es gibt zwei Quellen: die Sätze, die §4 nennt (unverändert
übernommen), und eine ausdrückliche **Erweiterung von §4** für alles, was §4 nicht nennt.

**Sätze aus §4 (unverändert):**

| Baustein | Budgetpunkte | Eintrag in §4 |
|---|---|---|
| `damage` | 1 je Punkt | `damage` |
| `heal` | 1,1 je Punkt | `heal` |
| `shield` | 0,9 je Punkt (Dauer ohne Aufpreis) | `shield` |
| `drain` | Schaden × 1 + Heilanteil × 0,6 | `drain` |
| `cleanse` | 15 je entfernter Schwächung | `cleanse` |
| `essence` | 25 je Essenzpunkt (± gleich) | `energy` |
| `draw` | 18 je Karte | `draw` |
| `modify_duration` | 12 je Runde Verschiebung | `modify_duration` |
| Verbrennung, Vergiftung | 0,8 je Punkt und Runde | `dot` |
| Regeneration | 0,8 je Punkt und Runde | `hot` |
| Elementarresistenz | 1,5 je % und Runde | `ward` (Bannkreis = Elementarresistenz, Spec §7.5) |
| Schwächung | 2 je % und Runde | `curse` (Schwächung, `COMBAT_SYSTEM.md` §7) |
| Gruppenziel (`all_enemies`, `all_allies`) | × 1,8 auf den Baustein | Flächenschaden/Gruppenheilung × 1,8 |
| Bedingung (`condition`) | × 0,5 auf den Baustein | Beispiel „Glutpfeil“ (Bedingung −50 %) |
| Trefferchance der Karte | Summe × Trefferchance / 100 | Genauigkeit |

**Erweiterung von §4** (Setzungen dieser Aufgabe; `SpellValidator::EXTENSION_PRICE`, ein Test hält
Tabelle und Code gleich). Begründung für die Preisung je % **und Runde**: §4 preist zeitlich wirkende
Modifikatoren schon so (`ward` 1,5 und `curse` 2 je % und Runde); `sigil` dagegen gilt einmalig für den
nächsten Zauber (1 je %). Zeitlich begrenzte Stärkungen und Schwächungen wirken auf jede Aktion ihrer
Dauer und werden daher analog zu `ward`/`curse` je Runde bepreist, mit dem `sigil`-Satz als Faktor.
`sim:combat` (Aufgabe 13) prüft, ob die Sätze tragen; vor allem Kritischer Treffer ist eher großzügig
bewertet. Modelle: `value_round` = Wert × Runden × Faktor; `escalating` = Wert × (1 + 2 + … + Runden) ×
Faktor; `value_once` = Wert × Faktor; `round` = Runden × Faktor; `chance_pct` = Baustein × Chance / 100 ×
Faktor; `multiplier` = Baustein × Faktor.

| Baustein | Modell | Faktor | Begründung |
|---|---|---|---|
| `curse` | `escalating` | 0,8 | Fluch: `dot`-Satz aus §4 auf den steigenden Gesamtschaden. |
| `damage_reduction` | `value_round` | 1,5 | Schadensreduktion gegen jeden Schaden: `ward`-Satz, obwohl breiter als ein Bannkreis gegen eine Schule. |
| `umbral_veil` | `value_round` | 1,5 | Umbra-Schleier senkt die Trefferchance des Ziels (Schutzwirkung): `ward`-Satz. |
| `empower` | `value_round` | 1 | Schadensverstärkung je % und Runde: `sigil`-Satz, je Runde statt einmalig. |
| `elemental_vulnerability` | `value_round` | 1 | Verwundbarkeit = Schadensplus für den Angreifer: wie `empower`. |
| `crit_up` | `value_round` | 1 | Krit-Chance je % und Runde: wie `empower`; erwarteter Mehrschaden ist kleiner, Prüfung in Aufgabe 13. |
| `lifesteal` | `value_round` | 0,25 | `drain`-Heilanteil × 0,6 bei angenommenen 40 Schaden je Runde. |
| `slow` | `value_round` | 3 | Je Initiativepunkt und Runde; Setzung, bis der Initiative-Grundwert (Aufgabe 3) feststeht. |
| `chilled` | `value_round` | 3 | Wie Verlangsamung; zusätzlich Auslöser für Kristallentladung ohne Aufpreis. |
| `stun` | `round` | 40 | Eine entfallene Gegneraktion ≈ der Wert einer 1-Essenz-Karte (42). |
| `time_runes` | `value_once` | 0,9 | Verzögerter Schaden, wie `shield` leicht abgezinst, weil er verbraucht oder geheilt werden kann. |
| `chance` | `chance_pct` | 1 | Baustein mit Chance zählt anteilig (z. B. Betäubung mit 35 %). |
| `single_school` | `multiplier` | 0,5 | Elementarresistenz/-verwundbarkeit gegen nur eine Schule statt aller (`school: "all"` = × 1). |
| `elemental_only` | `multiplier` | 0,5 | Elementarresistenz/-verwundbarkeit mit Wähler `school: "elemental"`: wirkt gegen die acht Schulen, nicht gegen `neutral` (Ruling 9, M3-C Task 6). Gleicher Abschlag wie eine Einzelschule, weil in M3 der größte Teil des Gegnerschadens neutral ist (sechs von zehn Gegnern einschließlich Boss und Urteil). |

Das Kartentempo (schnell/normal/langsam) hat in M3 keinen Budgetpreis; es verschiebt nur die Initiative.

### 8.6 Freischaltung und Akademie-Lehrkarten

- Je Schule: Grundzauber `tier 1` / Stufe 1 / Gewöhnlich, zweiter Zauber `tier 2` / Stufe 2 / Selten,
  Signatur `tier 3` / Stufe 3 / Legendär. Das Feld `unlock` beschreibt die Freischaltung **innerhalb der
  eigenen Schule**.
- Kristallschild (Frost, `tier 2`) und Lebensfunke (Nature, `tier 1`) tragen das Tag `academy`: Sie sind
  zugleich die Lehrkarten, die jeder Charakter nach dem Kampftutorial (oder dessen Überspringen) erhält,
  zusammen mit dem Grundzauber der Partnerschule. Ein Frost-Schüler bekommt Kristallschild also als eigenen
  zweiten Zauber auf Stufe 2 **oder** früher als Lehrkarte – je nachdem, was zuerst eintritt. Diese Regel
  setzt der DeckBuilder (Aufgabe 3) um, nicht das Zauberschema.

### 8.7 Stärke je Schule

| Schule | Eigene Stärke in M3 |
|---|---|
| Inferno | Explosiver Einzelschaden, Verbrennung als Schaden ohne Schule, Flächenbrand gegen Gruppen. |
| Frost | Schild und Resistenz (Kristallschild), Initiative-Kontrolle über Unterkühlt, Betäubung in der Signatur. |
| Tempest | Schnelle, ungenaue Treffer mit Krit-Aufbau, Kettenblitz mit drei Kritwürfen, Sturm-Burst auf alle. |
| Nature | Heilung und Regeneration, Reinigung, Wildfeuer über den heilenden Funken, Schutz in der Signatur. |
| Umbra | Lebensentzug, Trefferchance-Schleier, Schwächung und steigender Fluch ohne Schule. |
| Celestial | Reinigung bei jedem Treffer, Verstärkung + Schild für den großen Schlag, Phönix-Heilung in Not. |
| Astral | Kombinationen: Verwundbarkeit legen, Resonanz-Bonus, Ziehen, Finale gegen verwundbare Ziele. |
| Chronos | Verzögerte Zeitrunen, Betäubung und Verlangsamung, Statusdauern verschieben, Essenz und Karte zurück. |

### 8.8 Kampfkonstanten (`shared/data/combat.json`)

Essenz Start 2, +1 je Runde (Runde 1 inklusive, also 3 verfügbar), Maximum 10, wird angespart · Hand 5 ·
Deck 12 · Entscheidungszeit 30 s + Abspielzugabe ≤ 12 000 ms · Karte tauschen 1× je Runde, 3× je Kampf ·
Pause nach 2 verpassten Fristen, Abbruch nach 24 h Pause · höchstens 2 nachgeholte Runden je Anfrage,
50 Kämpfe je Cron-Lauf · ≤ 32 Ereignisse je Aktion, Effekttiefe ≤ 2 · Resonanz +8/+16/+24 % · Caps:
Resistenz 60, Krit 50, additive Boni 150 · Kreis ±15 · Abklingzeit 60 s / Trainingspuppe 0 / Boss 600 s ·
Anti-Cheat-Meldung bei < 150 ms in 3 Runden in Folge.

## 9 · Simulation M3

### 9.1 Methode

`php backend/bin/arcantis sim:combat [--school=<key>|all] [--enemy=<key>|all] [--runs=N] [--seed=S] [--csv=<pfad>]`
spielt Kämpfe mit der echten Engine (`CombatEngine`, ohne Datenbank) und gibt je Paarung Siegquote, Ø Runden,
Ø Rest-LP (nur Siege), Reaktionshäufigkeit (Ø je Kampf und Anteil der Kämpfe mit Reaktion), Karteneinsatzquote
(gewirkte Karten je Runde) und beim Boss den Anteil der Kämpfe, die Phase 3 erreichen, sowie Kämpfe mit
mindestens einem „Urteil der Ewigkeit“ (Ø Urteile je Kampf) aus; `--csv` schreibt dieselben Zahlen als CSV,
`--mirror` zusätzlich den informativen Spiegel Schule gegen Schule. Gegner `all` = die acht Standardgegner,
der Boss und das Kampftutorial (`tutorial`).

- **Aufbau:** Spielerstufe = Gebietsstufe des Gegners (Boss: Stufe 3 laut `requires`, Tutorial: Stufe 1 mit
  Tutorialdeck). Deck = `DeckBuilder::build` aus den eigenen bis zur Stufe freigeschalteten Zaubern plus den
  Tutorial-Lehrkarten (`DeckBuilder::tutorialUnlocks`: Kristallschild, Lebensfunke, Partner-Grundzauber).
- **Seeds:** Kampf-Seed = `sha256("sim:<seed>:<schule>:<gegner>:<lauf>")`, Strategie-Seed davon abgeleitet;
  gleicher Seed → gleiches Ergebnis (`SimulatorTest`). Abbruch nach 60 Runden zählt als „stalled“.
- **Strategie** (`SimplePlayerPolicy`, erste zutreffende Regel): (1) Schild gegen einen angekündigten Schlag
  (Gegner-Ankündigung, Urteil, Wuchtschlag der Puppe); (2) unter 40 % LP größte Heilung, sonst Schild, falls keiner
  besteht; (3) Signatur, sobald bezahlbar – fehlt nur Essenz, wird angespart, außer bei weniger als 50 % LP, wenn die
  beste Karte den schwächsten Gegner erreicht oder die Gegner die Wartezeit ohnehin nicht überleben; (4) Partner-
  reaktion auslösen, aber nur, wenn ihr erwarteter Wert (eigener Schaden + Trefferchance × [Reaktionsschaden bis
  zu den Rest-LP + Lebensraub + Wert der übergesprungenen Verbrennung − entgangener Restschaden einer verbrauchten
  Verbrennung]) mindestens so groß ist wie der erwartete Schaden der besten Schadenskarte; (5) bezahlbare Karte mit dem größten erwarteten Schaden; (6) sonst die günstigste andere Karte
  (verhindert eine dauerhaft verstopfte Schutzkarten-Hand), sonst Aussetzen.
- **Zielwerte** (`BalanceTargetsTest`, 500 Läufe je Paarung, Seed 1, Laufzeit ≈ 40–60 s im Standardlauf):
  Standardgegner 75–95 % je Schule, Trainingspuppe ≥ 95 %, Boss 35–65 % je Schule, Spanne beste–schlechteste
  Schule je Gegner ≤ 15 Prozentpunkte, Tutorial 100 % in Ø ≤ 12 Runden, kein Abbruch. „Ø Runden“ (Standard 3–7,
  Boss 8–14) gilt als Mittel über alle Schulen je Gegner; je Paarung nur eine Plausibilitätsgrenze (1,5–12 bzw.
  6–16), weil Tempest Kämpfe in 2–4 Runden beendet und Nature mit Heilung und Schutz 6–10 Runden braucht – das ist
  gewolltes Schulprofil (§8.7), keine Fehlfunktion.
- **Boss-Mechanik** (`BalanceTargetsTest`, Spec §14.6): je Schule erreichen ≥ 75 % der Kämpfe Phase 3 und ≥ 20 %
  sehen mindestens ein Urteil, im Mittel über die Schulen ≥ 35 %. Begründung: Im Referenzlauf (Fix-Runde 1) erreichten 84–95 %
  Phase 3 und 26–70 % ein Urteil (Mittel 46 %), nach M3-C Task 5 (§10) 99–100 % und 48–74 % (Mittel 59 %); das Urteil kommt erst in Phase 3 und alle zwei Runden mit einer
  Runde Ankündigung, schnelle Schulen (Tempest, Umbra) beenden Phase 3 oft vorher. Die Schwellen liegen mit
  ≈ 6–10 Punkten Abstand unter den gemessenen Werten und schlagen an, wenn Phase 3 übersprungen oder das Urteil
  zur Ausnahme wird.
- **Schule gegen Schule** (Spiegel, nur informativ, PvP ab M9): `sim:combat --mirror`; der Test
  `testSchoolVersusSchoolIsInformational` läuft nur mit `ARCANTIS_SIM_REPORT=1` und gibt die Tabelle aus.

### 9.2 Ergebnis (2000 Läufe je Paarung, Seed 1)

`php backend/bin/arcantis sim:combat --runs=2000 --seed=1` (Stand Fix-Runde 1, 2 min 27 s, 160 000 Kämpfe; Boss-Zeilen nach M3-C Task 5 neu gemessen, §10 – die übrigen Zeilen ergab der Neulauf vom 26.12.2026 unverändert; alle Zeilen außer Trainingspuppe, Besen und Tutorial nach M3-C Task 6 Fix-Runde 1 (Kristallschild als Elementarschutz, Ruling 9) neu gemessen, §11.5 – Vollauf vom 26.12.2026):

| Gegner (Stufe) | Inf | Fro | Tem | Nat | Umb | Cel | Ast | Chr | Spanne | Ø Runden | Ø Reaktionen | Karteneinsatz |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| training_dummy (1) | 100.0 % | 100.0 % | 100.0 % | 100.0 % | 100.0 % | 100.0 % | 100.0 % | 100.0 % | 0.0 | 5.6 (5.5–5.8) | 1.26 | 99 % |
| enchanted_broom (1) | 87.7 % | 92.5 % | 78.7 % | 90.2 % | 82.7 % | 88.3 % | 90.8 % | 89.5 % | 13.8 | 4.3 (3.9–4.5) | 0.77 | 95 % |
| runaway_fire_spirit (1) | 80.0 % | 88.9 % | 85.1 % | 80.5 % | 82.7 % | 85.4 % | 86.7 % | 84.1 % | 8.9 | 3.8 (3.5–4.1) | 1.35 | 95 % |
| book_wyrm (2) | 80.9 % | 93.5 % | 82.6 % | 94.0 % | 82.5 % | 92.1 % | 85.1 % | 90.7 % | 13.1 | 5.1 (4.4–5.6) | 0.72 | 87 % |
| shadow_spirit (2) | 85.3 % | 84.1 % | 93.1 % | 81.5 % | 93.4 % | 94.3 % | 87.3 % | 82.2 % | 12.8 | 3.3 (1.8–4.3) | 0.67 | 95 % |
| frostling (2) | 94.0 % | 89.1 % | 92.0 % | 88.3 % | 85.4 % | 85.4 % | 86.5 % | 87.3 % | 8.6 | 5.6 (3.9–7.0) | 1.02 | 99 % |
| crystal_warden (2) | 91.2 % | 79.7 % | 89.1 % | 84.5 % | 79.6 % | 78.7 % | 89.6 % | 83.7 % | 12.5 | 6.4 (4.2–8.8) | 1.15 | 98 % |
| rune_golem (3) | 83.9 % | 89.5 % | 88.1 % | 85.1 % | 83.5 % | 85.1 % | 91.0 % | 91.1 % | 7.6 | 5.8 (4.0–8.2) | 0.67 | 90 % |
| forgotten_guardian (3) | 62.5 % | 48.8 % | 61.5 % | 60.5 % | 62.8 % | 50.7 % | 56.9 % | 55.6 % | 14.0 | 11.3 (8.7–14.8) | 0.83 | 78 % |
| tutorial (1) | 100.0 % | 100.0 % | 100.0 % | 100.0 % | 100.0 % | 100.0 % | 100.0 % | 100.0 % | 0.0 | 7.0 (4.0–11.0) | 0.00 | 64 % |

Boss je Schule (Phase 3 erreicht / Kämpfe mit mindestens einem Urteil / Ø Urteile je Kampf):

| Boss | Inf | Fro | Tem | Nat | Umb | Cel | Ast | Chr | Mittel |
|---|---|---|---|---|---|---|---|---|---|
| Phase 3 | 100.0 % | 100.0 % | 99.7 % | 100.0 % | 99.4 % | 100.0 % | 99.9 % | 100.0 % | 99.9 % |
| Kämpfe mit Urteil | 48.6 % | 74.9 % | 49.5 % | 54.2 % | 48.2 % | 73.4 % | 57.5 % | 68.0 % | 59.3 % |
| Ø Urteile | 0.73 | 1.07 | 0.51 | 0.76 | 0.49 | 0.94 | 0.69 | 0.89 | 0.76 |

**Abgleich mit den Zielwerten (vollständig geprüft):** Alle Paarungen liegen im Referenzlauf in den Zielwerten.
Standardgegner 78,7 % (Besen/Tempest) bis 94,3 % (Schattengeist/Celestial; Frostling/Inferno 94,0 %); größte Spanne 13,8
(Besen), knapp unter 15 auch Bücherwurm 13,1 und Schattengeist 12,8; Ø Runden je Gegner 3,3–6,4 (Plausibilitäts-
grenze je Paarung: Tempest gegen den Schattengeist 1,8, Nature gegen den Kristallwächter 8,8); Boss 48,8–62,8 %,
Spanne 14,0, Ø 11,3 Runden (M3-C Task 6 Fix-Runde 1, §11.5; nach Task 5, §10: 49,6–62,8 %, Spanne 13,2; vorher 47,3–59,5 %, Spanne 12,2, Ø 10,6 bei 40–43 % Trefferchance); Tutorial 100 % in höchstens 11,0 Runden (Nature); kein Abbruch. Knapp sind
Tempest gegen den Besen (3,7 Punkte über der Untergrenze) und Celestial gegen den Kristallwächter (78,7 %).
Der frühere Ausreißer Kristallwächter (Chronos 96,0 %, Spanne 17,4 in Task 13) ist behoben (Chronos 83,6 %,
Spanne 12,5). Mit 500 Läufen (Testlauf) gelten dieselben Grenzen; dort ist die Spanne beim Besen mit 13,4
die größte.

### 9.3 Ausgangslage vor dem Balancing

Mit den Inhalten aus Task 1–12 (200 Läufe): Standardgegner 85–100 % (meist zu leicht), Schattengeist mit 33,5
Punkten Spanne, Boss 0 % für sechs Schulen (Nature 16 %, Celestial 4,5 %, beide nur durch sehr lange Kämpfe),
Trainingspuppe 7–9 Runden, Nature-Tutorial 26 Runden. Ursachen: identische Stufe-1-Decks je Partnerpaar mit
unterschiedlichen LP; Wildfeuer als sich selbst erneuernde Schleife (Lebensfunke heilt und löst jede Runde aus);
Lebensraub von Arkaner Finsternis (100 %) und Seelenraub (50 %); Heilende Wurzeln (56 + 4 × 12); steile
Siegkurven (fast deterministische Kämpfe); Boss mit 400 LP bei ≈ 15–20 Spielerschaden je Runde.

### 9.4 Änderungen

**Zauber und Reaktionen** (Tabellen 8.1, 8.2, 8.4): Glutfunke 32 → 28; Lebensfunke Heilung 18 → 13,
Regeneration 4 → 3, Funkenregen 8 → 12; Heilende Wurzeln 56 + 4 × 12 → 30 + 3 × 6, ohne Manakosten; Wächter des
Weltenbaums Heilung 60 → 20, Regeneration 10 → 4; Schattenklinge 28 → 26; Seelenraub Entzug 50 % → 15 %; Ruf des
Sonnenphönix Heilung 50 + 60 → 25 + 30; Wildfeuer 10 Schaden / Verbrennung 6 → 2 / 2 (Task 13) → 10 / 3 (Fix-Runde 1);
Kristallentladung 30 → 32 → 29, Betäubung 35 % → 50 %; Arkane Finsternis Lebensraub 100 % → 25 %; Raumzeitbruch
35 → 30 → 27. Die Reaktionswerte der Fix-Runde 1 gelten zusammen mit der Marker-Abklingzeit (§9.5): Reaktionen
kommen seltener, jede einzelne trägt mehr. Abweichungen vom
Budgetkorridor stehen mit Begründung in 8.2 (`budgetNote`).

**Lebenspunkte der Schulen:** siehe §1 (Spanne der Stufe-1-LP 90–120 → 94–112).

**Gegner** (`content/enemies.json`, Stand Fix-Runde 1, Boss Stand M3-C Task 5 (§10), elementare Angriffe und Frostling Stand M3-C Task 6 (§11); `EnemyBalanceTest` prüft, dass diese Tabelle genau der
JSON-Datei entspricht). „E“ = Essenzkosten, „R“ = Runden; eine Schule hinter den Kosten steht dort, wo die Fähigkeit
eine andere Schule als der Gegner hat:

| Gegner | LP | Initiative | Schule | Fähigkeiten (Kosten: Wirkung @ Trefferchance) |
|---|---|---|---|---|
| Arkane Trainingspuppe (`training_dummy`) | 115 | 2 | neutral | Polsterstoß (1 E): Schaden 5 @ 90 %; Schutzpolster (1 E): Schild 15 @ 100 %; Wuchtschlag (3 E): Schaden 30 @ 100 % |
| Verzauberter Besen (`enchanted_broom`) | 110 | 30 | neutral | Borstenhieb (1 E): Schaden 22 @ 60 %; Wirbelfeger (2 E): Schaden 33 @ 60 % |
| Entlaufener Feuergeist (`runaway_fire_spirit`) | 105 | 12 | inferno | Glutzunge (1 E): Schaden 20 + `burn` 4 × 2 R @ 60 %; Flammenstoß (2 E): Schaden 43 @ 60 % |
| Magischer Bücherwurm (`book_wyrm`) | 131 | 28 | astral | Seitenbiss (1 E): Schaden 33 @ 60 %; Kleisterfaden (1 E): Schaden 19 + `slow` 4 × 2 R @ 60 %; Tintensog (2 E): Schaden 24 + Essenz -1 @ 60 % |
| Schattengeist (`shadow_spirit`) | 83 | 14 | umbra | Schattenberührung (1 E): Entzug 42 @ 60 %; Bannfluch (2 E): Schaden 20 + `curse` 5 × 3 R @ 60 %; Seelenkälte (1 E): Schaden 31 + `weaken` 15 × 2 R @ 60 % |
| Frostling (`frostling`) | 140 | 6 | frost | Frosthauch (1 E): Schaden 31 @ 60 %; Eispanzer (2 E): Schild 24 @ 100 %; Hagelschauer (2 E): Schaden 51 @ 60 % |
| Kristallwächter (`crystal_warden`) | 140 | 5 | celestial | Kristallsplitter (1 E, neutral): Schaden 45 @ 60 %; Heilkristall (2 E): Heilung 20 @ 100 %; Kristallwall (2 E): Schild 22 @ 100 % |
| Runengolem (`rune_golem`) | 125 | 2 | neutral | Steinfaust (1 E): Schaden 32 @ 60 %; Runenhammer (3 E): Schaden 95 @ 60 %; Runenpanzer (1 E): `damage_reduction` 20 × 2 R @ 100 % |
| The Forgotten Guardian (`forgotten_guardian`) | 135 | 10 | neutral | Archivschlag (1 E): Schaden 13 @ 60 %; Siegelbann (2 E): Schaden 9 + `weaken` 10 × 2 R @ 60 %; Arkane Flut (2 E): Schaden 16 @ 60 %; Zornseiten (3 E): Schaden 18 + `curse` 4 × 2 R @ 60 %; Urteil der Ewigkeit (0 E): Schaden 96 @ 75 % |
| Arkaner Kristall (`arcane_crystal`) | 20 | 0 | neutral | Kristallpuls (1 E): Schaden 3 @ 95 %; Splitterschutz (2 E): Schild 12 @ 100 % |

Lebenspunkte im Verlauf (Task 12 → Task 13 → Fix-Runde 1): Trainingspuppe 150 → 115 → 115, Besen 105 → 110 → 110,
Feuergeist 115 → 105 → 105, Bücherwurm 130 → 142 → 131, Schattengeist 125 → 90 → 83, Frostling 140 → 130 → 140,
Kristallwächter 130 → 140 → 140, Runengolem 185 → 140 → 125, Boss 400 → 110 → 130 (→ 135 in M3-C, §10), Arkaner Kristall 45 → 35 → 20.

**Trefferchancen (Fix-Runde 1, Ruling 43):** Task 13 hatte die Gegner „seltener, aber härter“ treffen lassen
(26–57 %), um die Siegkurven flacher zu machen. Damit entschieden zwei Treffer einen Kampf – Münzwurf statt
Entscheidung (Spec 14.7). Jetzt gilt: jeder schadende Angriff eines Standardgegners trifft mit **mindestens 60 %**,
das angekündigte **„Urteil der Ewigkeit“ mit 75 %** (beides prüft `EnemyBalanceTest`). Der Schaden wurde
entsprechend gesenkt (zunächst bei gleichem erwartetem Schaden: Wert × alte Chance / neue Chance) und danach je
Gegner neu abgestimmt. Selbst- und Verbündeten-Fähigkeiten (Schild, Heilung, Runenpanzer) würfeln nicht (100 %).
**Ausnahme Boss:** Archivschlag, Siegelbann, Arkane Flut und Zornseiten behalten 40–43 %. Mit 60 % lag die Spanne
der Schulen beim Boss in einer Zufallssuche über LP, Schaden, Kristall-LP, Regeneration und Urteilsschaden
(40 Varianten, je 300 Läufe) nie unter ≈ 20 Punkten; die Ruling-Untergrenzen betreffen Standardgegner und das Urteil.
Das steht als offene Entscheidung in `KNOWN_ISSUES.md`. **Überholt durch M3-C Task 5 (§10):** Die vier Normalangriffe
des Bosses treffen jetzt mit 60 % (weniger Schaden je Treffer, Urteil 96 statt 72), Spanne 13,2 Punkte; `EnemyBalanceTest`
prüft die Untergrenze auch für den Boss.

**Angriffe der Elementargegner schulneutral (Fix-Runde 1):** Feuergeist, Bücherwurm, Schattengeist, Frostling und
Kristallwächter behalten ihre Schule (Kreis ±15 auf den Schaden, den sie erleiden, und ihre Statusschule), ihre
Angriffe sind aber `neutral`. Bei 60 % Trefferchance zählte der Kreis sonst doppelt (mehr Schaden für die eine, weniger
erlittener Schaden für dieselbe Schule): Inferno gewann gegen den Frostling bei jeder Schwierigkeit ≈ 98 %, die
anderen Schulen fielen bei gleichem Mittel auf 75 %. Folge: Kristallschild-Elementarresistenz wirkt gegen diese
Angriffe nicht mehr; Schutz gibt dort nur der Schild. **Überholt durch M3-C Task 6 (§11):** Der Kreis zählt jetzt je
Paarung genau einmal (nur auf den Schaden des Charakters), Feuergeist, Bücherwurm, Schattengeist und Frostling greifen
wieder in ihrer Schule an. (Die Aussage zum Kristallschild war schon damals ungenau: seine Resistenz mit Schule `all`
wirkte auch gegen `neutral`, §11.3.)

**Runengolem:** der angekündigte Runenhammer trägt mehr, die Steinfaust weniger Schaden (Schild auf Ankündigung
lohnt sich); ohne diese Verschiebung lag Astral (Raumzeitbruch am Zeitrunen-Marker) bei jeder LP/Schaden-Kombination
über 95 %.

**Boss und Kristalle (Fix-Runde 1):** 130 LP, Urteil 72 @ 75 % (M3-C: 135 LP, Urteil 96 @ 75 %, §10), Kristalle 20 LP, Regeneration des Wächters 2 je
Runde, solange ein Kristall steht (+25 % Schaden und 2 Kristalle wie in der Spezifikation). Kleinere Kristalle
verringern den Vorteil der Flächenschulen in Phase 2.

**Schul-LP (Fix-Runde 1):** siehe §1. Grundwert und Zuwachs je Stufe wurden getrennt abgestimmt (Stufe 1–2 gegen
die Standardgegner, Stufe 3 gegen Runengolem und Boss), weil z. B. Tempest gegen die frühen Gegner stark, gegen den
Boss aber schwach war.

### 9.5 Regeln und Beobachtungen

- **Kein Engine-Fehler beim „Stillstand bei ≈ 231 LP“ (Task 12):** Die Strategie des HTTP-Wettlauftests wirkt nur
  die teuerste Schadenskarte; nach dem Fall der Kristalle bestand die Hand nur noch aus Schutz- und Heilkarten, und
  `mercy_draw` greift nur ohne bezahlbare Karte – die Hand verstopfte. `SimplePlayerPolicy` spielt deshalb in Regel 6
  die günstigste andere Karte. Der Wettlauftest braucht seit dem Balancing keine Schadensteilung des Bosses mehr.
- **Runengolem neutral:** Mit Schule Chronos lag Astral (Kreisvorteil plus dauerhafter Zeitrunen-Marker, Ruling 14)
  bei 98–100 % und Celestial (Kreisnachteil) bei 52–84 %. Als neutrales Arkankonstrukt ohne Kreis-Modifikator
  bleibt der Zeitrunen-Marker (Raumzeitbruch für Astral/Chronos) erhalten, die Spanne sinkt auf ≈ 15.
- **Abklingzeit für dauerhafte Marker (Fix-Runde 1, Ruling 42):** Verbraucht eine Reaktion einen dauerhaften
  Startstatus (Feuergeist: Verbrennung, Frostling: Unterkühlt, Schattengeist: Umbra-Schleier, Runengolem:
  Zeitrunen), kehrt er erst nach zwei vollen Runden zurück: in Runde R verbraucht → Runden R+1 und R+2 ohne Marker
  → ab Beginn von R+3 wieder da (`StatusEngine::MARKER_REARM_ROUNDS = 2`, `Participant::markerRearm`, gespeichert im
  Kampfzustand). Wird der Marker ohne Reaktion entfernt (z. B. Ablauf), gilt die alte Regel (nächster Rundenbeginn).
  Vorher löste jede Runde eine Reaktion aus; deshalb waren Wildfeuer 2/2 und die anderen Reaktionen niedrig. Jetzt
  ist eine Reaktion ein Höhepunkt, der sich lohnen muss: Wildfeuer 10 Schaden + Verbrennung 3 × Stapel für 2 Runden
  auf alle Gegner (gegen einen Gegner mit einem Stapel ≈ 16, gegen Boss und Kristalle das Dreifache der
  Verbrennung) statt 2 + 2 × 2; Kristallentladung 29 + 50 % Betäubung; Raumzeitbruch 27 + Dauern ±1; Arkane
  Finsternis unverändert 24 + bis zu 2 Stärkungen entfernt + 25 % Lebensraub. Jede kommt zum Treffer des
  auslösenden Grundzaubers hinzu und verdoppelt ihn ungefähr (Blitzschlag 36 + 29, Lichtstrahl 30 + 24,
  Sternenfunke 26 + 27, Funkenregen 12 + 10 + Verbrennung) – deutlich mehr als einfach weiterzuspielen, und
  `SimplePlayerPolicy` löst nur aus, wenn der erwartete Wert die beste Schadenskarte erreicht (Regel 4).
- **Marker-Status und `target_has_status`:** Ein dauerhafter Marker (Wert 0) erfüllt die Bedingung, z. B.
  Feuerwyrm +40 gegen den Feuergeist; Signaturen sind gegen die Stufe-1-Gegner aber nicht im Deck (Stufe 3).
- **Signaturen können den Runengolem mit einem Treffer besiegen:** Ruf des Feuerwyrms (205), Zorn des Frosttitans
  (140), Zerbrochene Ewigkeit (135) und Sternenkatastrophe mit Verwundbarkeit (192) liegen über den 125 LP des
  einzigen Stufe-3-Standardgegners (mit Runenpanzer −20 % nur noch Feuerwyrm und Sternenkatastrophe). Bewusst
  belassen: Signaturen gibt es erst ab Stufe 3 (gegen Stufe-1/2-Gegner sind sie nicht im Deck), sie kosten 6–8
  Essenz und werden gegen den Golem selten gewirkt – 4,8 von 100 Kämpfen (500 Läufe je Schule, Seed 1; Inferno und
  Astral 0, Nature 14), gegen den Boss 30 von 100 (Celestial 57, Nature und Chronos 50, Inferno 1). Gegen den Boss
  fangen die Phasenschwellen den Überschuss ab (Spec §14.6).
- **Umbra-Schleier (Trefferchance −5 Punkte) relativ:** Bei Gegner-Trefferchancen von 26–57 % (Task 13) nahm der
  Schleier bis zu 19 % der Treffer weg, bei 60 % sind es ≈ 8 %. Er bleibt vor allem als Marker für Arkane
  Finsternis wichtig; die Umbra-Werte (82,5–93,0 % gegen Standardgegner) brauchen keinen Ausgleich.
- **Resonanz für „neutral“:** Gegner, deren Angriffe alle neutral sind (seit Fix-Runde 1 alle Standardgegner und
  der Boss; seit M3-C Task 6 resonieren Feuergeist, Bücherwurm, Schattengeist und Frostling in ihrer Schule, §11), haben nach drei Zügen dauerhaft +24 % Resonanz, weil die Engine Resonanz für jede Schule zählt.
  Geprüft (Ruling 46): Die Spezifikation spricht von „aufeinanderfolgenden Zaubern derselben Schule“ und schließt
  `neutral` nicht ausdrücklich aus; einschulige Elementargegner würden ebenso resonieren. Kein eindeutiger Fehler,
  daher nicht geändert; die Werte oben sind mit dieser Regel abgestimmt (offener Punkt in `KNOWN_ISSUES.md`).
- **Kreis ±15 unverändert** (Global Constraint). Ein Versuch mit ±10 hätte die Spannen gegen Elementargegner
  entschärft, ist aber nicht übernommen.

### 9.6 Entscheidung Teilnehmerwerte (Task 4)

Genauigkeit, Durchdringung, Block, Basiskrit der Teilnehmer bleiben 0, der Schulbonus von Resonanzstufe 3 bleibt
unimplementiert: Die Zielwerte sind ohne diese Werte erreicht (§9.2), und jede zusätzliche Stellschraube hätte die
Spanne zwischen den Schulen vergrößert. Wird ein Wert später angebunden (z. B. Krit aus dem Stat-Budget §1), muss
`BalanceTargetsTest` erneut grün sein.

### 9.7 Kampftutorial

Trainingspuppe 150 → 115 LP: Nature brauchte im Tutorial Ø 26 Runden; jetzt gewinnen alle acht Schulen jeden
Lauf in Ø 4–11 Runden (Nature 11,0). Der geskriptete Tutorialpfad (8 Schulen × 5 Seeds, `CombatTutorialTest`)
bleibt abschließbar.

> **Querverweis (Paketabschluss M3-B, 18.12.2026):** Die Rulings 47/48 (Boss-Normalangriffe 40–43 % Trefferchance, Elementargegner greifen schulneutral an, die Elementarresistenz des Kristallschilds hat in M3 kein Ziel) und die offenen Balancing-Punkte stehen in `KNOWN_ISSUES.md` Nr. 45–47; Regelauslegungen der Engine in `COMBAT_SYSTEM.md` §15. §9 wurde mit dem Paketabschluss nicht verändert. Nachtrag M3-C: Ruling 47 ist durch §10 ersetzt, Ruling 48 durch §11 aufgehoben.

## 10 · Boss-Balancing M3-C

**Auftrag (M3-C-Direktive, Task 5):** Der Wächter (`forgotten_guardian`) soll nicht durch ständig verfehlende
Normalangriffe fordern (bisher 40–43 %, Ruling 47, `KNOWN_ISSUES.md` Nr. 46), sondern durch Taktik. Zielwerte
unverändert: Boss 35–65 % je Schule, Ø 8–14 Runden, Spanne beste–schlechteste Schule ≤ 15 Punkte, normale Angriffe
≥ 60 %, Urteil ≥ 75 %. Dieser Abschnitt ersetzt Ruling 47; §9 bleibt die Aufzeichnung von M3-B.

### 10.1 Methode

Dieselbe Simulation wie §9.1 (echte Engine, `SimplePlayerPolicy`, Seed 1, Kampf-Seed je Lauf
`sha256("sim:1:<schule>:forgotten_guardian:<lauf>")`). Die Varianten wurden mit einem Hilfsskript außerhalb des
Repositorys gemessen, das `content/enemies.json` in eine temporäre Inhaltswurzel kopiert, die Bosswerte ändert und
`Simulator::pairing` aufruft – dieselben Seeds wie `sim:combat`. Ein Lauf über 8 Schulen × 2000 Kämpfe dauert ≈ 10 s,
deshalb sind (fast) alle Varianten mit **2000 Läufen je Paarung** gemessen; Abweichungen stehen in der Spalte „Läufe“.
Für die Varianten (b), (e) und (f) wurden die Engine-Erweiterungen dafür vorübergehend eingebaut (angeborene
Schulresistenz `resistances`, Schadensdeckel `boss.hitCapPct`, KI-Option `boss.ai.respectShields`); keine davon wurde
übernommen, der Code ist wieder entfernt. Die Trefferquote „gemessen“ zählt `hit`/`miss`-Ereignisse der Bossangriffe
(Wurf, ohne Fehlversuche mangels Ziel).

Schreibweise der Varianten: „60 % ×1,0“ = alle vier Normalangriffe auf 60 % Trefferchance, Schaden so umgerechnet, dass
der erwartete Schaden gleich bleibt (Wert × alte Chance / neue Chance), dann mit dem Faktor multipliziert. „U“ =
Schaden des Urteils (vorher 72), „LP“ = Boss-LP (vorher 130). Nicht genannte Werte wie in §9.4 (Fix-Runde 1).

### 10.2 Varianten (Siegquote je Schule in %)

| Variante | Läufe | Inf | Fro | Tem | Nat | Umb | Cel | Ast | Chr | Spanne | Ø Runden | Phase 3 min | Urteil min |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Ausgangslage M3-B (40–43 %, U 72, LP 130) | 2000 | 59.5 | 47.3 | 50.0 | 56.6 | 56.9 | 48.8 | 49.9 | 52.7 | 12.2 | 10.6 | 84 % | 26 % |
| (a) 60 % ×1,0 | 2000 | 62.8 | 48.0 | 51.8 | 63.6 | 62.1 | 51.5 | 50.0 | 57.8 | 15.6 | 11.0 | 92 % | 32 % |
| (a) 60 % ×0,9 | 2000 | 66.3 | 56.1 | 60.6 | 68.7 | 70.1 | 60.9 | 57.4 | 64.4 | 14.0 | 11.3 | 97 % | 38 % |
| (a) 60 % ×0,8 | 2000 | 69.3 | 60.5 | 66.4 | 71.6 | 72.5 | 63.3 | 62.4 | 68.1 | 12.0 | 11.3 | 99 % | 39 % |
| (a) 70 % ×1,0 | 2000 | 61.7 | 48.2 | 54.1 | 67.9 | 66.4 | 54.2 | 52.5 | 58.3 | 19.7 | 11.2 | 95 % | 37 % |
| (a) 75 % ×1,0 | 2000 | 61.4 | 46.9 | 54.5 | 68.1 | 67.4 | 53.3 | 54.0 | 58.0 | 21.2 | 11.2 | 96 % | 38 % |
| (a) 60 % ×1,0, U 50 | 2000 | 73.8 | 64.9 | 56.6 | 76.0 | 66.2 | 65.9 | 59.0 | 70.5 | 19.4 | 11.2 | 92 % | 32 % |
| (a) Stufen 65 %: 12/8/15/17, U 72, LP 125, Kristall-Bonus 10 %, Cel-Resistenz 10 | 2000 | 72.7 | 70.2 | 71.0 | 73.3 | 71.4 | 67.8 | 70.2 | 75.6 | 7.8 | 11.3 | 100 % | 47 % |
| (a) Stufen 70 %: 11/7/14/16, U 84, LP 135 | 2000 | 65.3 | 56.6 | 64.2 | 65.4 | 66.1 | 59.3 | 60.4 | 60.5 | 9.5 | 11.5 | 100 % | 48 % |
| (a) Stufen 70 %: 12/8/15/17, U 92, LP 135 | 2000 | 62.1 | 49.4 | 61.6 | 61.7 | 62.7 | 50.8 | 56.1 | 53.7 | 13.3 | 11.4 | 100 % | 48 % |
| (a) Stufen 65 %: 12/8/15/17, U 96, LP 135 | 2000 | 62.6 | 49.7 | 63.1 | 60.9 | 62.8 | 51.0 | 58.0 | 54.5 | 13.4 | 11.3 | 100 % | 48 % |
| (a) Stufen 60 %: 13/9/16/18, U 90, LP 135 | 2000 | 64.2 | 53.3 | 62.8 | 63.2 | 64.3 | 54.8 | 58.7 | 58.9 | 11.0 | 11.4 | 99 % | 48 % |
| **(a)+(c) Stufen 60 %: 13/9/16/18, U 96, LP 135 (gewählt)** | 2000 | **62.6** | **49.6** | **61.5** | **60.6** | **62.8** | **50.6** | **57.2** | **55.6** | **13.2** | **11.3** | **99 %** | **48 %** |
| dieselbe (Testumfang) | 500 | 64.2 | 51.0 | 61.0 | 63.4 | 61.4 | 52.8 | 58.8 | 56.4 | 13.2 | 11.4 | 99 % | 48 % |
| (b) 60 % ×1,0 + Resistenz Inf/Nat/Umb 10, Chr 5 | 2000 | 61.3 | 45.6 | 50.3 | 61.4 | 58.0 | 52.1 | 49.8 | 55.0 | 15.8 | 11.3 | 91 % | 37 % |
| (b) wie oben + Fro −10, Tem/Ast −5 | 2000 | 61.3 | 46.8 | 51.9 | 61.4 | 58.0 | 52.1 | 49.6 | 54.9 | 14.6 | 11.2 | 91 % | 38 % |
| (b) 60 % ×1,0 + Inf/Nat/Umb 20, Chr 10, Cel 5 | 2000 | 63.5 | 44.5 | 50.2 | 58.7 | 56.7 | 48.3 | 48.1 | 53.5 | 19.0 | 11.5 | 91 % | 37 % |
| (b) Stufen 70 % U 90 + Fro/Cel −15 | 2000 | 62.6 | 50.2 | 62.5 | 62.9 | 70.1 | 53.4 | 56.9 | 54.8 | 19.9 | 11.4 | 100 % | 40 % |
| (b) Stufen 70 % U 90 + Inf/Nat/Umb 5 | 2000 | 64.4 | 49.3 | 60.7 | 62.5 | 62.7 | 51.7 | 56.4 | 54.3 | 15.1 | 11.5 | 100 % | 48 % |
| (b) 60 % ×1,0 + Inf/Nat 50 (nur 2 Schulen) | 1000 | 58.1 | – | – | 49.6 | – | – | – | – | – | – | – | – |
| (c) 60 % ×0,9, LP 140 | 2000 | 65.8 | 49.0 | 51.9 | 67.9 | 64.6 | 61.1 | 53.3 | 60.5 | 18.9 | 11.6 | 96 % | 46 % |
| (c) 60 % ×0,9, LP 150 | 2000 | 63.0 | 40.9 | 43.9 | 60.1 | 63.7 | 59.4 | 47.5 | 55.1 | 22.8 | 11.9 | 96 % | 46 % |
| (c) 60 % ×0,9, LP 160 | 2000 | 65.3 | 38.6 | 43.6 | 59.9 | 61.1 | 53.6 | 44.7 | 53.5 | 26.7 | 12.2 | 96 % | 47 % |
| (c) 60 % ×1,0, U 50, LP 120 | 2000 | 76.9 | 72.4 | 58.7 | 79.2 | 73.4 | 70.5 | 60.0 | 72.9 | 20.5 | 10.9 | 94 % | 23 % |
| (d) 60 % ×0,9 + Runenschild öfter Inf/Nat/Umb (Rotation ×2) | 2000 | 66.6 | 57.2 | 59.9 | 68.9 | 69.5 | 60.2 | 57.5 | 64.5 | 12.3 | 11.3 | 96 % | 38 % |
| (d) wie oben, Rotation ×3 | 2000 | 67.1 | 57.5 | 60.6 | 69.6 | 71.2 | 59.6 | 57.9 | 65.4 | 13.7 | 11.3 | 96 % | 36 % |
| (d) Rotation ×3, Absorption 90 % | 2000 | 67.2 | 57.2 | 60.4 | 69.3 | 71.4 | 60.1 | 57.9 | 65.4 | 14.2 | 11.3 | 96 % | 36 % |
| (e) Stufen 70 % U 90 + Deckel 30 % der Spieler-LP je Treffer | 2000 | 98.3 | 88.8 | 85.7 | 98.8 | 91.4 | 97.3 | 89.5 | 95.2 | 13.1 | 12.2 | 100 % | 48 % |
| (f) Stufen 70 % U 90 + KI rechnet Schild ab (wartet bei Schild) | 2000 | 62.9 | 49.9 | 62.1 | 62.6 | 63.6 | 53.6 | 56.5 | 54.7 | 13.7 | 11.4 | 100 % | 48 % |
| Vergleich ohne Option: Stufen 70 %: 12/8/15/17, U 90, LP 135 | 2000 | 62.6 | 50.0 | 61.8 | 62.9 | 62.9 | 51.8 | 56.9 | 54.8 | 12.9 | 11.4 | 100 % | 48 % |
| Kristall 15 LP (Stufen 70 % U 90) | 2000 | 76.4 | 49.8 | 61.3 | 64.2 | 63.3 | 52.5 | 57.1 | 54.9 | 26.6 | 11.1 | 100 % | 30 % |
| Kristall 25 LP (Stufen 70 % U 90) | 2000 | 63.6 | 44.3 | 64.2 | 63.5 | 54.4 | 51.4 | 52.6 | 54.3 | 19.9 | 12.3 | 99 % | 44 % |
| Urteil alle 3 statt 2 Runden, 60 % 13/9/16/18, U 100 | 2000 | 72.6 | 69.4 | 85.0 | 75.0 | 88.5 | 72.5 | 73.1 | 74.7 | 19.1 | 11.7 | 99 % | 11 % |
| Kristall-Regeneration 0 (65 % 12/8/15/17, U 93) | 500 | 67.4 | 55.0 | 62.6 | 65.6 | 62.2 | 50.0 | 60.8 | 54.0 | 17.4 | 11.0 | 100 % | 48 % |
| Kristall-Regeneration 4 (wie oben) | 500 | 67.6 | 52.0 | 61.6 | 62.4 | 61.2 | 56.4 | 61.4 | 58.2 | 15.6 | 11.7 | 99 % | 46 % |

Zusätzlich lief eine Zufallssuche über Trefferchance (60/65/70), Schaden, Urteil 60–90, LP 120–140, Kristall-LP 15–30,
Absorption 50/75/90, Kristall-Bonus 0/10/25 %, Regeneration 0/2/4 und bei 60 % der Varianten zufällige Resistenzen
(−10 … +10): 43 von 60 Varianten vollständig mit 2000 Läufen gemessen (der Rest abgebrochen, um Rechenzeit für gezielte
Raster zu nutzen). Kleinste Spanne bei einem Mittel ≤ 60 %: 14,6 (48,8–63,4 %); alle Varianten mit Spanne < 10 lagen
bei einem Mittel von 69–72 % (zu leicht).

### 10.3 Beobachtungen

- **Mehr Treffer vergrößern die Spanne:** Bei gleichem erwartetem Schaden wächst die Spanne von 12,2 (40–43 %) über
  15,6 (60 %) auf 21,2 (75 %). Seltene, harte Treffer machen den Ausgang zufälliger und gleichen damit die Schulen an –
  genau das „Glück statt Taktik“, das die Direktive abstellen will. Der Ausgleich muss deshalb aus der Mechanik kommen.
- **Schwer wird ungleich schwer:** Jede Erhöhung über LP, Normalschaden oder Urteil trifft die langsamen Schulen Frost
  und Celestial (Phase 3 dauert länger → mehr Urteile) überproportional; LP ist der schlechteste Hebel (LP 140 → 160:
  Spanne 18,9 → 26,7).
- **Schulresistenzen (b) wirken kaum gezielt:** Die Stufe-3-Decks teilen sich Partnerzauber (Frost wirkt Eissplitter und
  Blitzschlag wie Tempest, Umbra wirkt Lichtstrahl wie Celestial), eine Resistenz trifft also immer mehrere Schulen.
  Gegen Inferno hilft selbst 50 % Feuerresistenz wenig (62,8 → 58,1 %), weil die Phasenschwellen den Überschuss ohnehin
  verfallen lassen und Ruf des Feuerwyrms auch halbiert Phase 3 in einem Treffer beendet.
- **Schild (d):** Ein Runenschild, der öfter die starken Schulen trifft, bewegt kaum etwas (Phase 1 ist kurz, die
  Strategie weicht auf andere Karten aus).
- **Schadensdeckel (e):** 30 % der Spieler-LP (≈ 35–40) deckelt praktisch nur das Urteil und macht den Boss trivial
  (86–99 %). Um das auszugleichen, müssten die Normalangriffe wieder die Hauptlast tragen – das Gegenteil des Auftrags.
- **KI (f):** Ein Wächter, der den Schild des Spielers einrechnet und bei vollem Schild wartet, ändert die Zahlen nicht
  messbar (Spanne 13,7 statt 12,9, je Schule ≤ 1,8 Punkte Unterschied ≈ Rauschen). Gezieltes Rufen von Kristallen wurde nicht
  gemessen: die Beschwörung ist in der Spezifikation an den Übergang zu Phase 2 gebunden (zwei Kristalle), und die
  Kristall-LP zeigen, wie stark Kristalle die Flächenschulen bevorzugen (15 LP: Inferno 76 %, 25 LP: Umbra 54 %).
- **Was funktioniert:** Normalangriffe mit 60 % und wenig Schaden je Treffer (gestufte Stärken 9–18), das angekündigte
  Urteil als die eine große Gefahr (96 @ 75 %, eine Runde vorher angekündigt, Antwort: Schild oder Heilung). Damit
  entscheidet die Reaktion auf die Ankündigung, nicht ein Glückswurf. Die Spanne bleibt mit 13,2 unter 15.

### 10.4 Entscheidung (übernommen)

Variante **(a)+(c)** – nur Inhalte (`content/enemies.json`), keine Engine-Änderung:

| Wert | vorher (Fix-Runde 1) | jetzt |
|---|---|---|
| LP des Wächters | 130 | 135 |
| Archivschlag | 25 @ 43 % | 13 @ 60 % |
| Siegelbann | 18 + `weaken` 10 × 2 R @ 43 % | 9 + `weaken` 10 × 2 R @ 60 % |
| Arkane Flut | 34 @ 40 % | 16 @ 60 % |
| Zornseiten | 39 + `curse` 4 × 2 R @ 40 % | 18 + `curse` 4 × 2 R @ 60 % |
| Urteil der Ewigkeit | 72 @ 75 % | 96 @ 75 % |

Kristalle (20 LP, +25 % Schaden, Regeneration 2), Runenschild (75 %), Phasen und Urteilstakt bleiben unverändert.

**Ergebnis** (`php backend/bin/arcantis sim:combat --enemy=forgotten_guardian --runs=2000 --seed=1`, 34 s):
Siegquote 49,6 % (Frost) bis 62,8 % (Umbra), Spanne 13,2, Ø 11,3 Runden (je Paarung 8,7–14,8), Phase 3 in 99,4–100 %
der Kämpfe, mindestens ein Urteil in 48,2–74,1 % (Mittel 59,2 %). Mit 500 Läufen (Testumfang `BalanceTargetsTest`):
51,0–64,2 %, Spanne 13,2. **Gemessene Trefferquote** der Normalangriffe über alle Schulen (2000 Läufe je Schule,
151 065 Würfe): 59,7 % (Archivschlag 59,6, Siegelbann 59,4, Arkane Flut 60,4, Zornseiten 59,3; Umbra-Schleier −5 senkt
den Wert leicht unter 60), Urteil 74,3 % (12 184 Würfe). Erlittener Schaden je Kampf im Mittel: Normalangriffe ≈ 85,
Urteil ≈ 35, Kristallpuls ≈ 4 – die Normalangriffe bleiben spürbar, entscheiden aber nicht allein.

**Grenzen:** Alle Zielwerte sind erfüllt, der Abstand ist aber knapp: Umbra/Inferno liegen im Testumfang (500 Läufe)
0,8 Punkte unter 65 %, die Spanne 1,8 Punkte unter 15. Das Mittel (57 %) liegt über der Mitte des Korridors. Ein
Urteil mit 96 Schaden nimmt einem Stufe-3-Charakter (115–132 LP) 73–83 % seiner LP – bewusst: die Ankündigung eine
Runde vorher gibt die Antwort vor. Ob sich das mit echten Spielern fair anfühlt, ist offen (`KNOWN_ISSUES.md` Nr. 46).
`EnemyBalanceTest::testBossAttacksMeetHitFloor` prüft die Untergrenzen jetzt für alle schadenden Angriffe des Bosses
und seiner Beschwörungen.

**Nachtrag M3-C Task 6 Fix-Runde 1 (§11.5):** Die Bossangriffe einschließlich Urteil sind neutral; seit der
Kristallschild nur noch gegen Elementarschaden schützt (Ruling 9), trägt dort nur sein Schild (jetzt 62 statt 50).
Neue Bosswerte: 48,8 % (Frost) bis 62,8 % (Umbra), Inferno 62,5 %, Spanne 14,0, Ø 11,3 Runden, Urteil in 48,2–74,9 %
der Kämpfe; Testlauf (500): 50,4–64,0 %, Spanne 13,6. Die Wächterwerte oben sind unverändert.

## 11 · Elementare Gegnerangriffe

**Auftrag (M3-C-Direktive 02, Task 6):** Elementarresistenzen sollen einen spielerischen Nutzen haben; dafür müssen
Elementargegner elementar angreifen. Seit M3-B Fix-Runde 1 (Ruling 48, `KNOWN_ISSUES.md` Nr. 46) griffen sie
schulneutral an, weil der Kreis sonst doppelt zählte. Zielwerte unverändert (Standardgegner 75–95 %, 3–7 Runden,
Spanne ≤ 15; Boss 35–65 %). Dieser Abschnitt hebt Ruling 48 auf.

### 11.1 Ursache der Doppelzählung und Regel

Die Engine wandte den Kreis in jedem einzelnen Treffer genau einmal an (`EffectEngine::spellDamage`,
`EffectEngine::schoolDamage`, gespiegelt in `EnemyAi::expectedDamage`). Doppelt zählte er **je Paarung**: Ein
Inferno-Charakter verursachte am Frostling +15 % (Inferno → Frost) und erlitt von dessen Frostangriff zusätzlich −15 %
(Frost → Inferno, der Angreifer ist die Folgeschule des Ziels). Derselbe Kreisvorteil wirkte also in beide Richtungen –
mehr Schaden geben **und** weniger Schaden nehmen.

**Regel jetzt** (`Formulas::circleOnce`, `EffectEngine::circleBonus`): Der Kreis gilt nur für Schaden, den ein Charakter
verursacht. Schaden von Gegnern und Beschwörungen (Teilnehmer mit `enemyKey`) und Schaden ohne bekannten Wirker bekommt
keinen Kreis. Elementare Gegnerangriffe behalten ihre Schule für Resistenz, Resonanz, Reaktionen und Anzeige.
Charakter gegen Charakter (PvP ab M9, `sim:combat --mirror`) behält den Kreis in beiden Richtungen (§3, §5). Für die
Kämpfe gegen Gegner ist das Ergebnis identisch mit dem bisherigen Stand, solange die Gegnerangriffe neutral waren –
deshalb verschiebt die Formeländerung allein keine Zahl, auch nicht beim Boss.

### 11.2 Messung (2000 Läufe je Paarung, Seed 1, `sim:combat --enemy=<key> --runs=2000 --seed=1`)

Siegquote je Schule in % (Inf/Fro/Tem/Nat/Umb/Cel/Ast/Chr), Spanne in Prozentpunkten:

| Variante | Inf | Fro | Tem | Nat | Umb | Cel | Ast | Chr | Spanne | Urteil |
|---|---|---|---|---|---|---|---|---|---|---|
| Feuergeist neutral (vorher) | 79.9 | 88.7 | 84.5 | 80.5 | 82.7 | 85.4 | 86.6 | 84.0 | 8.8 | – |
| Feuergeist Inferno, Kreis doppelt (alte Formel) | 79.9 | 83.8 | 84.5 | 80.5 | 82.7 | **99.3** | 86.6 | 84.0 | **19.4** | verworfen |
| **Feuergeist Inferno, Kreis einmal** | 79.9 | 88.7 | 84.5 | 80.5 | 82.7 | 85.4 | 86.6 | 84.0 | 8.8 | **übernommen** |
| Bücherwurm neutral (vorher) | 80.9 | 93.5 | 82.6 | 94.1 | 82.5 | 92.1 | 85.1 | 90.8 | 13.2 | – |
| Bücherwurm Astral, Kreis doppelt | 80.9 | 93.5 | 82.6 | 94.1 | 89.6 | 92.1 | 85.1 | 80.7 | 13.4 | verworfen |
| **Bücherwurm Astral, Kreis einmal** | 80.9 | 93.5 | 82.6 | 94.1 | 82.5 | 92.1 | 85.1 | 90.8 | 13.2 | **übernommen** |
| Schattengeist neutral (vorher) | 85.3 | 83.6 | 92.8 | 80.6 | 93.0 | 94.0 | 87.1 | 79.6 | 14.4 | – |
| Schattengeist Umbra, Kreis doppelt | 85.3 | 83.6 | 92.8 | 89.6 | 93.0 | 94.0 | **74.8** | 79.6 | **19.2** | verworfen |
| **Schattengeist Umbra, Kreis einmal** | 85.3 | 83.6 | 92.8 | 80.6 | 93.0 | 94.0 | 87.1 | 79.6 | 14.4 | **übernommen** |
| Frostling neutral 32/53 (vorher) | 94.1 | 89.1 | 91.0 | 87.2 | 85.5 | 84.7 | 86.7 | 84.4 | 9.7 | – |
| Frostling Frost 32/53, Kreis einmal | 92.7 | 86.1 | 90.7 | 84.5 | 75.2 | 81.0 | 85.5 | 82.7 | **17.5** | verworfen |
| Frostling Frost 32/51, Kreis einmal | 93.2 | 88.4 | 91.8 | 86.3 | 83.0 | 82.5 | 85.0 | 85.3 | 10.7 | möglich |
| Frostling Frost 31/51, Kreis doppelt | **97.8** | 88.9 | 88.6 | 88.1 | 85.2 | 85.4 | 85.9 | 84.6 | 13.2 | verworfen (> 95) |
| **Frostling Frost 31/51, Kreis einmal** | 94.0 | 88.9 | 91.9 | 88.1 | 85.2 | 85.4 | 85.9 | 84.6 | 9.4 | **übernommen** |
| Kristallwächter: Kristallsplitter Celestial, Kreis einmal | 78.1 | 69.7 | 86.0 | 72.7 | 72.0 | 68.4 | 83.9 | 70.8 | 17.6 | verworfen |

Werte „32/53“ usw. = Frosthauch/Hagelschauer. Die Zeilen „Kreis doppelt“ sind mit der alten Formel (Kreis auch auf
Gegnerschaden) gemessen und belegen Ruling 48: Die Ausreißer treffen genau die Schulen mit Kreisbeziehung zum Gegner
(Celestial ist stark gegen Inferno, Astral schwach gegen Umbra, Inferno stark gegen Frost).

**Warum Feuergeist, Bücherwurm und Schattengeist unverändert bleiben:** Ohne Kreis auf Gegnerschaden ändert die Schule
eines Gegnerangriffs nur Resistenz, Resonanz und Reaktionen. Die einzige Elementarresistenz der Decks ist der
Kristallschild (Frost-Deck, 3 Karten); seine Resistenz mit Schule `all` griff schon vorher gegen die neutralen Angriffe
(§11.3), die Schule ändert dort also nichts. Alle Angriffe eines
Gegners haben weiter dieselbe Schule (gleiche Resonanzkette wie vorher mit `neutral`), und keine der Gegnerschulen ist
der auslösende Partner einer Reaktion auf Spielerstatus. Beim **Frostling** dagegen ist der Eispanzer schon immer
Frost: vorher unterbrach er die neutrale Resonanzkette der Angriffe, jetzt setzt er sie fort. Mehr Resonanz → mehr
Schaden (Umbra 85,5 → 75,2 %); Frosthauch 32 → 31 und Hagelschauer 53 → 51 gleichen das aus. Der Wert reagiert
empfindlich (Umbra 75,2 % bei 32/53, 83,0 % bei 32/51): die Schwelle, ab der zwei Treffer mit Resonanz einen
Stufe-2-Umbra-Charakter besiegen, liegt in diesem Bereich.

**Kristallwächter bleibt neutral:** Mit Celestial-Angriff setzt sich auch hier die Resonanzkette über Heilkristall und
Kristallwall fort; vier Schulen fallen unter 75 % (Spanne 17,6). Ein Ausgleich bräuchte eine eigene Abstimmungsrunde
und ist nicht Teil des Auftrags (Plan: Feuergeist, Frostling, Schattengeist, nach Messung Bücherwurm).

### 11.3 Nutzen der Resistenzen (Stand Fix-Runde 1, Ruling 9)

**Was Resistenzen jetzt tun** (`StatusEngine::modifier`, Schulwähler des Status `elemental_resist` bzw.
`elemental_vulnerability`):

| Wähler | wirkt gegen | wirkt nicht gegen |
|---|---|---|
| eine Schule (z. B. `frost`) | Schaden genau dieser Schule | alle anderen Schulen, `neutral`, Schaden ohne Schule |
| `elemental` (neu) | Schaden der acht Schulen des Kreises (`combat.circle.ring`) | `neutral`, Schaden ohne Schule |
| `all` | jede Schadensschule einschließlich `neutral` | Schaden ohne Schule (Reaktionen, Verbrennung, Fluch) |

- **Kristallschild** (`frost.kristallschild`, Lehrkarte aller Schulen): jetzt Schild **62** + Elementarschutz
  **25 %** mit Wähler `elemental`, 2 Runden (vorher Schild 50 + 10 % `all`). Gegen die vier Elementargegner senkt er
  jeden Treffer um 25 % zusätzlich zum Schild (z. B. Hagelschauer 51 → 38, Schattenberührung 42 → 31); gegen neutrale
  Angriffe (Besen, Puppe, Kristallwächter, Runengolem, Boss, Urteil) wirkt nur noch der Schild.
  `ElementalResistanceTest::testKristallschildReducesElementalAttack` prüft das als Paar: derselbe Angriff mit
  gleichem Grundwert und Seed wird elementar um 25 % reduziert, als `neutral` gar nicht;
  `testElementalSelectorDiffersFromAll` hält auf Engine-Ebene fest, dass `all` (Verhalten vor Ruling 9) auch
  neutralen Schaden senkt, `elemental` nicht.
- **Vorher (Task 6 erste Fassung, Befund des Reviews):** Die Resistenz des Kristallschilds (`all`) wirkte gegen
  neutrale und elementare Angriffe gleich; die elementaren Gegnerangriffe hatten deshalb für Resistenzen keine Folge
  (identische Simulationszeilen §11.2). Das behebt Ruling 9.
- **Schulgebundene Resistenz** (eine Schule): wirkt gegen den Frostling, aber nicht gegen den Feuergeist
  (`testSchoolBoundResistanceOnlyAgainstItsSchool`). **In M3 vergibt kein Zauber eine schulgebundene Resistenz**; die
  einzige spielbare Resistenz ist der Kristallschild (`elemental`).
- **Budget:** Preisregel `elemental_only` × 0,5 (§8.5). Kristallschild liegt mit 93 Wert bei 74 Budget (125 %),
  bewusst über dem Korridor (`budgetNote`): der höhere Schild ersetzt den Schutz gegen das neutrale Urteil, den die
  `all`-Resistenz vorher lieferte.

### 11.4 Ergebnis der ersten Fassung (überholt durch §11.5)

Vollauf `php backend/bin/arcantis sim:combat --runs=2000 --seed=1` (26.12.2026, 2 min 24 s): Nur die Frostling-Zeile
änderte sich (84,6–94,0 %, Spanne 9,4, Ø 5,6 Runden); alle anderen Zeilen einschließlich Boss (49,6–62,8 %,
Spanne 13,2, Inferno 62,6 %) und Tutorial waren identisch mit dem Stand nach Task 5.

### 11.5 Fix-Runde 1: Kristallschild als Elementarschutz (Ruling 9)

Alle Schulen tragen Kristallschild als Lehrkarte (2–4 Karten je Deck), deshalb wurde jede Variante im Vollauf bzw.
gegen alle betroffenen Gegner mit 2000 Läufen, Seed 1 gemessen. Siegquote je Schule (Inf/Fro/Tem/Nat/Umb/Cel/Ast/Chr):

| Variante (Elementarschutz / Schild / Kosten) | Boss | Spanne Boss | Runengolem | Spanne Golem | Ergebnis |
|---|---|---|---|---|---|
| vorher: 10 % `all` / 50 / 2 E | 62.6 49.6 61.5 60.6 62.8 50.6 57.2 55.6 | 13.2 | 83.3 89.8 88.0 84.8 83.4 84.2 91.0 91.0 | 7.7 | – |
| 20 % `elemental` / 50 / 2 E | 60.3 45.9 61.4 57.9 62.4 48.7 55.1 51.5 | **16.5** | 82.5 84.8 87.5 80.9 82.7 80.7 90.4 87.8 | 9.7 | verworfen |
| 25 % / 50 / 2 E | wie 20 % / 50 (Schutz wirkt nicht gegen neutral) | **16.5** | wie 20 % / 50 | 9.7 | verworfen |
| 25 % / 40 / 2 E (im Budget) | 58.8 43.4 61.4 56.3 62.2 47.1 54.2 48.5 | **18.8** | 81.5 79.1 85.9 71.6 79.2 77.6 89.5 86.3 | **17.9** | verworfen |
| 25 % / 55 / 2 E | 61.1 46.8 61.4 59.5 62.5 49.7 55.9 52.9 | **15.7** | 82.7 86.8 87.7 82.8 82.9 81.8 91.0 89.5 | 9.2 | verworfen |
| 25 % / 60 / 2 E | 62.1 48.2 61.5 60.4 62.8 50.4 56.6 54.9 | 14.6 | 83.2 89.0 88.0 84.7 83.3 84.1 91.0 90.7 | 7.8 | möglich |
| **25 % / 62 / 2 E** | 62.5 48.8 61.5 60.5 62.8 50.7 56.9 55.6 | **14.0** | 83.9 89.5 88.1 85.1 83.5 85.1 91.0 91.1 | 7.6 | **übernommen** |
| 25 % / 63 / 2 E | 62.8 49.6 61.6 60.6 62.8 50.8 57.0 56.0 | 13.2 | – | – | Testlauf (500) Inferno 64,6 % |
| 25 % / 65 / 2 E | 63.0 50.2 61.7 60.7 63.0 51.1 57.3 56.8 | 12.8 | 83.9 90.1 88.2 86.6 84.1 87.0 91.0 91.5 | 7.6 | Testlauf (500) Inferno 64,8 % |
| 25 % / 60 / 3 E | 51.6 55.5 62.6 54.3 63.2 47.4 52.5 60.0 | **15.8** | 81.2 79.5 85.1 75.1 79.5 73.6 89.5 87.6 | **15.9** | verworfen (Kristallwächter Spanne 23,0) |

30 % statt 25 % ändert gegen Boss, Golem und Kristallwächter nichts (gleiche Zahlen wie 25 %/60), weil dort alle
Angriffe neutral sind. Gegen die Elementargegner sind die Siegquoten mit 20–30 % fast gleich (±0,5); die Gewinne
gegenüber 10 % `all` liegen bei bis zu +2,7 Punkten (Frostling/Chronos 84,6 → 87,3, Schattengeist/Chronos 79,6 →
82,2) – die Simulationsstrategie wirkt Schutzkarten vor allem auf Ankündigungen, der Nutzen zeigt sich je Treffer
(−25 %), weniger in der Siegquote.

**Entscheidung:** 25 % `elemental`, Schild 62, Kosten unverändert 2 Essenz. Schild 62 statt 63/65, weil der Testlauf
mit 500 Läufen (`BalanceTargetsTest`) bei 65 Inferno auf 64,8 % hebt; mit 62 liegen beide Grenzen 1,0 Punkte entfernt
(500 Läufe: Boss 50,4–64,0 %, Spanne 13,6; 2000 Läufe: Spanne 14,0).

**Ergebnis (Vollauf 2000 Läufe, Seed 1, §9.2):** Standardgegner 78,7–94,3 %, größte Spanne 13,8 (Besen,
unverändert); Elementargegner Feuergeist 80,0–88,9 (8,9), Bücherwurm 80,9–94,0 (13,1), Schattengeist 81,5–94,3
(12,8), Frostling 85,4–94,0 (8,6); Kristallwächter 78,7–91,2 (12,5); Runengolem 83,5–91,1 (7,6); Boss 48,8–62,8 %,
Spanne 14,0, Ø 11,3 Runden, Phase 3 99,4–100 %, Urteil 48,2–74,9 % (Mittel 59,3 %). Alle Zielwerte erfüllt.
**Knapp:** Boss-Spanne 14,0 (1,0 unter 15), Inferno im Testlauf 64,0 % (1,0 unter 65), Frostling/Inferno 94,0 %.
