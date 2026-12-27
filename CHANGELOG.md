# Changelog

Format angelehnt an „Keep a Changelog“. Versionen folgen den Meilensteinen.

## Unveröffentlicht – M3-C „The Spectacle of Magic“ (Kampf-Client, 27.12.2026)

Aus der Server-Engine wird ein spielbarer, inszenierter Kampf im Browser. Die Version bleibt 0.3.0-m2q (0.4.0-m3 folgt am Ende von M3). Abschlussbericht: `docs/reviews/2026-12-M3C-final.md`. **Alle Browserprüfungen sind Emulation (Playwright, Headless-Chromium), nichts wurde auf echten Geräten geprüft.**

### Hinzugefügt
- Server-Restpunkte (Teil A): Notausgang `POST /api/v1/combat/abandon` nur für vom Server als beschädigt erkannte Kämpfe (E2), Fehlerpolitik beim Speichern (`combat_invalid` statt `500`), Ereignisse `status_resist` und `announce_cancel`, ausstehende Belohnung nach einem Cron-Sieg (E1, genau einmal bei der nächsten eigenen Anfrage), Kartendefinitionen `cards` aus dem Kampf-Snapshot, elementare Gegnerangriffe mit wirksamen Resistenzen
- Migration 0008 `combat_recovery_flags` (`combat_sessions.engine_error`, `reward_pending`) und 0009 `combat_reward_pending_index`
- Kampf-Client: Arena-Szene im selben Spiel wie die Welt, Übergang Welt→Arena (2,2 s / kurz 0,8 s / Blende), Kartenhand mit Zielwahl, Wirken/Aussetzen/Tauschen/Flucht, Rundentimer, Essenz, Kampfleiste mit Statussymbolen, schwebende Rückmeldungen mit zugänglichem DOM-Spiegel
- Datengetriebene Choreografien: eigene Choreografie für alle 24 Zauber (acht Signaturzauber mit Beschwörung bzw. eigenem Zeichenmodul), vier Elementarreaktionen, Urteil des Bosses; Grafikprofile Niedrig/Hoch/Ultra, „Kurze Animationen“, „Reduzierte Bewegung“, Geschwindigkeit 1×/2×/Kurz
- Vier gemalte Arenen (Trainingsarena, Bibliothek der Geheimnisse, Verzauberter Innenhof, Stilles Archiv), 24 Kartenillustrationen, acht gemalte Gegner und der Arkane Kristall als Teile-Rigs mit acht Animationen, sechs gemalte Beschwörungen, fünf Effekttexturen (Figma `generate_image`, Herkunft in `ASSET_LICENSES.md`)
- Boss „The Forgotten Guardian“ inszeniert (Erwachen, Runenschild, Kristalle, Zwischenspiele, Urteilszähler, Zerfall) – **nur über die Test-Inhaltswurzel erreichbar** (E3), in der Welt erst mit M3-D
- Die sieben regulären Gegner stehen in der Welt (Trainingsarena, Bibliothek, Akademieplatz) mit Herausfordern, Abklingzeit und Rückkehr an die Serverposition; Sieg-, Niederlagen- und Belohnungsbildschirm (`rewards.progress`, `unlockedCards`, `summary`; `world/state` mit `rewardPending`, `spawnCooldowns`)
- Kampfklang: 23 vorhandene ForgeGUI-Klänge eingebunden (Schulklänge, Wildfeuer, Musik; keine neue Generierung), prozeduraler WebAudio-Rückfall für jeden Cue; Boss-Musik = vorhandener Entwurf
- Mobile Robustheit: App-Wechsel und Wiederverbindung mit `POST combat/resume` und Abgleich über `since` (ADR-15), Verbindungsanzeige, WebGL-Kontextverlust, Asset-Ausfälle mit Ersatzgrafik, Kampfgeschwindigkeit im Einstellungsmenü
- E2E-Suite nach Direktive 12 (Abdeckungsmatrix `TESTING.md`), Messwerkzeuge `tools/perf/bundle-report.mjs` und `tools/perf/profile-battle.mjs`, Entwicklerübersichten `client/cards.html` und `client/enemies.html` (nur Dev)

