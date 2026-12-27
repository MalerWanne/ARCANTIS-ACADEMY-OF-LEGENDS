# Tests

> Status: Stand Fix-Durchgang nach dem Abschlussreview M3-C (27.12.2026; Zählungen: Vitest 999 in 64 Dateien, PHPUnit 650 / 66 140 Assertions (1 absichtlich übersprungen), Playwright 126 bestanden / 93 übersprungen (Nachweis-Läufe) / 0 fehlgeschlagen von 219). Davor Paketabschluss M3-C (Task 29, 27.12.2026; Zählungen: Vitest 992 in 62 Dateien (nach Nr. 100 a: 993), PHPUnit 646 / 64 197 Assertions (1 absichtlich übersprungen), Playwright 125 bestanden / 93 übersprungen (Nachweis-Läufe) / 0 fehlgeschlagen von 218). Davor Regressionslauf nach M3-C Teil A+B (26.12.2026, Task 6; Zählungen: Vitest 220, PHPUnit 624 / 67 104 Assertions, Playwright 47). Davor Abschlussreview-Welle M3-B (18.12.2026, Version 0.3.0-m2q; Zählungen: Vitest 220, PHPUnit 588 / 63 699 Assertions, Playwright 47; Paketabschluss davor: PHPUnit 580 / 64 075; davor M3-A-Fix-Welle: PHPUnit 203 / 8310; Paketabschluss davor: Vitest 218, PHPUnit 200 / 7461, Playwright 44; siehe unten und `PROGRESS.md`; vorher Abnahme M2-Quality Task 15, 14.12.2026); die Dateitabellen für Vitest und PHPUnit unten sind noch auf M1-Stand und nennen nicht alle Dateien – maßgeblich sind die Zählungen hier und in `PROGRESS.md`. Alle Befehle und Testdateien existieren im Repository. **Implementiert (M1)** und **Geplant (Mx)** sind getrennt. Simulierte Mobilgeräte (Playwright-Emulation) sind **keine** Tests auf echten iOS-/Android-Geräten.

## Implementiert (M1)

### Zuletzt verifizierte Ergebnisse

**Regression Fix-Durchgang nach dem Abschlussreview M3-C (27.12.2026)** – wie unten: frisch gestartete lokale MariaDB 10.11 (selbst gestartet, danach per PID beendet), `php backend/bin/arcantis migrate` (nichts ausstehend, Stand 0009), vor Playwright `php backend/bin/arcantis ratelimit:clear`:

| Prüfung | Ergebnis |
|---|---|
| PHPUnit (alle drei Suiten in einem Lauf: `unit` 362, `integration` 278, `http-race` 10) | **OK – 650 Tests, 66 140 Assertions, 1 absichtlich übersprungen**, 3:58 min. Neu: `EnemyAiTest::testDueAnnouncedStrikeThatCannotBeCastIsReportedAsCancel`, `RoundResolverTest::testDueAnnouncedStrikeThatCannotBeCastEmitsAnnounceCancel`, `StatusEngineTest::testStatusOnDefeatedTargetBeyondDepthEmitsNothing`, `CombatLockTest::testGrantMarkerIsClearedWhenTheWorldWriteFails`; `CombatServiceTest` prüft die XP-Persistenz nach dem Sieg wieder |
| PHPStan Level 8 | `[OK] No errors` |
| `npm run typecheck` / `npm run lint` | beide ohne Fehler |
| `npm test` (Vitest) | **999 Tests in 64 Dateien grün**; neu: `loadGeneration.test.ts` (2), `BattleEnd.test.tsx` (2), je 1 in `eventPlayer.test.ts` (`not_castable` + Rückfalltext) und `WorldController.test.ts` (Serverfehler bei der Nachfrage; der bestehende Test „Server kämpft nicht“ prüft jetzt die neue Meldung) |
| `npm run build` | erfolgreich, übliche Chunk-Warnung (`createGame` 1.804,8 kB / 487,6 kB gzip) |
| `npx playwright test --trace off` (alle Projekte) | **126 bestanden, 93 übersprungen (Nachweis-Läufe ohne Umgebungsvariable), 0 fehlgeschlagen** von 219, 53,4 min, `retries: 0`; je Projekt bestanden: `desktop` 84 (neu: `battle-enter` „alle sieben regulären Gegner“), `gate` 30 (darin `battle-boss` nach der Bossnamen-Änderung `fbf6897` grün), `phone-landscape-sim` 12. Die Wackeltests `world.spec.ts:556` und `hud.spec.ts:199` (Nr. 87) waren grün |

