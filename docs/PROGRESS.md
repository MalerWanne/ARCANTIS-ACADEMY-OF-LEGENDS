# Fortschritt

> Stand: 18.12.2026 (Paketabschluss M3-B), Version **0.3.0-m2q** (Abnahme M2-Quality, Task 15; seit 17.12. zusätzlich Paket M3-A „Stabilisierung und Performance“, noch ohne Versionsänderung), Branch `claude/m3-the-first-duel`. Nur belegte Aussagen; „Getestet“ heißt: durch die unten genannten automatisierten Läufe abgedeckt.
>
> Statusstufen: **Geplant** · **In Entwicklung** · **Implementiert** · **Getestet** · **Produktiv freigegeben** · **Bekannte Probleme** (siehe `KNOWN_ISSUES.md`).
> Es ist noch **nichts produktiv freigegeben**: Es gab weder einen Test auf echtem Hetzner-Webspace noch auf echten iOS-/Android-Geräten.

## Letzte Testläufe (lokal, Cloud-Container, MariaDB 10.11, PHP 8.3.6, Node 22)

| Prüfung | Ergebnis |
|---|---|
| PHPUnit 11 (Unit + Integration gegen MariaDB) | OK – **635 Tests, 60 309 Assertions, 1 absichtlich übersprungen** (M3-C Task 19, 26.12.2026, 4:27 min, alle Suiten; neu `CardCatalogTest` (2 Tests: Kartenkatalog der Dev-Übersicht = `CombatView::cardDef`, 24 Zauber, je Schule gewöhnlich/selten/Signatur)). Vorheriger Stand: **625 Tests, 63 842 Assertions, 1 absichtlich übersprungen** (Lauf vom 26.12.2026, M3-C Task 6 Fix-Runde 1 Kristallschild als Elementarschutz, 3:58 min; neu `ElementalResistanceTest::testElementalSelectorDiffersFromAll`; davor 624 Tests, 67 104 Assertions, Regressionslauf nach M3-C Teil A+B (Direktive 01, Task 6, 26.12.2026), alle drei Suiten in einem Lauf: `unit` 338 + `integration` 276 + `http-race` 10, 3:57 min; neu: `ElementalResistanceTest` 4, `FormulasTest::testCircleModifierAppliedOnce`; davor 619 Tests, 63 855 Assertions (M3-C Task 5 Boss-Balancing, 3:57 min); davor 615 Tests, 63 523 Assertions (M3-C Task 3 ausstehende Belohnung, 3:51 min); davor 599 Tests, 64 528 Assertions (M3-C Task 1 Notausgang/Fehlerpolitik beim Speichern, 3:40 min); davor 588 Tests, 63 699 Assertions (18.12.2026, Abschlussreview-Welle M3-B, 3:23 min; `unit` 322 + `integration` 257 + `http-race` 9; Paketabschluss davor: 580 Tests, 64 075 Assertions – die Assertionszahl schwankt mit den Wiederholungsschleifen der Wettlauftests; vorher M3-A-Fix-Welle: 203 Tests, 8310 Assertions, 1:24 min)) |
| PHPStan Level 8 (`backend/src`, `bin/arcantis`) | 0 Fehler (M3-C Task 19, 26.12.2026: „[OK] No errors“; davor Regressionslauf nach M3-C Teil A+B (Direktive 01, Task 6, 26.12.2026): „[OK] No errors“, 68 Dateien; davor 18.12.2026, Paketabschluss M3-B) |
| TypeScript `tsc --noEmit` (strict) | 0 Fehler (`npm run typecheck`, M3-C Task 20, 26.12.2026; davor Task 19; davor Task 17; davor Regressionslauf nach M3-C Teil A+B (Direktive 01, Task 6, 26.12.2026); davor 18.12.2026) |
| ESLint | 0 Fehler (`npm run lint`, M3-C Task 20, 26.12.2026; davor Task 19; davor Task 17; davor Regressionslauf nach M3-C Teil A+B (Direktive 01, Task 6, 26.12.2026); davor 18.12.2026) |
| Vitest | OK – **700 Tests in 49 Dateien** (M3-C Task 20, 26.12.2026; neu je gemaltem Gegner Geometrie = Pipeline, Herkunft in ASSET_LICENSES, alle acht Animationen vollständig und nahtlos, Gelenkgrenzen; EnemyRig Atmen unter Angriff, Status, Pose; Gegnerfigur Status-Zucken wartet hinter Treffer. Task 19: 663 Tests; neu `battle/dev/cardCatalog.test.tsx` – 24 Karten aus der Serverprojektion: Illustration oder Ersatz, Effektsymbole, vollständige Detailtexte, Übersichtsseite; `battleArt.test.ts`: alle 24 Illustrationen 512² WebP mit Eintrag in ASSET_LICENSES; zwischen Task 17 und 19 kamen weitere Tests aus Task 18 hinzu; Task 17: 552 Tests in 47 Dateien; Task 16: 549 Tests; davor 220 Tests in 24 Dateien: Regressionslauf nach M3-C Teil A+B (Direktive 01, Task 6, 26.12.2026); unverändert seit M3-B, Teil A+B von M3-C enthalten keinen Clientcode) |
| Playwright E2E (Desktop 1280×800 + **simuliertes** Smartphone quer 844×390) | **M3-C Task 20 (26.12.2026), nur betroffene Specs:** neu `battle-enemies` (alle acht gemalten Figuren je auf vier Viewports in der Arena, sieben mit nur im Browser getauschtem Gegnerschlüssel) 8 von 8 (3,9 min); `battle-enter`, `battle-cards`, `battle-feedback`, `battle-gate`, `battle-arenas`: 31 bestanden, 9 übersprungen (Gate-Aufnahmen nur mit `ARCANTIS_GATE_EVIDENCE=1`), 16,6 min; Browser-Emulation, kein voller Lauf. **M3-C Task 19 (26.12.2026), nur betroffene Specs:** `battle-cards` (neu: „667×375 alle Karten bebildert“ – Hand einer Umbra-Figur, jede Karte mit geladener Illustration, Detail mit Effektsymbolen je Serverwirkung), `battle-enter`, `battle-feedback`, `battle-gate`, `battle-arenas`: 31 bestanden, 9 übersprungen (Gate-Aufnahmen nur mit `ARCANTIS_GATE_EVIDENCE=1`), 16,8 min, Browser-Emulation. **M3-C Task 17 (26.12.2026), nur betroffene Specs:** Gate-Projekt mit `ARCANTIS_GATE_EVIDENCE=1` 11 von 11 (12,7 min), `battle-cards`, `battle-enter`, `battle-feedback` 19 von 19 (9,9 min); kein voller Lauf. **M3-C Task 16:** voller Lauf 75 Tests – 67 grün, 7 übersprungen, 1 Wackeltest (`world.spec.ts:556`, KNOWN_ISSUES Nr. 87). Älter: OK – **47 von 47** Tests in einem Gesamtlauf (Regressionslauf nach M3-C Teil A+B (Direktive 01, Task 6, 26.12.2026), `npm run e2e -- --trace off`, 8,4 min, nach `arcantis migrate` (keine ausstehenden Migrationen) und `ratelimit:clear`; Server startet Playwright selbst (`webServer`); weiterhin **kein** Test des Kampfs, der Kampf-Client folgt in Teil C). Davor: 47 von 47 (Lauf vom 18.12.2026, Paketabschluss M3-B, 9,2 min, `--trace off` nach `ratelimit:clear`; ein erster Lauf schlug mit 36 von 47 fehl, weil der Entwicklungsdatenbank Migration 0007 fehlte – nach `arcantis migrate` grün, KNOWN_ISSUES Nr. 55; **kein** Test des Kampfs, es gibt noch keinen Client). Davor: M3-A-Fix-Welle (17.12.2026, 8,4 min, `--trace off` nach `ratelimit:clear`; Paketabschluss: 44 von 44, 8,3 min, `--trace off` nach `ratelimit:clear`; Stand M3-A Task 7: zusätzlich `loading.spec.ts` und `graphics.spec.ts`). Davor: **32 von 32** Tests in einem Gesamtlauf (Stand Task 15, 14.12.2026: zusätzlich Robenfarbe per Pixelprobe, Kollision (Antippen der Mauer und freies Laufen gegen die Mauer), Position nach Ab- und Anmelden, Steuerung per Tastatur bzw. Joystick – je Desktop + 844×390 simuliert; jeder Welt-Test prüft die Browser-Konsole. Stand Task 14: der Tutorial-Test prüft zusätzlich den Weltklang je Karte; Stand Task 13: zusätzlich „Trainingsarena“ in `world.spec.ts` (Desktop + 844×390 simuliert); Stand Task 12: zusätzlich „Entdeckung“ in `world.spec.ts` (Desktop + 844×390 simuliert); Stand Task 11: zusätzlich „Lebendige NPCs“ in `world.spec.ts` (Desktop + 844×390 simuliert); Stand Task 8: zusätzlich `hud.spec.ts` mit HUD-Werten, Zoom, Interaktion und Layoutprüfung 740×360/667×375 per Touch-Emulation – simuliert) |
| Produktions-Build (`npm run build`) | erfolgreich (M3-C Task 20, 26.12.2026, übliche Chunk-Warnung, `enemies.html` nicht in `public/` (geprüft); davor Task 19, übliche Chunk-Warnung; `cards.html` und `cardCatalog.json` nicht in `public/` (geprüft); davor Task 17; davor Regressionslauf nach M3-C Teil A+B (Direktive 01, Task 6, 26.12.2026), Vite 0,8 s, übliche Chunk-Warnung, `createGame` 1.622,2 kB / 438,1 kB gzip unverändert; davor 18.12.2026, `tsc` + Vite in 1,2 s, übliche Chunk-Warnung > 500 kB); keine Clientänderung in M3-B, Bundlegrößen daher wie im M3-A-Lauf (Startbundle `main` 311,7 kB, 99,5 kB gzip; `WorldScreen` 183,0 kB; `createGame` mit Phaser 1.622 kB, 438,1 kB gzip) |
| Visuelle Prüfung per Screenshot (667×375, 844×390, 1180×820, 1920×1080, seit M2-Quality zusätzlich 740×360 und 932×430) | Task 15: alle sieben begehbaren Karten + Stilles Archiv, Ankunft (zwei Momente), HUD, Gespräch, Lesefenster, Barrierehinweis und Weltmenü auf allen sechs Viewports (`screenshots/t15-*`, 84 Bilder, Headless-Chromium – **simuliert**) angesehen; Befund siehe Abschnitt „Abnahme M2-Quality“ |

## M0 – Foundation

