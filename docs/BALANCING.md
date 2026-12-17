# ARCANTIS – Balancing

> Status: Entwurf (Konzept) – Stand M1. Nichts hiervon ist über M1 hinaus implementiert, sofern nicht ausdrücklich vermerkt.

> **Geplant.** Alle Zahlen sind Startwerte für M3/M4 und müssen per Simulation bestätigt werden.
> Es gibt noch keine Kampf-Engine, keine Karten, keine Wirtschaft und keinen Befehl
> `sim:combat` (`backend/bin/arcantis` kennt heute u. a. install, doctor, migrate, seed, cron:run).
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
die Spanne zwischen den Schulen; sie wurden deshalb per Simulation zusammengeschoben (§9.4):

| Schule | LP Basis (vorher) | LP je Stufe (vorher) | LP Stufe 1 / 3 |
|---|---|---|---|
| Inferno | 106 (100) | 9 (9) | 106 / 124 |
| Frost | 112 (120) | 11 (12) | 112 / 134 |
| Tempest | 108 (95) | 9 (8) | 108 / 126 |
| Nature | 94 (110) | 10 (10) | 94 / 114 |
| Umbra | 100 (105) | 10 (10) | 100 / 120 |
| Celestial | 104 (100) | 9 (9) | 104 / 122 |
| Astral | 107 (90) | 9 (8) | 107 / 125 |
| Chronos | 106 (100) | 9 (9) | 106 / 124 |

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
| Kristallschild (`frost.kristallschild`) | – | – | 2 | 0 | 100 % | schnell | Schild 50 (selbst); Elementarresistenz 10 %, alle Schulen (selbst) | Schild 2 Rd.; Elementarresistenz 2 Rd. | selbst | Stufe 2; Lehrkarte für alle nach dem Kampftutorial | Selten | Schutz vor einem angekündigten Schlag: Schild plus Resistenz, wirkt vor dem Gegner. |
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
| Kristallschild (`frost.kristallschild`) | 74 | 75 | 101 % | – |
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
| `elemental_resist` | Elementarresistenz | Schutz | Stärkung | – | stärkerer Wert bleibt | 32 | bei Treffer | Resistenz + Wert gegen Schaden der angegebenen Schule oder aller Schulen (gedeckelt auf 60 %); Schaden ohne Schule bleibt unberührt. |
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
| Wildfeuer | Inferno + Nature | Verbrennung | Ein Naturzauber trifft ein brennendes Ziel: die Verbrennung wird verbraucht, das Ziel erleidet 2 Schaden, und eine Verbrennung (2 je Stapel, 2 Runden, mit der verbrauchten Stapelzahl) springt auf alle Gegner des Wirkers über – das Ziel eingeschlossen. |
| Kristallentladung | Frost + Tempest | Unterkühlt | Ein Tempestzauber trifft ein unterkühltes Ziel: Unterkühlt wird verbraucht, 32 Zusatzschaden, mit 50 % Chance (Seed) Betäubung für 1 Runde. |
| Arkane Finsternis | Umbra + Celestial | Umbra-Schleier | Ein Celestialzauber trifft ein Ziel im Umbra-Schleier: der Schleier wird verbraucht, bis zu 2 Stärkungen des Ziels werden entfernt, 24 Schaden, der Wirker heilt um ein Viertel des verursachten Schadens (Lebensraub). |
| Raumzeitbruch | Astral + Chronos | Zeitrunen | Ein Astralzauber trifft ein Ziel mit Zeitrunen: die Runen werden ohne Ablaufschaden verbraucht, 30 Schaden, alle Schwächungen des Ziels +1 Runde, alle Stärkungen −1 Runde. |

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
Ø Rest-LP (nur Siege), Reaktionshäufigkeit (Ø je Kampf und Anteil der Kämpfe mit Reaktion) und Karteneinsatzquote
(gewirkte Karten je Runde) aus; `--csv` schreibt dieselben Zahlen als CSV. Gegner `all` = die acht Standardgegner,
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
  reaktion auslösen; (5) bezahlbare Karte mit dem größten erwarteten Schaden; (6) sonst die günstigste andere Karte
  (verhindert eine dauerhaft verstopfte Schutzkarten-Hand), sonst Aussetzen.
