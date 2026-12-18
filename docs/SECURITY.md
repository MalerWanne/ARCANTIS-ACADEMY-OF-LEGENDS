# Sicherheit

> Status: Grundfassung, aus dem Code abgeleitet – Stand M1. **Implementiert (M1)** und **Geplant (Mx)** sind getrennt. Das Repository ist **öffentlich** – Sicherheit darf nie auf Geheimhaltung des Codes beruhen.

## Implementiert (M1)

### Passwörter
- `PasswordHasher`: `password_hash(…, PASSWORD_ARGON2ID)` mit PHP-Standardparametern (m = 64 MiB, t = 4, p = 1); Fallback bcrypt Kosten 12, falls Argon2id fehlt. Automatisches Rehash beim Login (`needsRehash`).
- Passwortregel (`policyError`): 10–128 Zeichen, nicht nur ein wiederholtes Zeichen. Gilt auch für das Betreiberpasswort im Installer. Eine Prüfung gegen Listen geleakter Passwörter gibt es noch nicht.

### Login und Konto
- **Neutrale Fehler:** unbekannte E-Mail und falsches Passwort liefern dieselbe Antwort `401 invalid_credentials` (Test `testWrongPasswordAndUnknownAccountLookIdentical`). Doppelte Registrierung liefert eine neutrale `validation`-Meldung.
- **Timing-Schutz:** für unbekannte Accounts wird gegen einen Dummy-Argon2id-Hash mit denselben Parametern geprüft, damit die Antwortzeit gleich bleibt.
- Fehlgeschlagene Logins → `security_events` (`login_failed`, mit HMAC der IP).
- Gesperrte Accounts (`suspended`/`banned`) können sich nicht anmelden; bestehende Sessions werden bei der Sperre widerrufen und von `resolve()` ohnehin abgewiesen.
- **Zweiter Faktor (TOTP, RFC 6238, SHA-1, 6 Ziffern, 30 s):** Hat ein Account `totp_secret_enc`, verlangt `POST /auth/login` das Feld `totp`.
  - Ohne Code → `401 totp_required`; falscher Code → `401 totp_invalid` + Sicherheitsereignis `totp_failed`.
  - Toleranz ±1 Zeitschritt. **Einmalverwendung:** der akzeptierte Zeitschritt wird in `accounts.totp_last_step` (Migration 0002) gespeichert; gleiche oder ältere Schritte werden abgelehnt. Das Speichern geschieht per bedingtem `UPDATE … WHERE totp_last_step IS NULL OR totp_last_step < ?`, sodass zwei gleichzeitige Anmeldungen mit demselben Code nicht beide durchkommen.
  - Der zweite Faktor wird erst nach korrektem Passwort geprüft – ein falsches Passwort verrät nicht, ob 2FA aktiv ist.
  - Lässt sich das Geheimnis nicht entschlüsseln (z. B. falscher `app.key`), gilt **fail closed**: `500 totp_unavailable`, kein Login.
  - Brute-Force-Grenze: jeder Versuch zählt gegen die Login-Limits (8 pro 15 min je E-Mail).
  - Geheimnis verschlüsselt mit libsodium `crypto_secretbox` (zufälliger Nonce) und `app.key`.

