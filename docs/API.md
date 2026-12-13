# HTTP-API

> Status: Grundfassung, aus `backend/src/Kernel/App.php` und den Controllern abgeleitet – Stand M1. **Implementiert (M1)** und **Geplant (Mx)** sind getrennt.

Basis-Pfad: `/api/v1`. Alle Antworten sind JSON (`Content-Type: application/json; charset=utf-8`) mit `Cache-Control: no-store`. Request-Bodys sind JSON-Objekte (max. 64 KiB werden gelesen, Verschachtelungstiefe max. 16).

## Implementiert (M1)

### Envelope

Erfolg:
```json
{ "ok": true, "data": { … } }
```
Fehler:
```json
{ "ok": false, "error": { "code": "validation", "message": "Bitte prüfe deine Eingaben.", "details": { "email": "…" } } }
```
`details` fehlt, wenn leer. Bei Validierungsfehlern enthält es Feldname → deutsche Meldung. `message` ist immer deutsch und für Spieler anzeigbar. Der Client (`client/src/net/api.ts`) wirft daraus `ApiError(status, code, message, details)`; Status `0` steht für Netzwerkfehler/Timeout (12 s).

### Cookies

| Cookie | Zweck | Attribute |
|---|---|---|
| `__Host-arc_sid` (bei `session.secure = true`) bzw. `arc_sid` (nur lokale Entwicklung ohne HTTPS) | Session-Token (256 Bit, base64url) | `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` wenn sicher, Laufzeit 30 Tage |
| `arc_csrf` | CSRF-Token (32 Byte, base64url) | **nicht** HttpOnly (der Client liest es), `SameSite=Strict`, `Path=/`, `Secure` wenn sicher, 30 Tage |

### CSRF und Herkunftsprüfung

Gilt für alle Methoden außer GET/HEAD/OPTIONS, **vor** der Anmeldeprüfung (`Csrf::verify`):

1. Ist `Sec-Fetch-Site` gesetzt und nicht `same-origin` oder `none` → `403 csrf_origin`.
2. Ist `Origin` gesetzt und nicht in `app.allowed_origins` → `403 csrf_origin` (bei leerer Liste immer; fail closed).
3. Cookie `arc_csrf` (mind. 32 Zeichen) muss zeitkonstant gleich dem Header `X-CSRF-Token` sein, sonst `403 csrf_invalid`.

Ablauf im Client: Fehlt das Cookie, ruft `ensureCsrf()` einmal `GET /api/v1/auth/csrf` auf (auch `GET /status` setzt es) und spiegelt den Cookie-Wert danach in `X-CSRF-Token`.

### Allgemeine Fehler

| Status | Code | Wann |
|---|---|---|
| 400 | `invalid_json` | Body ist kein gültiges JSON-Objekt |
| 401 | `unauthorized` | geschützte Route ohne gültige Session (abgelaufen, widerrufen, Account nicht `active`) |
| 403 | `csrf_origin`, `csrf_invalid` | siehe oben |
| 404 | `not_found` | unbekannte Route; auch fremde/gelöschte Charaktere |
| 405 | `method_not_allowed` | Pfad existiert, Methode nicht |
| 429 | `rate_limited` | Limit überschritten; `details.retryAfter` (Sekunden) und Header `Retry-After` |
| 500 | `server_error` | unerwarteter Fehler, Meldung enthält Referenz (Log in `storage/logs`) |
| 503 | `maintenance` | Wartungsmodus, für geschützte Routen ohne `admin.access` und beim Login |
| 503 | `unavailable` | Backend konnte nicht starten (Konfiguration/DB fehlt) |

### Endpunkte

Legende: **Auth** = Session-Cookie nötig, **CSRF** = Token + Herkunftsprüfung nötig.