### Geändert
- Kristallschild als Elementarschutz (25 %, nur gegen die acht Schulen) mit Schild 62 – **125 % des Kartenbudgets, vom Nutzer am Gate freigegeben**; Boss fordert durch Taktik statt Fehlschläge (Normalangriffe 60 % Treffer)
- Abspielzugabe der ersten Runde serverseitig um Übergang und Boss-Erwachen erweitert
- Gegnerplätze in Trainingsarena, Bibliothek und Akademieplatz (vorher nur Übungspuppen)

### Behoben
- Nach `409 stale_state`/`round_mismatch` holt der Client die verpassten Ereignisse per `since` und spielt sie ab (zweiter Tab, KNOWN_ISSUES Nr. 98)
- Verlorene Antwort auf den Kampfstart führte zurück in die Welt, obwohl der Server den Kampf schon begonnen hatte
- Fix-Durchgang nach dem Abschlussreview (Befund → Behebung: `docs/reviews/2026-12-M3C-rulings.md` §3): ein fälliger angekündigter Schlag, der nicht ausführbar ist, verfällt sichtbar (`announce_cancel`, Grund `not_castable`, Text „Angriff abgebrochen: nicht ausführbar“) statt still; kein `status_resist` mehr für bereits besiegte Ziele; ein noch laufendes Laden eines früheren Kampfes baut die nächste Arena nicht mehr auf; nach verlorener Startantwort ohne begonnenen Kampf erscheint „… der Kampf hat nicht begonnen“ statt der allgemeinen Netzmeldung; der Vergabe-Merker der Welt wird auch auf Fehlerpfaden geleert
- Doku: Abnahmezeile „Gegner herausfordern“ jetzt durch einen e2e-Lauf über alle sieben regulären Gegner der regulären Welt belegt (`battle-enter`), Zeile „24 Zauber“ richtig gezählt; Festlegungen und zurückgestellte Kleinbefunde als versioniertes Dokument (`docs/reviews/2026-12-M3C-rulings.md`), Abschlussbericht zitiert den versionierten Planpfad; ROADMAP-Kopf aktualisiert

### Bekannte Probleme
- Leistung nur simuliert: Hoch 12,8–25 fps, Ultra 8–15 fps, Niedrig in Signaturzaubern und Bossphase 3 teils unter 50 fps bei 4× CPU-Drosselung; kein eigener Kampf-Chunk, keine Kompression konfiguriert (Nr. 99)
- Gate-Assets mit Restfarbsäumen (Nr. 84/88), Spielfigur stilistisch fremd neben den gemalten Figuren, Klänge nicht nach Gehör geprüft, Gegner-/Oberflächenklänge prozedural (Nr. 51, `ASSET_LICENSES.md`)
- Wackeltests `world.spec.ts:556` (Joystick) und `hud.spec.ts:199` (Nr. 87)
- Nr. 56–101 im Einzelnen
- Tests (Fix-Durchgang nach dem Abschlussreview, 27.12.2026): PHPUnit 650 / 66 140 Zusicherungen (1 bewusst übersprungen), PHPStan Level 8 ohne Fehler, Vitest 999, Playwright 126 bestanden / 93 übersprungen / 0 rot von 219 (Emulation). Davor (Regression vom 27.12.2026): PHPUnit 646 / 64 197 Zusicherungen (1 bewusst übersprungen), PHPStan Level 8 ohne Fehler, Vitest 993, Playwright 125 bestanden / 93 übersprungen / 0 rot von 218 – Browserprüfungen nur Emulation; Einzelheiten im Abschlussbericht und in `PROGRESS.md`

## Unveröffentlicht – M3-B (Kampf-Engine, Server, 18.12.2026)