**Regression Paketabschluss M3-C (Task 29, 27.12.2026)** – alle Läufe nacheinander in einer frisch gestarteten lokalen MariaDB 10.11 (selbst gestartet, danach per PID beendet), Entwicklungsdatenbank mit `php backend/bin/arcantis migrate` geprüft (keine ausstehende Migration, Stand 0009), vor Playwright `php backend/bin/arcantis ratelimit:clear`:

| Prüfung | Ergebnis |
|---|---|
| PHPUnit (alle drei Suiten in einem Lauf: `unit` 359, `integration` 277, `http-race` 10) | **OK – 646 Tests, 64 197 Assertions, 1 absichtlich übersprungen** (`BalanceTargetsTest::testSchoolVersusSchoolIsInformational`), 4:31 min |
| PHPStan Level 8 | `[OK] No errors` |
| `npm run typecheck` / `npm run lint` | beide ohne Fehler |
| `npm test` (Vitest) | **992 Tests in 62 Dateien grün** (16 s); nach der Behebung des Bossnamens in der Welt (Commit `fbf6897`, KNOWN_ISSUES Nr. 100 a) **993** |
| `npm run build` | erfolgreich, übliche Chunk-Warnung (`createGame` 1.804,5 kB / 487,5 kB gzip) |
| `npm run e2e -- --trace off` (alle Projekte: `desktop`, `phone-landscape-sim` = 844×390 **simuliert**, `gate` = Gate-Instanz mit Testinhalt) | **125 bestanden, 93 übersprungen (Nachweis-Läufe ohne Umgebungsvariable), 0 fehlgeschlagen** von 218, 52,4 min, `retries: 0`; je Projekt bestanden: `desktop` 83, `gate` 30, `phone-landscape-sim` 12. Die bekannten Wackeltests `world.spec.ts:556` und `hud.spec.ts:199` (KNOWN_ISSUES Nr. 87) waren in diesem Lauf grün |

Ältere Stände (historisch):

| Prüfung | Ergebnis |
|---|---|
| `npm run typecheck` (tsc strict) | sauber |
| `npm run lint` (ESLint) | sauber |
| `npm run typecheck` / `npm run lint` | beide Exit 0 (Regressionslauf M3-C Teil A+B, 26.12.2026; davor 18.12.2026, Paketabschluss M3-B) |
| `npm test` (Vitest) | 220 Tests in 24 Dateien grün (Regressionslauf M3-C Teil A+B, 26.12.2026; davor 18.12.2026, Paketabschluss M3-B; unverändert gegenüber M3-A, M3-B hat keinen Clientcode) |
| PHPUnit 11 | **625 Tests / 63 842 Assertions, OK, 1 übersprungen** (Task 6 Fix-Runde 1, 26.12.2026, 3:58 min; +1 `testElementalSelectorDiffersFromAll`). Davor **624 Tests / 67 104 Assertions** (Regressionslauf M3-C Teil A+B, 26.12.2026, alle Suiten in einem Lauf, 3:57 min: `unit` 338, `integration` 276, `http-race` 10; neu in Task 6: `ElementalResistanceTest` (4), `FormulasTest::testCircleModifierAppliedOnce`). Davor **588 Tests / 63 699 Assertions** (Lauf vom 18.12.2026, Abschlussreview-Welle M3-B, 3:23 min; Suiten: `unit` 322, `integration` 257, `http-race` 9 = 588; neu: `CombatApiTest` +1, `CombatServiceTest` +1, `CombatRecoveryTest` +4, `RewardServiceTest` +2; die Assertionszahl schwankt mit den Wiederholungsschleifen der Wettlauftests. Paketabschluss davor: 580 / 64 075, 4:16 min, `integration` 249; `http-race` einzeln 9 Tests / 14 621 Assertions in 34 s). Übersprungen: `BalanceTargetsTest::testSchoolVersusSchoolIsInformational` (absichtlich, nur mit `ARCANTIS_SIM_REPORT=1`). Vorher M3-A: 203 / 8310 |
| PHPStan 2, Level 8 | `[OK] No errors` (68 Dateien, Regressionslauf M3-C Teil A+B, 26.12.2026; davor 18.12.2026) |
| `npx playwright test --trace off` | 47 von 47 Tests grün (Regressionslauf M3-C Teil A+B, 26.12.2026: `npm run e2e -- --trace off`, 8,4 min, nach `arcantis migrate` (nichts ausstehend) und `ratelimit:clear`; Playwright startet und beendet die Server selbst). Davor 47 von 47 (Lauf vom 18.12.2026 nach `ratelimit:clear`, 9,2 min; Desktop + **simuliertes** Smartphone 844×390). **Ein erster Lauf scheiterte (36 von 47 rot)**, weil der lokalen Entwicklungsdatenbank Migration 0007 fehlte (`character_spells` nicht vorhanden → `500` bei der Charaktererstellung); nach `php backend/bin/arcantis migrate` grün. Kein Codefehler, siehe KNOWN_ISSUES Nr. 55. Es gibt **keinen** Playwright-Test des Kampfs (kein Client). |
| `npm run build` | erfolgreich (Regressionslauf M3-C Teil A+B, 26.12.2026, Vite 0,8 s; davor 18.12.2026, `tsc` + Vite in 1,2 s, nur die übliche Warnung über Chunks > 500 kB); Phaser liegt weiter in einem eigenen, erst beim Betreten der Welt geladenen Bundle |

