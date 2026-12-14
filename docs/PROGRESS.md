# Fortschritt

> Stand: 14.12.2026, Branch `claude/m0-foundation`. Nur belegte Aussagen; „Getestet“ heißt: durch die unten genannten automatisierten Läufe abgedeckt.
>
> Statusstufen: **Geplant** · **In Entwicklung** · **Implementiert** · **Getestet** · **Produktiv freigegeben** · **Bekannte Probleme** (siehe `KNOWN_ISSUES.md`).
> Es ist noch **nichts produktiv freigegeben**: Es gab weder einen Test auf echtem Hetzner-Webspace noch auf echten iOS-/Android-Geräten.

## Letzte Testläufe (lokal, Cloud-Container, MariaDB 10.11, PHP 8.3.6, Node 22)

| Prüfung | Ergebnis |
|---|---|
| PHPUnit 11 (Unit + Integration gegen MariaDB) | OK – 77 Tests, 312 Assertions |
| PHPStan Level 8 (`backend/src`, `bin/arcantis`) | 0 Fehler |
| TypeScript `tsc --noEmit` (strict) | 0 Fehler |
| ESLint | 0 Fehler |
| Vitest | OK – 16 Tests in 5 Dateien |
| Playwright E2E (Desktop 1280×800 + **simuliertes** Smartphone quer 844×390) | OK – 13 Tests (Welt-Tutorial in beiden Projekten; 6 Wiederholungen des Welt-Specs ohne Fehlschlag) |
| Produktions-Build (`vite build`) | erfolgreich; Startbundle 295 kB (94 kB gzip), Welt-HUD 248 kB und Phaser-Bundle 1,57 MB (422 kB gzip) werden erst beim Betreten der Welt geladen |
| Visuelle Prüfung per Screenshot (667×375, 844×390, 1180×820, 1920×1080) | durchgeführt, gefundene Mängel behoben |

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
| Prolog (Brief, Dialog mit Vaelorian) | Getestet (Ablauf) | `journey.spec.ts` |
| Prozedurale Musik/Klänge, Lautstärke-Einstellungen | Implementiert | nicht automatisiert geprüft (Audio) |
| PWA-Manifest, Icons, Service Worker | Implementiert | Service Worker im Produktionsbetrieb **ungetestet** |
| Verbindungsbanner mit Backoff, Drehhinweis Hochformat | Implementiert; Backoff getestet | `reconnect.test.ts` |
| 2FA-Einrichtung durch Spieler/Team, Passwort vergessen, E-Mail-Bestätigung | Geplant | – |

## M2 – Welcome to Arcantis

| Funktion | Status | Beleg |
|---|---|---|
| Migration 0003 (Positionen, Flags, Dialogzustand, Anti-Cheat-Meldungen) | Getestet | `MigrationTest`, `WorldApiTest` |
| Tiled-Import (Server `MapGrid`, Client `map.ts`), 7 Karten: Portalhalle, Eingangshalle, Halle der Schulen, Akademieplatz, Bibliothek, Marktplatz, Trainingsarena | Getestet | `WorldApiTest`, `MapGridTest`, `world.test.ts` (Inhaltsreferenzen, Verbindungsgraph, geschlossene Ränder, Dialoggraph) |
| Zehn Gebiete: 7 begehbare Karten + 3 sichtbar versperrte Bereiche (Verbotener Garten, Wohnviertel, Katakomben-Eingang) als Runenwand/verschlossene Tür mit Schild; schlafende Weltportale in der Portalhalle | Getestet (Sperre serverseitig, auch gegen manipulierte Anfragen) | `WorldApiTest::testLockedAreasCannotBeEnteredByManipulation`, `world.test.ts`, `world.spec.ts` (Hinweis an der Gartenbarriere); Screenshots `screenshots/t9-*-1180.png` |
| Isometrischer Renderer (Phaser 4): prozedurale Kacheln und Objekte, Nachtlicht mit flackernden Lichtquellen, Partikel, Verdeckung, Portalringe | Implementiert | Screenshots 4 Viewports (Halle, Gespräch, Platz, Bibliothek, Menü) |
| Bewegung per Tippen (A*-Wegfindung), Joystick (Touch), Tastatur (WASD/Pfeile) | Tippen getestet; Joystick/Tastatur implementiert | `world.spec.ts` nutzt dieselbe Wegfindung wie das Antippen; Joystick nur per Screenshot, Tastatur nicht automatisiert |
| Serverautoritative Bewegung (Bewegungsuhr, Kollision, Korrektur, Meldung) | Getestet | `WorldApiTest`, `world.spec.ts` („Bewegung außerhalb der Regeln“) |
| NPCs mit Dialogen, bedingten Antworten, Platzhaltern; Gesprächsfenster mit Porträt | Getestet | `WorldApiTest`, `world.spec.ts` |
| Acht Lehrkräfte in der Halle der Schulen (Emberlyn, Cryon, Voltrix, Sylvara, Nocthar, Aurelia, Astrion, Aevar): eigene Figur, KI-Porträt, Dialog `intro`/`school`/`advice`; die eigene Lehrkraft erkennt die Schule (serverseitige Bedingung `school`) und setzt `met_teacher` | Getestet | `WorldApiTest::testTeacherRecognisesOnlyStudentsOfOwnSchool`, `…EveryTeacherStandsOnTheSchoolHall…`, `…VaelorianNamesTheTeacher…`, `world.test.ts` („Acht Lehrer“); Screenshots `screenshots/t10-*` |
| Kartenwechsel über Portale inkl. gesperrtem Ausgang | Getestet | `WorldApiTest`, `world.spec.ts` |
| Tutorial (Liora → Eingangshalle → Vaelorian → Bibliothek → Wennas Rätsel), Questziel mit Richtungspfeil | Getestet (Ablauf, Fortschritt nach Neuladen) | `world.spec.ts`; Pfeilrichtung per Screenshot geprüft |
| Weltmenü (Weiterspielen, Einstellungen, Charakter wechseln, Abmelden) | Implementiert | Screenshot; Abmelden/Wechseln nicht automatisiert in der Welt |
| Bildrate | gemessen, **nur simuliert** | Headless-Chromium mit Software-Rendering im Container: ca. 45 fps bei 844×390, 17–33 fps bei 1280×800. Nach Task 9 (14.12.2026, `__arcantisTest.fps()` nach 4 s Stillstand): 844×390 – Portalhalle 37, Halle der Schulen 39–46 (13 Lichtquellen), Platz 36, Markt 36; 1920×1080 – Portalhalle 17, Halle der Schulen 15–16, Platz 14, Markt 14. Keine Messung auf echten Geräten |

## M3–M11

Geplant, siehe `ROADMAP.md`. Noch nicht begonnen: Kampf, Inventar, Quests, Mehrspieler, Teamwerkzeuge, Control Center, Deployment-Paket, native Apps.