Serverseitiges Solo-PvE-Kampfsystem. Die Version bleibt 0.3.0-m2q. **Nur Serverseite:** keine Kampfoberfläche, keine Arena, keine Gegner in den Karten (M3-C/M3-D); im Client gibt es weiterhin nur den Hinweis „Übungskämpfe folgen mit M3.“

### Hinzugefügt
- Kampf-Engine (`Domain/Combat/Engine`, rein, Seed-Zufall): 24 Zauber (acht Schulen), 15 Statuseffekte, 4 Elementarreaktionen (Wildfeuer, Kristallentladung, Arkane Finsternis, Raumzeitbruch), Resonanz, Essenz (Start 2, +1 je Runde, Maximum 10), Hand 5, Karte tauschen, acht Gegner mit KI, Boss „Vergessener Wächter“ in drei Phasen
- Kampfdienst und HTTP-API `/api/v1/combat` (`start`, `tutorial/start`, `tutorial/skip`, `resume`, `exchange`, `action`, `flee`, `GET state`) mit `Idempotency-Key`, `409 stale_state`/`round_mismatch` mit aktuellem Zustand, Ratenbegrenzung und Anti-Cheat-Meldungen (`combat_card_not_in_hand`, `combat_version_skew`, `combat_fast_actions`, `combat_invalid`)
- Belohnungen genau einmal (EP mit Stufenaufstieg, Gold mit Journal, Zauberfreischaltung, Meilensteine `tutorial.combat`, `boss.forgotten_guardian.first`), Niederlage ohne Verlust, Flucht
- Kampftutorial (Serverseite) mit festem Lehrdeck, Überspringen
- Migration 0007: `combat_sessions`, `combat_participants`, `combat_actions`, `combat_events`, `combat_rewards`, `character_wallet_ledger`, `character_spells`, `character_milestones`, `character_combat_state.combat_id`
- Recovery ohne Dauerprozess (`CombatRecovery::sweep` im Cron, `checkCharacter` vor jedem Kampfaufruf); `combat:release` bricht jetzt auch die Sitzung ab
- `php backend/bin/arcantis sim:combat` (Simulation mit der echten Engine) und Balancing aller Schulen (`BALANCING.md` §9)
- Erzwungene Sperrreihenfolge (Wächter „Kampfzeile gehalten“); HTTP-Wettlauftests (Suite `http-race`)
- Konfiguration `paths.content` (optional) und `combat.allowTestSeed` (Standard `false`) in der Vorlage

### Geändert
- Regeln gegenüber dem Entwurf: Essenz statt Arkane Energie, Hand 5 statt 6, Karte tauschen statt verwerfen, Inhalts-Snapshot im Kampfzustand statt Versionstabelle, Arena-Konstellationen verschoben (`COMBAT_SYSTEM.md` §15)

### Behoben (Abschlussreview-Welle)
- Eine unerwartete Ausnahme beim Nachholen oder in der Engine führte zu einem dauerhaften `500` (auch bei Flucht) und ließ die Figur im Kampf hängen; jetzt Abbruch `combat_invalid` mit `engineError` (Datenbankfehler und Deadlocks ausgenommen)
- Recovery-Sweep konnte dauerhaft hängen bleiben (KNOWN_ISSUES Nr. 48): gleiche Fehlerpolitik, scheiternde und noch nicht fällige Kämpfe rücken ans Ende der Reihenfolge
- Genau-einmal-Tore der Belohnung ohne `INSERT IGNORE` (Fremdschlüsselfehler werden sichtbar); Sperrposition von `characters` dokumentiert
- Doku: `status_resist`/`announce_cancel` werden noch nicht erzeugt (Arbeit für M3-C, Nr. 54)

### Bekannte Probleme
- Nr. 49–55; Balancing beruht auf einer einfachen Simulationspolitik (Nr. 45–47)
- Tests: PHPUnit 588 (1 absichtlich übersprungen), Vitest 220, Playwright 47 (Paketabschluss), PHPStan Level 8 sauber – ohne Client des Kampfs und ohne echte Geräte

