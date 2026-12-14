# Fortschritt

> Stand: 14.12.2026, Branch `claude/m0-foundation`. Nur belegte Aussagen; „Getestet“ heißt: durch die unten genannten automatisierten Läufe abgedeckt.
>
> Statusstufen: **Geplant** · **In Entwicklung** · **Implementiert** · **Getestet** · **Produktiv freigegeben** · **Bekannte Probleme** (siehe `KNOWN_ISSUES.md`).
> Es ist noch **nichts produktiv freigegeben**: Es gab weder einen Test auf echtem Hetzner-Webspace noch auf echten iOS-/Android-Geräten.

## Letzte Testläufe (lokal, Cloud-Container, MariaDB 10.11, PHP 8.3.6, Node 22)

| Prüfung | Ergebnis |
|---|---|
| PHPUnit 11 (Unit + Integration gegen MariaDB) | OK – 115 Tests, 3799 Assertions (Stand Task 12) |
| PHPStan Level 8 (`backend/src`, `bin/arcantis`) | 0 Fehler |
| TypeScript `tsc --noEmit` (strict) | 0 Fehler |
| ESLint | 0 Fehler |
| Vitest | OK – 139 Tests in 18 Dateien (Stand Task 12, Fix-Runde 1) |
| Playwright E2E (Desktop 1280×800 + **simuliertes** Smartphone quer 844×390) | OK – 22 von 22 Tests in einem Gesamtlauf (Stand Task 12, 14.12.2026; zusätzlich „Entdeckung“ in `world.spec.ts` (Desktop + 844×390 simuliert); Stand Task 11: zusätzlich „Lebendige NPCs“ in `world.spec.ts` (Desktop + 844×390 simuliert); Stand Task 8: zusätzlich `hud.spec.ts` mit HUD-Werten, Zoom, Interaktion und Layoutprüfung 740×360/667×375 per Touch-Emulation – simuliert) |
| Produktions-Build (`vite build`) | erfolgreich; Startbundle 295 kB (94 kB gzip), Welt-HUD 248 kB und Phaser-Bundle 1,57 MB (422 kB gzip) werden erst beim Betreten der Welt geladen |
| Visuelle Prüfung per Screenshot (667×375, 844×390, 1180×820, 1920×1080, seit M2-Quality zusätzlich 740×360 und 932×430) | durchgeführt, gefundene Mängel behoben |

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
| Bewegung per Tippen (A*-Wegfindung), Joystick (Touch), Tastatur (WASD/Pfeile) | Tippen getestet; Joystick/Tastatur implementiert | `world.spec.ts` nutzt dieselbe Wegfindung wie das Antippen; Joystick nur per Screenshot, Tastatur nicht automatisiert |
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
| Weltmenü (Weiterspielen, Einstellungen, Charakter wechseln, Abmelden) | Implementiert | Screenshot; Abmelden/Wechseln nicht automatisiert in der Welt |
| Bildrate | gemessen, **nur simuliert** | Headless-Chromium mit Software-Rendering im Container: ca. 45 fps bei 844×390, 17–33 fps bei 1280×800. Nach Task 9 (14.12.2026, `__arcantisTest.fps()` nach 4 s Stillstand): 844×390 – Portalhalle 37, Halle der Schulen 39–46 (13 Lichtquellen), Platz 36, Markt 36; 1920×1080 – Portalhalle 17, Halle der Schulen 15–16, Platz 14, Markt 14. Nach Task 11 mit wandernden NPCs: Platz 36 (844×390) bzw. 15 (1920×1080) – unverändert. Nach Task 12 mit Funkeln (zwei Entdeckungen auf dem Platz): 35–37 (844×390) bzw. 19–29 (1920×1080). Keine Messung auf echten Geräten |

## M3–M11

Geplant, siehe `ROADMAP.md`. Noch nicht begonnen: Kampf, Inventar, Quests, Mehrspieler, Teamwerkzeuge, Control Center, Deployment-Paket, native Apps.