#### `GET /api/v1/status` – Auth: nein · CSRF: nein
Serverstatus aus echten Daten; setzt bei Bedarf das `arc_csrf`-Cookie.
```json
{ "version": "0.1.0-m1", "serverTime": "2026-12-13T20:00:00Z", "maintenance": false,
  "maintenanceMessage": null, "registrationOpen": true, "onlineAccounts": 3, "database": "ok" }
```
`onlineAccounts` = verschiedene Accounts mit nicht widerrufener Session und `last_seen_at` in den letzten 300 s. `database` ist konstant `"ok"` (bei DB-Ausfall antwortet bereits der Front Controller mit 503).

#### `GET /api/v1/news` – Auth: nein · CSRF: nein
Bis zu 10 veröffentlichte, nicht abgelaufene Einträge, neueste zuerst:
`{ "items": [ { "id", "kind": "news|event|maintenance|patch", "title", "body", "publishedAt" } ] }`

#### `GET /api/v1/auth/csrf` – Auth: nein · CSRF: nein
Setzt `arc_csrf`, falls nicht vorhanden. Antwort `{ "ready": true }`.

#### `POST /api/v1/auth/register` – Auth: nein · CSRF: ja
Body: `{ "email": string, "password": string, "acceptTerms": true }`. Bei Erfolg wird direkt angemeldet; Antwort und Cookie wie bei Login (Status 200).
Fehler: `403 registration_closed` (Einstellung `registration.open`), `503 maintenance` (Wartungsmodus – es wird kein Account angelegt), `429 rate_limited` (**5 pro Stunde je IP**, gezählt vor der Validierung), `400 validation` mit `details.email` / `details.password` / `details.terms`. Bereits vergebene E-Mail ergibt dieselbe neutrale `validation`-Antwort (keine Account-Enumeration). Danach alle Fehler des Logins.
Passwortregel: 10–128 Zeichen, nicht nur ein wiederholtes Zeichen.

#### `POST /api/v1/auth/login` – Auth: nein · CSRF: ja
Body: `{ "email": string, "password": string, "totp"?: string }`. Antwort `{ "account": Account }` + Session-Cookie.
Prüfreihenfolge und Fehler:
1. `429 rate_limited` – **20 pro 15 min je IP** und **8 pro 15 min je E-Mail**, gezählt vor der Passwortprüfung (jeder Versuch zählt, auch TOTP-Fehlversuche).
2. `401 invalid_credentials` – identisch für unbekannte E-Mail und falsches Passwort; der zweite Faktor wird bei falschem Passwort nie verraten.
3. `403 account_suspended` bzw. `403 account_banned`.
4. Nur für Accounts mit hinterlegtem TOTP-Geheimnis (`accounts.totp_secret_enc`):
   - `401 totp_required` – kein Code mitgeschickt (Client blendet daraufhin das Codefeld ein),
   - `401 totp_invalid` – falscher oder bereits verwendeter Code (jeder Code gilt nur einmal, ±1 Zeitschritt à 30 s Toleranz; protokolliert als Sicherheitsereignis `totp_failed`),
   - `500 totp_unavailable` – Geheimnis lässt sich mit dem aktuellen `app.key` nicht entschlüsseln (fail closed).
5. `503 maintenance` (ohne `admin.access`).

Leerzeichen im Code werden entfernt; erwartet werden 6 Ziffern.

`Account`:
```json
{ "id": 1, "email": "…", "rank": { "key": "player", "name": "Spieler", "primary": "#D5D9E3", "secondary": "#737B93", "symbol": "hat" },
  "chatSafety": "strict", "premiumUntil": null, "lastCharacterId": null, "has2fa": false, "permissions": ["…"] }
```

#### `POST /api/v1/auth/logout` – Auth: ja · CSRF: ja
Widerruft die aktuelle Session, löscht das Cookie. Antwort `{ "loggedOut": true }`.

#### `GET /api/v1/auth/me` – Auth: ja · CSRF: nein
Antwort `{ "account": Account }`.

