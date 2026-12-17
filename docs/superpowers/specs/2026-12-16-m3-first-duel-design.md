# M3 – „The First Duel“ (Design)

Stand: 17.12.2026, **freigegeben mit verbindlichen Ergänzungen (Abschnitt 14; bei Widerspruch gilt Abschnitt 14)**. Grundlage: „ARCANTIS – M3 DEVELOPMENT DIRECTIVE“ (im Chat übergeben; Abschnittsnummern wie §01 verweisen darauf, die Inhalte sind hier zusammengefasst, die Abnahmekriterien in Abschnitt 10 wörtlich) und die Entscheidungen des Nutzers vom 16.12.2026. Zielversion **0.4.0-m3**, Branch `claude/m3-the-first-duel` auf Basis von 0.3.0-m2q (PR #1, noch nicht gemergt).

Markierungen: **[Nutzer]** = vom Nutzer entschieden. **[Vorschlag]** = Entscheidung des Designs, korrigierbar. Mit der Freigabe dieses Dokuments gelten alle [Vorschlag]-Punkte als beschlossen; Abweichungen von `COMBAT_SYSTEM.md` (Handgröße, Ressourcenname, Konstellationen) werden dort in Paket 2 nachgezogen.

**Basis:** Der Branch steht auf dem Stand von PR #1 (`claude/m0-foundation`). Ändert sich PR #1 im Review, wird `claude/m3-the-first-duel` darauf rebased, bevor ein betroffenes Paket weitergeht.

---

## 1 · Absicht

M3 ist der erste echte Gameplay-Meilenstein. Der Spieler entdeckt Gegner in der lebendigen Akademie, fordert sie heraus und wird in eine inszenierte Arena gezogen. Dort gewinnt oder verliert er ein taktisches Kartenduell und kehrt mit Belohnungen in die Welt zurück.

Maßstab: Nach dem ersten Kampf soll niemand denken, eine Technikdemo gespielt zu haben. Jeder Zauber soll sich wie echte Magie anfühlen. Auf dem Smartphone muss es flüssig laufen und auf Hetzner-Webspace bleiben.

## 2 · Ziele, Nicht-Ziele, Anti-Ziele

**Ziele**
- M2-Altlasten schließen: Race Condition `in_combat`, Recovery festhängender Kämpfe, Serverprüfung der Kampfzonen, Lade-Timeouts, Performance mit echten Grafikprofilen.
- Ein serverautoritatives, rundenbasiertes Solo-PvE-Kampfsystem mit Arcane Essence, Karten, Effekt-Engine, Elementarreaktionen, Schul-Kombinationsboni und Gegner-KI.
- 24 Zauber, davon 8 Signaturzauber mit cineastischer Beschwörung.
- 8 Gegner und der Boss „The Forgotten Guardian“ (3 Phasen).
- Kampftutorial mit Vaelorian, Sieg/Niederlage, Belohnungen (EP, Gold, Zauberfreischaltung), Kampfprotokoll.
- Mobile Kampf-UI, Hetzner-Staging-Paket, Abnahme nach §22.

**Nicht-Ziele (später)**
- Mehrspieler-Kämpfe (M6; nur strukturell vorbereitet).
- Deckbuilder, Inventar und Ausrüstung (M4).
- PvP (M9).
- Arena-Sternzeichen **[Nutzer: vorerst weglassen]**.
- Gegenstands-Loot (es gibt noch kein Inventar).
- Ein Shop, in dem Gold ausgegeben werden kann.

**Anti-Ziele**
- Kampfwerte, die der Client bestimmt.
- Doppelte Belohnungen.
- Funktionslose Karten oder Knöpfe.
- Demo-Kämpfe mit festem Ausgang.
- „Bunte Kreise“ als endgültige Zauberanimation.
- Erfundene Performance- oder Testzahlen.
- Ein Dauerprozess auf dem Server.
- Ein siebter Rang oder geänderte Ränge.
- Rückschritte bei M0–M2-Funktionen.

## 3 · Bindende Rahmenbedingungen

- **Server ist einzige Autorität** (CLAUDE.md §1). Zufall nur serverseitig aus einem geheimen Kampf-Seed. Der Client spielt nur das Ereignisprotokoll ab.
- **Hetzner:** PHP 8.2+, MariaDB 10.6 / MySQL 8, kurze REST-Anfragen, lazy Auflösung, optional Cron 1×/min. Kein Node, Redis, WebSocket oder Docker in Produktion.
- **SQL nur mit Prepared Statements.** CSRF für Nicht-GET, Ratenbegrenzung und Audit für jeden neuen schreibenden Endpunkt, Besitzprüfung über die Sitzung (IDOR).
- **Genau sechs Ränge** bleiben unverändert.
- **Jede Migration** hat up/down und Up/Down/Up-Test. Keine destruktive Änderung bestehender Daten.
- **Assets:** Jedes Asset steht in `docs/ASSET_LICENSES.md` (Werkzeug, Modell, Datum, Prompt, Nachbearbeitung, Lizenzgrundlage). Keine fremden Spielassets und keine Namen bestehender Spiele.
- **Ehrlichkeit:** „simuliert“ (Playwright-Emulation) wird von „echtes Gerät“ und „Headless-Messung“ getrennt. Klang gilt als „nicht nach Gehör geprüft“, solange es so ist.
- Alle **334 bestehenden Tests** (132 PHPUnit, 170 Vitest, 32 Playwright) bleiben grün.

## 4 · Ansatz

| Ansatz | Bewertung |
|---|---|
| **A · Engine einmal in PHP, Client spielt Ereignisse ab** (gewählt) | Entspricht `COMBAT_SYSTEM.md` und der Serverautorität, läuft auf Shared Hosting. Kosten: Der Client wartet pro Runde auf eine Antwort (eine Anfrage, kurz). |
| B · Gemeinsame TS-Engine zur Vorhersage im Client | Zwei Engines driften, und die Autorität verschwimmt. Verworfen. |
| C · Eigener Kampfserver (Node/WebSocket) | Verstößt gegen die Hetzner-Vorgabe. Verworfen. |

Darstellung **[Vorschlag]**:
- Arena als neue Phaser-Szene `BattleScene` im selben Spielobjekt wie die Welt. Texturen bleiben geladen und der Übergang ist nahtlos.
- Karten, HUD und Protokoll in React über dem Canvas. Text bleibt scharf, und das Designsystem „Arkane Buchmalerei“ wird wiederverwendet.

## 5 · Arbeitspakete und Reihenfolge [Nutzer: genehmigt]

Jedes Paket hat einen eigenen Plan, wird Aufgabe für Aufgabe umgesetzt, einzeln geprüft und mit Screenshots belegt.

1. **Stabilisierung und Performance:** §01, §02.
2. **Kampf-Engine auf dem Server:** §06, §07, §09 (Regeln), §11–§13, §16 (Belohnungslogik), §17 (Speicherung), §19.
3. **Arena, Karten, Zauberanimation und Assets:** §04, §05, §08, §10, §18, die Asset-Produktion und der Klang.
4. **Gegner, Boss, Tutorial, Abschluss:** §14, §15, §16 (Bildschirme), §20, §21, §22.

Pakete 1 und 2 brauchen keine kostenpflichtigen Assets und können sofort beginnen. Die bezahlte Generierung startet erst nach der Kostenfreigabe (§13 dieses Dokuments).

---

## 6 · Paket 1 – Stabilisierung und Performance

### 6.1 Race Condition und atomarer Kampfstart [Nutzer]

- **Eine Sperre für alles.** Jede zustandsändernde Welt- und Kampfanfrage sperrt zuerst die Zeile des Charakters in `character_combat_state` mit `SELECT … FOR UPDATE`, innerhalb derselben Transaktion wie die Positions- und Kampfänderung.
  - Die Zeile wird bei Bedarf atomar angelegt (`INSERT IGNORE`, danach sperren).
  - Feste Sperrreihenfolge: Kampfzustand → Position → Kampfsitzung. Das verhindert Deadlocks.
- **`state_version`** an `character_combat_state` steigt bei jedem Wechsel. Kampfstart und Ende prüfen die erwartete Version.
- **`combat/start` in einer Transaktion:**
  1. Sperren.
  2. Prüfen, dass der Charakter idle ist.
  3. Zone und Gegner prüfen (6.3).
  4. Sitzung anlegen.
  5. Status auf `in_combat` setzen, mit Rückkehrposition.
  6. Commit.
- **Garantien:** Ein zweiter, paralleler Start bekommt 409 `in_combat`. Sync, Portal, Talk, Discover und Choose warten auf die Sperre und sehen danach den neuen Zustand. Damit ist „Kampf starten und Gebiet verlassen“ ausgeschlossen.
- **Echte Parallelitätstests:** Der PHP-Server läuft mit mehreren Arbeitsprozessen (`PHP_CLI_SERVER_WORKERS=4`). Parallele `curl_multi`-Anfragen prüfen:
  - Start + Portal
  - Start + Start
  - Start + Sync
  - Aktion + Aktion
  - Ende + Flucht

  Danach wird gegen die Datenbank geprüft: genau ein Kampf, keine widersprüchliche Position, Belohnung höchstens einmal.

### 6.2 Combat Recovery

- **Lazy Auflösung:**
  - Jede Kampfanfrage löst abgelaufene Runden auf. Fehlende Aktionen gelten als „Aussetzen“.
  - Jede Weltanfrage eines Charakters mit `in_combat` prüft, ob sein Kampf verwaist oder ungültig ist.
  - Cron `combat:sweep` macht dasselbe für alle. Optional; das Spiel funktioniert auch ohne Cron.
- **Abwesenheit und Abbruch:** siehe Abschnitt 14.5 (ersetzt die frühere 3-Runden-/15-Minuten-Regel).
- **Ungültige Zustände:** etwa eine fehlende Sitzung, ein unbekannter Gegner oder Inhalte, die sich nicht mehr laden lassen. Sie führen zu `ABORTED` und einem Eintrag in `anti_cheat_events`, Typ `combat_invalid`, nur als Meldung.
- **Keine doppelte Auszahlung:** Belohnungen werden nur im Übergang zu `VICTORY` geschrieben, in derselben Transaktion. `combat_rewards(combat_id, character_id)` ist UNIQUE. Recovery schreibt nie Belohnungen.
- **Doppelte Requests:**
  - Jede schreibende Kampfanfrage trägt `Idempotency-Key`. `combat_actions.idempotency_key` ist UNIQUE, eine Wiederholung liefert die gespeicherte Antwort.
  - Zusätzlich gilt `expectedVersion`. Bei falscher Version kommt 409 `stale_state` mit dem aktuellen Zustand.
- **Fälle aus §01:**
  - Verbindungsabbruch, geschlossener Browser, abgebrochene Anfragen: Wiederverbindung über `GET combat/state` (8.6).
  - Serverfehler mitten in der Auflösung: Transaktion → Rollback, die nächste Anfrage löst neu auf.
  - Neustart: Es gibt keinen Speicherzustand außerhalb der Datenbank.

### 6.3 Kampfzonen serverseitig prüfen

`combat/start {spawnKey}` prüft:
- Karte des Charakters = Karte des Spawns.
- Distanz ≤ `CHALLENGE_RANGE` (1,9 Kacheln wie Sprechen, Server mit Toleranz 2,2).
- Zone: `minLevel`, `requiresFlag` (Questvoraussetzung, z. B. `tutorial.combat_done`).
- Charakter idle.
- Gegner verfügbar: Abklingzeit pro Charakter und Spawn nach einem Sieg (`character_spawn_cooldowns`, Standard 60 s **[Vorschlag]**; Trainingspuppe ohne Abklingzeit, Boss 10 min).
- Bei Fehlern kommen klare 4xx-Codes: `too_far`, `wrong_map`, `level_too_low`, `locked`, `cooldown`, `in_combat`.

### 6.4 Loading Recovery

- **Zeitlimits:** 15 s je Asset, 60 s gesamt **[Vorschlag]**.
- **Bei Fehlern:**
  - ein automatischer Wiederholungsversuch;
  - danach Ersatzgrafik für entbehrliche Assets (Props, Effekte), damit das Spiel weiterläuft;
  - für kritische Assets (Boden, eigene Figur, Arena) eine Fehlerseite mit „Erneut laden“, „Zum Hauptmenü“ und aufklappbaren „Technischen Details“.
- **Fehlerprotokoll:** `POST /api/v1/client-errors`, ratenbegrenzt, mit Asset-Schlüssel, Fehlerart, Viewport, Qualitätsprofil und Build-Version. Keine personenbezogenen Daten außer der Konto-ID der Sitzung. Gespeichert in `client_error_logs` mit 30 Tagen Aufbewahrung (Cron).
- Der Fortschrittsbalken zeigt echte Werte und hängt nie still.

### 6.5 Performance und Grafikprofile

- **Untersuchung der 11 fps (Stilles Archiv, 1920×1080, headless):**
  - Szenenprofil: Draw Calls, Anzahl Objekte, Partikel, Lichter, RenderTextures, Texturgrößen, Speicher.
  - Unsichtbare Objekte, DPR.
  - Audio-Hall in Ruhe.
- Die Ergebnisse kommen mit Messmethode in `docs/PERFORMANCE.md` (neu).
- **Drei Profile** ersetzen die bisherigen Stufen der Effekteinstellung:

  | | Niedrig | Hoch | Ultra |
  |---|---|---|---|
  | Auflösung | 0,75 × CSS-Pixel, DPR ≤ 1 | DPR ≤ 1,5 | DPR ≤ 2 |
  | Partikelbudget | 15 | 60 | 120 |
  | Dynamische Lichter | 0, statische Lichtpools in einer RenderTexture | ≤ 6 | alle |
  | Schatten | Blob | weich | weich und dynamisch |
  | Hintergrundanimation | aus | an | an |
  | Dekorative Kreaturen | aus | ≤ 2 | alle |
  | Audio-Hall | aus | leicht | voll |
  | Kampf | gekürzte Zauber-Choreografie | voll | voll + Zeitlupe/Shake |

  - Der Energiesparmodus wählt „Niedrig“ und kann nur sparsamer, nie aufwendiger werden.
  - „Reduzierte Bewegung“ entfernt Shake, Zeitlupe und schnelle Kamerafahrten, egal welches Profil gilt.
- **Automatik [Vorschlag]:** In den ersten 10 s einer Karte wird die Bildrate gemessen. Liegt der Median unter 28 fps, wird einmal ein Profil heruntergeschaltet und ein Hinweis gezeigt. Ein manuell gewähltes Profil wird nie automatisch geändert.
- **Ziele:**
  - Mindestens 30 fps auf geeigneten Mittelklasse-Smartphones und möglichst 60 fps auf starken Geräten.
  - Das lässt sich hier **nur simuliert oder headless** messen. Echte Gerätewerte bleiben „nicht gemessen“, bis jemand auf einem Gerät testet.
  - Eine Testseite `?perf=1` zeigt Bildrate und Profil, damit der Nutzer auf eigenen Geräten selbst messen kann.

---

## 7 · Paket 2 – Kampf-Engine (Server)

### 7.1 Datenmodell (Migration 0006, additiv)

- **`combat_sessions`:**
  - Spalten: `id`, `ref` (öffentliche UUID), `kind` (`pve`, `tutorial`, `boss`), `arena`, `status` (`active`, `victory`, `defeat`, `fled`, `aborted`), `phase`, `round`, `state_version`, `deadline_at`, `seed_enc`, `rules_version`, `content_hash`, `state` JSON (Kompaktzustand aller Teilnehmer), `created_at`, `updated_at`, `ended_at`.
  - Index `(status, updated_at)` für die Aufräumarbeit.
- **`combat_participants`:** `combat_id`, `slot` (0–7), `team` (`players`/`enemies`), `kind` (`character`/`enemy`/`summon`), `character_id` NULL, `enemy_key` NULL. Ausgelegt für bis zu 4 gegen n; M3 nutzt 1 gegen 1–3.
- **`combat_actions`:**
  - Spalten: `combat_id`, `round`, `slot`, `action` (`cast`/`pass`/`flee`), `card_instance`, `target_slot`, `idempotency_key`, `created_at`.
  - UNIQUE `(combat_id, round, slot)` und UNIQUE `idempotency_key`.
- **`combat_events`:** `combat_id`, `seq`, `round`, `type`, `payload` JSON. UNIQUE `(combat_id, seq)`. Das ist die Grundlage für Protokoll, Wiederverbindung und spätere GM-Inspektion bzw. Replay.
- **`combat_rewards`:** `combat_id`, `character_id` UNIQUE-Paar, `xp`, `gold`, `unlocks` JSON, `created_at`.
- **`character_wallet_ledger`:** `character_id`, `delta`, `reason`, `ref` UNIQUE, `created_at`. Das ist das Journal zu `character_wallets`; Gold entsteht nur zusammen mit einem Journaleintrag.
- **`character_spells`:** `character_id`, `spell_key`, `source`, `unlocked_at`. Freigeschaltete Zauber.
- **`character_spawn_cooldowns`:** `character_id`, `spawn_key`, `available_at`.
- **`client_error_logs`:** aus Paket 1, eigene Migration 0007.
- Die vorhandene Tabelle `character_combat_state` erhält `state_version` und `combat_id` (FK). Das ist additiv; bestehende Zeilen bleiben idle.

### 7.2 Zustandsmaschine (§06)

Die Phasen entsprechen der Direktive und werden in `combat_sessions.phase` gespeichert:

`INIT → ROUND_START → DRAW_CARDS → SELECT_ACTION ⇄ WAITING_FOR_ACTIONS → RESOLVE_ACTIONS → PLAY_ANIMATIONS → APPLY_END_ROUND_EFFECTS → CHECK_RESULT → NEXT_ROUND | VICTORY | DEFEAT | FLED | ABORTED`

- Der Server durchläuft `ROUND_START` bis `SELECT_ACTION` und `RESOLVE_ACTIONS` bis `CHECK_RESULT` jeweils innerhalb **einer** Anfrage.
- `PLAY_ANIMATIONS` ist eine Client-Phase. Der Server setzt `deadline_at` erst nach einer festen Abspielzugabe (`animationGraceMs`, aus der Ereignisliste geschätzt, max. 12 s), damit Animationen die 30-s-Entscheidungszeit nicht auffressen.
- Übergänge stehen in einer Tabelle im Code. Jeder unerlaubte Übergang wirft eine Exception, und jeder Übergang hat einen Test.
- Die Entscheidungszeit beträgt **30 s**, konfigurierbar in `shared/data/combat.json`.
- Bei Zeitüberschreitung ist die Standardaktion „Aussetzen“.

### 7.3 Ablauf einer Runde

1. **ROUND_START:** Statuseffekte mit Auslöser „Rundenbeginn“ ticken, in Prioritätsreihenfolge (7.6).
2. **Arcane Essence:** +Zuwachs (7.4).
3. **DRAW_CARDS:** Die Hand wird bis 5 Karten aufgefüllt **[Vorschlag; 5 passt auf 667 px Breite]**. Ein leerer Ziehstapel wird durch die gemischte Ablage ersetzt (Seed).
4. **Auswahl:** Der Spieler wählt Karte und Ziel, „Aussetzen“ oder „Flucht“. Die Auswahl bleibt im Client, bis der Spieler „Wirken“ drückt; erst das ist die verbindliche, unveränderliche Aktion der Runde (Abschnitt 14.4). Die KI wählt beim Rundenbeginn und speichert verdeckt.
5. **RESOLVE_ACTIONS:**
   - Reihenfolge nach Initiative: Grundwert je Teilnehmer + Kartentempo (schnell/normal/langsam), Gleichstand per Seed.
   - Jede Aktion wird gegen den **dann aktuellen** Zustand geprüft. Ein besiegtes Ziel ergibt einen Wechsel auf ein gültiges Ziel oder einen verpufften Zauber, als Regel dokumentiert.
6. **APPLY_END_ROUND_EFFECTS → CHECK_RESULT.**

**Ereignisse:**
`round_start`, `essence_gain`, `draw`, `cast`, `hit`, `miss`, `crit`, `damage`, `absorb`, `heal`, `status_add`, `status_tick`, `status_expire`, `reaction`, `summon`, `shield_break`, `phase_change`, `announce`, `defeat`, `flee`, `result`, `reward`.

### 7.4 Arcane Essence (§07) [Nutzer]

Alle Werte stehen in `shared/data/combat.json` **[Vorschlag]**:

| Wert | Standard |
|---|---|
| Startenergie | 2 |
| Zuwachs pro Runde | +1 (Runde 1 inklusive, also 3 verfügbar) |
| Maximum | 10 |
| Ansparen | ja, nicht verbrauchte Essenz bleibt |

- **Kosten:** 0–8 je Karte. Signaturzauber kosten 6–8, damit sich Ansparen lohnt.
- **Effekte:** `essence_gain` (+1/+2, gedeckelt) und `essence_drain` (Gegner-Effekt, nie unter 0).
- **Mana** ist ein zweiter Pool aus dem Charakterwert (`stats.json`):
  - Nur Signaturzauber und starke Heilungen kosten Mana.
  - Mana regeneriert im Kampf nicht und ist nach dem Kampf wieder voll **[Vorschlag; Dungeon-Pools ab M5]**.
- **Schutz:** Kosten stammen ausschließlich aus Serverinhalten; der Client sendet nur die `cardInstance`. Werte sind ganzzahlig, gedeckelt und nie negativ. Jeder Kostenabzug hat einen Test.

### 7.5 Karten und Deck (§08)

- **Die 24 Zauber** sind genau die 3 × 8 Schulzauber aus §09; es gibt keine weiteren Karten. Kristallschild (Frost) und Lebensfunke (Nature) sind zugleich die Akademie-Lehrkarten, die jeder Charakter nach dem Tutorial zusätzlich erhält; dazu kommt der Grundzauber der Partnerschule (Abschnitt 14.3). Grundlage für Assets und Kostenschätzung: 24 Illustrationen, 24 Choreografien, 48 Zauberklänge.
- **Ressourcenname:** „Arcane Essence“ (dt. Arkane Essenz) ersetzt „Arkane Energie“ aus `COMBAT_SYSTEM.md`; Feld `cost.essence`. In `BALANCING.md` steht „energie“ in der Budgetformel künftig für Essenz.
- **Handgröße 5** statt 6, „Karte verwerfen“ entfällt in M3 (eine Aktion pro Runde reicht auf dem kleinen Bildschirm; Verwerfen kommt mit dem Deckbuilder in M4 zurück, falls nötig).
- **Siegel und Bannkreise** bleiben als Statustypen erhalten: `sigil` (nächster passender Zauber stärker) gehört zur Schadensverstärkung, `ward` (Bannkreis gegen eine Schule) zur Elementarresistenz.
- **Inhalt:** `content/spells/*.json`, validiert. Felder:
  - `key`, `school`, `name`, `rarity` nach den Seltenheitsstufen aus `BALANCING.md` §4 (Grundzauber Gewöhnlich, zweiter Schulzauber Selten, Signaturzauber Legendär; der Seltenheitsbonus geht in die Budgetformel ein)
  - `cost {essence, mana}`, `accuracy`, `speed`, `target` (`enemy`, `self`, `all_enemies`, `ally`)
  - `effects[]` (Bausteine aus `COMBAT_SYSTEM.md` §7, erweitert um 7.6)
  - `tags[]`, `art`, `vfx`, `sfx`
- **Deck in M3** **[Vorschlag; Deckbuilder folgt in M4]**: feste Startdecks mit 12 Karten aus den freigeschalteten Zaubern des Charakters.
  - **Freischaltung:**
    - Stufe 1: Grundzauber der eigenen Schule.
    - Nach dem Kampftutorial: zusätzlich die Akademie-Lehrkarten **Kristallschild** (Schutz) und **Lebensfunke** (Heilung), damit jede Schule angreifen, schützen und heilen kann.
    - Stufe 2: zweiter Schulzauber.
    - Stufe 3: Signaturzauber.
  - **Zusammensetzung:** Signatur 1×, die übrigen Zauber gleichmäßig aufgefüllt.
  - Eine Deckzusammensetzung je Freischaltungsstand ist im Inhalt festgelegt und getestet.
- **Kartenbesitz:** Jede Karteninstanz hat eine serverseitig vergebene ID (`c-<n>`). Hand, Ziehstapel und Ablage existieren nur im Serverzustand; der Client bekommt nur seine eigene Hand und die Stapelgrößen.
- **Alle 24 Zauber sind nutzbar:**
  - Jede Schule erreicht ihre 3 Zauber über Stufe 1–3.
  - Stufe 3 ist mit den Belohnungen des Kampftutorials und weniger Kämpfe in der ersten Sitzung erreichbar **[Vorschlag: EP so bemessen, dass Stufe 3 nach etwa 5–6 Kämpfen erreicht ist]**.
  - Die Akzeptanz wird per Integrationstest je Zauber und per E2E-Test mit einem Charakter je Schule nachgewiesen.

### 7.6 Effekt-Engine (§12)

- **Definition:** Jeder Status ist ein Inhaltseintrag `content/statuses.json` mit `key`, Kategorie (Schaden, Heilung, Schutz, Kontrolle, Modifikator), Dauer, Stapelregel (`refresh`, `stack:n`, `max`, `ignore`), Priorität, Auslöser (`round_start`, `on_hit`, `on_cast`, `round_end`, `on_expire`), Rechenregel und Symbol.
- **Die 15 Effekte aus §12:** Verbrennung, Vergiftung, Regeneration, Schild, Schadensverstärkung, Schadensreduktion, Schwächung, Lebensraub, Betäubung (Aktion entfällt, danach eine Runde Immunität), Verlangsamung (Initiative −), Fluch, Reinigung, Kritischer Treffer (Krit-Chance +), Elementarresistenz, Elementare Verwundbarkeit.
- **Deterministische Reihenfolge:** Auslöser → Priorität → Slot → Einfügereihenfolge. Die Reihenfolge ist in `COMBAT_SYSTEM.md` dokumentiert und per Tabellentest geprüft.
- **Schleifenschutz:**
  - Effekte, die Effekte auslösen, tragen eine Tiefe; über Tiefe 2 wird abgebrochen.
  - Pro Aktion sind höchstens 32 Ereignisse erlaubt.
  - Reaktionen lösen keine Reaktionen aus.
- **Formeln** wie `COMBAT_SYSTEM.md` §8: ganzzahlig, mit Caps (Resistenz ≤ 60 %, Krit ≤ 50 %, additive Boni ≤ +150).

### 7.7 Elementarreaktionen und Schul-Kombinationsboni (§11) [Nutzer]

- **Reaktion:** Trifft ein Zauber der Schule X ein Ziel mit einem Status der Schule Y, und ist das Paar (X, Y) erlaubt, entsteht genau eine Reaktion. Der auslösende Status wird verbraucht.
- **Die vier Paare aus der Direktive:**

  | Reaktion | Paar | Wirkung |
  |---|---|---|
  | Wildfeuer | Inferno + Nature | Verbrennung springt auf alle Gegner über |
  | Kristallentladung | Frost + Tempest | Zusatzschaden + Betäubung, Chance per Seed |
  | Arkane Finsternis | Umbra + Celestial | Reinigt das Ziel von Buffs, Lebensraub |
  | Raumzeitbruch | Astral + Chronos | Alle Statusdauern des Ziels +1/−1 je nach Seite, plus Schaden |

  - Alle Werte stehen in `content/reactions.json`, andere Paare sind ausgeschlossen.
  - Gegner können Reaktionen auslösen und erleiden.
  - Schnittstelle `contributors[]` für spätere Kombiangriffe mehrerer Spieler (M6).
- **Schul-Kombinationsbonus („Resonanz“, `COMBAT_SYSTEM.md` §4):** Aufeinanderfolgende Zauber derselben Schule geben +8/+16/+24 %. In M3 zählt das pro Wirker; gruppenübergreifend ab M6.
- **Arena-Sternzeichen** entfallen **[Nutzer]**; `COMBAT_SYSTEM.md` §5 wird als „verschoben“ markiert.

### 7.8 Gegner-KI (§13) [Nutzer]

- **Dieselben Regeln wie für Spieler:** eigenes Deck, Hand, Essenz, Mana und Statuswerte, gleiche Validierung. Die KI kennt die Hand des Spielers nicht.
- **Profile in `content/enemies.json`:** `aggressive`, `defensive`, `healer`, `controller`, `charger` (spart Essenz), `phased` (wechselnde Phasen), `announcer` (kündigt Spezialangriff eine Runde vorher an; Ereignis `announce`).
- **Entscheidung:** Bewertung der gültigen Aktionen (Schaden, Überleben, Effektnutzen) plus Seed-Zufall innerhalb der besten 2.
- Ausnahmen von den Ressourcenregeln sind nur als dokumentierte Bossmechanik erlaubt (7.10).

### 7.9 Belohnungen, Sieg, Niederlage, Flucht

- **Sieg:** in derselben Transaktion EP, Gold mit Journaleintrag, Zauberfreischaltungen, Stufenaufstieg und Questflags. Die Belohnung entsteht genau einmal.
- **Niederlage [Nutzer: keine Verluste]:**
  - Rückkehr an einen sicheren Ort (Spawn `safe` der Karte, sonst Arena-Eingang) mit vollen LP und vollem Mana.
  - Kein Verlust von EP, Gold oder Fortschritt.
  - Die Gegner-Abklingzeit wird nicht gesetzt.
- **Flucht:** erlaubt außer im Tutorial. Gelingt sofort, gibt keine Belohnung, keine Strafe; Rückkehrposition wie beim Start.
- **Lebenspunkte [Vorschlag]:** werden in M3 nicht zwischen Kämpfen getragen. Jeder Kampf beginnt mit vollen LP und vollem Mana; danach sind beide wieder voll. Es gibt also keine neue LP-Spalte und keine Heilung außerhalb des Kampfes. Dauerhafte LP folgen frühestens mit den Dungeons (M5).
- **Werte:** in `content/enemies.json`, Abgleich in `BALANCING.md`. Die Wiederholung der Trainingspuppe gibt nur symbolische EP (Anti-Farm-Regel).

### 7.10 API (alle unter `/api/v1/combat`, Sitzung + CSRF + Ratenbegrenzung)

| Endpunkt | Zweck |
|---|---|
| `POST start {spawnKey}` | atomarer Start (6.1, 6.3) → Zustand + Ereignisse |
| `GET state?since=seq` | vollständiger eigener Zustand + Ereignisse seit `seq`; **rein lesend** (Abschnitt 14.4) |
| `POST resume {combatRef}` + `Idempotency-Key` | Wiederverbindung: holt abgelaufene Runden nach (begrenzt) und hebt eine Pause auf |
| `POST exchange {combatRef, round, expectedVersion, cardInstance}` + `Idempotency-Key` | Karte tauschen (Abschnitt 14.2) |
| `POST action {combatRef, round, expectedVersion, action, cardInstance?, targetSlot?}` + `Idempotency-Key` | Wahl der Runde; bei Solo-PvE sofortige Auflösung, wenn alle bestätigt haben |
| `POST flee {combatRef, expectedVersion}` + `Idempotency-Key` | Flucht |
| `POST tutorial/start` | Kampftutorial (eigene Sitzung `kind=tutorial`) |

- Fehlercodes wie in 6.3 sowie `stale_state`, `invalid_card`, `invalid_target`, `insufficient_essence`, `insufficient_mana`, `round_mismatch`, `not_in_combat`.
- Anti-Cheat-Meldungen (nur Meldung, keine automatischen Sperren): Karten nicht auf der Hand, Runden oder Versionen deutlich falsch, Reaktionszeiten unter 150 ms über mehrere Runden.
- **Polling:** Solo braucht keins, weil die Aktion die Antwort liefert. `GET state` dient Reconnect und Deadline. Der Mehrspieler-Pfad (M6) nutzt später dasselbe Endpunkt-Paar.
- **`bin/arcantis sim:combat`:** Tausende Kämpfe mit Seeds (Schule gegen Gegner), Ausgabe Siegquote und Rundenzahl. Wird für Balancing genutzt und belegt die Determinismus-Tests.

---

## 8 · Paket 3 – Arena, Karten, Zauberanimation, Assets

### 8.1 Cinematischer Übergang (§04)

1. Interaktion „Herausfordern“.
2. Serverstart (6.1). Erst nach Erfolg geht es weiter; bei einem Fehler kommt eine klare Meldung, die Welt bleibt.
3. Runenkreis unter der Figur.
4. Energiewelle.
5. Kamera-Zoom.
6. Welt dunkelt ab.
7. Die Arena blendet ein.
8. Teilnehmer gleiten auf ihre Positionen.
9. Banner „Runde 1“.

**Dauer:** etwa 2,2 s voll, 0,8 s kurz (Einstellung „Kurze Übergänge“), mit reduzierter Bewegung nur eine Blende.

**Vier Arena-Themen [Vorschlag]:**

| Arena | Gegner |
|---|---|
| Akademie-Trainingsarena | Puppe, Besen, Feuergeist |
| Bibliothek der Geheimnisse | Bücherwurm, Schattengeist |
| Verzauberter Innenhof | Frostling, Kristallwächter |
| Stilles Archiv | Runengolem, Boss |

Katakomben und Verbotener Garten bleiben bis Kapitel 1 (M5) versperrt; ihre Arenen folgen dann.

### 8.2 Arena (§05)

- **Phaser-`BattleScene`:**
  - Magischer Kampfkreis mit Runen (Shader oder RenderTexture), animierte Kristalle, Kampfpositionen für bis zu 4 gegen 4 (Layout-Tabelle).
  - Lebende Gegner (8.6), Elementarpartikel, dynamisches Licht je Profil.
  - Schwebende Schadens- und Heilzahlen, Schildblasen, Statussymbole über Köpfen.
- **Spielerfigur:** das bestehende Rig mit neuen Zustandsanimationen (Zauber wirken, Treffer, Sieg, Niederlage).

### 8.3 Mobile Kampf-UI (§18)

```
┌──────────────────────────────────────────────────────────────┐
│[Porträt] Name  Stufe 4          Runde 3 · 0:21   [Gegnerbild]│
│ LP ████████░░  MP ████░░        Gegnername  LP ███████░░ ⚑⚑  │
│                                                              │
│            ARENA (Figuren, Zauber, Zahlen)                   │
│                                                              │
│ ◆◆◆◆◇◇◇◇◇◇  [Karte][Karte][Karte][Karte][Karte]   [Wirken]   │
│ Stapel 7 · Ablage 2                         [Aussetzen][Flucht]│
└──────────────────────────────────────────────────────────────┘
```

- **Kartenhand:** fächerförmig, unten etwa 28 % der Höhe auf 667×375. Eine gewählte Karte hebt sich und wächst; die Detailansicht öffnet per langem Druck.
- Während der Auflösung fährt die Hand nach unten weg, damit Animationen frei bleiben.
- **Ziel wählen:** Antippen eines Gegners bzw. bei Selbstzaubern automatisch, mit Leuchtring.
- **Essenz:** 10 leuchtende Kristalle mit Auflade- und Verbrauchsanimation.
- **Kampfprotokoll:** per Knopf, als Seitenleiste.
- **Geprüfte Viewports (simuliert):** 667×375, 740×360, 844×390, 932×430, 1180×820, 1920×1080, zusätzlich Hochformat-Hinweis „Bitte quer halten“ (bereits vorhanden).

### 8.4 Zauberkarten (§08)

- **Eigener Rahmen** im Stil „Arkane Buchmalerei“:
  - SVG mit Goldfiligran und Seltenheitsgravur (gewöhnlich, selten, Signatur mit animiertem Schimmer).
  - Schulsymbol, Name, Essenzkosten als Kristalle, Mana, Wert, Kurztext, Zieltyp, Treffer-%, Effektsymbole.
- Die Illustration ist ein eigenes KI-Bild je Zauber (8.7).
- **Bewegung:**
  - Ziehen fliegt vom Stapel in die Hand.
  - Ungültige Karten werden entsättigt und mit Grund versehen, z. B. „2 Essenz fehlen“.
  - Kein gewöhnlicher HTML-Knopf als Karte; die Karte ist ein zugängliches Element mit Fokus- und Tastaturbedienung.

### 8.5 Zauberanimations-Engine (§10)

- **Datengetriebene Choreografien** `client/src/battle/vfx/*.json`. Schritte:
  - `rune_circle`, `camera_focus`, `camera_zoom`, `particles`, `projectile`, `beam`, `area`, `portal`, `summon` (Sprite + Bewegungsbahn + Auflösen), `ground_effect`, `shake`, `slowmo` (nur Darstellung), `flash`, `sfx`, `wait_for_event`, `hit_react`, `number`.
- Die Engine liest nur Ereignisse des Servers und verändert keine Werte.
- **Pflicht je Zauber:** eigene Choreografie. Kein Zauber unterscheidet sich nur in Farbe und Zahl.
- **Pflicht je Schule:** ein Signaturzauber mit Beschwörung:

  | Schule | Signaturzauber | Choreografie |
  |---|---|---|
  | Inferno | Ruf des Feuerwyrms | Runenkreis, Kamerafahrt, Portal, Wyrm brüllt, Flammenatem, Treffer, Zerfall in Glut |
  | Frost | Zorn des Frosttitans | Titan erhebt sich aus Eis |
  | Tempest | Auge des Sturms | Wirbel über der Arena |
  | Nature | Wächter des Weltenbaums | Baumwesen, Wurzelschild + Heilung |
  | Umbra | Fluch der Finsternis | Schattenhand aus dem Boden |
  | Celestial | Ruf des Sonnenphönix | Phönix, Lichtsturz |
  | Astral | Sternenkatastrophe | Sternenregen aus einem Riss |
  | Chronos | Zerbrochene Ewigkeit | Zifferblatt zerspringt, Zeitlupe |

- **Kürzbar:** Geschwindigkeit 1× / 2× / „Kurz“ in den Einstellungen. Im Profil „Niedrig“ laufen gekürzte Varianten.

### 8.6 Lebendige Gegner

KI liefert keine konsistenten Animationsframes (Erfahrung aus M2). Deshalb **[Vorschlag]**:
- **Pro Gegner** ein hochwertiges KI-Bild, freigestellt und in 3–6 Teile zerlegt (Körper, Kopf, Arme/Flügel, Aura).
- **Animation in Phaser über Teile:**
  - Atmen und Schweben.
  - Ausholen, Angriff, Treffer-Zucken, Zerfall.
  - Shader: Glühen, Verzerrung, Auflösen.
- **Optionale Pose-Varianten** (Angriff, Treffer) nur, wenn eine Probe stilgleich gelingt.

**Probe-Gate wie in M2:** Zuerst ein Gegner + ein Signaturzauber + eine Karte. Erst wenn das überzeugt, folgt die Serie; sonst kommt eine Rückfrage an den Nutzer.

**Solange Assets fehlen:** Engine, Choreografien und UI werden mit eigenem prozeduralem Material gebaut (Phaser-Partikel, Shader, SVG-Rahmen), damit Pakete 3 und 4 nicht warten. Was noch Platzhalter ist, steht in KNOWN_ISSUES. M3 wird erst abgeschlossen, wenn die finalen Assets eingebaut sind. Wird die Kostenfreigabe für Klang abgelehnt, bleibt der vorhandene prozedurale WebAudio-Klang, und ich frage nach, bevor M3 so abgeschlossen wird.

### 8.7 Asset-Produktion [Nutzer: Figma für Grafik, ForgeGUI für Klang]

| Asset | Anzahl | Werkzeug |
|---|---|---|
| Kartenillustrationen | 24 | Figma `generate_image` |
| Gegner (zerlegbar) | 9 | Figma |
| Beschwörungen (Wyrm, Titan, Sturmauge, Weltenbaum-Wächter, Schattenhand, Phönix, Sternenriss, Zifferblatt) | 8 | Figma |
| Arena-Hintergründe | 4 | Figma |
| Effekttexturen (Flammenzungen, Eissplitter, Blitzäste, Blätter, Rauch, Lichtstrahlen, Sternenstaub, Zahnräder) | etwa 12 | Figma, danach im Code getönt |
| Gegnerporträts | 9 | Ausschnitt aus den Gegnerbildern, keine neue Generierung |
| Zauberklänge (Wirken + Treffer) | 24 × 2 = 48 | ForgeGUI `generation_sound_effect` |
| Gegnerklänge (Angriff, Treffer, Niederlage) | 9 × 3 = 27 | ForgeGUI |
| UI- und Kampfklänge (Ziehen, Wählen, Bestätigen, Kristall laden/verbrauchen, Reaktion ×4, Sieg, Niederlage, Stufenaufstieg, Übergang) | etwa 15 | ForgeGUI |
| Musik (Kampfthema, Bossthema, Sieg-Fanfare, Niederlage-Stück, Tutorial-Thema) | 5 | ForgeGUI `generation_music` |

- **Mit Ausschuss geplant:** etwa 70 Bildgenerierungen, etwa 110 Klanggenerierungen, etwa 8 Musikgenerierungen.
- **Bestehender Stilrahmen:** Stil-Prompt aus `ART_DIRECTION.md`, dieselbe Pipeline (`tools/assets`, WebP, Atlas).
- **Ladeumfang:** Kampf-Assets werden erst beim ersten Kampf geladen, pro Arena gebündelt, mit Ladeanzeige und 6.4-Recovery.

---

## 9 · Paket 4 – Gegner, Boss, Tutorial, Abschluss

### 9.1 Gegner (§14)

| Gegner | Ort | KI-Profil | Besonderheit |
|---|---|---|---|
| Arkane Trainingspuppe | Trainingsarena | defensiv, schwach | Tutorial, keine Abklingzeit |
| Verzauberter Besen | Trainingsarena | aggressiv, schnell | hohe Initiative |
| Entlaufener Feuergeist | Trainingsarena | aggressiv | Verbrennung, Ziel für Wildfeuer |
| Magischer Bücherwurm | Bibliothek | Kontrolle | Verlangsamung, Essenzentzug |
| Schattengeist | Bibliothek | Kontrolle | Fluch, Lebensraub |
| Frostling | Innenhof (Platz) | defensiv | Schild, Kälte für Kristallentladung |
| Kristallwächter | Innenhof | Heiler/Schild | schützt Verbündete |
| Runengolem | Stilles Archiv | Energieaufbau, angekündigter Schlag | spart Essenz für schwere Angriffe |

Platzierung als `enemy_spawn`-Objekte in den vorhandenen Karten (Distanzprüfung, keine Portale oder Wanderbereiche, Placement-Test wie in M2).

### 9.2 Boss: The Forgotten Guardian [Nutzer: 3 Phasen]

- **Ort:** tief im Stillen Archiv; erreichbar nach dem Fund des Archivs.
- **Voraussetzungen:** Stufe ≥ 3 und Kampftutorial abgeschlossen **[Vorschlag]**.
- **Phase 1 „Versiegelt“ (100–70 % LP):** Runenschild absorbiert Schaden einer Schule, die jede Runde wechselt und angezeigt wird. Spieler müssen Schulen oder Statuseffekte geschickt wählen.
- **Phase 2 „Erwacht“ (70–35 %):** Beschwört 2 Arkane Kristalle als eigene Teilnehmer. Solange sie stehen, erhält der Wächter +25 % Schaden und Regeneration. Ziele wählen wird zur Entscheidung.
- **Phase 3 „Zorn des Archivs“ (< 35 %):** Kündigt alle 2 Runden „Urteil der Ewigkeit“ eine Runde vorher an (sichtbarer Zähler). Schild oder Heilung zur richtigen Zeit entscheidet.
- **Dokumentierte Bossmechanik:** Die Phasenwechsel geben je +3 Essenz.
- **Inszenierung:**
  - Cinematische Vorstellung beim Start (Erwachen aus dem Regal, Titelband).
  - Eigenes Bossthema.
  - Phasenwechsel-Animation, individuelle Niederlage (zerfällt zu Buchseiten).
- **Besondere Belohnung beim ersten Sieg [Vorschlag]:**
  - Große EP- und Goldsumme.
  - Questflag `guardian_defeated`.
  - Zweite Kopie des eigenen Signaturzaubers im Deck.
  - Ohne Inventar gibt es keinen Gegenstand. Wiederholungen geben die normale Belohnung, die Erstbelohnung genau einmal (UNIQUE-Flag).

### 9.3 Kampftutorial (§15) [Nutzer: wiederholbar]

- **Einstieg:** Nach dem bisherigen Tutorial (Rätsel gelöst) setzt die Quest „Die erste Prüfung“ ein: Vaelorian schickt den Spieler in die Trainingsarena.
- **Ablauf:** Tutorial-Kampf gegen die Trainingspuppe mit festem Lehrdeck: Grundzauber der eigenen Schule, Kristallschild, Lebensfunke und der eigene Signaturzauber als Leihkarte (nur in diesem Kampf). Inferno-Schüler haben damit Glutfunke, Frost-Schüler Eissplitter usw. Schritte mit interaktiven Hinweisen (Pfeil, Puls, ein Satz):
  1. Karte wählen.
  2. Ziel wählen.
  3. Essenz verstehen.
  4. Angreifen.
  5. Schützen (die Puppe kündigt einen Schlag an).
  6. Heilen.
  7. Essenz ansparen (eine Runde aussetzen).
  8. Signaturzauber.
  9. Sieg.
- Die Puppe verhält sich skriptgesteuert, aber regelkonform: gleiche Engine, die KI folgt einem Lehrskript.
- **Wiederholbar:** EP, Gold und Freischaltungen gibt es genau einmal (UNIQUE-Belohnung + Flag `tutorial.combat_done`); jede Wiederholung zeigt „Bereits abgeschlossen – keine erneute Belohnung“.
- Überspringen ist erlaubt (setzt das Flag, gibt die Lehrkarten, keine EP). Abschluss und Überspringen laufen atomar über denselben Meilenstein-Schlüssel (Abschnitt 14.8).

### 9.4 Sieg- und Niederlagenbildschirm (§16)

- **Sieg:**
  - Siegesbanner.
  - Danach nacheinander enthüllt: EP mit laufender Leiste, Gold, freigeschaltete Zauber (Karte fliegt ein), Questfortschritt, Kampfstatistik (Runden, Schaden, Heilung, Krits, Reaktionen).
  - Bereich „Gegenstände“ entfällt, bis M4 Inventar bringt.
- **Stufenaufstieg:** Lichtstrahl, animierte Stufenzahl, eigener Klang, Übersicht der Freischaltungen.
- **Niederlage:** atmosphärischer Bildschirm, Erklärung („Du wirst ohne Verlust in Sicherheit gebracht“), Knopf „Zurück zur Akademie“.

### 9.5 Kampfprotokoll (§17)

- Ein Klientenpanel aus `combat_events` mit Runde, Wirker, Zauber, Schaden, Heilung, Absorption, Krit, Effekten, Reaktionen und Gegneraktionen.
- **Vorbereitung für GM-Inspektion und Replay:**
  - Ein lesender Dienst `CombatInspector` gibt Ereignisse und Zustände wieder, schreibt aber nie.
  - Kein öffentlicher Endpunkt in M3; Freischaltung über eine Berechtigung in M7.

### 9.6 Hetzner-Staging-Paket (§20)

- **`npm run release`:** sauberer Build und Paket `dist/arcantis-0.4.0-m3.zip` mit Inhalt:
  - Client-Build, `backend/` ohne Dev-Pakete, `content/`, `database/`, `bin/`, `config/config.example.php`, `docs/DEPLOYMENT.md`.
  - **Ohne** Secrets, Tests oder `node_modules`.
- **`bin/arcantis doctor`:** prüft zusätzlich MySQL/MariaDB-Version und `max_execution_time`.
- **Keine Installation auf echten Servern** ohne Zugangsdaten und Freigabe.
- **MySQL 8:** Versuch, MySQL 8 als Zweitinstanz im Container (eigener Port, aus Tarball) zu starten und die Migrationen und Integrationstests dagegen laufen zu lassen. Gelingt das nicht, steht es ehrlich in KNOWN_ISSUES.

### 9.7 Tests (§21)

- **Bestand:** 334 Tests bleiben grün.
- **PHPUnit, Einheit:** Formeln, Bausteine, Statusreihenfolge, Reaktionen, Schleifenschutz, KI-Profile, Bossphasen, Deckbau, Ziehen/Mischen deterministisch.
- **PHPUnit, Integration:**
  - Start, Ende, Flucht, Niederlage, Timeout, Reconnect `since`.
  - Doppelte `Idempotency-Key`, falsche Version, Runde, Karte und Ziel, Essenz-/Mana-Manipulation.
  - Belohnung genau einmal (auch parallel), Recovery ohne Belohnung.
  - IDOR (fremder Kampf), Zonenregeln, Abklingzeit.
- **Parallelität:** mehrere PHP-Arbeitsprozesse, siehe 6.1.
- **`sim:combat`:** derselbe Seed ergibt dasselbe Ergebnis. PvE-Zielwerte **[Vorschlag]**, je Schule mit dem Startdeck der passenden Stufe und einer einfachen Spielstrategie simuliert:
  - Standardgegner auf Gebietsstufe: Siegquote 75–95 %, 3–7 Runden.
  - Boss mit Stufe 3: 35–65 %, 8–14 Runden (er soll Taktik verlangen, aber schlagbar sein).
  - Spanne zwischen bester und schlechtester Schule je Gegner ≤ 15 Prozentpunkte.
  - Die 58-%-Grenze aus BALANCING §5 bleibt für Schule gegen Schule (PvP, M9) und wird in M3 nur informativ gemessen.
- **Vitest:** Kartenhand-Layout, Choreografie-Parser, Ereignis-Abspieler (ohne Wertlogik), Profil-Logik, Lade-Recovery.
- **Playwright:** vom Betreten der Akademie bis zum ersten gewonnenen Duell (Tutorial), ein normaler Kampf je Arena, Boss (mit Test-Seed), Niederlage, Flucht, Reconnect mitten im Kampf, Ladefehler, alle sechs Viewports.
- **Visuelle Reviews:** echte Screenshots je Arena, Signaturzauber, Sieg/Niederlage.
- **Fehlende Testmöglichkeiten** (echte Geräte, Hetzner, Klang nach Gehör) werden ausdrücklich dokumentiert.

### 9.8 Doku und Abschluss

- **Aktualisiert:** CHANGELOG, PROGRESS (§22 wörtlich mit Belegen), KNOWN_ISSUES, COMBAT_SYSTEM, BALANCING, SECURITY, ANTI_CHEAT, API, DATABASE, TESTING, DEPLOYMENT, ASSET_LICENSES, ARCHITECTURE.
- **Neu:** PERFORMANCE.
- **Entwicklungsbericht:** wird am Ende geschrieben und enthält Funktionen, Tests, Sicherheitsprüfung, Messungen, Plattformen, Entscheidungen, Screenshots, Commits und Empfehlungen für M4.

---

## 10 · Abnahme

Die 22 Bedingungen aus §22 der Direktive gelten wörtlich und stehen am Ende in PROGRESS mit Beleg. Wortlaut:

> M3 darf erst abgeschlossen werden, wenn:
> 1. Die bekannte Race Condition aus M2 geschlossen und getestet ist.
> 2. Spieler Gegner tatsächlich herausfordern können.
> 3. Der Übergang in die Kampfarena funktioniert.
> 4. Das rundenbasierte Kampfsystem vollständig funktioniert.
> 5. Mindestens 24 Zaubersprüche tatsächlich nutzbar sind.
> 6. Jede Magieschule mindestens einen spektakulären Signaturzauber besitzt.
> 7. Kartenziehen und Deckvalidierung funktionieren.
> 8. Gegner eigenständige Entscheidungen treffen.
> 9. Statuseffekte zuverlässig funktionieren.
> 10. Der erste Boss vollständig besiegbar ist.
> 11. Das Kampftutorial abgeschlossen werden kann.
> 12. Sieg und Niederlage vollständig funktionieren.
> 13. Belohnungen ausschließlich serverseitig vergeben werden.
> 14. Kampfbelohnungen nicht dupliziert werden können.
> 15. Wiederverbindungen funktionieren.
> 16. Festhängende Kämpfe sicher aufgelöst werden können.
> 17. Mobile Viewports getestet wurden.
> 18. Keine kritischen Sicherheitsprobleme bestehen.
> 19. Die bisherigen Tests weiterhin bestehen.
> 20. Alle neuen relevanten Tests bestehen.
> 21. Die bekannten Performance-Probleme untersucht und dokumentiert wurden.
> 22. Die Dokumentation vollständig aktualisiert wurde.

Insbesondere:
- Nr. 17 „Mobile Viewports getestet“ = simuliert, echte Geräte separat ausgewiesen.
- Nr. 21 „Performance untersucht und dokumentiert“ = PERFORMANCE.md mit Messmethode.

## 11 · Risiken

| Risiko | Gegenmaßnahme |
|---|---|
| KI-Gegner wirken steif | Teile-Rig + Shader + Probe-Gate |
| Zu viele Assets für mobile Ladezeit | Laden pro Arena, WebP, Atlanten, Budget je Arena ≤ 3 MB |
| Bezahlte Generierung teurer als geschätzt | Pilot vor Serie, Freigabe je Charge |
| Shared-Hosting-Last durch Kampfanfragen | eine Anfrage pro Runde, kurze Transaktionen, kein Polling im Solo-Kampf |
| Umfang | vier Pakete mit eigener Abnahme; Funktion vor Menge |

## 12 · Dem Umsetzenden überlassen

- Genaue Zahlenwerte für Zauber, Gegner und EP, solange BALANCING-Leitplanken und Simulation eingehalten werden.
- Choreografie-Details, Shader, Layout-Feinheiten, Texte der Hinweise und Gegner.
- Interne Klassenstruktur.

## 13 · Kosten und Lizenzen der Asset-Generierung (vor jeder bezahlten Generierung)

### ForgeGUI, geprüft am 16.12.2026

Quellen: forgegui.com/plans, forgegui.com/terms.

- **Free-Tarif:** 10.000 Credits pro Monat, **nur Bildgenerierung**, **keine kommerziellen Nutzungsrechte**. Kostenlose Generierungen können standardmäßig im öffentlichen ForgeGUI-Asset-Katalog veröffentlicht werden. Für Klang und Musik ist das ungeeignet.
- **Creator:** 22 $/Monat bzw. 18 $/Monat bei jährlicher Zahlung, 150.000 Credits/Monat, „Commercial License“, ohne Wasserzeichen. Bezahlte Generierungen bleiben privat. Pro und Studio bieten mehr Credits.
- **Lücken in den Nutzungsbedingungen:**
  - Sie regeln nicht ausdrücklich, wem die Ausgaben gehören; die kommerzielle Lizenz steht nur auf der Tarifseite.
  - Ob KI-Audio urheberrechtlich schutzfähig ist, ist ungeklärt.
  - Beides wird in `ASSET_LICENSES.md` vermerkt.
- **Preis pro Generierung:** Ein Credit-Preis pro Soundeffekt oder Musikstück wird weder auf den Seiten noch über die Werkzeug-Schnittstelle angezeigt. Er lässt sich nur durch eine Probe-Generierung und den Kontostand ermitteln.

### Vorgehen [Vorschlag]

1. Der Nutzer bestätigt, dass sein ForgeGUI-Konto mindestens den Creator-Tarif hat (Klang + kommerzielle Lizenz).
2. **Pilot (Freigabe nötig):** 1 Soundeffekt (2 s) + 1 Musikstück (60 s). Der Verbrauch wird am Kontostand abgelesen.
3. Hochrechnung auf etwa 110 Soundeffekte + 8 Musikgenerierungen, vorgelegt mit Zahl.
4. **Serie nur nach Freigabe**, in Chargen je Arbeitspaket.

### Figma

- Bildgenerierung über das KI-Kontingent des Figma-Plans des Nutzers; wie in M1/M2 genutzt.
- Ein Preis pro Bild ist über das Werkzeug nicht sichtbar.
- Herkunft und Prompt jedes Bilds stehen in `ASSET_LICENSES.md`.
- Der Urheberrechtsstatus KI-generierter Bilder ist weiterhin ungeklärt (KNOWN_ISSUES #5).

---

## 14 · Verbindliche Ergänzungen der Freigabe (17.12.2026)

Der Nutzer hat das Dokument mit diesen Ergänzungen freigegeben. Wo sie früheren Abschnitten widersprechen, gelten sie. Markierung **[Nutzer]** = Vorgabe, **[Umsetzung]** = meine Ausgestaltung dieser Vorgabe.

### 14.1 Zauberübersicht vor der Engine [Nutzer]

Vor dem Bau der Kampf-Engine (erste Aufgabe von Paket 2) entsteht eine vollständige Tabelle aller 24 Zauber mit Schaden, Heilung, Essenz- und Manakosten, Trefferchance, Tempo, Effekten, Effektdauer, Zieltyp, Freischaltstufe, Seltenheit und taktischem Zweck. Sie steht in `BALANCING.md` und identisch in `content/spells/*.json` (ein Test vergleicht beide). Jede Schule hat eine eigene Stärke und muss alle regulären M3-Inhalte (8 Gegner, Boss, Tutorial) schaffen; `sim:combat` belegt das je Schule.

### 14.2 Karten tauschen [Nutzer: kontrolliert, ressourcenneutral, begrenzt]

[Umsetzung]
- „Karte tauschen“: Vor der Aktion einer Runde darf der Spieler **eine** Handkarte unter den Ziehstapel legen und die oberste Karte ziehen. Das verbraucht nicht die Aktion der Runde.
- Höchstens **1× pro Runde** und **3× pro Kampf** (konfigurierbar in `combat.json`). Kein Essenz-, Mana- oder Kartengewinn; die Handgröße bleibt gleich.
- Zusätzlich: Hat der Spieler zu Rundenbeginn keine einzige spielbare Karte, wird automatisch eine Karte mit Kosten ≤ verfügbarer Essenz nachgezogen, falls der Stapel eine enthält (Schutz vor dauerhaft toter Hand, ebenfalls ressourcenneutral, Ereignis `mercy_draw`).
- Serverseitig geprüft, idempotent, im Protokoll sichtbar.

### 14.3 Elementarreaktionen solo erreichbar [Nutzer]

[Umsetzung] Die vier Reaktionspaare teilen die acht Schulen genau in Partnerschulen auf: Inferno↔Nature, Frost↔Tempest, Umbra↔Celestial, Astral↔Chronos.
- Jeder Charakter erhält nach dem Tutorial den **Grundzauber seiner Partnerschule** als dritte Akademiekarte. So kann jeder Spieler „seine“ Reaktion allein auslösen (eigener Zauber legt Status, Partnerzauber löst aus, oder umgekehrt).
- Zusätzlich tragen passende Gegner auslösbare Zustände (Feuergeist brennt dauerhaft → Wildfeuer mit Nature; Frostling ist unterkühlt → Kristallentladung mit Tempest; Schattengeist trägt Umbra-Schleier → Arkane Finsternis mit Celestial; Runengolem trägt Zeitrunen → Raumzeitbruch mit Astral).
- Test: je Reaktion ein vollständiger, per Seed reproduzierbarer Kampf vom Start bis zum Sieg, in dem die Reaktion nachweislich auftritt (Integrationstest gegen die echte API + ein Playwright-Lauf).

### 14.4 Serverautorität: Idempotenz, Bestätigung, Leseanfragen [Nutzer]

- **Sperrreihenfolge** überall gleich: `character_combat_state` → `character_positions` → `combat_sessions` → `combat_participants`/Belohnungstabellen. Eine zentrale Helferklasse erzwingt sie; ein Test prüft, dass alle schreibenden Kampf- und Weltpfade sie nutzen.
- **Idempotenz für alle schreibenden Kampfendpunkte inklusive `start`, `tutorial/start`, `tutorial/skip`, `resume`, `exchange`, `action`, `flee`.** Tabelle `combat_idempotency`: Schlüssel, Charakter, Endpunkt, SHA-256 des kanonischen Request-Inhalts, gespeicherte Antwort (Status + Body), Ablauf 24 h. UNIQUE `(character_id, idem_key)`.
  - Gleicher Schlüssel, gleicher Charakter, gleicher Endpunkt und gleicher Inhalt → exakt die gespeicherte Antwort, keine zweite Wirkung.
  - Gleicher Schlüssel mit anderem Inhalt oder Endpunkt → 422 `idempotency_conflict`, keine Wirkung.
  - Schlüssel anderer Charaktere sind unsichtbar (kein Informationsleck).
  - Der Eintrag wird in derselben Transaktion wie die Wirkung geschrieben.
- **Auswahl vs. Bestätigung (Auflösung des Widerspruchs):** Karte und Ziel wählen ist reine Client-Darstellung ohne Serveraufruf. „Wirken“, „Aussetzen“ und „Flucht“ sind die **eine verbindliche Aktion pro Runde**; danach gibt es keine Änderung. Im Solo-Kampf löst diese Bestätigung die Runde sofort auf. Die frühere Formulierung „bis zum Ende der Frist änderbar“ entfällt; Mehrspieler (M6) übernimmt dieselbe Regel (wer bestätigt hat, wartet).
- **Leseanfragen ändern nichts.** `GET combat/state` und `GET world/state` schreiben keinen Kampfzustand. Abgelaufene Fristen werden in der Antwort nur angezeigt; nachgeholt wird ausschließlich durch schreibende Anfragen (`resume`, `action`, `flee`, `exchange`) oder den Cron-Lauf.
- **Parallelitätstests** mit mehreren echten Datenbankverbindungen: PHP-Testserver mit mehreren Arbeitsprozessen plus `curl_multi`, ergänzt durch PHPUnit-Tests mit zwei PDO-Verbindungen, die Sperren gegeneinander halten.

### 14.5 Recovery: Abwesenheit ist kein Abbruch [Nutzer]

[Umsetzung] Unterschiedene Fälle:

| Fall | Erkennung | Folge |
|---|---|---|
| Reguläre Wiederverbindung | Anfrage nach Abbruch, Kampf aktiv | Zustand + Ereignisse seit `seq`, weiterspielen |
| Abgelaufene Entscheidungsfrist | `deadline_at` überschritten | diese Runde gilt als „Aussetzen“, Gegner handelt |
| Inaktivität | 2 Fristen in Folge ohne Spieleraktion | Kampf wird **pausiert** (`paused`): keine weiteren Runden ohne Spieler, keine Niederlage durch Abwesenheit; `resume` setzt fort, neue Frist |
| Lange Abwesenheit | 24 h pausiert **[konfigurierbar]** | `ABORTED` ohne Belohnung und ohne Verlust, Charakter frei |
| Beschädigter Zustand | Validierung beim Laden schlägt fehl | `ABORTED`, Meldung `combat_invalid`, Charakter frei |
| Niederlage | eigene LP 0 bei `CHECK_RESULT` | `DEFEAT` nach 7.9 |
| Technisch notwendiger Abbruch | Inhalte nicht mehr ladbar, Wartung, GM-Befehl (später) | `ABORTED`, Protokolleintrag |

- Pro Anfrage werden höchstens **2 Runden** nachgeholt (danach ist der Kampf ohnehin pausiert); der Cron-Lauf verarbeitet höchstens 50 Kämpfe pro Durchgang. Keine lange Verarbeitung auf Shared Hosting.
- App-Wechsel, Netzabbruch, kurzes Schließen: Der Client sendet beim Zurückkehren `resume`; ein kurzer Abbruch kostet höchstens die laufende Runde.
- Recovery schreibt nie Belohnungen (Code-Pfad ohne Zugriff auf den Belohnungsdienst, per Test belegt).

### 14.6 The Forgotten Guardian: Sonderfälle [Nutzer]

[Umsetzung]
- **Phasenschwellen:** Schaden, der eine Phasenschwelle überschreitet, endet an der Schwelle; der Überschuss verfällt, die Phase wechselt. Jede Phase wird also erlebt, ein Sofortsieg durch einen Riesentreffer ist ausgeschlossen. Mehrere Schwellen in einem Treffer sind damit unmöglich.
- **Einmalige Übergänge:** Phasen-Flags im Kampfzustand, jeder Übergang genau einmal; die +3 Essenz gibt es nur beim Übergang.
- **Niederlage während des Phasenwechsels:** `CHECK_RESULT` prüft zuerst den Spieler. Fällt er in derselben Runde, endet der Kampf als `DEFEAT`; der Phasenwechsel verfällt mit dem Kampf, es gibt keine Belohnung und keinen Fortschritt außerhalb des Kampfes.
- **Keine Immunität:** Der Runenschild der Phase 1 absorbiert 75 % (nicht 100 %) des Schadens der angezeigten Schule. Jede Schule hat über ihre Akademiekarten (Frost, Nature, Partnerschule) und Statusschaden (Verbrennung, Gift, Fluch zählen ohne Schule) eine Ausweichmöglichkeit. Die Simulation prüft die Siegquote jeder Schule gegen den Boss (Zielbereich aus 9.7).
- **Hinweise:** Schildschule als großes Symbol am Boss, angekündigter Angriff mit Rundenzähler, Kristalle mit Verbindungsstrahl zum Boss, Phasenwechsel mit kurzem Zwischenspiel.

### 14.7 Spielgefühl [Nutzer]

Signaturzauber bestehen nicht nur aus Partikeln: jeder braucht eine eigene Beschwörung (KI-Bild, zerlegt und animiert), Kamerafahrt, Licht, abgestimmten Klang und Trefferreaktion. Der Qualitätsmaßstab ist ein eigenständiges kommerzielles Fantasy-Handyspiel; das Probe-Gate (8.6) wird an diesem Maßstab bewertet und dem Nutzer mit Screenshots und Video-Frames vorgelegt.

### 14.8 Tutorial und Erstbelohnungen [Nutzer]

- Tabelle `character_milestones` (`character_id`, `milestone_key`, UNIQUE-Paar, `source`, `created_at`). Tutorial-Abschluss und -Überspringen schreiben `tutorial.combat` in derselben Transaktion wie die Belohnung bzw. Freischaltung; ein zweiter Versuch scheitert an UNIQUE und gibt nichts.
- Erstsieg über den Guardian: `boss.forgotten_guardian.first` ebenso. Parallel ausgelöste Siege werden in Tests nachgestellt.

### 14.9 Assets und Audio [Nutzer]

- Figma für Grafik: freigegeben.
- ForgeGUI: grundsätzlich genehmigt, **aber kein Abo und keine Generierung ohne gesonderte Freigabe**. Bis dahin entsteht eine vollständig lokale Audio-Alternative (prozedurales WebAudio für alle Zauber-, Gegner- und UI-Klänge sowie Kampf- und Bossmusik), die auch dauerhaft genügt, falls ForgeGUI nicht kommt.
- Herkunft und Lizenz jedes Assets in `ASSET_LICENSES.md`.

### 14.10 Staging-Paket für das eigene iPhone [Nutzer]

Nach M3 entsteht ein vollständiges Hetzner-Staging-Paket mit Schritt-für-Schritt-Anleitungen (Installation, Aktualisierung, Datenbankmigration, Sicherung und Wiederherstellung) in `docs/DEPLOYMENT.md`, verständlich ohne Entwicklerwissen. Keine produktive Installation ohne Zustimmung. PR #1 bleibt offen. Nach jedem Paket ein vollständiges Review.