- **Zielwerte** (`BalanceTargetsTest`, 500 Läufe je Paarung, Seed 1, Laufzeit ≈ 40 s im Standardlauf):
  Standardgegner 75–95 % je Schule, Trainingspuppe ≥ 95 %, Boss 35–65 % je Schule, Spanne beste–schlechteste
  Schule je Gegner ≤ 15 Prozentpunkte, Tutorial 100 % in Ø ≤ 12 Runden, kein Abbruch. „Ø Runden“ (Standard 3–7,
  Boss 8–14) gilt als Mittel über alle Schulen je Gegner; je Paarung nur eine Plausibilitätsgrenze (1,5–12 bzw.
  6–16), weil Tempest Kämpfe in 2–4 Runden beendet und Nature mit Heilung und Schutz 6–10 Runden braucht – das ist
  gewolltes Schulprofil (§8.7), keine Fehlfunktion.
- **Schule gegen Schule** (Spiegel, 40 Läufe, nur informativ, PvP ab M9): Slot 0 gewinnt 32–60 %.

### 9.2 Ergebnis (2000 Läufe je Paarung, Seed 1)

`php backend/bin/arcantis sim:combat --runs=2000 --seed=1` (≈ 3 min, 160 000 Kämpfe):

| Gegner (Stufe) | Inf | Fro | Tem | Nat | Umb | Cel | Ast | Chr | Spanne | Ø Runden | Ø Reaktionen | Karteneinsatz |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| training_dummy (1) | 100.0 % | 100.0 % | 100.0 % | 100.0 % | 100.0 % | 100.0 % | 100.0 % | 100.0 % | 0.0 | 6.0 (5.3–7.5) | 1.66 | 99 % |
| enchanted_broom (1) | 93.1 % | 89.2 % | 88.0 % | 87.2 % | 81.7 % | 85.9 % | 84.3 % | 82.2 % | 11.4 | 4.5 (4.0–5.5) | 1.21 | 96 % |
| runaway_fire_spirit (1) | 83.8 % | 81.9 % | 83.6 % | 79.9 % | 82.8 % | 93.7 % | 84.8 % | 84.4 % | 13.8 | 4.7 (4.6–5.0) | 2.39 | 95 % |
| book_wyrm (2) | 86.7 % | 90.6 % | 90.3 % | 83.8 % | 92.8 % | 88.7 % | 86.3 % | 78.3 % | 14.5 | 5.3 (4.2–6.8) | 0.98 | 93 % |
| shadow_spirit (2) | 84.5 % | 91.8 % | 95.0 % | 88.8 % | 94.9 % | 94.5 % | 82.9 % | 84.0 % | 12.1 | 3.4 (2.0–5.2) | 1.04 | 96 % |
| frostling (2) | 93.7 % | 91.6 % | 93.1 % | 84.5 % | 90.2 % | 85.7 % | 88.4 % | 86.5 % | 9.2 | 5.4 (3.3–6.8) | 1.24 | 99 % |
| crystal_warden (2) | 78.6 % | 90.5 % | 95.0 % | 84.3 % | 89.3 % | 90.9 % | 92.8 % | 96.0 % | 17.4 | 6.8 (4.4–10.4) | 1.34 | 99 % |
| rune_golem (3) | 85.9 % | 93.3 % | 89.9 % | 79.7 % | 86.6 % | 86.6 % | 94.5 % | 90.7 % | 14.8 | 6.6 (4.1–10.0) | 0.87 | 86 % |
| forgotten_guardian (3) | 51.6 % | 52.6 % | 49.9 % | 57.3 % | 50.3 % | 59.3 % | 46.6 % | 50.2 % | 12.7 | 11.8 (9.7–14.9) | 0.94 | 81 % |
| tutorial (1) | 100.0 % | 100.0 % | 100.0 % | 100.0 % | 100.0 % | 100.0 % | 100.0 % | 100.0 % | 0.0 | 7.1 (4.0–11.0) | 0.14 | 66 % |