Diese Ergebnisse stammen aus der lokalen Cloud-Entwicklungsumgebung (PHP 8.3, lokale MariaDB, Chromium). Eine Verifikation auf echten Geräten und auf Hetzner steht aus.

### Frontend: statisch und Unit

```bash
npm run typecheck      # tsc -p tsconfig.json --noEmit (client/src, shared/src, e2e, Configs)
npm run lint           # eslint client shared e2e
npm test               # vitest run --config client/vite.config.ts (jsdom)
npm run check          # alle drei nacheinander
```

| Datei | Prüft |
|---|---|
| `client/src/app/content.test.ts` (3) | Schulquiz: verweist nur auf existierende Schulen, eindeutige Empfehlungen, jede Schule erreichbar |
| `client/src/net/reconnect.test.ts` (1) | `backoffDelay` wächst exponentiell und bleibt unter dem Maximum |
| `client/src/state/settings.test.ts` (3) | Standardprofil „Automatisch“; alte Einstellungen 0.3.0 (`graphics`/`effects`) werden übernommen, fehlende Felder ergänzt; kaputte Werte → Standard ohne Absturz |
| `client/src/state/graphicsProfile.test.ts` (14) | `profileParams` exakt je Profil Niedrig/Hoch/Ultra; Energiesparen → Niedrig-Werte; reduzierte Bewegung → kein Shake/Zeitlupe/Partikel; `renderPixelRatio`; `effectiveProfile`; Migration 0.3.0 inkl. Müll; `distributeParticles` (Summe = Budget) |
| `client/src/game/autoQuality.test.ts` (8) | Automatik: Median 27 → genau ein Abstieg, 29 → keiner, Ausreißer zählen nicht, nach 10 s keiner, Ultra → Hoch → Niedrig nur über zwei Karten, zu wenige Werte → keine Entscheidung, Hinweistext |

### Backend: PHPUnit und PHPStan

Werkzeuge werden als PHAR geladen (keine Laufzeitabhängigkeit, nicht im Repo):
```bash
cd backend && sh tools/fetch-tools.sh        # lädt phpunit-11.phar und phpstan.phar (latest) nach backend/tools/
cd backend && php tools/phpunit.phar -c phpunit.xml
cd backend && php tools/phpstan.phar analyse -c phpstan.neon --memory-limit=1G   # Level 8, analysiert src/ und bin/arcantis
```
Alternativ über `composer test` / `composer stan` (Skripte in `backend/composer.json`).

