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
{ "version": "0.3.0-m2q", "serverTime": "2026-12-13T20:00:00Z", "maintenance": false,
  "maintenanceMessage": null, "registrationOpen": true, "onlineAccounts": 3, "database": "ok" }
```
`version` = Einstellung `game.version`, die `php backend/bin/arcantis seed` aus `ARCANTIS_VERSION` nachzieht. `onlineAccounts` = verschiedene Accounts mit nicht widerrufener Session und `last_seen_at` in den letzten 300 s. `database` ist konstant `"ok"` (bei DB-Ausfall antwortet bereits der Front Controller mit 503).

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

## Implementiert (M2) – Welt

Alle Welt-Endpunkte arbeiten auf dem **ausgewählten Charakter** des angemeldeten Accounts (`accounts.last_character_id`, nicht gelöscht). Ohne ausgewählten Charakter: `409 no_character`. Steht die Figur in einem Kampf (`character_combat_state`, Vorbereitung M3 – in M2 beginnt kein Endpunkt einen Kampf), antworten `sync`, `portal`, `talk`, `choose`, `discover`, `arrival-complete` und `prolog-complete` mit `409 in_combat` (vor jeder Bewegungsprüfung, ohne Anti-Cheat-Meldung); `GET state` bleibt erreichbar und versetzt eine Figur im Kampf nicht (auch nicht zum Ankunftspunkt) – einzige Ausnahme ist die Reparatur ungültiger Positionen in `lockPosition`: Liegt die gespeicherte Position (z. B. nach einem Kartenumbau) auf einer Blockkachel oder fehlt sie, setzt der Server die Figur auch im Kampf auf den nächsten bzw. den Startpunkt. Ratenbegrenzung je Account und Minute: `state` 60, `sync` 240, alle Aktionen (`portal`, `talk`, `choose`, `discover`, `prolog-complete`, `arrival-complete`) zusammen 120 → `429 rate_limited`.

**Bewegungsformat** (`MovePayload`, in `sync`, `portal`, `talk`, `discover`): `{ "map": string, "path": [[x, y], …], "dir": "n"|"ne"|"e"|"se"|"s"|"sw"|"w"|"nw" }`. `path` sind höchstens 40 Wegpunkte in Kachelkoordinaten seit der letzten Meldung. Der Server prüft jeden Abschnitt gegen das Begehbarkeitsraster (Abtastung alle 0,25 Kacheln) und gegen die **Bewegungsuhr**: erlaubt sind 4,725 Kacheln/s (der Client läuft 3,2 Kacheln/s; der Rest ist Toleranz für ungleichmäßige Bildraten und Netzlaufzeiten), angesparte Zeit höchstens 2,5 s. Bei einem Verstoß bleibt die Figur am letzten gültigen Punkt stehen, die Antwort meldet `corrected: true`, und ein Eintrag in `anti_cheat_events` entsteht (nur Meldung, keine automatische Sperre). Fehler: `400 invalid_path` (kein Array, > 40 Punkte, kein Zahlenpaar), `409 wrong_map` (Client nennt eine andere Karte als der Server).

`Position`: `{ "map", "x", "y", "dir" }` (3 Nachkommastellen). `Tutorial`: `{ "current": string|null, "done": [string] }`. `Dialogue`: `{ "npc", "speaker", "title", "node", "text", "choices": [{ "id", "text", "ends" }] }` – nur Antworten, deren Bedingung erfüllt ist; Platzhalter `{name}`, `{school}`, `{teacher}` ersetzt der Server.

#### `GET /api/v1/world/state` – Auth: ja · CSRF: nein
```json
{ "character": { "id", "name", "school", "level", "appearance" }, "map": { "key", "name" }, "position": Position, "flags": [string], "tutorial": Tutorial, "stats": Stats, "gold": 0, "discoveries": { "found": 0, "total": 13 }, "combat": { "status": "idle" }, "serverTime": 1797227980.123 }
```
`Stats`: `{ "hp", "hpMax", "mana", "manaMax", "xp", "xpLevelStart", "xpNext" }`, berechnet aus Level, XP und Schule (`shared/data/stats.json`; HP/Mana außerhalb von Kämpfen voll; auf Level 20 gilt `xpNext = xpLevelStart`). `gold` stammt aus `character_wallets` (fehlende Zeile wird lazy mit 0 angelegt). Es gibt **keinen** Endpunkt, der Gold vergibt; Gold entsteht später nur in Server-Transaktionen.
`discoveries`: gefundene Entdeckungen der Figur (Flags `discovered:<key>`, nur zu Einträgen, die es in `content/discoveries.json` gibt) und deren Gesamtzahl – Grundlage für spätere Erfolge, **keine** Belohnung.
Beim ersten Aufruf wird die Position am Startpunkt der Charakterkarte angelegt (neue Figuren: `arcantis.plaza`, Spawn `arrival`). Solange `arrival_seen` fehlt, stellt `state` die Figur an diesen Ankunftspunkt (Ankunftssequenz; gilt einmalig auch für Bestandsfiguren mit gespeicherter Position) und verwirft offene Gespräche.

#### `POST /api/v1/world/sync` – Auth: ja · CSRF: ja
Body: `MovePayload`. Antwort `{ "position": Position, "corrected": bool }`. Der Client meldet höchstens einmal pro Sekunde.

#### `POST /api/v1/world/portal` – Auth: ja · CSRF: ja
Body: `{ "portal": string } + MovePayload` (die letzten Wegpunkte werden zuerst in eigener Transaktion angewendet). Antwort wie `GET state` für die Zielkarte. Setzt das Flag `visited:<karte>` und verwirft offene Dialoge. Fehler: `404` unbekannter Durchgang, `409 portal_far` (weiter als 1,0 Kachel; `details.position` = Serverposition), `403 portal_locked` (Flag fehlt oder versperrter Bereich ohne Zielkarte – bleibt auch mit Flag zu; Meldung = Sperrtext der Karte).

#### `POST /api/v1/world/talk` – Auth: ja · CSRF: ja
Body: `{ "npc": string } + MovePayload`. Antwort `{ "dialogue": Dialogue, "position": Position }`. Startknoten hängt von Flags ab. Fehler: `404` unbekannter NPC oder NPC auf anderer Karte, `409 npc_far` (weiter als 2,2 Kacheln).

**Reichweite bei wandernden NPCs (Task 11):** Einige NPCs haben in `content/npcs.json` einen Wanderbereich `wander: { x, y, w, h }` (Kacheln). Ihre Bewegung ist rein kosmetisch im Client – sie wird nie gesendet, und die Anfrage nennt nur `npc` und die eigenen Wegpunkte. Der Server kennt deshalb die sichtbare Position nicht und misst den Abstand Spielfigur → **nächster Punkt des Wanderbereichs** (0 innerhalb); ohne `wander` wie bisher Spielfigur → Heimatpunkt (`x`, `y`). Das gilt für `talk` (2,2 Kacheln) und `choose` (3,0 Kacheln), siehe `WorldService::npcDistance`. Ein sichtbar naher NPC ist damit immer ansprechbar; umgekehrt kann eine Figur einen NPC am anderen Ende seines Bereichs ansprechen (derzeitige Bereiche laut `content/npcs.json`: Liora 5×5, Cassian 5×5, Mirela 6×4, Wenna 9×2 Kacheln – höchstens 9 Kacheln breit, Diagonale ≤ 9,2 Kacheln).

#### `POST /api/v1/world/choose` – Auth: ja · CSRF: ja
Body: `{ "npc": string, "node": string, "choice": int }`. Antwort `{ "dialogue": Dialogue|null, "flags": [string], "tutorial": Tutorial }` (`null` = Gespräch beendet). Der Server kennt den aktuellen Knoten (`character_dialogue_state`); Knoten können nicht übersprungen werden. Fehler: `409 dialogue_state` (Knoten passt nicht), `400 invalid_choice` (Index unbekannt oder Bedingung nicht erfüllt), `409 npc_far` (weiter als 3,0 Kacheln).

#### `POST /api/v1/world/discover` – Auth: ja · CSRF: ja
Entdeckung lesen bzw. untersuchen (Task 12). Body: `{ "key": string } + MovePayload` (optional; die Wegpunkte werden wie bei `talk` zuerst angewendet). Der Server schlägt `key` nur in `content/discoveries.json` nach (nie als Pfad oder freies Flag), prüft, dass die Figur auf der Karte der Entdeckung steht und höchstens `range` Kacheln (meist 1,6) vom Ort entfernt ist, und setzt dann das Flag `discovered:<key>` (`INSERT IGNORE`).
```json
{ "discovery": { "key": "plaza_fountain", "title": "Inschrift am Brunnenrand", "text": "…", "kind": "book"|"inscription"|"crystal"|"viewpoint"|"secret" }, "firstTime": true, "count": 1 }
```
`firstTime` ist nur beim ersten Fund `true`; wiederholtes Lesen ist erlaubt, liefert den Text erneut und lässt `count` (Zahl aller Funde der Figur, wie `state.discoveries.found`) unverändert. **Keine Belohnung**: weder Gold noch XP. Fehler: `404 not_found` (unbekannter oder fehlender Schlüssel), `409 wrong_map` (Entdeckung liegt auf einer anderen Karte; `details.position`), `409 too_far` (weiter als `range`; `details.position`), dazu `400 invalid_path`/`409 wrong_map` aus dem mitgeschickten `MovePayload`. Zählt zum Aktions-Limit (120/min).

**Versteckter Raum:** Ein Durchgang mit `requiresFlag: "discovered:<key>"` und echter Zielkarte (heute: Bibliothek → Stilles Archiv, `to_quiet_archive`, verlangt `discovered:library_hollow_shelf`) bleibt mit `403 portal_locked` und seinem Sperrtext zu, bis die Entdeckung gefunden ist; danach führt `portal` normal hinein.

#### `POST /api/v1/world/prolog-complete` – Auth: ja · CSRF: ja
Setzt `prolog_seen`. Antwort `{ "flags": [string] }`.

#### `POST /api/v1/world/arrival-complete` – Auth: ja · CSRF: ja
Setzt `arrival_seen` (Ankunftssequenz gesehen oder übersprungen). Idempotent: ein zweiter Aufruf ändert nichts. Antwort `{ "flags": [string] }`. Zählt zum Aktions-Limit (120/min).

## Implementiert (M3-A)

#### `POST /api/v1/client-errors` – Auth: ja · CSRF: ja
Ladefehlerprotokoll des Clients. Body `{ kind, asset, viewport, profile, build, message }`: `kind` ∈ `timeout`, `http`, `decode`, `scene` (Spielgrafik startet nicht, seit der M3-A-Fix-Welle; sonst 400 `validation`), `asset` Pflichtfeld (≤ 128 Zeichen), `viewport` Format `BxH`, `profile` (`low`/`high`/`ultra`/…, nur `[a-z_-]`, ≤ 16), `build` (≤ 32, `[A-Za-z0-9._+-]`), `message` ≤ 255 Zeichen (Steuerzeichen werden entfernt); Felder in falschem Format werden leer gespeichert, nicht abgelehnt. Gespeichert werden nur die Konto-ID der Sitzung und diese Felder (keine IP, kein User-Agent); Aufbewahrung 30 Tage. Limit 30 Meldungen je Konto und Stunde. Antwort `204` ohne Body. Der Client sendet je Seitenaufruf höchstens 10 Meldungen und dieselbe Art mit demselben Asset nur einmal.

**Kampfbeginn:** Es gibt in M3-A bewusst **keinen** HTTP-Endpunkt (keine Engine). `CombatGate::begin` ist nur im Code und in Tests aufrufbar; die Planung für `/api/v1/combat/*` steht unten.

### Nicht ratenbegrenzt

`status`, `news`, `csrf`, `me`, `logout`, `GET characters`, `select`, `delete` haben derzeit kein eigenes Limit.

## Geplant

Alle folgenden Endpunkte existieren **noch nicht**; Namen und Formen sind Planstand.

| Meilenstein | Endpunkt | Zweck |
|---|---|---|
| M3 | `POST /api/v1/combat/start`, `GET /api/v1/combat/poll`, `GET /api/v1/combat/state`, `POST /api/v1/combat/action` | Rundenbasierter Kampf; Aktion mit `{combatId, round, stateVersion, cardInstanceId, targetId, idempotencyKey}`; Abweisung bei falscher Runde/Version; lazy Auflösung im Poll |
| M6 | `POST /api/v1/sync` | Ein Endpunkt für Bewegung, sichtbare Spieler-Deltas, Chat, Benachrichtigungen, Serverzeit (siehe `MULTIPLAYER.md`) |
| M7 | GM-Befehle (z. B. `/api/v1/staff/*`) | Dienstmodus, Moderation – siehe `GAME_MASTER.md` |
| M7/M8 | `/api/v1/admin/*` | Control Center: Spieler, Ränge/Rechte (über `OperatorGuard`), Tickets, Content, Events, Einstellungen; jede Aktion mit Berechtigung, Begründung und Audit-Log |
| M3+ | Header `Idempotency-Key` | Wiederholungssichere Gameplay-Schreibzugriffe. Der Speicher `IdempotencyStore` (Tabelle `combat_idempotency`, M3-A) existiert für die Kampfendpunkte; der Header und die Endpunkte folgen mit M3-B. Fehler: `422 idempotency_conflict` bei gleichem Schlüssel mit anderem Inhalt oder Endpunkt |

Konto-Funktionen wie Passwortänderung, E-Mail-Bestätigung, Passwort-Reset und **2FA-Selbsteinrichtung** (Geheimnis erzeugen, bestätigen, deaktivieren) sind noch nicht als Endpunkte vorhanden. Ein TOTP-Geheimnis setzt derzeit nur der Installer für den Betreiberaccount (bzw. in E2E-Tests das Fixture `e2e/fixtures/enable-totp.php`). Eine 2FA-Pflicht für Accounts mit Staff-Berechtigungen ist geplant (M7), aber nicht erzwungen.