| Funktion | Status | Beleg |
|---|---|---|
| Monorepo, Build- und Testwerkzeuge | Getestet | alle obigen Läufe |
| PHP-Kern (Router, Pipeline, Fehlerformat, Header) | Getestet | `RouterTest`, `AuthApiTest` |
| Migrationen 0001/0002 inkl. Rückwärtsmigration | Getestet | `MigrationTest` |
| Genau sechs Ränge, 37 Berechtigungen, Seeds | Getestet | `RanksAndPermissionsTest` |
| Betreiber-Schutzregeln (letzter Betreiber, kritische Rechte, Begründung, Audit) | Getestet (Service-Ebene) | `RanksAndPermissionsTest`; Admin-Oberfläche: Geplant (M7/M8) |
| CLI-Installer mit Sperrdatei | Implementiert, manuell geprüft | lokale Installation; kein automatischer Test |
| `doctor`, `migrate`, `seed`, `cron:run`, `maintenance`, `ratelimit:clear`, `news:add` | Implementiert | manuell ausgeführt (doctor, migrate, ratelimit:clear); `cron:run`/`news:add` ungetestet |
| Designsystem + Showcase-Seite | Implementiert | Screenshot-Prüfung |
| Dokumentation, CLAUDE.md, Subagenten, Skills | Implementiert (Entwürfe) | `docs/`, `.claude/` |
| CI-Pipeline, gitleaks | Geplant | – |

## M1 – The Awakening

| Funktion | Status | Beleg |
|---|---|---|
| Ladebildschirm mit echtem Fortschritt | Implementiert | Screenshot |
| Titelbildschirm (Szene, Glühen, Fensterlicht, Kreaturen, Nebel, Partikel, Logo-Animation) | Implementiert | Screenshots 4 Viewports |
| Menü: Neuigkeiten, Serverstatus, Einstellungen, Mitwirkende, Hilfe | Getestet (Status, Einstellungen) | `journey.spec.ts` |
| Registrierung, Anmeldung, Abmeldung | Getestet | `AuthApiTest`, `journey.spec.ts` |
| Zwei-Faktor-Anmeldung (TOTP, einmalige Codes) | Getestet | `TwoFactorLoginTest`, `two-factor.spec.ts` |
| CSRF, Herkunftsprüfung, Ratenbegrenzung, Sperrstatus, Wartungsmodus | Getestet | `AuthApiTest`, `security.spec.ts` |
| Charakter-Editor (Statur, Haut, Gesicht, Augen, Haare, Kleidung, Farben) | Getestet | `CharacterApiTest`, `journey.spec.ts` |
| Schulwahl + Schulquiz | Implementiert; Quiz-Logik getestet | `content.test.ts`, Screenshot |
| Charakterauswahl, Löschen mit Namensbestätigung, Slot-Limit | Getestet | `CharacterApiTest`, `journey.spec.ts` |
| IDOR-Schutz für Charaktere | Getestet | `CharacterApiTest`, `security.spec.ts` |
| Prolog (Brief) → Welt (seit M2 folgt die Ankunftssequenz statt des Prolog-Dialogs) | Getestet (Ablauf) | `journey.spec.ts` |
| Prozedurale Musik/Klänge, Lautstärke-Einstellungen | Implementiert | nicht automatisiert geprüft (Audio) |
| PWA-Manifest, Icons, Service Worker | Implementiert | Service Worker im Produktionsbetrieb **ungetestet** |
| Verbindungsbanner mit Backoff, Drehhinweis Hochformat | Implementiert; Backoff getestet | `reconnect.test.ts` |
| 2FA-Einrichtung durch Spieler/Team, Passwort vergessen, E-Mail-Bestätigung | Geplant | – |

## M2 – Welcome to Arcantis