### Sessions
- 256-Bit-Zufallstoken (base64url) im Cookie; in `account_sessions.token_hash` liegt nur **HMAC-SHA256(token, app.key)** – ein DB-Leak liefert keine verwendbaren Tokens (`testSessionTokenIsStoredOnlyHashed`).
- Cookie `__Host-arc_sid`: `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, ohne Domain. Ohne HTTPS (nur lokal, `session.secure = false`) heißt es `arc_sid` ohne `Secure`.
- Laufzeit 30 Tage (absolut), `last_seen_at` höchstens alle 60 s aktualisiert. Logout widerruft die Session serverseitig.
- IP-Adressen werden nur als HMAC gespeichert.

### CSRF und Herkunft
- Double-Submit: Cookie `arc_csrf` (32 Byte, `SameSite=Strict`, lesbar für den eigenen Client) muss im Header `X-CSRF-Token` zeitkonstant übereinstimmen.
- Zusätzlich: `Sec-Fetch-Site` muss `same-origin` oder `none` sein; `Origin` muss in `app.allowed_origins` stehen (der Installer setzt dort die öffentliche URL). Ist die Liste leer, wird jede Anfrage mit `Origin`-Header abgelehnt (fail closed).
- Gilt für alle Nicht-GET-Requests, vor der Anmeldeprüfung. Tests: `testCsrfIsRequiredForWrites`, `testForeignOriginIsRejected`, `e2e/security.spec.ts`.

### Ratenbegrenzung (Tabelle `rate_limits`, festes Zeitfenster)
| Schlüssel | Limit |
|---|---|
| Registrierung je IP | 5 pro Stunde |
| Login je IP | 20 pro 15 Minuten |
| Login je E-Mail | 8 pro 15 Minuten |
| Charaktererstellung je Account | 10 pro Stunde |

Überschreitung → `429 rate_limited` mit `Retry-After`. Aufheben per `php backend/bin/arcantis ratelimit:clear` (auditiert).

### Autorisierung und IDOR
- Jede Route deklariert explizit, ob sie Anmeldung braucht (`Router::add(…, $auth)`).
- Charakterzugriffe prüfen immer `account_id` der Session (`CharacterService::owned`); fremde IDs ergeben `404`, nicht `403` (keine Existenzbestätigung). Tests: `testCannotTouchForeignCharacters`, E2E-IDOR-Test.
- Slotlimit wird in einer Transaktion mit `SELECT … FOR UPDATE` auf die Accountzeile geprüft (keine Überbuchung durch parallele Requests).
- Rechteprüfung zentral im `Authorizer`; kritische Rechte nie über Rollen; `OperatorGuard` mit Pflichtbegründung (siehe `PERMISSIONS.md`).

### Eingaben und Datenbank
- Ausschließlich Prepared Statements mit echten Server-Prepares (`ATTR_EMULATE_PREPARES = false`), strikter SQL-Modus.
- JSON-Body max. 64 KiB gelesen, Tiefe max. 16; Pfadparameter nur Ziffern.
- Whitelist-Validierung für Schule und Erscheinung gegen `shared/data`; Namen mit Regex, Längen- und Reservierungsprüfung.

### Audit
- `admin_audit_logs` ist append-only (die Anwendung kennt kein UPDATE/DELETE darauf). Einträge für Betreiberanlage, Rang/Rechte/Status (`OperatorGuard`) sowie CLI-Aktionen `maintenance`, `ratelimit:clear`, `news:add`. Eine technische Erzwingung auf DB-Ebene (Trigger, getrennter DB-Benutzer) gibt es nicht.

### Header und Auslieferung
- `public/.htaccess`: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy` (Kamera/Mikrofon/Ort aus) und CSP:
  `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; media-src 'self' blob:; worker-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`.
- Keine Verzeichnislisten, versteckte Dateien gesperrt, nur `api/index.php` als PHP-Einstieg.
- API-Antworten: `Cache-Control: no-store`, `nosniff`. Fehlerdetails nur im Log, Spieler sehen eine Referenz.
- Service Worker cacht niemals `/api/`.
- **HSTS und HTTPS-Weiterleitung** sind in `.htaccess` vorbereitet, aber auskommentiert – nach Aktivierung des Zertifikats einschalten (siehe `DEPLOYMENT.md`).

### Installer
- Nur per CLI (`php backend/bin/arcantis install`), kein Web-Installer.
- Erzeugt `app.key` (32 Zufallsbytes), schreibt `config/config.php` mit Rechten **0600**, legt den Betreiber mit selbst gewähltem Passwort und TOTP-Geheimnis an.
- Sperre über `storage/installed.lock`; ein zweiter Lauf bricht ab. Auch `createFirstOperator` verweigert einen zweiten Betreiber.

### Kampffundament (M3-A, Implementiert, ohne Endpunkt)

- **Race Conditions:** eine Sperrreihenfolge für alle Schreibpfade (`CombatLock` zuerst), mit zwei Datenbankverbindungen getestet; Gegenprobe (Sperre im Portalpfad entfernt) schlug erwartungsgemäß fehl. Siehe `ARCHITECTURE.md` (ADR-13).
- **Idempotenz:** gebunden an Charakter, Endpunkt und Inhalts-Hash, in derselben Transaktion wie die Wirkung, 24 h; fremde Wiederverwendung → `422 idempotency_conflict`.
- **Serverseitige Zonenprüfung beim Herausfordern:** Karte, Abstand, Stufe, Flags und Abklingzeit kommen aus Serverdaten; ein manipulierter, fremder oder überlanger `spawnKey` ergibt `404 unknown_spawn` ohne Schreibzugriff.
- **Fehlerprotokoll `client_error_logs`:** datensparsam (nur Konto-ID, keine IP, kein User-Agent), Eingaben auf feste Formate und Längen begrenzt, 30 Tage Aufbewahrung, 30 Meldungen je Konto und Stunde. Der Client darf seinen Text frei wählen; die Tabelle ist deshalb nur für das Team lesbar zu machen (Oberfläche folgt M7) und nie ungefiltert in HTML auszugeben.
- **Ladeparameter:** `?loadTimeout=<ms>` im Client kann Zeitlimits nur verkürzen, nie verlängern (reine UI-Testhilfe, kein Sicherheitsmerkmal).
- Noch **nicht** geprüft: ein vollständiges Sicherheitsaudit; der Kampfbeginn hat keinen öffentlichen Endpunkt.