## Unveröffentlicht – M3-A (Stabilisierung und Performance, 17.12.2026)

Vorbereitungspaket für M3 „The First Duel“. Die Version bleibt 0.3.0-m2q; 0.4.0-m3 folgt erst am Ende von M3. **Es gibt weiterhin keinen Kampf und keinen HTTP-Endpunkt zum Kampfbeginn.**

### Hinzugefügt
- Migration 0006: `character_combat_state.state_version`, `combat_idempotency`, `character_spawn_cooldowns`, `client_error_logs`
- `CombatLock` und eine einheitliche Sperrreihenfolge (Kampfzustand → Position → Sitzungen) für alle schreibenden Weltpfade; Zustandsversion (`409 stale_state`)
- `IdempotencyStore` (24 h, an Charakter, Endpunkt und Inhalts-Hash gebunden, `422 idempotency_conflict`); `cron:run` löscht abgelaufene Einträge
- `CombatGate::begin/finish` mit serverseitiger Zonenprüfung (`ChallengeRules`: `unknown_spawn`, `wrong_map`, `too_far` ≤ 2,2 Kacheln, `level_too_low`, `locked` über `requiresFlag` an Zone oder Spawn, `cooldown`, `in_combat`) und Abklingzeit (Standard 60 s, Puppe 0, Boss 600 s) – nur im Code und in Tests, ohne Route
- CLI `php backend/bin/arcantis combat:release <characterId>` mit Audit-Eintrag
- Echte Parallelitätstests mit mehreren Datenbankverbindungen (`ConcurrencyTest`, Worker-Prozesse)
- Ladewiederherstellung: Zeitlimits (15 s je Asset, 60 s gesamt, eine Wiederholung), Ersatzgrafik für entbehrliche Assets, Fehlerseite „Die Welt konnte nicht geladen werden“ („Erneut laden“, „Zum Hauptmenü“, „Technische Details“)
- `POST /api/v1/client-errors` (30 Meldungen je Konto und Stunde, 30 Tage Aufbewahrung) und Client-Fehlerprotokoll
- Grafikprofile Niedrig/Hoch/Ultra/Automatisch (reine Funktion `profileParams`), echter Energiesparmodus (Niedrig, 30 Bilder/s), Automatik (Median < 28 fps in 10 s → eine Stufe tiefer), Messanzeige `?perf=1`; Einstellungsmigration aus 0.3.0
- Messwerkzeug `tools/perf/profile-world.mjs` und Performance-Untersuchung (`docs/PERFORMANCE.md`; alle Werte headless/simuliert)
- ForgeGUI-Nutzungsrechte und vier Probe-Generierungen vom 17.12.2026 in `docs/ASSET_LICENSES.md` (nichts eingebunden)

### Geändert
- Welt-Schreibzugriffe sperren zuerst den Kampfzustand; `CharacterService::create` legt die idle-Zeile an
- Gebackene Bodentextur, WebGL-Multisampling aus, Kamera-Hintergrundfläche durch Löschfarbe ersetzt (Füllrate): headless 844×390 32–49 → 57–60 fps, 1920×1080 5,7–11,7 → 11,8–21,5 fps
- Menütext zum Energiesparen entspricht jetzt dem Verhalten; Einstellungen `graphics`/`effects` ersetzt durch `graphicsProfile`
- Zählung der Bildrate in Messungen: gezählte Bilder statt Phasers geglättetem `actualFps` (frühere 1920×1080-Werte waren zu optimistisch)

### Behoben
- Wettlauf zwischen Kampfbeginn und Welt-Schreibzugriffen (KNOWN_ISSUES Nr. 28, früher als „offene Wettlaufbedingung“ geführt): geschlossen und mit Mehrverbindungstests belegt

### Bekannte offene Punkte
Siehe `docs/KNOWN_ISSUES.md` (Nr. 28 und 32–43), insbesondere: keine Gerätemessung, Recovery mit Kampfsitzungen erst in M3-B.