| Funktion | Status | Beleg |
|---|---|---|
| Migration 0003 (Positionen, Flags, Dialogzustand, Anti-Cheat-Meldungen) | Getestet | `MigrationTest`, `WorldApiTest` |
| Tiled-Import (Server `MapGrid`, Client `map.ts`), 7 Karten (dazu seit Task 12 das versteckte Stille Archiv): Portalhalle, Eingangshalle, Halle der Schulen, Akademieplatz, Bibliothek, Marktplatz, Trainingsarena | Getestet | `WorldApiTest`, `MapGridTest`, `world.test.ts` (Inhaltsreferenzen, Verbindungsgraph, geschlossene Ränder, Dialoggraph) |
| Zehn Gebiete: 7 begehbare Karten + 3 sichtbar versperrte Bereiche (Verbotener Garten, Wohnviertel, Katakomben-Eingang) als Runenwand/verschlossene Tür mit Schild; schlafende Weltportale in der Portalhalle | Getestet (Sperre serverseitig, auch gegen manipulierte Anfragen) | `WorldApiTest::testLockedAreasCannotBeEnteredByManipulation`, `world.test.ts`, `world.spec.ts` (Hinweis an der Gartenbarriere); Screenshots `screenshots/t9-*-1180.png` |
| Isometrischer Renderer (Phaser 4): prozedurale Kacheln und Objekte, Nachtlicht mit flackernden Lichtquellen, Partikel, Verdeckung, Portalringe | Implementiert | Screenshots 4 Viewports (Halle, Gespräch, Platz, Bibliothek, Menü) |
| Bewegung per Tippen (A*-Wegfindung), Joystick (Touch), Tastatur (WASD/Pfeile) | Getestet (**simuliert**) | Antippen: `world.spec.ts` „Kollision“ (echter Klick/Tipp auf die Leinwand, die Figur läuft mindestens 1,5 Kacheln); Tastatur (Pfeiltaste, Desktop) und Joystick (Zeigerziehen, 844×390 Touch-Emulation): `world.spec.ts` „Steuerung“ (seit Task 15); übrige Welt-Tests nutzen dieselbe Wegfindung wie das Antippen |
| Serverautoritative Bewegung (Bewegungsuhr, Kollision, Korrektur, Meldung) | Getestet | `WorldApiTest`, `world.spec.ts` („Bewegung außerhalb der Regeln“) |
| NPCs mit Dialogen, bedingten Antworten, Platzhaltern; Gesprächsfenster mit Porträt | Getestet | `WorldApiTest`, `world.spec.ts` |
| Acht Lehrkräfte in der Halle der Schulen (Emberlyn, Cryon, Voltrix, Sylvara, Nocthar, Aurelia, Astrion, Aevar): eigene Figur, KI-Porträt, Dialog `intro`/`school`/`advice`; die eigene Lehrkraft erkennt die Schule (serverseitige Bedingung `school`) und setzt `met_teacher` | Getestet | `WorldApiTest::testTeacherRecognisesOnlyStudentsOfOwnSchool`, `…EveryTeacherStandsOnTheSchoolHall…`, `…VaelorianNamesTheTeacher…`, `world.test.ts` („Acht Lehrer“); Screenshots `screenshots/t10-*` |
| Kartenwechsel über Portale (der Ausgang der Portalhalle ist seit Task 7 frei, Liora steht in der Eingangshalle) | Getestet | `WorldApiTest`, `world.spec.ts` |
| Ankunftssequenz (Task 7): neue Figuren starten auf dem Akademieplatz (Spawn `arrival`, Vaelorian davor); Abblende → Funken → Portal → Kamerafahrt Fassade → Eingang → Erscheinen → Vaelorian-Dialog (`arrival_*`) → `arrival-complete`. Überspringbar (Knopf „Überspringen“, Escape), Dialog kommt trotzdem; Flag `arrival_seen` genau einmal; Neuladen vor dem Abschluss → Sequenz erneut (Server stellt die Figur bis dahin an den Ankunftspunkt); reduzierte Bewegung ohne Partikel/Kamerafahrten | Getestet | `cutscene.test.ts` (Reihenfolge, Abbruch → onDone genau einmal), `WorldApiTest::testArrivalBringsCharacterToThePlazaUntilSeen`, `…NewCharacterArrivesOnThePlaza`, `world.spec.ts` („Ankunft: überspringbar und nur einmal“); Screenshots `screenshots/arrival-*-844.png` (simuliert, Headless-Chromium) |
| Tutorial (Vaelorian → Liora in der Eingangshalle → eigene Lehrkraft in der Halle der Schulen → Siegelbrief zu Wenna → Rätsel), Questziel mit Richtungspfeil (bei `meet_teacher` die Lehrkraft der eigenen Schule) | Getestet (Ablauf, Fortschritt nach Neuladen) | `WorldApiTest::testFullTutorialProgression`, `world.spec.ts`; Pfeilrichtung per Screenshot geprüft |
| Übernahme alter Spielstände: Fortschritt hängt nur an Flags; alte Flags (`met_liora`, `met_vaelorian`, `letter_delivered`, `riddle_solved`) zählen für die neuen Schritte, unbekannte/alte Schlüssel (`visited:…`, `reach_plaza`) werden ignoriert; Bestandsfiguren ohne `arrival_seen` sehen die Ankunft einmal (Position → Ankunftspunkt) | Getestet | `WorldApiTest::testOldTutorialProgressMapsToTheNewSteps`, `…ArrivalBringsCharacterToThePlazaUntilSeen` |
| Spiel-HUD-Plakette (Task 8): Porträt (Kopf aus der Rig-Ansicht „s“), Name, Stufe, LP-/Mana-Balken mit Zahlen, Erfahrungsleiste, Gold – alle Werte nur aus `GET /world/state` bzw. der Portal-Antwort (Client formatiert nur) | Getestet (**simuliert**: Headless-Chromium) | `hud.test.ts` (Formatierung), `hud.spec.ts` (Plakette = API-`stats`, Gold `0`, nach Kartenwechsel = Portal-Antwort = frisches `/world/state`); Screenshots `screenshots/hud-*` auf 6 Viewports |
| Minimap (Task 8): Kartenbild einmal je Karte (`minimapImage`: Boden/Mauer in Steinbraun/Wasser/Portal, versperrte Barrieren karmesin statt gold), als Raute wie die Iso-Ansicht, Maßstab nach den nicht leeren Kacheln (`minimapBounds`); Durchgänge zusätzlich als Zeichen ≥ 3 px (goldener Ring offen, karmesinroter Riegel versperrt); Punkte für Figur, NPCs, Questziel, gedrosselt (≤ 1× je 150 ms über `playerMoved`, kein React-Rendern pro Bild); reine Anzeige ohne Knopfrolle | Getestet (**simuliert**) | `hud.test.ts` (Farben, Größe, Raute), `hud.spec.ts` (gezeichnet, keine Knopfrolle, kein Zeiger-Cursor, Kartenname nach Wechsel) |
| Kamerazoom (Task 8): Stufen 0,75 / 1 / 1,35 relativ zum Grundzoom (`fitCamera`), per Knöpfen (an den Enden gesperrt), Mausrad und Zwei-Finger-Geste; bleibt über Größenänderung, Kartenwechsel und den Abbruch der Ankunftssequenz erhalten | Getestet (**simuliert**: Mausrad per Playwright, Zwei-Finger-Geste per CDP-Touch-Emulation – kein echtes Gerät) | `hud.test.ts` (`stepZoom`, `pinchStep`), `hud.spec.ts` (Knöpfe, Mausrad, Geste ohne Laufbefehl, Stufe nach Portal) |
| Kontextabhängiger Interaktionsknopf (Task 8): „Sprechen“ (NPC), „Betreten“ (offener Durchgang), „Untersuchen“ (versperrte Barriere: Portalanfrage, die der Server immer mit 403 und Sperrtext ablehnt, weil Barrieren keine Zielkarte haben – Invariante in `hud.test.ts`); seit Task 12 zusätzlich „Lesen“ (Buch, Inschrift) und „Untersuchen“ (Kristall, Aussichtspunkt, Geheimnis) an Entdeckungen, Vorrang Gespräch → Entdeckung → Durchgang. Taste E löst dieselbe Handlung aus | Getestet (**simuliert**) | `hud.test.ts`, `hud.spec.ts` |
| Spielmenüs (Inventar M4, Zauberbuch M4, Charakter M4, Aufgaben M5, Freunde M6, Post M6, Begleiter M9, Gilde M9): Register `MENUS`, alle `available: false` → kein Bedienelement | Getestet | `hud.test.ts` (`visibleMenus` leer), `hud.spec.ts` (keine solchen Knöpfe) |
| HUD-Layout kleiner Querformate (740×360, 667×375): Plakette, Minimap, Questziel, Menüknopf, Joystick, Interaktionsknopf und Zoomknöpfe überlappen nicht, liegen im Bild, Tippflächen ≥ 44 px – je zweimal: kurzer Knopf „Sprechen“ sowie langer Knopf „Untersuchen / Verbotener Garten“ mit den längsten Questtexten aus `tutorial.json` (für die Layoutprüfung ins Questfeld geschrieben); Safe-Area-Abstände per CSS | Getestet (**simuliert**, Touch-Emulation; Safe-Area-Insets nicht emuliert) | `hud.spec.ts` („Layout …“) |
| Lebendige NPCs (Task 11): Liora, Cassian, Mirela und Wenna wandern gemächlich (0,9 Kacheln/s, Pausen 2–7 s; reduzierte Bewegung: längere Pausen) in einem Wanderbereich aus `content/npcs.json` (`npcBrain.ts`: nur begehbare Kacheln mit Abstand zu Wänden/Props, nie durch Durchgänge oder Barrieren); Vaelorian (Ankunft) und die acht Lehrkräfte stehen fest. Kommt die Figur näher als 3 Kacheln, bleibt der NPC stehen und schaut sie an; danach wandert er weiter bzw. dreht sich in seine Heimatrichtung zurück (behebt auch das „Nicht-Zurückdrehen“ nach dem Ansprechen). Bewegung rein kosmetisch im Client, kein Sync; Interaktionsknopf, Antippen und Minimap (über `npcsMoved`, ≤ 1× je 150 ms, nur bei Bewegung) nutzen die aktuelle Position; hohe Aufbauten blenden auch vor wandernden NPCs aus. Der Server misst die Gesprächsreichweite zum nächsten Punkt des Wanderbereichs | Getestet (Client-Darstellung **simuliert**) | `npcBrain.test.ts` (1000 Schritte mit festem Seed im Bereich und nur auf begehbaren Kacheln, auch auf allen echten Bereichen; Blick zum Spieler unter 3 Kacheln; Anhalten mitten im Weg; Rückkehr zur Heimatrichtung; Inhaltsprüfung der Bereiche), `WorldApiTest::testTalkUsesWanderArea` (1,5 Kacheln neben dem Rand, 4 vom Heimatpunkt → 200; weiter weg → 409), `world.spec.ts` („Lebendige NPCs“); Screenshots `screenshots/npc-*` (844×390, 1180×820) |
| Questmarker „!“/„?“ (Task 11): „!“ über dem Ziel-NPC des aktuellen Tutorialschritts, „?“ wenn dort ein Abschluss-Dialog wartet (`turnInFlag` in `content/tutorial.json`: Wenna mit Siegelbrief; beim Rätsel immer, weil Wenna es im selben Gespräch stellt, in dem sie den Brief annimmt – ist der Schritt aktuell, wartet stets die Antwort; Test prüft, dass das Gespräch des Ziel-NPCs mit `turnInFlag` den Schritt abschließen kann und ohne Brief nicht), sonst keiner; Vaelorian schaut während der Ankunft nicht ins Leere (Hinschauen erst, wenn die Figur erschienen ist); Questpfeil und Minimap-Raute folgen der aktuellen NPC-Position (gedrosselt); abgeleitet nur aus Serverzustand (aktueller Schritt + Flags, `questMarker` in `content.ts`), ersetzt den bisherigen Zielmarker und folgt dem NPC beim Wandern | Getestet (**simuliert**) | `npcBrain.test.ts` (Questmarker), `world.spec.ts` („!“ über Liora, „?“ über Wenna) |
| Entdeckungen (Task 12): 13 Einträge in `content/discoveries.json` (je mindestens zwei Bücher, Inschriften, Kristalle, Aussichtspunkte, Geheimnisse; auf allen begehbaren Karten). `POST /world/discover` prüft Karte und Abstand (≤ `range`) nach den mitgeschickten Wegpunkten, setzt `discovered:<key>` (idempotent, `firstTime` nur beim ersten Fund), keine Belohnung; `GET /world/state` liefert `discoveries: { found, total }`. Client: Funkeln am Ort (Stern + Schein + kleiner Emitter: höchstens 6 Partikel, Qualität „low“ halbiert, reduzierte Bewegung ohne Partikel und ohne Pulsieren; gefunden = gedämpft silberblau, nur aus den Serverflags), Knopf „Lesen“ (Buch, Inschrift) bzw. „Untersuchen“ (Kristall, Aussichtspunkt, Geheimnis), Animation `interact`, Lesefenster im Buchstil (Doppelseite, auf niedrigen Querformaten eine Seite mit Bildlauf; Schließen per Knopf, ×, Escape oder Antippen daneben; Escape öffnet nicht zusätzlich das Menü). Versteckter Raum: Regalnische der Bibliothek → Stilles Archiv, serverseitig gesperrt bis `discovered:library_hollow_shelf`, vorher ohne Wegweiser, Knopf und Minimap-Zeichen | Getestet (Client-Darstellung **simuliert**) | `DiscoveryApiTest` (404, 409 `wrong_map`, 409 `too_far`, erster/zweiter Fund, Wegpunkte vor der Prüfung und Teleport-Korrektur, jede Entdeckung findbar, versteckter Raum, Isolation, CSRF), `discoveries.test.ts` (Platzierung: nicht auf Portalen, nicht in Wanderbereichen, erreichbare Standplätze ohne konkurrierendes „Sprechen“/Durchgang), `publicDiscoveries.test.ts` (Client-Daten ohne `text`), `WorldController.test.ts` (Gespräch und Lesefenster nie gleichzeitig), `hud.test.ts`, `BookWindow.test.tsx` (inkl. Fokus zurück auf den Interaktionsknopf), `world.spec.ts` („Entdeckung“); Screenshots `screenshots/discovery-read-*` (667×375, 740×360, 844×390, 932×430, 1180×820, 1920×1080), `discovery-sparkle-844`, `discovery-found-844`, `secret-*` (844×390) |
| Kampfzonen und Kampfzustand (Task 13, Vorbereitung M3 – **kein Kampf, keine Belohnung**): Kartenobjekte `combat_zone` (`zoneKey`, `minLevel`, `enemyGroup`) und `enemy_spawn` (`enemyKey`, `zoneKey`) in `MapGrid` und `MapData`; Trainingsarena mit Zone `arena.training` und vier Übungspuppen auf eigener Blockkachel (prozedural gezeichnet). Migration 0005 `character_combat_state`; `CombatState::enter/leave/isInCombat` (fehlende Zeile = idle, `leave` liefert die Rückkehrposition und schreibt sie nicht selbst, ohne Kampf `409 not_in_combat`). Kein HTTP-Endpunkt beginnt oder beendet einen Kampf. Im Kampf: `sync`, `portal`, `talk`, `choose`, `discover`, `arrival-complete`, `prolog-complete` → `409 in_combat` ohne Anti-Cheat-Meldung; `GET /world/state` bleibt erreichbar, liefert `combat.status` und versetzt die Figur nicht (auch keine Ankunftsplatzierung). Puppe untersuchen → Hinweis „Übungskämpfe folgen mit M3.“ (ohne Serveranfrage) | Getestet (Client-Darstellung **simuliert**) | `CombatStateTest`, `MapGridTest`, `MigrationTest`, `combat.test.ts`, `world.spec.ts` („Trainingsarena“); Screenshots `screenshots/arena-dummies-*`, `arena-dummy-hint-*` (844×390, 1920×1080); `COMBAT_SYSTEM.md` Abschnitt 14 |
| Gebietsmusik und Umgebungsklang (Task 14): `client/src/audio/ambient.ts` – sechs Rezepte `indoor`, `plaza`, `library`, `market`, `arena`, `hall` aus je 3–4 Schichten (gefiltertes Rauschen, Tropfen/Wasser, Wind, Glocken, Feuerknistern, fernes Stimmen-Pad; Pegel ≤ 0,6) plus ein ruhiges Akkordthema je `music`-Wert, alles per WebAudio synthetisiert (keine Dateien). `audio.startWorld(music, ambient)` beim Laden und bei jedem Kartenwechsel (Portal), Überblendung 1,5 s, danach werden Quellen gestoppt und Knoten getrennt; `audio.stopWorld()` beim Verlassen der Welt; Titelmusik endet beim Betreten. Zuordnung: `music` benennt das Rezept (Markt und Arena haben dafür eigene `music`-Werte erhalten), sonst `ambient` (`indoor` → indoor, `outdoor` → plaza). Musik folgt der Musik-, Umgebung der Effektlautstärke; Profil Niedrig (auch Energiesparen) halbiert die Schichten (seit M3-A Task 7; vorher Energiesparen/Effekte „niedrig“). Vor der ersten Geste wird nur gemerkt; im Hintergrund (`visibilitychange: hidden`) werden die Planungs-Timer gelöscht und beim Zurückkehren neu gestartet; Einzelklänge per gemächlichem `setTimeout` auf der AudioContext-Uhr, sie trennen ihre Knoten bei `onended`; Faltungshall je Grafikprofil: Niedrig aus, Hoch leicht ohne Umgebung, Ultra voll, Umgebung nur bei Effektlautstärke > 0 (M3-A Task 7); scheitert der Aufbau mittendrin, wird alles Begonnene abgeräumt | Implementiert und automatisch geprüft – **nicht mit dem Ohr geprüft** (Anhören im Browser ist nicht automatisierbar; ob es gut klingt, ist offen) | `ambient.test.ts` (jede `ambient`- und `music`-Eigenschaft aller 8 Karten hat ein Rezept, ≥ 2 Schichten mit Pegel ≤ 0,6, Halbierung bei „low“, Ein-/Ausblendung 1,5 s, kein Knotenleck über 60 Kartenwechsel, 10 simulierte Minuten Markt mit natürlich endenden Einzelklängen (Attrappe beendet Quellen erst zur geplanten `stop`-Zeit; Bestand bleibt beschränkt; Test nachweislich rot, wenn der `onended`-Abbau fehlt), keine Timer nach Abbau/`stopWorld` (`vi.getTimerCount() === 0`), Pause/Fortsetzen, Teilaufbau mit Ausnahme, Hall-Zuleitung, `startWorld`/`stopWorld` werfen nie, Start erst nach Geste, Lautstärke 0 – gegen eine WebAudio-Attrappe), `world.spec.ts` (Tutorial: Platz → `plaza`, nach Portal Eingangshalle → `hall`, Bibliothek → `library`) |
| Weltmenü (Weiterspielen, Einstellungen, Charakter wechseln, Abmelden) | Abmelden getestet; übrige implementiert | `world.spec.ts` („Position bleibt nach Ab- und Anmelden erhalten“: Abmelden über das Weltmenü); Charakter wechseln nur per Screenshot |
| Bildrate | gemessen, **nur simuliert** | Headless-Chromium mit Software-Rendering im Container: ca. 45 fps bei 844×390, 17–33 fps bei 1280×800. Nach Task 9 (14.12.2026, `__arcantisTest.fps()` nach 4 s Stillstand): 844×390 – Portalhalle 37, Halle der Schulen 39–46 (13 Lichtquellen), Platz 36, Markt 36; 1920×1080 – Portalhalle 17, Halle der Schulen 15–16, Platz 14, Markt 14. Nach Task 11 mit wandernden NPCs: Platz 36 (844×390) bzw. 15 (1920×1080) – unverändert. Nach Task 12 mit Funkeln (zwei Entdeckungen auf dem Platz): 35–37 (844×390) bzw. 19–29 (1920×1080). Keine Messung auf echten Geräten. **M3-A Task 6 (17.12.2026):** neue Messmethode `tools/perf/profile-world.mjs` (gezählte Bilder statt Phasers geglättetem `actualFps`, das bei niedrigen Raten zu hoch lag – die 1920×1080-Werte oben waren zu optimistisch: tatsächlich 5,7–11,7 fps). Ursache Füllrate (Software-Rasterung); behoben: WebGL-Multisampling aus, Kamera-Hintergrundfläche durch Löschfarbe ersetzt, Boden in eine Textur gebacken. Alle 8 Karten 844×390: 32–49 → 57–60 fps; 1920×1080: 5,7–11,7 → 11,8–21,5 fps (Stilles Archiv 48,6 → 59,8 bzw. 11,7 → 21,5). Details `docs/PERFORMANCE.md`. **M3-A Task 7:** Grafikprofile, je Profil gemessen (headless/simuliert, `--profile`): Stilles Archiv 1920×1080 Niedrig 49,9 / Hoch 21,0 / Ultra 19,3; Akademieplatz 1920×1080 28,4 / 12,8 / 12,4; 844×390 alle Profile 54–60; Platz 844×390 mit DPR 2: 60 / 29,3 / 16,0 fps |
| Grafikprofile Niedrig/Hoch/Ultra + Automatisch, echter Energiesparmodus, Messanzeige `?perf=1` (M3-A Task 7) | Implementiert und automatisch geprüft – **nur simuliert**, nicht auf Geräten | `graphicsProfile.test.ts` (Werte je Profil, Energiesparen, reduzierte Bewegung, Migration 0.3.0, Partikelverteilung), `autoQuality.test.ts`, `settings.test.ts`, `ambient.test.ts` (Hall je Profil), `ambience.test.ts` (Kreaturenarten), `e2e/graphics.spec.ts` (Profilwechsel ohne Neuladen, DPR-Deckel mit `deviceScaleFactor` 2, Energiesparen, Automatik mit künstlichen Messwerten, `?perf=1`, alte Einstellungen); Messwerte und Speicher je Profil in `docs/PERFORMANCE.md`. Energiesparen: 30 Bilder/s gemessen (headless). Automatik mit echter Bildrate nur über künstliche Messwerte getestet |