### Kampf (M3-B, Implementiert, nur Serverseite)

- **Server ist Autorität:** Der Client sendet nur `cardInstance`, `targetSlot`, `action` (plus `round`, `expectedVersion`, `combatRef`); Kosten und Werte stammen aus Serverinhalten, die beim Start in der Sitzung eingefroren werden.
- **Zufall und Seed:** nur aus dem geheimen Kampf-Seed (`seed_enc`, `Crypto::encrypt`); Seed, KI-Gedächtnis, Hände der Gegner und Zufallszähler verlassen den Server nie. Der Kopf `X-Arcantis-Test-Seed` wirkt nur bei `app.env` = development/testing oder `combat.allowTestSeed = true` (Vorlage `false`); in Produktion wird er ignoriert.
- **Idempotenz** auf allen schreibenden Kampfendpunkten (`Idempotency-Key`, UUID v4); **IDOR:** fremde oder unbekannte `combatRef` ist nicht unterscheidbar (`404 not_in_combat`).
- **Sperrreihenfolge** erzwungen (Wächter), HTTP-Wettlauftests mit mehreren PHP-Arbeitsprozessen (9 Tests, Suite `http-race`); Belohnungen nur im Übergang zu `victory` in derselben Transaktion, Recovery schreibt nie Belohnungen.
- **Ratenbegrenzung:** 180 schreibende / 240 lesende Anfragen je Konto und Minute. Anti-Cheat nur als Meldung (`ANTI_CHEAT.md`).
- **Nicht geprüft:** kein unabhängiges Sicherheitsaudit der Kampfendpunkte; keine Lasttests; Details zur Grenze der Wettlauftests in `TESTING.md`.

## Umgang mit Geheimnissen

- Das Repository ist **öffentlich**. Es enthält keine Zugangsdaten; `config/config.example.php` ist nur eine Vorlage.
- `config/config.php` (DB-Passwort, `app.key`, später SMTP/Discord-Webhooks) entsteht ausschließlich durch den Installer, ist gitignored und hat Modus 0600. Ebenso gitignored: `storage/**`, `.env`, `*.log`, Build-Ausgabe.
- `app.key` schützt Session-HMACs, IP-HMACs und TOTP-Geheimnisse. **Verlust oder Wechsel** macht alle Sessions ungültig und sperrt alle 2FA-Accounts (`totp_unavailable`) – daher sicher sichern.
- Das Testpasswort in `backend/phpunit.xml` (`devonly-local`) gilt nur für die lokale Test-Datenbank.
- Das TOTP-Geheimnis zeigt der Installer einmalig an; es wird nicht erneut ausgegeben.

## Geplant

| Meilenstein | Maßnahme |
|---|---|
| M7 | 2FA-Selbsteinrichtung (Spieler und Team), **2FA-Pflicht** für Accounts mit Staff-Rechten, erneute Passwort-/TOTP-Bestätigung für kritische Aktionen, Session-Rotation bei Rechteänderung |
| M2–M4 | Passwortänderung mit Widerruf aller Sessions, Passwort-Reset und E-Mail-Bestätigung (SMTP), Session-Übersicht |
| M3 | `Idempotency-Key` als Header an den Kampfendpunkten (Speicher seit M3-A vorhanden), Unique-Constraints für Belohnungen; Versionsspalte `state_version` seit M3-A vorhanden |
| M6 | Chatfilter (Standard streng, `accounts.chat_safety`), Privatnachrichten standardmäßig nur unter Freunden, Meldefunktion |
| M7/M8 | Uploads mit MIME-Sniffing + GD-Re-Encoding außerhalb des DocumentRoots; PII nur mit `privacy.view_pii` |
| M10 | Security-Audit, gitleaks in CI, Prüfung gegen geleakte Passwörter, ggf. progressives Login-Throttling |