Alle Paarungen liegen in den Zielwerten, **außer Kristallwächter**: Spanne 17,4 Punkte (Inferno 78,6 %, Chronos
96,0 %). Der Test mit 500 Läufen liegt innerhalb (Spanne 12,8); die Abweichung im Referenzlauf ist der Kreisnachteil
von Inferno gegen den Celestial-Heiler in einem langen Kampf (Ø 6,8 Runden) und steht in `KNOWN_ISSUES.md`.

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
Sonnenphönix Heilung 50 + 60 → 25 + 30; Wildfeuer 10 Schaden / Verbrennung 6 → 2 / 2; Kristallentladung 30 → 32,
Betäubung 35 % → 50 %; Arkane Finsternis Lebensraub 100 % → 25 %; Raumzeitbruch 35 → 30. Abweichungen vom
Budgetkorridor stehen mit Begründung in 8.2 (`budgetNote`).

**Lebenspunkte der Schulen:** siehe §1 (Spanne der Stufe-1-LP 90–120 → 94–112).

**Gegner** (`content/enemies.json`; Werte nach dem Balancing, in Klammern vorher):

| Gegner | LP | Initiative | Fähigkeiten (Wert @ Trefferchance) |
|---|---|---|---|
| Arkane Trainingspuppe (`training_dummy`) | 115 (150) | 2 | Polsterstoß Schaden 5 @ 90 %; Schutzpolster Schild 15 @ 100 %; Wuchtschlag Schaden 30 @ 100 %. |
| Verzauberter Besen (`enchanted_broom`) | 110 (105) | 30 | Borstenhieb Schaden 23 @ 57 % (vorher Schaden 16 @ 95 %); Wirbelfeger Schaden 39 @ 51 % (vorher Schaden 28 @ 85 %). |
| Entlaufener Feuergeist (`runaway_fire_spirit`) | 105 (115) | 12 | Glutzunge Schaden 29 @ 37 % (vorher Schaden 12 @ 95 %); Flammenstoß Schaden 66 @ 35 % (vorher Schaden 28 @ 90 %). |
| Magischer Bücherwurm (`book_wyrm`) | 142 (130) | 28 (8) | Seitenbiss Schaden 53 @ 28 % (vorher Schaden 18 @ 95 %); Kleisterfaden Schaden 29 @ 28 % (vorher Schaden 10 @ 95 %); Tintensog Schaden 41 @ 26 % (vorher Schaden 14 @ 90 %). |
| Schattengeist (`shadow_spirit`) | 90 (125) | 14 | Schattenberührung Entzug 62 @ 26 % (vorher Entzug 16 @ 95 %); Bannfluch Schaden 31 @ 26 % (vorher Schaden 8 @ 95 %); Seelenkälte Schaden 47 @ 26 % (vorher Schaden 12 @ 95 %). |
| Frostling (`frostling`) | 130 (140) | 6 | Frosthauch Schaden 43 @ 36 % (vorher Schaden 18 @ 95 %); Eispanzer Schild 24 @ 38 % (vorher Schild 24 @ 100 %); Hagelschauer Schaden 73 @ 35 % (vorher Schaden 30 @ 90 %). |
| Kristallwächter (`crystal_warden`) | 140 (130) | 5 | Kristallsplitter Schaden 42 @ 44 % (vorher Schaden 17 @ 95 %); Heilkristall Heilung 20 @ 47 % (vorher Heilung 20 @ 100 %); Kristallwall Schild 22 @ 47 % (vorher Schild 22 @ 100 %). |
| Runengolem (`rune_golem`) | 140 (185) | 2 | Steinfaust Schaden 44 @ 54 % (vorher Schaden 18 @ 95 %); Runenhammer Schaden 84 @ 54 % (vorher Schaden 62 @ 95 %, Kosten 4→3). Schule neutral (vorher chronos). |
| The Forgotten Guardian (`forgotten_guardian`) | 110 (400) | 10 | Archivschlag Schaden 26 @ 43 % (vorher Schaden 16 @ 95 %); Siegelbann Schaden 18 @ 43 % (vorher Schaden 12 @ 95 %); Arkane Flut Schaden 35 @ 40 % (vorher Schaden 24 @ 90 %); Zornseiten Schaden 40 @ 40 % (vorher Schaden 28 @ 90 %); Urteil der Ewigkeit Schaden 88 @ 45 % (vorher Schaden 55 @ 100 %). Kristallregeneration 6 (vorher 8). |
| Arkaner Kristall (`arcane_crystal`) | 35 (45) | 0 | Kristallpuls Schaden 3 @ 95 % (vorher Schaden 6 @ 95 %); Splitterschutz Schild 12 @ 100 %. |