**Lokale Test-Datenbank:** Die Integrationstests brauchen eine echte MariaDB/MySQL. `backend/phpunit.xml` setzt:

| Variable | Wert |
|---|---|
| `ARCANTIS_TEST_DB_HOST` | `127.0.0.1` |
| `ARCANTIS_TEST_DB_NAME` | `arcantis_test` |
| `ARCANTIS_TEST_DB_USER` | `arcantis` |
| `ARCANTIS_TEST_DB_PASSWORD` | `devonly-local` (nur lokal) |

Einrichtung z. B.:
```sql
CREATE DATABASE arcantis_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'arcantis'@'127.0.0.1' IDENTIFIED BY 'devonly-local';
GRANT ALL ON arcantis_test.* TO 'arcantis'@'127.0.0.1';
```
`DbTestCase` löscht pro Testklasse **alle** Tabellen der Testdatenbank, migriert frisch und leert die Daten vor jedem Test (danach Seeder). Niemals gegen eine echte Datenbank laufen lassen.

| Datei | Prüft |
|---|---|
| `tests/Unit/CharacterNameTest.php` | gültige Namen (Umlaute, Leerzeichen, Apostroph, Bindestrich) und ungültige (zu kurz/lang, Ziffern, Doppelzeichen, reserviert, Emoji, Kyrillisch) |
| `tests/Unit/PasswordPolicyTest.php` | Passwortregel, Hash/Verify |
| `tests/Unit/RouterTest.php` | Parameter, Auth-Flag, nicht-numerische IDs, 405 |
| `tests/Unit/TotpTest.php` | RFC-6238-Testvektoren, Toleranzfenster ±1, Base32-Geheimnis |
| `tests/Integration/AuthApiTest.php` | Register → Login → Me → Logout; Token nur gehasht; Validierung; neutrale Duplikat-Meldung; identische Antworten für falsches Passwort/unbekannten Account; Login-Rate-Limit je E-Mail; CSRF-Pflicht; fremde Origin; gesperrter Account + Session-Ende; Registrierung schließbar; Wartungsmodus (Status bleibt öffentlich); echter Online-Zähler; unbekannte Route und kaputtes JSON |
| `tests/Integration/TwoFactorLoginTest.php` | Code wird verlangt (`totp_required`); falscher Code abgelehnt und als `totp_failed` protokolliert; gültiger Code meldet an und ist nicht wiederverwendbar; falsches Passwort verrät den zweiten Faktor nie |
| `tests/Integration/CharacterApiTest.php` | Anlegen/Liste/Auswahl; ungültige Schule/Erscheinung; Namen eindeutig ohne Groß-/Kleinschreibung; konfigurierbares Slotlimit; Premium-Bonusplätze; fremde Charaktere (IDOR); Löschen mit Namensbestätigung gibt Namen frei; Anmeldung erforderlich |
| `tests/Integration/RanksAndPermissionsTest.php` | genau sechs Ränge in verbindlicher Schreibweise; neue Accounts sind Spieler ohne Teamrechte; kritische Rechte nie über Rollen; BETA TESTER/Premium ohne Adminrechte; Betreiber hat alle Rechte und ist Game Master, kein zweiter Erstbetreiber; letzter Betreiber nicht entfernbar/sperrbar/degradierbar; nur Betreiber vergibt kritische Rechte und Game Master; Deny schlägt Rollenrecht; Begründung Pflicht |
| `tests/Integration/MigrationTest.php` | Rollback der letzten Migration und erneutes Anwenden |

### Kampf-Engine (M3-B, Serverseite)