## [0.3.0-m2q] – unveröffentlicht (M2-Quality „The World Comes Alive“)

### Hinzugefügt
- Sprite-Pipeline (`tools/assets`: freistellen, skalieren, Manifest mit Validierung) und KI-Weltgrafiken für Props, Fassaden und Böden; Herkunft je Datei in `docs/ASSET_LICENSES.md`. Anschließende Mauern/Geländer/Hecken bleiben prozedural, wurden aber verfeinert
- Lebendige Umgebung: Kristalle, Fahnen, Kreaturen, Gischt, Glitzer, Schlagschatten; lückenlose Tiefe und Ausblendung an Props
- Richtungs-Rig der Figuren: fünf gezeichnete Ansichten (Westen gespiegelt), Teile als eigene Texturen; Animationen Stand/Atmen, Laufen, magischer Leerlauf, Interaktion, Erscheinen, Teleport
- Server: Charakterwerte (LP/Mana je Stufe und Schule), Gold-Kontostand (Migration 0004, Start 0, **kein** Vergabeweg), Flag `arrival_seen`
- Zehn Gebiete: Portalhalle, Eingangshalle, Halle der Schulen, Akademieplatz, Bibliothek, Marktplatz, Trainingsarena sowie sichtbar versperrte Bereiche (Verbotener Garten, Wohnviertel, Katakomben) – serverseitig unbetretbar, auch gegen manipulierte Anfragen
- Acht Lehrkräfte in der Halle der Schulen mit KI-Porträts und eigenen Dialogen (Namen ersetzen die bisherigen in `shared/data/schools.json`)
- Ankunftssequenz auf dem Akademieplatz (überspringbar, `arrival_seen` genau einmal) und neues Tutorial (Vaelorian → Liora → eigene Lehrkraft → Wenna)
- Spiel-HUD: Porträt, Name, Stufe, LP/Mana, Erfahrung, Gold, Minimap, Questziel mit Pfeil, Zoom, kontextabhängiger Interaktionsknopf; nicht vorhandene Menüs erscheinen nicht
- Wandernde NPCs mit Blick zur Figur, Questmarker „!“/„?“
- 13 Entdeckungen (`POST /world/discover`), Lesefenster im Buchstil, verstecktes Stilles Archiv
- M3-Schnittstellen: Kampfzonen und Gegner-Spawns als Kartendaten, Kampfzustand (Migration 0005, `409 in_combat`), Übungspuppen mit ehrlichem Hinweis „Übungskämpfe folgen mit M3.“ – kein Kampf, keine Belohnung
- Gebietsmusik und Umgebungsklang je Karte (WebAudio, synthetisiert; nicht mit dem Ohr geprüft)
- Abnahme nach §11 (Task 15): E2E für Position nach Ab- und Anmelden, Robenfarbe per Pixelprobe, Kollision (Antippen der Mauer, freies Laufen gegen die Mauer), Steuerung per Tastatur und Joystick, Browser-Konsole ohne unerwartete Fehler in allen Welt-Tests; DEV-Testschnittstelle `pagePoint`/`robePoint`; PHPUnit-Tests für alle Ratenbegrenzungen (Registrierung 5/h je IP, Welt `state` 60, `sync` 240, Aktionen 120 je Minute → 429); Abnahmetabelle der 14 §11-Bedingungen in `PROGRESS.md` (alle erfüllt, mobile Viewports nur simuliert)

### Geändert
- Version 0.3.0-m2q (`backend/bootstrap.php`, `package.json`); `php backend/bin/arcantis seed` zieht die Einstellung `game.version` jetzt bei jedem Lauf aus `ARCANTIS_VERSION` nach (vorher blieb eine bestehende Installation auf der zuerst eingespielten Version stehen – lokal meldete `/status` noch `0.1.0-m1`)
- `public/world/` (Build-Kopie der Weltgrafiken) ist jetzt in `.gitignore`
- Tests der Ratenbegrenzung stellen die Test-Uhr an den Anfang eines Fensters (`FakeClock::alignToWindow`), damit sie nie über eine Fenstergrenze laufen (vorher seltenes Flackern möglich)