Grundidee der Gegnerwerte: **seltener, aber härter treffen.** Bei 90–95 % Trefferchance waren die Kämpfe fast
deterministisch, schon kleine Unterschiede (LP, Kreis ±15) schoben eine Schule von 80 % auf 100 %. Mit 26–57 %
Trefferchance und entsprechend höherem Schaden bleibt der erwartete Schaden gleich, die Siegkurve wird flacher und
die Spanne zwischen den Schulen sinkt unter 15 Punkte. Selbst- und Verbündeten-Fähigkeiten (Schild, Heilung)
würfeln nicht und behalten ihre Trefferchance. Spielgefühl (viele Fehlschläge der Gegner) ist in Playtests zu prüfen.

### 9.5 Regeln und Beobachtungen

- **Kein Engine-Fehler beim „Stillstand bei ≈ 231 LP“ (Task 12):** Die Strategie des HTTP-Wettlauftests wirkt nur
  die teuerste Schadenskarte; nach dem Fall der Kristalle bestand die Hand nur noch aus Schutz- und Heilkarten, und
  `mercy_draw` greift nur ohne bezahlbare Karte – die Hand verstopfte. `SimplePlayerPolicy` spielt deshalb in Regel 6
  die günstigste andere Karte. Der Wettlauftest braucht seit dem Balancing keine Schadensteilung des Bosses mehr.
- **Runengolem neutral:** Mit Schule Chronos lag Astral (Kreisvorteil plus dauerhafter Zeitrunen-Marker, Ruling 14)
  bei 98–100 % und Celestial (Kreisnachteil) bei 52–84 %. Als neutrales Arkankonstrukt ohne Kreis-Modifikator
  bleibt der Zeitrunen-Marker (Raumzeitbruch für Astral/Chronos) erhalten, die Spanne sinkt auf ≈ 15.
- **Marker-Status und `target_has_status`:** Ein dauerhafter Marker (Wert 0) erfüllt die Bedingung, z. B.
  Feuerwyrm +40 gegen den Feuergeist. Bewertet: unkritisch, weil die Signatur in der Simulation selten gewirkt wird
  (vor allem gegen Boss und Tutorial nicht) und der Feuergeist mit 105 LP schon am ersten Baustein fällt.
- **Feuerwyrm/Sternenkatastrophe besiegen Standardgegner mit einem Treffer:** bewusst belassen – Signaturen gibt es
  erst ab Stufe 3 (gegen die Stufe-1/2-Gegner sind sie nicht im Deck), sie kosten 7–8 Essenz und werden gegen den
  Runengolem in 11 von 100 Kämpfen gewirkt (Boss: 27 von 100, 200 Läufe je Schule); sie sind der Lohn fürs
  Ansparen, gegen den Boss fangen die Phasenschwellen den Überschuss ab.
- **Resonanz für „neutral“:** Gegner, deren Fähigkeiten alle neutral sind (Boss, Besen, Puppe, Runengolem), haben
  nach drei Zügen dauerhaft +24 % Resonanz, weil die Engine Resonanz für jede Schule zählt. Nicht geändert (wäre
  eine Regeländerung); die Werte oben sind mit dieser Regel abgestimmt.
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