Dateien unter `backend/tests/` (Auswahl; Zählung der Suiten oben): `Unit/Combat/*` (Engine, Formeln, Statuseffekte, Reaktionen, Boss, KI, Decks, `EnemyBalanceTest`, `ElementalResistanceTest` – elementare Gegnerangriffe, Kristallschild, Kreis genau einmal je Paarung, `SimulatorTest`, `BalanceTargetsTest` – Zielwerte mit 500 Läufen, ≈ 40 s), `Integration/CombatApiTest`, `CombatServiceTest`, `CombatTutorialTest`, `CombatRecoveryTest`, `CombatGateTest`, `CombatLockTest`, `CombatStateTest`, `MigrationTest` (0007 up → down → up), `Concurrency/HttpRaceTest` (Suite `http-race`: echte `php -S`-Arbeitsprozesse und `curl_multi`, u. a. Siegaktion gegen Flucht; Überlappung je Szenario belegt), `SpellCoverageTest` und `ReactionFightTest` (je Zauber und je Reaktion ein Nachweis im echten Kampf über die API), `LockOrderGuardTest`, `RewardServiceTest`, `ConcurrencyTest`.

Ausführen: `cd backend && php tools/phpunit.phar -c phpunit.xml` (alle Suiten, ≈ 4 min), einzeln `--testsuite http-race`. Simulation: `php backend/bin/arcantis sim:combat [--school=…] [--enemy=…] [--runs=…] [--seed=…]` (Methode und Ergebnis `BALANCING.md` §9). Vor Playwright: Entwicklungsdatenbank migrieren und `php backend/bin/arcantis ratelimit:clear`.

**Grenzen (ehrlich):** Wettlauftests sind Wiederholungen mit Überlappungsnachweis, kein Beweis. Die Balance gilt für eine einfache Simulationspolitik, nicht für echte Spieler. Kein Clienttest und kein Browserlauf des Kampfs, keine Gerätetests, kein Hetzner-Test.

### End-to-End: Playwright

```bash
npm run e2e            # playwright test --trace off
```

- `playwright.config.ts` startet zwei Server: `php -S 127.0.0.1:8080 -t public public/router.php` und Vite auf `127.0.0.1:5173` (Proxy `/api` → 8080). Vorhandene Server werden wiederverwendet.
- Voraussetzung: lokale Installation (`config/config.php` via `php backend/bin/arcantis install` mit `http://127.0.0.1:5173` als URL) gegen eine lokale MariaDB.
- `e2e/global-setup.ts` ruft `php backend/bin/arcantis ratelimit:clear` auf, damit wiederholte Läufe nicht am Registrierungslimit (5/h je IP) scheitern – über die Shell, kein Web-Bypass.
- Ein Worker, keine Wiederholungen, Screenshots nur bei Fehlern.

Projekte:

| Projekt | Viewport | Tests |
|---|---|---|
| `desktop` | Desktop Chrome, 1280×800 | alle Specs |
| `phone-landscape-sim` | 844×390, `isMobile`, `hasTouch` – **simuliert** (Browser-Emulation, kein echtes Gerät) | `journey.spec.ts`, `world.spec.ts` |