### Behoben
- E2E „Entdeckung“/„Trainingsarena“ flackerten. Vermutliche Ursache: die 900-ms-Animation `interact` wurde erst nach mehreren Warteschritten gelesen und dabei verpasst; jetzt wird ab dem Klick aufgezeichnet, seitdem trat das Flackern nicht mehr auf (14.12.2026, ehemals KNOWN_ISSUES #30)

## [0.2.0-m2] – unveröffentlicht

### Hinzugefügt
- Begehbare Akademie: isometrischer Phaser-4-Renderer mit Licht, Partikeln, Verdeckung und Portalringen; Phaser wird erst beim Betreten der Welt geladen
- Drei Karten als Tiled-JSON (Portalhalle, Akademieplatz, Bibliothek), sechs NPCs mit Dialogen, Tutorial in vier Schritten
- Bewegung per Tippen (A*), Joystick und Tastatur; Questziel mit Richtungspfeil, Kartenbanner, Weltmenü
- Welt-API (`/api/v1/world/state|sync|portal|talk|choose|prolog-complete`), Migration 0003
- Serverautoritative Bewegung mit Bewegungsuhr, Kollisionsprüfung, Korrektur und `anti_cheat_events`
- Tests: `WorldApiTest` (13 Fälle), Vitest für Iso-Mathematik, Wegfindung und Inhaltsreferenzen, E2E-Tutorial und Anti-Cheat (Desktop + simuliertes Smartphone)

### Behoben
- Endlosschleife beim Pfadfolgen durch Gleitkomma-Restbudget (fror die Seite sporadisch ein)
- Zielpfeil rechnete nach einem Kartenwechsel mit der Position der alten Karte
- Fokusrahmen der sechseckigen Schaltflächen wurde teilweise verdeckt

### Geändert
- Prolog erscheint nur noch, solange er nicht gesehen wurde; danach geht „Fortsetzen“ direkt in die Welt

## [0.1.0-m1] – unveröffentlicht

### Hinzugefügt
- Monorepo-Grundgerüst (client, shared, backend, database, public, config, storage, tools, e2e, docs)
- PHP-Kern ohne Framework: Router, Request/Response-Hülle, Fehlerabbildung, Sicherheitsheader
- Migrationen 0001 (Accounts, Ränge, Rechte, Sitzungen, Ratenbegrenzung, Sicherheitsereignisse, Charaktere, Einstellungen, Feature-Flags, Neuigkeiten, Audit-Log, Idempotenzschlüssel) und 0002 (TOTP-Replay-Schutz)
- Genau sechs Ränge und 37 granulare Berechtigungen; Betreiberaccount mit Schutz des letzten Betreibers
- Registrierung, Anmeldung (Argon2id, Zwei-Faktor-Prüfung per TOTP), Abmeldung, CSRF-Schutz, Ratenbegrenzung
- Charaktere: anlegen (Erscheinung, Schule, Name), wählen, löschen mit Namensbestätigung; Slots serverseitig konfigurierbar
- CLI `bin/arcantis`: install, doctor, migrate, migrate:rollback, seed, cron:run, maintenance, ratelimit:clear, news:add
- Designsystem „Arkane Buchmalerei“ mit SVG-Paperdoll, Rangabzeichen, Schulsiegeln
- Titelbildschirm mit animierter Szene, Ladebildschirm, Menüpanels mit Serverdaten, Prolog mit Brief und NPC-Dialog
- Prozedurale Musik und Klänge (WebAudio), PWA-Manifest und Service Worker
- Tests: PHPUnit (Unit + MariaDB-Integration), PHPStan Level 8, Vitest, Playwright-E2E