## Abnahme M2-Quality nach §11 (Task 15, 0.3.0-m2q)

Grundlage ist §11 „QUALITÄTSABNAHME“ der Direktive „ARCANTIS – M2 QUALITY DIRECTIVE“ im Wortlaut. Prüfstand: lokaler Cloud-Container (MariaDB 10.11, PHP 8.3.6, Node 22, Headless-Chromium mit Software-Rendering).

**Echte Smartphones vs. simulierte Viewports:** Auf **echten Smartphones wurde keine einzige Funktion getestet** (weder iOS noch Android), ebenso nichts auf Hetzner. Alles mit „simuliert“ lief in Playwright-Emulation:
- Desktop 1280×800.
- Smartphone quer 844×390 mit `isMobile`/`hasTouch`.
- Layoutprüfungen 740×360 und 667×375 mit Touch-Emulation.
- Screenshots auf 667×375, 740×360, 844×390, 932×430, 1180×820 und 1920×1080.
- Zwei-Finger-Zoom per CDP-Touch-Emulation.
- Safe-Area-Insets, echte Touch-Hardware, Audio-Freischaltung auf iOS, GPU-Leistung und Wärmedrosselung sind ungeprüft. Spalte „Echtes Gerät“ gilt daher für jede Zeile: **nicht getestet**.

### Die 14 Bedingungen aus §11

