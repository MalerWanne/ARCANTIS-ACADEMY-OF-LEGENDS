# Changelog

Format angelehnt an „Keep a Changelog“. Versionen folgen den Meilensteinen.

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