#### `GET /api/v1/characters` – Auth: ja · CSRF: nein
```json
{ "characters": [Character], "slots": 3, "lastCharacterId": 12 }
```
`Character`: `{ "id", "name", "school", "level", "xp", "appearance": {…}, "mapKey", "createdAt", "lastPlayedAt" }`. Sortiert nach zuletzt gespielt bzw. erstellt. `slots` = `character.slots` (+ `character.slots.premium_bonus` für Rang Premium oder aktives `premium_until`), begrenzt auf 1–20.

#### `POST /api/v1/characters` – Auth: ja · CSRF: ja
Body: `{ "name": string, "school": string, "appearance": { body, skin, face, eyes, eyeColor, hair, hairColor, outfit, robeColor } }`. Antwort **201** `{ "character": Character }`.
Fehler: `429 rate_limited` (**10 pro Stunde je Account**), `400 validation` mit `details.name`, `details.school`, `details["appearance.<feld>"]`; vergebener Name ebenfalls als `details.name`; `409 slots_full`.
Namensregeln: 3–16 Zeichen, lateinische Buchstaben inkl. Umlaute/Akzente, höchstens ein Leerzeichen, keine doppelten Sonderzeichen (`'`, `-`, Leerzeichen), reservierte Bestandteile (z. B. „Game Master“, „Admin“, „Vaelorian“) verboten.

#### `POST /api/v1/characters/{id}/select` – Auth: ja · CSRF: ja
Setzt `last_played_at` und `accounts.last_character_id`. Antwort `{ "selected": id }`. Fehler `404 not_found` für fremde, gelöschte oder unbekannte Charaktere.

#### `POST /api/v1/characters/{id}/delete` – Auth: ja · CSRF: ja
Body: `{ "confirmName": string }` (Vergleich ohne Groß-/Kleinschreibung). Weiche Löschung, Name wird frei. Antwort `{ "deleted": id }`. Fehler `404 not_found`, `400 confirm_mismatch`.

### Nicht ratenbegrenzt

`status`, `news`, `csrf`, `me`, `logout`, `GET characters`, `select`, `delete` haben derzeit kein eigenes Limit.

## Geplant

Alle folgenden Endpunkte existieren **noch nicht**; Namen und Formen sind Planstand.

| Meilenstein | Endpunkt | Zweck |
|---|---|---|
| M2 | `GET /api/v1/world/map/{key}` o. ä. | Kartenmetadaten, NPCs, Dialoge |
| M3 | `POST /api/v1/combat/start`, `GET /api/v1/combat/poll`, `GET /api/v1/combat/state`, `POST /api/v1/combat/action` | Rundenbasierter Kampf; Aktion mit `{combatId, round, stateVersion, cardInstanceId, targetId, idempotencyKey}`; Abweisung bei falscher Runde/Version; lazy Auflösung im Poll |
| M6 | `POST /api/v1/sync` | Ein Endpunkt für Bewegung, sichtbare Spieler-Deltas, Chat, Benachrichtigungen, Serverzeit (siehe `MULTIPLAYER.md`) |
| M7 | GM-Befehle (z. B. `/api/v1/staff/*`) | Dienstmodus, Moderation – siehe `GAME_MASTER.md` |
| M7/M8 | `/api/v1/admin/*` | Control Center: Spieler, Ränge/Rechte (über `OperatorGuard`), Tickets, Content, Events, Einstellungen; jede Aktion mit Berechtigung, Begründung und Audit-Log |
| M3+ | Header `Idempotency-Key` | Wiederholungssichere Gameplay-Schreibzugriffe (Tabelle `idempotency_keys` existiert bereits) |

Konto-Funktionen wie Passwortänderung, E-Mail-Bestätigung, Passwort-Reset und **2FA-Selbsteinrichtung** (Geheimnis erzeugen, bestätigen, deaktivieren) sind noch nicht als Endpunkte vorhanden. Ein TOTP-Geheimnis setzt derzeit nur der Installer für den Betreiberaccount (bzw. in E2E-Tests das Fixture `e2e/fixtures/enable-totp.php`). Eine 2FA-Pflicht für Accounts mit Staff-Berechtigungen ist geplant (M7), aber nicht erzwungen.
