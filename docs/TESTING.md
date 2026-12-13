# Tests

> Status: Grundfassung – Stand M1. Alle Befehle und Testdateien existieren im Repository. **Implementiert (M1)** und **Geplant (Mx)** sind getrennt. Simulierte Mobilgeräte (Playwright-Emulation) sind **keine** Tests auf echten iOS-/Android-Geräten.

## Implementiert (M1)

### Zuletzt verifizierte Ergebnisse

| Prüfung | Ergebnis |
|---|---|
| `npm run typecheck` (tsc strict) | sauber |
| `npm run lint` (ESLint) | sauber |
| `npm test` (Vitest) | 5 Tests in 3 Dateien grün |
| PHPUnit 11 | 64 Tests / 150 Assertions grün (inkl. `TwoFactorLoginTest`, OperatorGuard-Lücken, Seeder-Abgleich, Origin fail closed, Registrierung im Wartungsmodus) |
| PHPStan 2, Level 8 | keine Fehler |
| `npm run e2e` (Playwright) | 9 Tests grün |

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
| `client/src/state/settings.test.ts` (1) | `particleBudget` respektiert reduzierte Bewegung und Energiesparmodus |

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
| `phone-landscape-sim` | 844×390, `isMobile`, `hasTouch` – **simuliert** | nur `journey.spec.ts` |

| Datei | Tests |
|---|---|
| `e2e/journey.spec.ts` (2, in beiden Projekten) | Spielerweg Registrieren → Charakter erschaffen → Prolog → Abmelden → Anmelden → Löschen; Titelmenü-Panels mit echten Serverdaten |
| `e2e/security.spec.ts` (4) | Schreibzugriff ohne CSRF → 403 `csrf_invalid`; fremde Origin trotz Token → 403 `csrf_origin`; ohne Anmeldung keine Charaktere (401); IDOR (fremde Charaktere weder wählbar noch löschbar, manipulierte Erscheinung → 400) |
| `e2e/two-factor.spec.ts` (1) | Login verlangt Code, falscher Code wird abgelehnt, richtiger akzeptiert. Das Geheimnis setzt das CLI-Fixture `e2e/fixtures/enable-totp.php`, das nur Accounts `e2e-…@arcantis.test` akzeptiert und nur per Shell läuft |

Summe: 2 × 2 + 4 + 1 = **9 Tests**.

### Screenshots
`node tools/screenshot.mjs <url> <datei> [breite] [höhe]` – für die visuelle Prüfung auf 667×375, 844×390, 1180×820, 1920×1080 (Ausgabe in `screenshots/`, gitignored).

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