| # | Bedingung (Wortlaut §11) | Ergebnis | Belege | Prüfart |
|---|---|---|---|---|
| 1 | Der Spieler die Akademie tatsächlich betreten kann. | erfüllt | `journey.spec.ts` „Spielerweg“ (Registrieren → Charakter → Prolog → Welt), 9 der 10 Tests in `world.spec.ts` betreten die Welt über Titel → „Fortsetzen“ → Brief → „Zur Akademie reisen“ (der zehnte, „Bewegung außerhalb der Regeln“, arbeitet nur über die API); `WorldApiTest::testNewCharacterArrivesOnThePlaza`; Screenshots `t15-plaza-hud-*` | simuliert (Desktop + 844×390); echtes Gerät: nicht getestet |
| 2 | Der eigene Charakter vollständig steuerbar ist. | erfüllt (alle drei Eingabewege automatisiert) | Antippen: `world.spec.ts` „Kollision“ (echter Klick/Tipp auf die Leinwand bewegt die Figur bis an die Mauer), Wegfindung wie beim Antippen in allen Welt-Tests (`walkTo`); **Tastatur** (Desktop, Pfeiltaste) und **Joystick** (844×390, Zeigerziehen) in `world.spec.ts` „Steuerung“ inkl. Serverübernahme der Position; Ansprechen/Lesen/Betreten per Interaktionsknopf in „Tutorial“, „Entdeckung“, „Trainingsarena“, `hud.spec.ts`; Zoom per Knopf/Mausrad/Geste in `hud.spec.ts`; Wegfindung in Vitest (`world.test.ts`) | automatisiert + simuliert; echtes Gerät: nicht getestet (Joystick nur mit emulierten Zeigerereignissen, nicht mit einem Finger) |
| 3 | Die Charakterindividualisierung sichtbar ist. | erfüllt | `world.spec.ts` „Individualisierung sichtbar“: Pixelprobe an der Robenmitte der Figur in der Welt; Licht über eine Elfenbein-Robe an derselben Stelle geeicht; Karmesin, Smaragd und Violett treffen jeweils die eigene Palettenfarbe (Abstand ≤ 0,5 von 255 im protokollierten 844×390-Lauf, Schwelle < 20); `rig.test.ts` (jede Frisur mit Haarfarbe und jede Robenfarbe in jeder der fünf gezeichneten Ansichten, Körperbau/Gesicht/Augen/Gewand verändern das Bild); HUD-Porträt aus derselben Figur (`hud.spec.ts`) | automatisiert + simuliert; echtes Gerät: nicht getestet |
| 4 | Kollisionen zuverlässig funktionieren. | erfüllt | `world.spec.ts` „Kollision: Antippen der Mauer und Laufen gegen die Mauer“ – (1) echter Tipp auf die Nordmauer: die Figur läuft mindestens 1,5 Kacheln bis an die Mauer, nicht hinein; (2) 1,5 s Pfeiltaste ohne Wegfindung gegen die Mauer: Position alle 30 ms abgetastet, die Figur kommt bis y < 2 und nie unter y = 1, alle Sync-Antworten ohne Korrektur, Serverposition diesseits. Gegenprobe: mit abgeschalteter Client-Kollision (`step()` in `WorldScene`) schlägt der Test fehl (y = 0,47), geprüft am 14.12.2026; `WorldApiTest::testWallsCannotBeCrossed`, `…SpeedHackIsCorrectedAndReported`, `…MovementBudgetCannotBeBanked`, `…SavedPositionOnBlockedTileIsMovedToNearestSpawn`; `world.spec.ts` „Bewegung außerhalb der Regeln wird korrigiert“; Vitest `world.test.ts` (Wegfindung), `depth.test.ts`, `discoveries.test.ts` (Standplätze begehbar) | automatisiert + simuliert. Einschränkung: die E2E-Prüfung nutzt die äußere Nordmauer des Platzes; Innenwände prüft der Server-Test (`testWallsCannotBeCrossed`) |
| 5 | Kartenwechsel funktionieren. | erfüllt | `world.spec.ts` „Tutorial“ (Platz → Eingangshalle → Halle der Schulen → Eingangshalle → Bibliothek, jeweils Banner, Klang der neuen Karte), „Trainingsarena“ (Platz → Arena); `WorldApiTest::testEveryPassageLeadsToItsTarget`, `…PortalRequiresProximity`, `…AllPortalsLeadToMapsOrAreLockedForGood`, `DiscoveryApiTest::testHiddenRoomOpensOnlyAfterTheDiscovery`; `hud.spec.ts` (HUD-Werte nach Kartenwechsel = Portal-Antwort); Screenshot-Lauf durchquert alle 8 Karten auf allen 6 Viewports (`t15-*`) | automatisiert + simuliert; echtes Gerät: nicht getestet |
| 6 | NPC-Dialoge funktionieren. | erfüllt | `world.spec.ts` „Ankunft“ (Vaelorian), „Tutorial“ (Liora, Meister Cryon, Wenna mit Rätsel), „Lebendige NPCs“ (Cassian im Wanderbereich); `WorldApiTest::testTalkRequiresNpcNearbyOnSameMap`, `…TalkUsesWanderArea`, `…DialogueNodesCannotBeSkipped`, `…ConditionLockedChoiceIsHiddenAndRejected`, `…TeacherRecognisesOnlyStudentsOfOwnSchool`, `…EveryTeacherStandsOnTheSchoolHallAndCanBeAddressed`; `world.test.ts` (Dialoggraph); Screenshots `t15-dialog-*` | automatisiert + simuliert; echtes Gerät: nicht getestet |
| 7 | Die Position nach einem erneuten Login erhalten bleibt. | erfüllt | `world.spec.ts` „Position bleibt nach Ab- und Anmelden erhalten“ (Abmelden im Weltmenü, Anmelden mit E-Mail/Passwort, „Spielen“ → gleiche Kachel ±0,6, Karte gleich); „Tutorial“ und „Entdeckung“ (Neuladen → gleiche Karte/Zustand) | simuliert (Desktop + 844×390); echtes Gerät: nicht getestet |
| 8 | Das Tutorial spielbar ist. | erfüllt | `world.spec.ts` „Tutorial“ vollständig bis „Willkommen in Arcantis“ mit Fortschritt nach Neuladen; `WorldApiTest::testFullTutorialProgression`, `…OldTutorialProgressMapsToTheNewSteps`; `npcBrain.test.ts` (Questmarker) | automatisiert + simuliert; echtes Gerät: nicht getestet |
| 9 | Die Benutzeroberfläche auf mobilen Viewports funktioniert. | erfüllt **nur simuliert** | `world.spec.ts` (10) und `journey.spec.ts` (2) vollständig zusätzlich auf 844×390 mit Touch-Emulation (12 Tests im Projekt `phone-landscape-sim`); `hud.spec.ts` „Layout 740×360/667×375“ (keine Überlappung, alles im Bild, Tippflächen ≥ 44 px, kurze und lange Knopftexte); Joystick in „Steuerung“; Screenshots aller Motive auf 667×375, 740×360, 844×390, 932×430 | simuliert; **echtes Gerät: nicht getestet**; Safe-Area-Insets nicht emuliert |
| 10 | Keine kritischen Browserfehler auftreten. | erfüllt | Jeder Test in `world.spec.ts` (beide Projekte) sammelt Konsolenfehler und Seitenausnahmen und schlägt bei jedem Fehler fehl; aussagekräftig ist das für die 9 Tests, die die Welt im Browser laden („Bewegung außerhalb der Regeln“ arbeitet nur über die API). Erlaubt sind nur der dokumentierte 401 von `/auth/me` ohne Sitzung und, nur im Tutorial, der gewollte 403 an der Gartenbarriere (KNOWN_ISSUES #11). Screenshot-Lauf über 6 Viewports: ebenfalls nur diese beiden Meldungen, keine Seitenausnahme. `hud.spec.ts`, `journey.spec.ts`, `security.spec.ts`, `two-factor.spec.ts` sammeln die Konsole nicht | simuliert (Chromium; Safari/Firefox nicht geprüft) |
| 11 | Bestehende M0- und M1-Tests weiterhin bestehen. | erfüllt | PHPUnit 132/132 (darin u. a. `AuthApiTest`, `CharacterApiTest`, `RanksAndPermissionsTest`, `TwoFactorLoginTest`, `MigrationTest`, `RouterTest`, `TotpTest`, `PasswordPolicyTest`, `CharacterNameTest`); Vitest 170/170 (darin `content.test.ts`, `reconnect.test.ts`, `settings.test.ts`); E2E `journey.spec.ts` (beide Projekte), `security.spec.ts`, `two-factor.spec.ts` grün im Gesamtlauf (32/32) | automatisiert + simuliert |
| 12 | Neue automatisierte Tests für M2 vorhanden sind. | erfüllt | PHPUnit: `WorldApiTest` (32), `DiscoveryApiTest` (9), `CombatStateTest` (10), `MapGridTest`, `CharacterStatsTest` u. a.; Vitest: `world.test.ts`, `npcBrain.test.ts`, `rig.test.ts`, `animator.test.ts`, `cutscene.test.ts`, `hud.test.ts`, `ambient.test.ts`, `depth.test.ts`, `discoveries.test.ts`, `combat.test.ts` u. a.; E2E: `world.spec.ts` (10 Tests × 2 Projekte), `hud.spec.ts` (3) | automatisiert + simuliert |
| 13 | Aussagekräftige Screenshots der tatsächlichen Spielwelt vorliegen. | erfüllt | 84 Screenshots `screenshots/t15-*` (gitignored, lokal): 14 Motive (Ankunft: Portal und Erscheinen, Gespräch, Platz mit HUD, Lesefenster, Arena, Markt, Gartenbarriere mit Sperrtext, Eingangshalle, Portalhalle, Halle der Schulen, Bibliothek, Stilles Archiv, Weltmenü) × 6 Viewports, alle angesehen; dazu frühere `t9-*`, `t10-*`, `hud-*`, `npc-*`, `discovery-*`, `arena-*`. Befund unten | simuliert (Headless-Chromium) |
| 14 | Sicherheitsrelevante API-Manipulationen getestet wurden. | erfüllt | siehe Aufstellung unten, einschließlich aller Ratenbegrenzungen (Login, Registrierung, Welt: `state`, `sync`, Aktionen) | automatisiert (PHPUnit gegen MariaDB) + simuliert (E2E gegen laufenden Server) |

Aufstellung zu Bedingung 14 (Testnamen):
- **IDOR / fremde Daten:**
  - `CharacterApiTest::testCannotTouchForeignCharacters`
  - `security.spec.ts` „IDOR: fremde Charaktere können weder gewählt noch gelöscht werden“
  - `DiscoveryApiTest::testDiscoveriesAreIsolatedPerCharacterAndNeedLogin`
  - `WorldApiTest::testPrologFlagAndIsolationBetweenAccounts`
  - `…RequiresSelectedLivingCharacter` (`no_character`)
  - `…ArrivalRequiresLogin`
- **CSRF / Herkunft:**
  - `AuthApiTest::testCsrfIsRequiredForWrites`, `…ForeignOriginIsRejected`, `…OriginIsRejectedWhenNoOriginsAreConfigured`
  - `DiscoveryApiTest::testDiscoverNeedsCsrf`
  - `security.spec.ts` „Schreibzugriff ohne CSRF-Token wird abgelehnt“, „Fremde Herkunft wird abgelehnt, auch mit gültigem Token“
- **Anmeldung:**
  - `security.spec.ts` „Ohne Anmeldung keine Charakterdaten“
  - `AuthApiTest::testWrongPasswordAndUnknownAccountLookIdentical`, `…SessionTokenIsStoredOnlyHashed`, `…BannedAccountCannotLoginAndSessionsDie`
  - `TwoFactorLoginTest::testWrongCodeIsRejectedAndLogged`, `…WrongPasswordNeverRevealsSecondFactor`
- **Manipulierte Portale / Karten** (`WorldApiTest::testLockedAreasCannotBeEnteredByManipulation`):
  - Barriere-Portal: 403 `portal_locked`, auch mit gesetztem Flag.
  - Fremder Portalname einer anderen Karte: 404.
  - Sync mit der Zielkarte eines versperrten Bereichs: 409 `wrong_map`.
  - Position unverändert.
  - Bewegung in die Barriere: `move_blocked` gemeldet.
  - Weitere Tests: `…PortalRequiresProximity` (`portal_far`), `…AllPortalsLeadToMapsOrAreLockedForGood`, `DiscoveryApiTest::testHiddenRoomOpensOnlyAfterTheDiscovery` (`portal_locked` vor dem Fund).
  - E2E: `world.spec.ts` „Bewegung außerhalb der Regeln wird korrigiert“ (Portal aus der Ferne → 409).
- **Bewegung:**
  - `WorldApiTest::testSpeedHackIsCorrectedAndReported`, `…MovementBudgetCannotBeBanked`, `…WallsCannotBeCrossed`, `…RejectsWrongMapAndMalformedPaths` (`wrong_map`, kaputte Pfade)
  - `world.spec.ts` „Bewegung außerhalb der Regeln wird korrigiert“ (Teleport, Wand)
- **Entdeckungen:**
  - `DiscoveryApiTest::testUnknownKeyIs404`, `…OtherMapIs409WrongMap`, `…TooFarIs409`
  - `…MovementIsAppliedBeforeTheDistanceCheck` (Teleport-Korrektur vor der Prüfung)
  - `…FirstFindThenRepeatWithoutReward`
- **Gespräche:**
  - `WorldApiTest::testTalkRequiresNpcNearbyOnSameMap` (`npc_far`, andere Karte)
  - `…TalkUsesWanderArea` (`npc_far` außerhalb)
  - `…DialogueNodesCannotBeSkipped`, `…ConditionLockedChoiceIsHiddenAndRejected`
  - `world.spec.ts` „Lebendige NPCs“ (Anfrage enthält keine NPC-Position)
- **Kampfzustand:**
  - `CombatStateTest::testEnterBlocksWorldActionsWith409InCombat` (`in_combat` auf `sync`, `portal`, `talk`, `choose`, `discover`, `arrival-complete`, `prolog-complete`)
  - `…HammeringSyncInCombatIsNotCheating`, `…NoHttpEndpointStartsOrEndsCombat`, `…EnterTwiceAndInvalidInputAreRejected`
- **Wirtschaft:**
  - `WorldApiTest::testNoEndpointGrantsGold`, `…StateIncludesStatsAndZeroGold`
  - `DiscoveryApiTest::testFirstFindThenRepeatWithoutReward`
- **Eingaben:**
  - `CharacterApiTest::testRejectsInvalidSchoolAndAppearance`
  - `security.spec.ts` (manipulierte Erscheinung → 400)
  - `AuthApiTest::testUnknownRouteAndInvalidJson`
  - `RouterTest::testRejectsNonNumericIdsAndWrongMethods`
- **Ratenbegrenzung** (alle mit 429 `rate_limited`; Welt-Eimer per vorbelegter `rate_limits`-Zeile und stehender Test-Uhr, damit der Test schnell bleibt):
  - `AuthApiTest::testLoginIsRateLimitedPerEmail` (Login je E-Mail)
  - `AuthApiTest::testRegistrationIsRateLimitedPerIpFivePerHour` (5 Registrierungen, die 6. → 429, nur 5 Konten; nach einer Stunde wieder frei)
  - `WorldApiTest::testActionBucketAllows120PerMinuteThen429ForAllActions` (120. Aktion geht durch; danach `talk`, `discover`, `portal`, `choose`, `prolog-complete`, `arrival-complete` → 429, ohne Flag und ohne Anti-Cheat-Meldung; `sync` bleibt erreichbar; nach 60 s wieder frei)
  - `WorldApiTest::testSyncBucketAllows240PerMinuteThen429WithoutMoving` (241. Sync → 429, Figur bleibt stehen)
  - `WorldApiTest::testStateBucketAllows60PerMinuteThen429` (61. Abruf → 429, Aktionen unabhängig)
- **Rechte:** `RanksAndPermissionsTest` (genau sechs Ränge, kritische Rechte nie über Rollen, Deny schlägt Rolle, Betreiber-Schutzregeln)

Ergebnis: **alle 14 Bedingungen erfüllt** – mit der Einschränkung, dass Bedingung 9 (mobile Viewports) nur in simulierten Browser-Viewports geprüft ist. Die Zusatzforderung von §11, ehrlich zu dokumentieren, was auf echten Smartphones getestet wurde, ist oben beantwortet: **nichts**.

### Weitere Abnahmepunkte aus Spec und Plan (ergänzend)

| Punkt | Ergebnis | Beleg |
|---|---|---|
| Iso-Grafik aus KI-Sprites, Herkunft je Asset; keine fremden Spielassets | erfüllt (visuelles Urteil) | `docs/ASSET_LICENSES.md`, `spriteManifest.test.ts`, `sprites.test.ts`; anschließende Mauern bleiben prozedural (KNOWN_ISSUES #16) |
| Ankunftssequenz überspringbar, `arrival_seen` genau einmal, nie erneut erzwungen | erfüllt | `world.spec.ts` „Ankunft“, `cutscene.test.ts`, `WorldApiTest::testArrivalBringsCharacterToThePlazaUntilSeen`, `…ArrivalFlagIsIdempotent` |
| HUD-Werte nur aus Serverantworten; keine Menüs ohne Funktion | erfüllt | `hud.test.ts`, `hud.spec.ts`, `CharacterStatsTest` |
| Gold 0, kein Vergabeweg, keine provisorischen Belohnungen | erfüllt | `WorldApiTest::testNoEndpointGrantsGold`, E2E Gold 0 nach Entdeckung und in der Arena |
| Zehn Gebiete, gesperrte sichtbar begrenzt und serverseitig unbetretbar | erfüllt (7 begehbare Karten + 3 versperrte Bereiche, dazu das versteckte Stille Archiv) | siehe Bedingung 14 und 5 |
| Acht Lehrkräfte mit den Namen der Direktive | erfüllt | `world.test.ts` („Acht Lehrer“), `WorldApiTest` |
| Wandernde NPCs mit Blick zum Spieler | erfüllt | `npcBrain.test.ts`, `world.spec.ts` „Lebendige NPCs“ |
| Geheimnisse als serverseitige Flags | erfüllt | `DiscoveryApiTest`, `world.spec.ts` „Entdeckung“ |
| M3-Schnittstellen ohne Kampf und Belohnung | erfüllt (nur Schnittstellen, KNOWN_ISSUES #28) | `CombatStateTest`, `world.spec.ts` „Trainingsarena“ |
| Umgebungsklang je Gebiet | implementiert, **nicht nach Gehör geprüft** | `ambient.test.ts` (WebAudio-Attrappe); E2E prüft nur den angeforderten Klang (KNOWN_ISSUES #29) |
| Sync höchstens 1×/s, keine Datenbankabfrage pro Bild | erfüllt | `SYNC_INTERVAL_MS = 1000`; `WorldController` sendet Wegpunkte im 1-s-Takt und einmal beim Verlassen der Welt |
| Migrationen mit `.up`/`.down`, Up/Down/Up | erfüllt (0004, 0005) | `MigrationTest`, `CombatStateTest::testMigrationUpDownUp` (MariaDB; MySQL 8 nicht geprüft) |
| Phaser weiter separates Bundle | erfüllt | Tabelle „Letzte Testläufe“ |
| Bildrate | nur **Headless-Messung** | Task 15 (`fps()` im Stillen Archiv, Software-Rendering): 667×375 45, 740×360 45, 844×390 45, 932×430 41, 1180×820 18, 1920×1080 11 fps; keine Aussage über echte Geräte; Nach-Messung M3-A Task 6 (gezählte Bilder): 844×390 59,8, 1920×1080 21,5 fps (vorher gezählt 48,6 bzw. 11,7) – `docs/PERFORMANCE.md` |

Screenshot-Befund Task 15 (alle 84 Bilder angesehen, Headless-Chromium, **simuliert**): Keine Überlappung von HUD-Elementen, keine abgeschnittenen Texte in Gespräch, Lesefenster (auf 667×375/740×360 einseitig) und Menü, Porträt/Werte/Gold/Minimap auf allen Viewports lesbar, alle acht Karten zeichnen ihre KI-Grafik. Kein Mangel, der eine Codeänderung rechtfertigte; kleinere kosmetische Punkte als KNOWN_ISSUES #31 festgehalten (Barriereschild und Figur überdecken sich je nach Viewport unterschiedlich, Durchgangsbeschriftung über dem Gesicht der Figur am Ankunftspunkt eines Durchgangs, mittige Meldung verdeckt auf kleinen Querformaten kurz die Figur) sowie der bekannte Punkt #17 (Questziel verdeckt Namensschilder am oberen Rand, auch auf 667×375/740×360). Behoben in Task 15 wurde nur ein Nicht-Bild-Mangel: `/status` meldete lokal noch `0.1.0-m1` (Seeder, siehe CHANGELOG).

## M3-A – Stabilisierung und Performance (Paketabschluss, 17.12.2026)

Vorbereitungspaket für M3 „The First Duel“ (Plan `docs/superpowers/plans/2026-12-17-m3a-preflight.md`, Spec §6 und §14, 14 hat Vorrang). **Kein Kampf, kein Endpunkt zum Kampfbeginn** – das Paket härtet das Fundament. Commits `66e217a` … `881718b` (Branch `claude/m3-the-first-duel`, nicht gepusht). Version unverändert 0.3.0-m2q (0.4.0-m3 folgt am Ende von M3).

| Task | Inhalt | Status | Belege |
|---|---|---|---|
| 1 | Sperrreihenfolge (`CombatLock` zuerst), Zustandsversion, Migration 0006 | Getestet | `CombatLockTest`, `CombatStateTest`, `MigrationTest` |
| 2 | `IdempotencyStore` (24 h, an Charakter/Endpunkt/Hash gebunden) | Getestet | `IdempotencyStoreTest` (11 Tests; Fix-Welle: 12) |
| 3 | `CombatGate` mit Zonenprüfung, Abklingzeit, `combat:release` (kein HTTP-Endpunkt) | Getestet | `CombatGateTest`, `ChallengeRulesTest`, `MapGridTest` |
| 4 | Parallelitätstests mit mehreren Datenbankverbindungen | Getestet (Wiederholungen, kein Beweis) | `ConcurrencyTest` (7 Tests, je 20 Wiederholungen, 0 Deadlocks, 0 verspätete Worker; Fix-Welle: 8 Tests inkl. 8 Charaktere parallel); Gegenprobe in `usePortal` schlug in der 10. Wiederholung fehl |
| 5 | Ladezeitlimits, Ersatzgrafik, Fehlerseite, `client-errors` | Getestet (simuliert) | `loadTasks.test.ts`, `ClientErrorApiTest`, `LoadError.test.tsx`, `e2e/loading.spec.ts` |
| 6 | Performance-Untersuchung (Füllrate), Boden backen, MSAA aus | Gemessen – nur headless/simuliert | `tools/perf/profile-world.mjs`, `PERFORMANCE.md` |
| 7 | Grafikprofile, Energiesparen, Automatik, `?perf=1` | Getestet (simuliert) | `graphicsProfile.test.ts`, `autoQuality.test.ts`, `settings.test.ts`, `e2e/graphics.spec.ts` |

### Abnahme der relevanten Bedingungen aus Spec §10 (Direktive §22)

| # | Bedingung | Stand nach M3-A | Beleg |
|---|---|---|---|
| 1 | Die bekannte Race Condition aus M2 geschlossen und getestet | **erfüllt** | Sperrreihenfolge und Mehrverbindungstests (`CombatLockTest`, `ConcurrencyTest`: Kampfbeginn gegen Portal/Sync/Entdecken/Kampfbeginn/Kampfende, genau ein Ausgang); KNOWN_ISSUES Nr. 28. Grenzen: Erkennung einer fehlenden Sperre ca. zwei Drittel je Lauf; Entdeckungs-Flag-Transaktion von der Gegenprobe nicht erfasst |
| 16 | Festhängende Kämpfe sicher aufgelöst werden können | **teilweise** | `combat:release <characterId>` (CLI, Audit, getestet in `CombatGateTest`). **Offen (M3-B):** Recovery mit echten Kampfsitzungen (Spec 6.2/14.5, Abwesenheit ist kein Abbruch, Auflösung ohne Daemon) – ohne Sitzungen gibt es nichts aufzulösen (Ledger-Entscheidung 4) |
| 21 | Die bekannten Performance-Probleme untersucht und dokumentiert | **erfüllt (nur headless)** | `PERFORMANCE.md` mit Messmethode (`tools/perf/profile-world.mjs`, gezählte Bilder, SwiftShader). 1920×1080 Hoch/Ultra bleibt headless unter 30 fps; **keine Gerätemessung** – iPhone-Messung folgt über das Staging-Paket (M3-B) |
| 19 | Die bisherigen Tests weiterhin bestehen | **erfüllt für M3-A** | Gesamtlauf siehe Tabelle „Letzte Testläufe“ oben |

Die übrigen Bedingungen (2–15, 17, 18, 20, 22) werden erst mit M3-B bis M3-D und dem Abschluss von M3 bewertet; sie sind **nicht** erfüllt oder geprüft.

### Offene Punkte (ehrlich)

Vollständig in `KNOWN_ISSUES.md` (Nr. 18, 28, 32–44). Kurzfassung:
- Alle Bildraten sind headless/simuliert (SwiftShader), keine Gerätewerte; 1920×1080 Hoch/Ultra < 30 fps headless; Messung auf dem iPhone steht aus.
- Automatik „Automatisch“: echter Messpfad nicht Ende-zu-Ende abgedeckt (Playwright fixiert „Hoch“); Wiederherstellung des gebackenen Bodens nach WebGL-Kontextverlust ungetestet.
- Niedrig: weiche und dynamische Schatten sehen bis M3-B gleich aus. (Unscharfe Namensschilder: behoben in der Fix-Welle, siehe unten.)
- Laden: `?loadTimeout` auch in Produktion (nur verkürzend) und bleibt beim Neuladen; Platzhalterfiguren außerhalb des 60-s-Fensters; Fehlerseite läuft auf 844×390 mit offenen Details einige Pixel über. (Gesamtlimit mit nur entbehrlichen Aufgaben und Szene ohne `READY`: behoben in der Fix-Welle.)
- Profiling-Läufe legen `perf-…@arcantis.test`-Konten in der lokalen Entwicklungsdatenbank an (nur Dev).
- ForgeGUI: vier Probe-Generierungen (nicht eingebunden), Musikkosten je 60 s noch nicht ermittelt, Serie nicht freigegeben, prozeduraler WebAudio-Rückfall zwingend (`ASSET_LICENSES.md`).

### Fix-Welle nach dem Gesamtreview (17.12.2026)

Review `.superpowers/sdd/2026-12-17-m3a-preflight/final-review.md`, alle vier „Important“-Befunde behoben:

| Befund | Änderung | Status | Belege |
|---|---|---|---|
| I1 Deadlock zwischen verschiedenen Charakteren im Idempotenzspeicher (Lückensperre) | `IdempotencyStore::once` fügt zuerst einen Platzhalter ein (`INSERT … ON DUPLICATE KEY UPDATE`), liest nur vorhandene Schlüssel gesperrt; Sperrreihenfolge um `combat_idempotency` ergänzt (ARCHITECTURE) | Getestet | `ConcurrencyTest::testBeginManyCharactersParallel` (8 Charaktere, 8 Prozesse, vorher 5/5 Läufe 500 durch Deadlock; danach 20 Läufe × 20 Wiederholungen, 0 Deadlocks), `IdempotencyStoreTest::testOpenOnceDoesNotBlockOtherCharacter` (vorher 1205) |
| I2 Schilder in Niedrig unlesbar | DOM-Ebene über der Leinwand (`domLabels.ts`) | Getestet (simuliert) | `e2e/graphics.spec.ts`, Screenshots 844×390/667×375 Niedrig/Hoch (`screenshots/i2-*`, Pixeldichte 3, simuliert) |
| I3 Schwarzer Bildschirm, wenn die Szene nie READY meldet | Szenen-Wächter, Fehlerart `scene`, Meldung ans Fehlerprotokoll | Getestet (simuliert, DEV-Haken) | `e2e/loading.spec.ts` (2 neue Tests), `LoadError.test.tsx`, `ClientErrorApiTest::testAcceptsSceneKind` |
| I4 Gesamtlimit mit nur entbehrlichen Assets → Fehlerseite | Ersatzgrafik und weiter, nur kritisch offen → Fehlerseite | Getestet | `loadTasks.test.ts` (2 neue Fälle) |

### Übergabe an M3-B

Bewusst offen und als erste Schritte des M3-B-Plans vorgesehen (Details `KNOWN_ISSUES.md` Nr. 44):
1. **Erste Aufgabe:** Sperrreihenfolge für `lockPosition`/`finish` erzwingen (Wächter „Kampfzeile gehalten“), statt sie nur zu dokumentieren.
2. `CombatGate::begin` in ein wiederverwendbares Gerüst teilen (Start, `tutorial/start` ohne Spawn, `tutorial/skip`).
3. Ablehnungen, die ein Anti-Cheat-Ereignis festhalten, geben den 4xx-Status aus der `once`-Wirkung **zurück** statt zu werfen.
4. HTTP-Wettlauftests (`php -S` mit mehreren Workern + `curl_multi`, Spec 6.1/14.4) mit den ersten HTTP-Kampfendpunkten.
5. `combat:release` bricht zusätzlich die Kampfsitzung ab (`ABORTED`, `combat_invalid`).
6. Echter Messpfad der Automatik Ende-zu-Ende testen, bevor das iPhone-Staging-Paket entsteht.

### M3-B Task 13: Simulation und Balancing

`php backend/bin/arcantis sim:combat [--school=…] [--enemy=…] [--runs=…] [--seed=…] [--csv=…]` simuliert Kämpfe mit der echten Engine (`Domain/Combat/Sim`, einfache Spielerpolitik). Werte aller Schulen, Gegner, des Bosses und mehrerer Zauber/Reaktionen angepasst; Referenzlauf mit 2000 Läufen und alle Änderungen in `BALANCING.md` Abschnitt 9. **Getestet:** `SimulatorTest`, `BalanceTargetsTest` (Zielwerte, 500 Läufe, ≈ 40 s). Offene Punkte: `KNOWN_ISSUES.md` Nr. 45–47.

**Nachbesserung (Fix-Runde 1):** Dauerhafte Startmarker kehren nach Verbrauch durch eine Reaktion erst nach zwei vollen Runden zurück (`StatusEngine::MARKER_REARM_ROUNDS`, gespeichert im Kampfzustand); Reaktionen dafür stärker (Wildfeuer 10/3, Kristallentladung 29, Raumzeitbruch 27). Schadende Angriffe der Standardgegner treffen mit ≥ 60 %, das Urteil mit 75 % (Boss-Normalangriffe bewusst 40–43 %, offen in Nr. 46); Gegner, Schul-LP und Boss neu abgestimmt. `sim:combat` zeigt beim Boss Phase 3 und Urteile und mit `--mirror` den Spiegel. **Getestet:** `EnemyBalanceTest` (Gegnertabelle = JSON, Trefferuntergrenzen), `EnemyAiTest` (Abklingzeit, auch über echte Runden), `BalanceTargetsTest` (zusätzlich Phase 3/Urteil), Referenzlauf mit 2000 Läufen: alle Paarungen in den Zielwerten.

## M3-B – Kampf-Engine (Server) (Paketabschluss, 18.12.2026)

Serverautoritatives Solo-PvE-Kampfsystem (Plan `docs/superpowers/plans/2026-12-17-m3b-combat-engine.md`, Spec §6.1–6.2, 7, 9, 14). **Nur Serverseite:** keine Arena, keine Kartenoberfläche, keine Gegner in den Karten (M3-C/M3-D). Commits `e50bd4f` … `080acbb` plus dieser Abschluss (Branch `claude/m3-the-first-duel`, nicht gepusht; zwischen Plan `2d92ec5` und `080acbb` liegen 21 Commits, darunter reine Doku-Commits zu ForgeGUI). Version unverändert 0.3.0-m2q.

| Task | Inhalt | Status | Belege |
|---|---|---|---|
| 1 | Zauberübersicht (24 Zauber, 15 Statuseffekte, 4 Reaktionen, Konstanten), Lebensfunke als Heilkarte | Getestet | `e50bd4f`, `f29c901`; `BALANCING.md` §8; `shared/data/combat.json`, `content/` |
| 2 | Migration 0007, erzwungene Sperrreihenfolge (`CombatLock::assertHeld`) | Getestet | `39ab41a`; `MigrationTest::testCombatEngineUpDownUp`, `LockOrderGuardTest` |
| 3 | Engine-Kern: Seed-Zufall, Zustand, Formeln, Decks | Getestet | `ca97119`; `RngTest`, `FormulasTest`, `BattleStateTest`, `DeckBuilderTest` |
| 4 | Effekt-Engine: 15 Statuseffekte, 4 Reaktionen, Resonanz | Getestet | `3c4fbc3`, `55074a1`; `EffectEngineTest`, `StatusEngineTest`, `ReactionsTest` |
| 5 | Acht Gegner, Boss-Daten, Gegner-KI | Getestet | `6f537d7`; `EnemyAiTest`, `EnemyContentTest` |
| 6 | Rundenauflösung, Ergebnisprüfung, Boss in drei Phasen | Getestet | `9f7a9f1`; `RoundResolverTest`, `BossRulesTest`, `PhaseTest`, `CombatEngineTest` |
| 7 | Kampfdienst: Speicherung, Aktionen, Flucht, Niederlage, Belohnungen genau einmal | Getestet | `b5605cb`; `CombatServiceTest`, `RewardServiceTest` |
| 8 | Kampftutorial (Lehrdeck, Skript, Meilenstein, Überspringen) | Getestet | `b0d3485`, `615c46a`; `CombatTutorialTest` |
| 9 | HTTP-Endpunkte mit Idempotenz, Validierung, Ratenbegrenzung, Anti-Cheat-Meldungen | Getestet | `951dd4c`, `605bc10`; `CombatApiTest` |
| 10 | Jeder Zauber und jede Reaktion im echten Kampf über die API | Getestet | `e477fa5`; `SpellCoverageTest`, `ReactionFightTest` |
| 11 | Recovery: Nachholen, Pause, Abbruch nach 24 h, Freigabe ohne Belohnung | Getestet | `f0d6159`; `CombatRecoveryTest` |
| 12 | HTTP-Wettlauftests (mehrere PHP-Arbeitsprozesse, `curl_multi`) | Getestet (Wiederholungen mit Überlappungsnachweis, kein Beweis) | `5daae8f`, `803e6f0`; `Concurrency/HttpRaceTest` (9 Tests, 14 621 Assertions, 34 s) |
| 13 | `sim:combat` und Balancing aller Schulen | Getestet (einfache Simulationspolitik) | `0a7d105`, `080acbb`; `SimulatorTest`, `BalanceTargetsTest`, `EnemyBalanceTest`; `BALANCING.md` §9 |
| 14 | Dokumentation und Abnahme (dieser Abschnitt) | – | Volle Regression siehe Tabelle „Letzte Testläufe“ |

### Abnahme nach Spec §10 / Direktive §22 (Stand nach M3-B)

Ehrlich gelesen: Der **Serverteil** ist nachgewiesen; Bedingungen, die Oberfläche, Arena oder Gerätetests verlangen, bleiben offen. „Getestet“ = durch die genannten automatisierten Läufe abgedeckt (kein Client, keine echten Geräte).

| # | Bedingung | Stand | Beleg / offen |
|---|---|---|---|
| 1 | Race Condition aus M2 geschlossen | erfüllt (M3-A, bestätigt) | siehe M3-A; zusätzlich `HttpRaceTest` auf HTTP-Ebene |
| 2 | Spieler können Gegner herausfordern | **Serverteil erfüllt**, Bedienung offen | `POST combat/start` (`CombatApiTest`); in der Welt fehlen Gegner-Spawns (M3-D) und der Knopf (M3-C) |
| 3 | Übergang in die Kampfarena | **offen** | M3-C |
| 4 | Rundenbasiertes Kampfsystem vollständig | **Serverteil erfüllt** | `RoundResolverTest`, `CombatEngineTest`, `CombatServiceTest`, `SpellCoverageTest`; `COMBAT_SYSTEM.md` §15; Abweichungen KNOWN_ISSUES Nr. 50 |
| 5 | Mindestens 24 Zauber nutzbar | **teilweise** (Server: 24 Zauber in echten Kämpfen über die API gewirkt) | `SpellCoverageTest`; „nutzbar“ für Spieler erst mit Oberfläche (M3-C) |
| 6 | Signaturzauber je Schule | Server erfüllt (acht Signaturzauber, Kosten 6–8) | `BALANCING.md` §8.2, `SpellCoverageTest`; Darstellung offen |
| 7 | Kartenziehen und Deckvalidierung | **erfüllt (Server)** | `DeckBuilderTest` (12 Karten, Signatur 1×, Mischen per Seed), Tausch in `CombatServiceTest`/`CombatApiTest`, `mercy_draw` in `CombatEngineTest`, `invalid_card` in `CombatApiTest` |
| 8 | Gegner treffen eigenständige Entscheidungen | **erfüllt (Server)** | `EnemyAiTest`, acht Gegner mit Profilliste, Boss; Grenze: KI wählt zum Auflösungszeitpunkt (Nr. 50) |
| 9 | Statuseffekte zuverlässig | **erfüllt (Server)** | `StatusEngineTest`, `EffectEngineTest`, `ReactionsTest`, `ReactionFightTest` (15 Statuseffekte, 4 Reaktionen) |
| 10 | Erster Boss vollständig besiegbar | Serverteil erfüllt, Darstellung offen | `BossRulesTest`, `PhaseTest`; Simulation: Sieg 47,3–59,5 % je Schule (`BALANCING.md` §9.2); Boss nicht in den Karten (M3-D) |
| 11 | Kampftutorial abschließbar | Serverteil erfüllt | `CombatTutorialTest`; Oberfläche offen |
| 12 | Sieg und Niederlage vollständig | Serverteil erfüllt | `CombatServiceTest`, `RoundResolverTest` (Sieg, Niederlage, gleichzeitiger Fall beider Seiten = `defeat`, Flucht) |
| 13 | Belohnungen ausschließlich serverseitig | **erfüllt (Server)** | `RewardServiceTest`, `CombatApiTest`: Belohnung nur im Übergang zu `victory` in derselben Transaktion, Recovery vergibt nie |
| 14 | Keine doppelten Belohnungen | **erfüllt (Server)** | `combat_rewards` PK `(combat_id, character_id)`, Goldjournal `ref` UNIQUE; `HttpRaceTest` (u. a. Siegaktion gegen Flucht), `IdempotencyStoreTest` |
| 15 | Wiederverbindungen funktionieren | **erfüllt (Server)** | `GET combat/state?since=<seq>`, `resume`, Nachholen verpasster Runden (`CombatApiTest`, `CombatRecoveryTest`); Client-Wiederverbinden offen (M3-C) |
| 16 | Festhängende Kämpfe sicher aufgelöst | **erfüllt (Server)** | `CombatRecovery` (Cron ≤ 50, `checkCharacter`, `combat:release`), `CombatRecoveryTest`; Abschlussreview-Welle: jede unerwartete Ausnahme im Kampf-POST und im Sweep → `combat_invalid` statt `500`/Hängen, scheiternde Kämpfe rotieren ans Ende (KNOWN_ISSUES Nr. 48 behoben, Tests dort) |
| 17 | Mobile Viewports getestet | **offen** | keine Oberfläche; M3-C (dann nur simuliert) |
| 18 | Keine kritischen Sicherheitsprobleme | **nicht bewertet** | `SECURITY.md` (Kampf M3-B); kein unabhängiges Audit; das Verfügbarkeitsrisiko Nr. 48 ist behoben |
| 19 | Bisherige Tests bestehen | **erfüllt** | 220 Vitest, 47 Playwright (Paketabschluss; in der Abschlussreview-Welle nicht neu gelaufen, kein Clientcode geändert), PHPUnit 588 (Paketabschluss 580, ursprünglich 203) – Läufe vom 18.12.2026 |
| 20 | Alle neuen relevanten Tests bestehen | **erfüllt für M3-B** | PHPUnit 588 OK (1 absichtlich übersprungen) |
| 21 | Performance untersucht und dokumentiert | erfüllt für M3-A (nur headless), für M3-B nicht neu bewertet | `PERFORMANCE.md` |
| 22 | Dokumentation vollständig aktualisiert | **für M3-B erfüllt**, M3 insgesamt offen | diese Aktualisierung (COMBAT_SYSTEM, API, DATABASE, SECURITY, ANTI_CHEAT, ARCHITECTURE, TESTING, BALANCING, KNOWN_ISSUES, CHANGELOG, PROGRESS) |

### Abschlussreview-Welle M3-B (18.12.2026)

Gesamtreview des Pakets: keine kritischen Befunde, vier wichtige, alle behoben (Details und Belege: KNOWN_ISSUES Nr. 48, 54; `COMBAT_SYSTEM.md` §15.1–15.3):
- **I-1:** `CombatService::run` fängt jede Throwable aus Laden, Nachholen und Engine ab → Abbruch `combat_invalid` mit `engineError` und Logzeile statt eines dauerhaften `500` (die Figur hing vorher fest, auch Flucht scheiterte); `\PDOException` (Deadlock-Wiederholung), `HttpException` und `LogicException('lock_order')` werden weitergeworfen (`CombatRecovery::mustPropagate`). `GET combat/state` antwortet bei einer unerwarteten Ausnahme `{invalid: true}` statt `500`.
- **I-2:** Sweep mit derselben Fehlerpolitik; scheiternde Kämpfe (Datenbankfehler) und ausgewählte, aber nach eingefrorener `abortPausedHours` > 24 noch nicht fällige pausierte Kämpfe rücken per `updated_at` ans Ende – kein Kampf belegt das 50er-Fenster dauerhaft (Nr. 48 geschlossen).
- **I-3 (Ruling 49):** Doku berichtigt – `status_resist`/`announce_cancel` gibt es noch nicht, die Wirkungen fallen still weg; Arbeit für M3-C (Nr. 54).
- **I-4 (Ruling 50):** Genau-einmal-Tore mit `INSERT … ON DUPLICATE KEY UPDATE` + `rowCount` statt `INSERT IGNORE` (Fremdschlüssel-/CHECK-Fehler werfen); `rowCount`-Semantik getestet; Sperrposition von `characters` dokumentiert (§15.2, Migration 0007 Kopfkommentar, `CombatLock`), `characters` wird bewusst nicht vor der Kampfzeile gesperrt.
- Kleinigkeiten: Kommentar zur Deadlock-Wiederholung in `Database::transaction`, Wortlaut „genau eine Ziehung“ in `Rng`/`Formulas`, `testRecoveryNeverWritesRewards` mit Gegenprobe (Boss-Sieg beim Nachholen: Journal, Geldbörse, Meilensteine, Flags, Zauber und EP unverändert; derselbe Aufbau im eigenen POST belohnt), Engine-Grenzen (`event_budget`, `unknown_event_type`) im Bericht als `engineError`.
- Läufe: PHPUnit 588 / 63 699 Assertions OK (1 übersprungen), PHPStan Level 8 ohne Fehler, Vitest 220, `typecheck` und `lint` sauber. Playwright nicht neu gelaufen (kein Client- oder Weltcode geändert).

### Übergabe an M3-C

Nicht Teil von M3-B und ausdrücklich offen:
1. **Client-Darstellung** des Kampfs (Arena, Kartenhand, Zielwahl, Ereignisprotokoll abspielen, Wiederverbinden über `GET combat/state?since=`), Übergang aus der Welt.
2. **Arena** und Darstellung; **Platzierung der Gegner in den Karten (`enemy_spawn`, `combat_zone`) gehört zu M3-D**.
3. **Playwright-Lauf je Reaktion** (Spec §14.3): jede der vier Elementarreaktionen im Browser nachweisen.
4. **Echter Messpfad der Grafik-Automatik** Ende-zu-Ende (KNOWN_ISSUES Nr. 44 Punkt 6, Nr. 39) vor dem iPhone-Staging-Paket.
5. **Offene Lade-Kleinigkeiten aus M3-A:** KNOWN_ISSUES Nr. 32, 34, 36 (`?loadTimeout` in Produktion, Platzhalterfiguren außerhalb des 60-s-Fensters, Fehlerseite 844×390 mit Details), außerdem Nr. 38 (Kontextverlust-Wiederherstellung ungetestet) und Nr. 41/43.
6. **Hinweistext „Essenz ansparen“** (Ruling 27): Wer aussetzt, behält seine Essenz – die Oberfläche muss das erklären.
7. **Ereignisse `status_resist`** (Betäubung gegen Immunität, durch Tiefenschutz verworfene Wirkung) und **`announce_cancel`** (angekündigter Bossschlag verfällt) **erst in der Engine umsetzen und dann darstellen**: Sie werden heute **nicht** erzeugt (nicht in `EventLog::TYPES`), die betroffenen Wirkungen fallen still weg (Nr. 54, Ruling 49).
8. **Audio:** ForgeGUI-Serie Abschnitt 1 (3 Musikstücke, 16 Soundeffekte) ist erzeugt, aber **nicht angehört und nicht eingebunden**; der prozedurale WebAudio-Rückfall ist zwingend; Teil 2 der Serie ab 14.01.2027 (Nr. 51, `ASSET_LICENSES.md`).
9. Server-Restpunkte, die M3-C nicht blockieren, aber vor dem Abschluss von M3 zu klären sind: 49 (`paths.content`), 52, Entscheidungen zu Nr. 45–47.
10. Messung auf echten Geräten und auf Hetzner (Nr. 1, 2, 37) steht weiter aus.

## M3–M11

Geplant, siehe `ROADMAP.md`. M3-A (Fundament) und M3-B (Kampf-Engine, nur Server) sind abgeschlossen, **M3-C in Arbeit** (Stand 26.12.2026, Task 10: ein Kampf gegen die Übungspuppe ist im Browser spielbar – Herausfordern, Arena, Kartenhand, Zielwahl, Wirken, Aussetzen, Tausch, Flucht, schlichtes Kampfende; Task 14: erste gemalte Kampfgrafik – Trainingsarena, Feuergeist, Feuerwyrm-Teile, drei Kartenillustrationen, drei Effekttexturen; Task 15: Choreografien Glutfunke, Kristallschild und Ruf des Feuerwyrms (Wyrm steigt aus einem Bodenportal, brüllt, speit Feuer, zerfällt zu Glut; voll 5,6 s, kurz 2,4 s), Schildblase aus Serverereignissen, Arena-Thema mit Lichtbahnen und Glut, KNOWN_ISSUES Nr. 85; Task 16: spielbarer Gate-Ausschnitt `e2e/battle-gate.spec.ts` – Inferno-Magier Stufe 3 fordert den Feuergeist heraus (nur über Testinhalt, E3), siegt mit Glutfunke, Kristallschild und Ruf des Feuerwyrms (fester Test-Seed) und kehrt in die Welt zurück, Aufnahmen 1280×720 und 844×390 (simuliert), KNOWN_ISSUES Nr. 86; Task 17: Gate-Review mit Befundbehebung (Balkenzahlen, Banner über Beschwörung, kleine Effekte auf kleinen Querformaten größer, Hinweistext lesbar, Kamerafokus) und Vorlage `docs/reviews/2026-12-M3C-gate.md` – **Halt am Qualitäts-Gate: Teil D (Serienproduktion) beginnt erst nach ausdrücklicher Freigabe durch den Nutzer**, KNOWN_ISSUES Nr. 87–88; Task 19: alle 24 Karten – 21 weitere Kartenillustrationen (Figma, je ein Versuch, „Auge des Sturms“ nach Gate-Nachfrage neu erzeugt, Versuch 2), Effektsymbole je Effekt (Statuseffekte mit eigenem Statussymbol), Detailzeilen mit Symbol, Entwickler-Übersicht aller Karten `client/cards.html` (nur Dev) mit Daten aus der Serverprojektion `CombatView::cardDef`, KNOWN_ISSUES Nr. 90; Task 20: lebendige Gegner – Puppe, Besen, Bücherwurm, Schattengeist, Frostling, Kristallwächter, Runengolem und Arkaner Kristall als gemalte Teile-Rigs (Figma, je ein Versuch) mit acht Animationen (neu Atmen/Schweben als Dauerschicht und Status-Zucken), Entwicklerübersicht `client/enemies.html` (nur Dev), Arena-Aufnahmen aller acht in `e2e/battle-enemies.spec.ts` (sieben davon mit nur im Browser getauschtem Gegnerschlüssel), KNOWN_ISSUES Nr. 91; weitere Choreografien, Ergebnis-Bildschirme und der Boss folgen), **M3-D nicht begonnen** (Fundament und Schnittstellen siehe `COMBAT_SYSTEM.md` Abschnitt 14 und oben), Inventar, Quests, Mehrspieler, Teamwerkzeuge, Control Center, Deployment-Paket, native Apps.