| Datei | Tests |
|---|---|
| `e2e/journey.spec.ts` (2, in beiden Projekten) | Spielerweg Registrieren → Charakter erschaffen → Prolog → Abmelden → Anmelden → Löschen; Titelmenü-Panels mit echten Serverdaten |
| `e2e/security.spec.ts` (4) | Schreibzugriff ohne CSRF → 403 `csrf_invalid`; fremde Origin trotz Token → 403 `csrf_origin`; ohne Anmeldung keine Charaktere (401); IDOR (fremde Charaktere weder wählbar noch löschbar, manipulierte Erscheinung → 400) |
| `e2e/two-factor.spec.ts` (1) | Login verlangt Code, falscher Code wird abgelehnt, richtiger akzeptiert. Das Geheimnis setzt das CLI-Fixture `e2e/fixtures/enable-totp.php`, das nur Accounts `e2e-…@arcantis.test` akzeptiert und nur per Shell läuft |
| `e2e/hud.spec.ts` (3, nur Desktop-Projekt; die Layoutprüfungen stellen selbst 740×360 und 667×375 mit Touch-Emulation ein) | HUD-Plakette = Serverwerte, Gold 0, Minimap, Zoom (Knöpfe, Mausrad, Zwei-Finger-Geste per CDP), kontextabhängiger Interaktionsknopf, keine Menüknöpfe ohne Funktion; Layout kleiner Querformate ohne Überlappung |
| `e2e/graphics.spec.ts` (11, nur Desktop-Projekt; seit der Fix-Welle: Schilder als DOM-Text, 13 px in Niedrig und Hoch) | Alte Einstellungen (5 Fälle inkl. kaputtem JSON) → richtiges Profil ohne Absturz; Profilwechsel im Menü wirkt ohne Neuladen (Partikelbudget 15/60/120 und lebende Partikel ≤ Budget, dynamische Lichter, Leinwandgröße, gleiche Position); Energiesparen erzwingt Niedrig und sagt es; DPR-Deckel mit `deviceScaleFactor` 2 (1,5 / 2 / 0,75, simuliert); Automatik (künstliche Messwerte über die DEV-Schnittstelle: 29 → nichts, 20 → Hinweis und Niedrig; manuelles Profil bleibt); `?perf=1` zeigt die Messanzeige, ohne nicht |
| `e2e/world.spec.ts` (10, in beiden Projekten) | Ankunft (überspringbar, `arrival_seen` genau einmal, Neuladen mitten in der Sequenz); vollständiges Tutorial bis „Willkommen in Arcantis“ inkl. versperrter Barriere und Weltklang je Karte; wandernde NPCs; Entdeckung; Trainingsarena; Anti-Cheat-Korrektur; **seit Task 15:** Robenfarbe per Pixelprobe am Figurenmittelpunkt (Licht über eine Elfenbein-Robe an derselben Stelle geeicht, Rot/Grün/Violett müssen jeweils die nächste Palettenfarbe sein), Kollision (echter Tipp auf die Nordmauer: Figur läuft ≥ 1,5 Kacheln bis an die Mauer; 1,5 s Pfeiltaste ohne Wegfindung gegen die Mauer: alle 30 ms abgetastet nie hinter y = 1, Sync ohne Korrektur – schlägt mit abgeschalteter Client-Kollision nachweislich fehl), Position nach Abmelden im Weltmenü und erneutem Anmelden, Steuerung per Pfeiltaste (Desktop) bzw. Joystick (844×390, Zeigerziehen) mit Serverübernahme der Position. Jeder Test prüft die Browser-Konsole: erlaubt ist nur der dokumentierte 401 von `/auth/me` (KNOWN_ISSUES #11), im Tutorial zusätzlich der gewollte 403 an der Gartenbarriere |

Summe: 2 × 2 + 4 + 1 + 3 + 10 × 2 = **32 Tests** (Lauf vom 14.12.2026: 32 von 32 grün). Seit M3-A zusätzlich `e2e/loading.spec.ts` (2) und `e2e/graphics.spec.ts` (10): **44 Tests** (Lauf vom 17.12.2026, Task 7: 44 von 44 grün). Fix-Welle: `loading.spec.ts` + 2 (Szenenaufbau wirft / Szene nie READY, DEV-Haken `?sceneFail=`), `graphics.spec.ts` + 1: **47 Tests** (47 von 47 grün).

Die Welt-Tests steuern die Figur über die DEV-Testschnittstelle `window.__arcantisTest` (nur `import.meta.env.DEV`, nicht im Produktions-Build): `walkTo` nutzt dieselbe Wegfindung wie das Antippen, `pagePoint(x, y)` liefert die Seitenkoordinaten einer Kachel für echtes Antippen/Klicken, `robePoint()` die Robenmitte der Spielfigur für die Pixelprobe.

### M3-C E2E-Suite: Abdeckungsmatrix (Task 27, 27.12.2026)

Direktive 12 und Spec §14.3 gegen die vorhandenen Playwright-Specs. **Alle Viewports sind Browser-Emulation**
(Playwright, Chromium mit Software-Rendering, Touch per `hasTouch`/`isMobile`), **keine echten Geräte**; Notch,
App-Wechsel, Netzabbruch und Asset-Ausfälle sind nachgestellt (CDP, `visibilitychange`, `setOffline`, Routing).
Projekte: `desktop` (Hauptinstanz 8080/5173) und `gate` (Gate-Instanz 8081/5174 mit Testinhaltswurzel
`backend/tests/Support/fixtures/content-gate`, Ruling 4 / E3: Testgegner nur dort). Nachweis-Läufe (Bildmatrix,
Profil Niedrig, reduzierte Bewegung) sind per Umgebungsvariable zuschaltbar und **im Standardlauf übersprungen**
(`ARCANTIS_GATE_EVIDENCE`, `ARCANTIS_SIG_EVIDENCE`, `ARCANTIS_REACT_EVIDENCE`, `ARCANTIS_BOSS_EVIDENCE`).

| Punkt (Direktive 12 / Brief Task 27) | Abgedeckt durch (Standardlauf) | Task 27 |
|---|---|---|
| Kampfstart aus der Spielwelt | `battle-enter` (667×375, 1920×1080: Herausfordern → 201, Serverfehler beim Start; 844×390: alle sieben regulären Gegner der regulären Welt herausgefordert, Arena mit diesem Gegner, Flucht zurück), `battle-result` (Gegner in der Welt, 4 Viewports), `battle-gate` | – |
| Arenenübergang | `battle-enter` (Übergang, Neuladen mitten im Kampf → nur Blende), `battle-arenas` (4 Arenen × Niedrig/Hoch/Ultra × 4 Viewports, gate) | – |
| Kartenauswahl, Zielauswahl | `battle-cards` (alle 6 Viewports: Karte → Ziel → Wirken → LP = Server, Aussetzen, Tausch; nicht bezahlbare Karte) | – |
| Zauberanimation | `battle-signatures` (7 Signaturzauber, gate), `battle-reactions` (14 Grund-/Zweitzauber: 7 in den Reaktionsläufen, 7 einzeln), `battle-gate` | – |
| Statuseffekte | `battle-feedback` (667×375, 1920×1080: jede Rückmeldung = Serverereignis), `battle-enemies` (Gegnerzustände, gate) | – |
| Elementarreaktionen, je ein Lauf (Spec §14.3) | `battle-reactions` „Elementarreaktionen (Task 23)“: Wildfeuer, Kristallentladung, Arkane Finsternis, Raumzeitbruch – je ein Kampf mit festem Seed | **Lücke gefüllt:** jeder Lauf kämpft jetzt nach der Reaktion bis zum **Sieg** weiter (vorher Abbruch nach der Reaktion); Seed-Gegenprobe `ReactionStagingFixtureTest::testSeedsReachVictory` |
| Sieg | `battle-cards` „Kampfende“ (844×390), `battle-result` (4 Viewports), `battle-gate`, `battle-boss`, `battle-reactions`, `battle-suite` (740×360, reduzierte Grafik) | 740×360 neu |
| Niederlage | `battle-result` (4 Viewports, echte Niederlage über Gift bei 1 LP – LP per CLI-Fixture `battle-result.php`) | – |
| Flucht | `battle-cards` (alle 6 Viewports: Rückfrage → `POST combat/flee` 200 → Welt an der Startposition) | – |
| Wiederverbindung mitten im Kampf | `battle-robust` (Netzabbruch + Wiederverbindung mit Abgleich, App-Wechsel mitten in der Choreografie, Rückkehr nach abgelaufener Frist per `resume`), `battle-enter` (Neuladen) | – |
| Gleichzeitige und wiederholte Requests | `battle-robust` (offline: Wiederholungen mit demselben Schlüssel); serverseitig PHPUnit `ConcurrencyTest`, `IdempotencyStoreTest`, Suite `http-race` | **Lücke gefüllt** (`battle-suite`): verlorene Antwort → Wiederholung mit demselben `Idempotency-Key` und Inhalt, gespeicherte Antwort, genau eine Wirkung, Ereignisse genau einmal abgespielt; Doppeltipp „Wirken“ → eine Anfrage; **zweiter Tab** → `409 stale_state`, verpasste Ereignisse per `since` abgespielt, keine veraltete Hand (deckte einen Fehler auf, KNOWN_ISSUES Nr. 98) |
| Fehlerhafte Assets | `battle-robust` (404, hängende Antwort, kaputtes Bild), `loading.spec` (Welt) | **Lücke gefüllt** (`battle-suite`, 667×375): Route-Abbruch (`abort('failed')`) für jedes Bild unter `/battle/` inkl. Kartenbilder → Ersatz, Meldung, Kampf läuft |
| Reduzierte Grafikqualität | `battle-robust` (Energiesparmodus → Niedrig), `battle-arenas` (Niedrig), `graphics.spec` | **Lücke gefüllt** (`battle-suite`, 740×360): Niedrig + reduzierte Bewegung + kurze Animationen, ganzer Kampf bis zum Sieg, alle Informationen im DOM-Spiegel |
| Alle 6 Viewports (667×375, 740×360, 844×390, 932×430, 1180×820, 1920×1080) | Kern-Kampfablauf `battle-cards` auf allen sechs; die übrigen Specs auf 2–4 davon (siehe Spalte 2) | – |
| Boss über Testinhaltswurzel | `battle-boss` (gate, Testinhalt, alle drei Phasen, Urteilsabbruch, Sieg, 1180×820; 4 Viewports nur im Nachweismodus) | – |

Lauf (27.12.2026, `npm run e2e -- --trace off` nach `ratelimit:clear`): **124 bestanden, 93 übersprungen
(Nachweis-Läufe), 1 fehlgeschlagen** – der bekannte Wackeltest KNOWN_ISSUES Nr. 87 (`world.spec.ts:556`,
`phone-landscape-sim`), einzeln wiederholt grün. 51,6 min, lokale Cloud-Umgebung, Emulation.

Bewusst nicht ergänzt (ehrlich): Niederlage, Flucht und Boss laufen nicht zusätzlich auf allen sechs Viewports –
das Layout dieser Abläufe ist dasselbe Kampf-HUD, das `battle-cards` auf allen sechs prüft. Echte Geräte, echte
Mobilfunknetze und echte App-Wechsel (iOS/Android) sind nicht geprüft.

### Screenshots
`node tools/screenshot.mjs <url> <datei> [breite] [höhe]` – für die visuelle Prüfung auf 667×375, 844×390, 1180×820, 1920×1080, seit M2-Quality zusätzlich 740×360 und 932×430 (Ausgabe in `screenshots/`, gitignored). Die Abnahme-Screenshots von Task 15 (`screenshots/t15-*`) entstanden mit einem Ablaufskript außerhalb des Repos (Headless-Chromium, Gerätefaktor 1, Touch-Emulation unter 1000 px Breite) – **simuliert**. Die Abschlussaufnahmen von M3-C (Bogen je Viewport für Trainingsarena, Boss, Arenen, Signaturzauber, Ergebnisse und Welt) liegen in `docs/reviews/img/2026-12-M3C-final/` und stammen aus den Nachweisläufen (`ARCANTIS_GATE_EVIDENCE`, `ARCANTIS_BOSS_EVIDENCE`, `ARCANTIS_SIG_EVIDENCE`, `ARCANTIS_ARENA_OUT`) sowie `battle-result.spec.ts` – ebenfalls **simuliert** (`docs/reviews/2026-12-M3C-final.md`).

## Geplant

| Meilenstein | Testart |
|---|---|
| M3 | Kampfsimulation `bin/arcantis sim:combat` (Tausende Kämpfe; CI-Schwelle: keine Schule > 58 % Siegquote im Spiegel-Matchup); Belohnung exakt einmal; Timeout/Reconnect |
| M3/M4/M9 | Parallele Requests gegen Dupes (Handel, Belohnungen, Währung) |
| M6 | Multi-Account-E2E (4 Browser-Kontexte, Koop), Netzabbruch-Simulation, Polling-Scheduler-Unit-Tests |
| M7 | Alle GM-Befehle gegen die Berechtigungsmatrix |
| M8 | Schema-Validierung aller Content-Dateien in CI |
| M10 | **Lasttests** (N simulierte Spieler, Sync + Kampf) – lokal gekennzeichnet als „lokale Messung, nicht Hetzner“, danach auf einer Hetzner-Staging-Subdomain; Backup→Restore-Test |
| M10/M11 | Tests auf echten iOS-/Android-Geräten |
| M0-Rest | CI-Pipeline und gitleaks (im Plan vorgesehen, im Repo noch nicht vorhanden); PHPStan analysiert `tests/` derzeit nicht |
