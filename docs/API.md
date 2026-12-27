# HTTP-API

> Status: aus `backend/src/Kernel/App.php` und den Controllern abgeleitet – Stand Paketabschluss M3-C (27.12.2026): Kampfendpunkte aus M3-B, ergänzt um `POST combat/abandon` (E2), ausstehende Belohnung (E1), `cards`, `spellNames`, `rewards.progress`/`unlockedCards`, `summary` und in `world/state` `rewardPending`/`spawnCooldowns`. **Implementiert (M1)** und **Geplant (Mx)** sind getrennt.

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

Alle Welt-Endpunkte arbeiten auf dem **ausgewählten Charakter** des angemeldeten Accounts (`accounts.last_character_id`, nicht gelöscht). Ohne ausgewählten Charakter: `409 no_character`. Steht die Figur in einem Kampf (`character_combat_state`, Vorbereitung M3 – seit M3-B beginnen die Kampfendpunkte unten einen Kampf; die Welt-Endpunkte lehnen dann ab), antworten `sync`, `portal`, `talk`, `choose`, `discover`, `arrival-complete` und `prolog-complete` mit `409 in_combat` (vor jeder Bewegungsprüfung, ohne Anti-Cheat-Meldung); `GET state` bleibt erreichbar und versetzt eine Figur im Kampf nicht (auch nicht zum Ankunftspunkt) – einzige Ausnahme ist die Reparatur ungültiger Positionen in `lockPosition`: Liegt die gespeicherte Position (z. B. nach einem Kartenumbau) auf einer Blockkachel oder fehlt sie, setzt der Server die Figur auch im Kampf auf den nächsten bzw. den Startpunkt. Ratenbegrenzung je Account und Minute: `state` 60, `sync` 240, alle Aktionen (`portal`, `talk`, `choose`, `discover`, `prolog-complete`, `arrival-complete`) zusammen 120 → `429 rate_limited`.

**Bewegungsformat** (`MovePayload`, in `sync`, `portal`, `talk`, `discover`): `{ "map": string, "path": [[x, y], …], "dir": "n"|"ne"|"e"|"se"|"s"|"sw"|"w"|"nw" }`. `path` sind höchstens 40 Wegpunkte in Kachelkoordinaten seit der letzten Meldung. Der Server prüft jeden Abschnitt gegen das Begehbarkeitsraster (Abtastung alle 0,25 Kacheln) und gegen die **Bewegungsuhr**: erlaubt sind 4,725 Kacheln/s (der Client läuft 3,2 Kacheln/s; der Rest ist Toleranz für ungleichmäßige Bildraten und Netzlaufzeiten), angesparte Zeit höchstens 2,5 s. Bei einem Verstoß bleibt die Figur am letzten gültigen Punkt stehen, die Antwort meldet `corrected: true`, und ein Eintrag in `anti_cheat_events` entsteht (nur Meldung, keine automatische Sperre). Fehler: `400 invalid_path` (kein Array, > 40 Punkte, kein Zahlenpaar), `409 wrong_map` (Client nennt eine andere Karte als der Server).

**Ausstehende Kampfbelohnung (M3-C, E1):** Ist die Figur frei und steht aus einem vom Cron gewonnenen Kampf noch eine Belohnung aus, zahlt jede der schreibenden Weltanfragen oben sie in ihrer Transaktion aus; genau diese Antwort trägt zusätzlich `rewardsGranted` (Form und Regeln unter „Kampf“ → „Ausstehende Belohnung“). Ohne ausstehende Belohnung fehlt das Feld.

`Position`: `{ "map", "x", "y", "dir" }` (3 Nachkommastellen). `Tutorial`: `{ "current": string|null, "done": [string] }`. `Dialogue`: `{ "npc", "speaker", "title", "node", "text", "choices": [{ "id", "text", "ends" }] }` – nur Antworten, deren Bedingung erfüllt ist; Platzhalter `{name}`, `{school}`, `{teacher}` ersetzt der Server.

#### `GET /api/v1/world/state` – Auth: ja · CSRF: nein
```json
{ "character": { "id", "name", "school", "level", "appearance" }, "map": { "key", "name" }, "position": Position, "flags": [string], "tutorial": Tutorial, "stats": Stats, "gold": 0, "discoveries": { "found": 0, "total": 13 }, "combat": { "status": "idle" }, "rewardPending": false, "spawnCooldowns": { "broom_ne": 42 }, "serverTime": 1797227980.123 }
```
`rewardPending` (M3-C Task 25): `true`, solange aus einem Cron-Sieg eine Belohnung aussteht (E1). `GET state` zahlt sie **nicht** aus; der Client schickt dafür beim Betreten (bzw. nach dem Kampf) einen Abgleich ohne Wegpunkte (`POST world/sync`, `path: []`), dessen Antwort `rewardsGranted` trägt. `spawnCooldowns` (Task 25): laufende Abklingzeiten der Gegner **dieser Karte** nach einem Sieg, Spawnname → verbleibende Sekunden (aufgerundet, ≥ 1); abgelaufene und andere Karten fehlen. Beides wird nur gelesen.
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

**Kampfbeginn:** In M3-A gab es bewusst keinen HTTP-Endpunkt; seit M3-B gibt es die Kampfendpunkte unten.

## Implementiert (M3-B) – Kampf

Serverautoritativer Solo-PvE-Kampf (`CombatController` → `CombatService`, Routen in `App.php`). Alle Endpunkte: **Auth: ja**, POST zusätzlich **CSRF: ja** (automatisch, vor der Anmeldeprüfung). Sie arbeiten auf dem **ausgewählten Charakter** (ohne: `409 no_character`). Der Client sendet nur `spawnKey`, `combatRef`, `round`, `expectedVersion`, `action`, `cardInstance`, `targetSlot` – Kosten, Werte, Trefferwürfe und Zufall (geheimer Seed) stammen ausschließlich vom Server.

**Kopfzeilen**

| Kopf | Pflicht | Bedeutung |
|---|---|---|
| `Idempotency-Key` | bei jedem POST | UUID v4 in Kleinbuchstaben. Fehlt/ungültig → `400 invalid_idempotency_key` (geprüft vor dem Body). Gleicher Schlüssel + gleicher Endpunkt + gleicher Inhalt (innerhalb 24 h, je Charakter) → **dieselbe** gespeicherte Antwort (Status und Body, auch gespeicherte Ablehnungen), die Wirkung läuft nicht erneut. Gleicher Schlüssel mit anderem Inhalt oder Endpunkt → `422 idempotency_conflict`. Geworfene Fehler (z. B. `404`, `409 in_combat`, `403 locked`) werden nicht gespeichert; derselbe Schlüssel kann dann erneut verwendet werden. |
| `X-Arcantis-Test-Seed` | nein | Nur wenn `app.env` = `development`/`testing` **oder** `combat.allowTestSeed = true` (Vorlage: `false`): Hex-Seed (1–64 Zeichen, sonst `400 validation`) für reproduzierbare Kämpfe bei `start` und `tutorial/start`. In Produktion wird der Kopf vollständig ignoriert (auch ungültige Werte), der Seed ist zufällig (16 Byte). |

**Ratenbegrenzung** je Account und 60-s-Fenster: alle schreibenden Kampfendpunkte zusammen `combat:<accountId>` **180**, `GET state` `combat-read:<accountId>` **240** → `429 rate_limited` mit `details.retryAfter` und `Retry-After` (wie die übrigen Endpunkte). Die Begrenzung greift vor Idempotenz und Validierung.

**Eingabevalidierung** (sonst `400 validation`, `details` = Feld → Meldung): `spawnKey` Zeichenkette mit 1–64 Zeichen; `combatRef` UUID (Kleinbuchstaben); `round`, `expectedVersion` ganze JSON-Zahl ≥ 0 (keine Zeichenkette, keine Kommazahl); `action` ∈ `cast`, `pass`, `flee`; `cardInstance` `^c-\d{1,4}$` (Pflicht bei `cast` und `exchange`); `targetSlot` ganze Zahl 0–7 (optional); `since` (Query) Ziffern, höchstens 9. Unbekannte Felder werden ignoriert.

**`CombatView`** (Antwort aller erfolgreichen Kampfaufrufe und von `GET state` im Kampf):
```json
{ "inCombat": true, "combatRef": "uuid", "kind": "pve"|"boss"|"tutorial", "status": "active"|"paused"|"victory"|"defeat"|"fled"|"aborted",
  "phase": "SELECT_ACTION", "round": 2, "stateVersion": 2, "deadlineAt": 1797536457464, "deadlinePassed": false, "paused": false,
  "you": { "slot": 0, "hp", "hpMax", "mana", "manaMax", "essence", "hand": [{ "id": "c-4", "spell": "frost.eissplitter" }], "deckCount", "discardCount", "exchangesLeft" },
  "participants": [{ "slot", "team": "player"|"enemy", "kind", "name", "school", "level", "hp", "hpMax", "defeated", "statuses": [{ "key", "turns", "stacks" }],
                     "enemyKey"?, "announce"?: { "spell", "round" } }],
  "boss"?: { "phase", "shieldSchool", "judgmentIn" },
  "events": [{ "seq", "round", "type", "payload" }], "lastSeq": 11,
  "result"?: "victory"|"defeat"|"fled"|"aborted", "rewards"?: { "xp", "gold", "levelUp", "unlocks", "milestones", "progress", "unlockedCards" },
  "rewardPending"?: true, "rewardsGranted"?: RewardsGranted,
  "summary"?: { "rounds", "damageDealt", "damageTaken", "healing", "crits", "reactions" } }
```
Ergebnis-Bildschirme (M3-C Task 25): `rewards.levelUp` = neue Stufe oder `null`; `rewards.progress` = `{ before, after }` je `{ level, xp, xpLevelStart, xpNext }` (Erfahrungsleiste vor und nach dem Sieg, `RewardService::progressOf`); `rewards.unlockedCards` = Kartendefinitionen (Form wie `cards`) der in `unlocks` genannten Zauber. `RewardsGranted` trägt ebenso `progress` und `unlockedCards`. `summary` steht nur in der Antwort, die Sieg oder Niederlage trägt, und zählt aus allen gespeicherten Ereignissen des Kampfs aus Sicht des Spielers: Runden, verursachter Schaden (inkl. Statusschaden an Gegnern), erlittener Schaden, eigene Heilung, eigene kritische Treffer, Reaktionen mit Beteiligung (`CombatSummary.php`).
`cards` (M3-C): Kartendefinitionen aller Zauber im Deck des Spielers (Stapel, Hand, Ablage), Schlüssel = Zauberschlüssel, **aus dem beim Kampfstart eingefrorenen Snapshot** (eine spätere Inhaltsänderung verändert sie nicht). Enthalten in jeder Antwort mit vollem Zustand (alle POSTs und `GET state` ohne oder mit `since=0`), **nicht** bei `since > 0` (Delta). Eintrag: `{ key, name, school, rarity: "common"|"rare"|"signature", essence, mana, accuracy, target, speed, value: { kind: "damage"|"heal"|"shield"|"none", amount }, effects: [{ kind, target, status?, turns?, amount?, stacks?, school?, side?, condition? }], text }`. `value.amount` ist der **Basiswert aus dem Content** (vor Schulbonus, Resonanz, Widerstand, Krit; der Client rechnet nie nach); Hauptwert = erster unbedingter Schaden-/Entzug-/Heil-/Schildeffekt (Entzug zählt als `damage`, die Heilung steht als Effekt `heal_pct`), die übrigen Effekte (auch bedingte) stehen in `effects` (`status`: `status`, `turns` = Dauer, `amount` = Wert; sonst `kind` = Effekttyp, `amount` = Basis/Delta/Anzahl; `target` = Ziel des Effekts wie im Content (`self`, `ally`, `enemy`, `all_enemies`, …); `stacks`/`school`/`side` nur, wenn der Content sie führt; `condition` = Bedingung **strukturiert wie im Content** (z. B. `{ "resonance_at_least": 1 }`, `{ "target_has_status": "burn" }`, `{ "hp_below_pct": 35 }`), der Client formuliert den Text; ein Effekt mit `condition` wirkt nur, wenn sie zutrifft). `rarity` `legendary` des Contents heißt hier `signature`. `target` und `speed` sind die Content-Werte. `text` ist `""`, solange der Content keinen Spielertext je Zauber führt (`purpose` ist eine Entwicklernotiz). Nie enthalten: Gegnerdecks, `ai`, Gegnerfähigkeiten.
`spellNames` (M3-C Task 13): Zauberschlüssel → Anzeigename (aus dem Snapshot) für jeden Zauber, der in den `events` dieser Antwort (`cast`, `announce`, `announce_cancel`: Feld `spell` bzw. `mechanic`) oder in einer offenen Ankündigung (`participants[].announce`) steht – auch Gegnerzauber, aber nur bereits sichtbare (kein Gegnerdeck); in jeder Antwort, auch bei `since`-Deltas; leer als `[]`. Das Ereignis `cast` trägt seit Task 13 `essence` = die für die Karte bezahlte Essenz (fehlt bei Bossmechaniken); daraus zeigt der Client „−N Essenz“.

`deadlineAt` (Epoch-ms, nur in `SELECT_ACTION`) = Rundenöffnung + Abspielzugabe (≤ 12 s) + 30 s. `events` sind die Ereignisse dieser Anfrage (bei `GET state` die seit `since`). **Nie enthalten:** Seed, KI-Gedächtnis, Zufallszähler, Inhalts-Snapshot, Hände/Stapel der Gegner, Reihenfolge des eigenen Ziehstapels. Beendete Sitzung ohne lesbaren Zustand: `{ "inCombat": false, "combatRef", "status", "result" }`.

**Ausstehende Belohnung (M3-C, Entscheidung E1):** Wird ein Kampf ohne Anfrage des Spielers gewonnen (der Cron holt verpasste Runden nach und der Gegner fällt, z. B. an Verbrennung oder Gift, während der Spieler offline ist), endet er als `victory`, die Recovery schreibt aber **keine** Belohnung, sondern markiert die Sitzung `reward_pending`. Ebenso, wenn im eigenen POST der Belohnungsschritt eines entschiedenen Sieges an einem Programm-/Datenfehler scheitert: dann trägt die Antwort `result: "victory"`, **kein** `rewards`, dafür `rewardPending: true`. Die **nächste eigene schreibende Anfrage** des Spielers – jeder Kampf-POST (`start`, `tutorial/start`, `tutorial/skip`, `action`, `exchange`, `flee`, `resume`, `abandon`) und jede schreibende Weltanfrage (`sync`, `portal`, `talk`, `choose`, `discover`, `prolog-complete`, `arrival-complete`) – zahlt sie über den normalen Belohnungsdienst **genau einmal** aus (`combat_rewards` UNIQUE, Journal `combat:<ref>` UNIQUE; parallele Anfragen reihen sich an der Kampfzeile auf). `GET combat/state` und `GET world/state` vergeben nichts. Genau die Antwort, die vergeben hat, trägt:
```json
"rewardsGranted": { "combatRefs": ["uuid"], "xp": 30, "gold": 6, "unlocked": ["frost.…"], "levelUp": false, "milestones": [] }
```
(Summe, falls mehrere Kämpfe ausstanden; `levelUp` = mindestens ein Stufenaufstieg). Ort: bei `CombatView`-Antworten in der Sicht selbst, bei abgelehnten Kampfaufrufen in `error.details.state` (z. B. `resume` nach einem Netzabbruch oder eine veraltete Aktion auf den inzwischen vom Cron gewonnenen Kampf → `409 not_in_combat`, `state.status = "victory"`, `state.rewardsGranted`; ein abgebrochener Kampf antwortet dort mit `state.status = "aborted"` ohne Belohnung – so unterscheidet der Client Sieg und Abbruch), bei `tutorial/skip`, `abandon` und Weltanfragen auf der obersten Ebene von `data`. Endet die Anfrage mit einem Fehler (geworfene 4xx), wird die Vergabe mit zurückgerollt und bleibt ausstehend. Eine Wiederholung mit demselben `Idempotency-Key` liefert die gespeicherte Antwort (also dieselbe `rewardsGranted`), ohne erneut zu vergeben. Scheitert die Vergabe selbst weiter, läuft die Anfrage ohne `rewardsGranted` normal weiter (kein `500`), die Belohnung bleibt ausstehend (Logzeile `combat_reward_pending_failed`, KNOWN_ISSUES Nr. 60). Abgebrochene Kämpfe (`aborted`) werden nie belohnt und nie markiert.

**Abgelehnte Kampfaufrufe mit Zustand:** Lehnt der Server eine Aktion **nach** dem Laden der Sitzung ab, kommt der übliche Fehlerumschlag mit dem aktuellen Kampfzustand in `error.details.state` (einschließlich in dieser Anfrage nachgeholter Runden):
```json
{ "ok": false, "error": { "code": "stale_state", "message": "Der Kampf hat sich inzwischen geändert. Hier ist der aktuelle Stand.", "details": { "state": CombatView } } }
```

| Status | Code | Wann | `details.state` |
|---|---|---|---|
| 400 | `invalid_action` / `invalid_card` / `invalid_target` | Aktion unbekannt / Karte nicht auf der Hand / Ziel ungültig | ja |
| 409 | `stale_state` | `expectedVersion` ≠ Version vor dem Nachholen (zweiter Tab, verpasste Antwort) | ja |
| 409 | `round_mismatch` | `round` ≠ aktuelle Runde (z. B. nach verpasster Frist: Runde n wurde als „Aussetzen“ nachgeholt) | ja |
| 409 | `combat_paused` | Kampf pausiert (zwei Fristen ohne Aktion) – zuerst `resume`; Flucht bleibt erlaubt | ja |
| 409 | `insufficient_essence` / `insufficient_mana` | Kosten nicht bezahlbar | ja |
| 409 | `exchange_limit` | Tausch schon genutzt (1 je Runde, 3 je Kampf) | ja |
| 409 | `flee_forbidden` | Flucht im Tutorial | ja |
| 409 | `not_in_combat` | Kampf bereits beendet; oder beschädigter Zustand → Sitzung `aborted` ohne Belohnung (Meldung `combat_invalid`), `state.status = "aborted"`; seit M3-C auch, wenn das **Speichern** am Zustand selbst scheitert (z. B. `JsonException` beim Kodieren) – dann zusätzlich `engine_error = 1` an der Sitzung | ja (Endstand) |
| 409 | `not_abandonable` | nur `abandon`: der Kampf ist ladbar und fortsetzbar (kein `engine_error`) – dafür gibt es die Flucht | ja |
| 404 | `not_in_combat` | `combatRef` unbekannt **oder** gehört einem anderen Charakter (nicht unterscheidbar) | nein |
| 422 | `idempotency_conflict` | siehe `Idempotency-Key` | nein |

**Anti-Cheat** (nur Meldungen in `anti_cheat_events`, **nie** automatische Sperren; die Antwort bleibt der normale Status): `combat_card_not_in_hand` (`action`/`exchange` nennt eine Karte, die nicht auf der Hand ist; Antwort `400 invalid_card`), `combat_version_skew` (`expectedVersion` oder `round` um **≥ 2 voraus** gegenüber dem Stand vor dem Nachholen, also ein Wert, den der Server nie ausgegeben hat; ein Client, der **zurückliegt** – um beliebig viel, z. B. zweiter Tab nach Tausch und Wirken, nachgeholte Runden bei Abwesenheit, Wiederholung nach verlorener Antwort –, bekommt nur die normale 409 mit aktuellem Zustand, ebenso ein Vorgriff um genau 1), `combat_fast_actions` (3 angenommene Rundenaktionen `cast`/`pass` in Folge weniger als 150 ms nach Rundenöffnung, gemessen mit Serverzeit; die Aktion gilt), `combat_invalid` (beschädigter Zustand oder jede unerwartete Ausnahme aus Laden, Nachholen und Engine; bei Engine-/Programmfehlern und Engine-Grenzen zusätzlich `engineError` mit Klasse/Meldung/Fundstelle und eine Zeile `combat_engine_error` im Anwendungslog; Antwort `409 not_in_combat`, kein `500`; seit M3-C auch Fehler beim Speichern, beim Kampfende und beim Aufbau der Antwort, die aus dem Zustand stammen – Bericht mit `stage: "save"` –, sowie der Notausgang `abandon` – Bericht mit `via: "abandon"`). Datenbankfehler (auch als Ursache in einer anderen Ausnahme verpackt) bleiben ein `500` mit vollständigem Rollback. Meldungen entstehen in derselben Transaktion wie die gespeicherte Antwort; eine Wiederholung mit demselben `Idempotency-Key` schreibt keine zweite Meldung.

**Verpasste Fristen:** Jede schreibende Anfrage holt zuerst abgelaufene Runden als „Aussetzen“ nach (höchstens 2 je Anfrage; danach `paused`). `GET state` holt nichts nach (nur `deadlinePassed: true`).

#### `POST /api/v1/combat/start` – Auth: ja · CSRF: ja
Body `{ "spawnKey": "arcantis.arena:dummy_nw" }`. Antwort **201** `CombatView`. Prüft Karte, Abstand, Zone, Abklingzeit und dass die Figur nicht schon kämpft; Boss zusätzlich Stufe und Meilenstein `tutorial.combat`. Fehler: `404 unknown_spawn`, `409 wrong_map`, `409 too_far`, `403 level_too_low` (`details.minLevel`), `403 locked`, `409 cooldown` (`details.retryAfter`), `409 in_combat`.

#### `POST /api/v1/combat/tutorial/start` – Auth: ja · CSRF: ja
Body `{}`. Kampftutorial gegen die Trainingspuppe (wiederholbar, festes Lehrdeck, keine Flucht). Antwort **201** `CombatView` (`kind: "tutorial"`). Fehler: `403 locked` (Rätsel der Bibliothek noch nicht gelöst), `409 wrong_map` (nur in der Trainingsarena `arcantis.arena`), `409 in_combat`.

#### `POST /api/v1/combat/tutorial/skip` – Auth: ja · CSRF: ja
Body `{}`. Überspringt das Kampftutorial: Meilenstein `tutorial.combat`, Kristallschild, Lebensfunke und Grundzauber der Partnerschule, keine EP. Antwort `{ "skipped": true, "milestone": "tutorial.combat", "xp": 0, "unlocks": [string] }`. Fehler: `409 already_done`, `409 in_combat` (auch während des Tutorialkampfs).

#### `POST /api/v1/combat/resume` – Auth: ja · CSRF: ja
Body `{ "combatRef" }`. Wiederverbinden/Fortsetzen: holt abgelaufene Runden nach und beendet eine Pause mit neuer Frist. Antwort `CombatView`.

#### `POST /api/v1/combat/exchange` – Auth: ja · CSRF: ja
Body `{ "combatRef", "round", "expectedVersion", "cardInstance" }`. Karte tauschen (vor der Aktion, verbraucht sie nicht, ressourcenneutral). Antwort `CombatView`.

#### `POST /api/v1/combat/action` – Auth: ja · CSRF: ja
Body `{ "combatRef", "round", "expectedVersion", "action": "cast"|"pass"|"flee", "cardInstance"?, "targetSlot"? }`. Eine verbindliche Aktion je Runde; Solo löst sofort auf (Gegnerzug, Statuseffekte, nächste Runde). Bei Sieg enthält die Antwort `result` und `rewards` (Belohnung genau einmal) – scheitert der Belohnungsschritt an einem Programmfehler, stattdessen `rewardPending: true` (siehe „Ausstehende Belohnung“) –, bei Niederlage/Flucht `result`. Antwort `CombatView`.

#### `POST /api/v1/combat/flee` – Auth: ja · CSRF: ja
Body `{ "combatRef", "expectedVersion" }`. Sofortige Flucht ohne Belohnung und Strafe (auch pausiert; nicht im Tutorial → `409 flee_forbidden`). Antwort `CombatView` mit `result: "fled"`.

#### `POST /api/v1/combat/abandon` – Auth: ja · CSRF: ja
Kontrollierter Notausgang (M3-C, Entscheidung E2). Body `{ "combatRef" }`, Kopf `Idempotency-Key` (gleicher Schlüssel → gleiche gespeicherte Antwort; Idempotenz-Endpunkt `combat.abandon`), Ratenklasse `combat` (180/min, gemeinsam mit den anderen schreibenden Kampfaufrufen). Beendet **nur den eigenen** Kampf und nur, wenn der Server ihn selbst als nicht ladbar/nicht fortsetzbar erkennt (Laden oder Prüfen des Zustands bzw. Aufbau der Sicht scheitert) **oder** die Sitzung die Markierung `engine_error` trägt. Ergebnis: Sitzung `aborted` (Ereignis `result {result: aborted, reason: invalid}`), Meldung `combat_invalid` mit `via: "abandon"`, Figur an die Rückkehrposition, **keine Belohnung, kein Verlust** (EP, Gold, Zauber unverändert, keine Abklingzeit), Audit-Eintrag `combat.abandon` (Akteur: das Konto). Antworten:
- `200 { "inCombat": false, "combatRef", "status": "aborted", "reason": "combat_invalid" }`
- `409 not_abandonable` – gesunder Kampf, aktueller Zustand in `error.details.state` (nichts wird verändert)
- `409 not_in_combat` – Kampf bereits beendet (`details.state.status` = Endstand)
- `404 not_in_combat` – `combatRef` unbekannt oder fremd

Anders als die übrigen schreibenden Kampfaufrufe läuft vorher **keine** `checkCharacter`-Freigabe (sie würde den beschädigten Kampf selbst abbrechen, dann ohne Audit). Für Betreiber bleibt `combat:release` (CLI, Audit `combat.release`); einen Web-Endpunkt für Staff gibt es erst mit M7.

#### `GET /api/v1/combat/state?since=<seq>` – Auth: ja · CSRF: nein
Rein lesend (ändert keine Spieltabelle; nur Ratenzähler und `last_seen_at` der Sitzung). Ohne Kampf `{ "inCombat": false }`, sonst `CombatView` mit den Ereignissen seit `since` (Standard 0). Beschädigter Zustand (oder eine unerwartete Ausnahme beim Aufbau der Sicht): `{ "inCombat": true, "combatRef", "status", "invalid": true }`, die Ursache steht als Zeile `combat_view_error` im Anwendungslog. `GET` repariert nichts: Ein schreibender Kampfaufruf, der auf denselben Fehler trifft (Laden, Nachholen, Engine, Speichern oder Aufbau der Antwort), bricht den Kampf als `combat_invalid` ab (`409 not_in_combat`); `POST combat/abandon` beendet ihn sofort. Ein Fehler, der nur beim Lesen der Ereignisse seit `since` entsteht, beendet den Kampf nicht (die Ereignisliste einer schreibenden Antwort ist eine andere).

### Nicht ratenbegrenzt

`status`, `news`, `csrf`, `me`, `logout`, `GET characters`, `select`, `delete` haben derzeit kein eigenes Limit.

## Geplant

Alle folgenden Endpunkte existieren **noch nicht**; Namen und Formen sind Planstand.

| Meilenstein | Endpunkt | Zweck |
|---|---|---|
| M6 | `POST /api/v1/sync` | Ein Endpunkt für Bewegung, sichtbare Spieler-Deltas, Chat, Benachrichtigungen, Serverzeit (siehe `MULTIPLAYER.md`) |
| M7 | GM-Befehle (z. B. `/api/v1/staff/*`) | Dienstmodus, Moderation – siehe `GAME_MASTER.md` |
| M7/M8 | `/api/v1/admin/*` | Control Center: Spieler, Ränge/Rechte (über `OperatorGuard`), Tickets, Content, Events, Einstellungen; jede Aktion mit Berechtigung, Begründung und Audit-Log |
| M4+ | Header `Idempotency-Key` für weitere Endpunkte | Für die Kampfendpunkte umgesetzt (M3-B, siehe oben); weitere Gameplay-Schreibzugriffe folgen bei Bedarf |

Konto-Funktionen wie Passwortänderung, E-Mail-Bestätigung, Passwort-Reset und **2FA-Selbsteinrichtung** (Geheimnis erzeugen, bestätigen, deaktivieren) sind noch nicht als Endpunkte vorhanden. Ein TOTP-Geheimnis setzt derzeit nur der Installer für den Betreiberaccount (bzw. in E2E-Tests das Fixture `e2e/fixtures/enable-totp.php`). Eine 2FA-Pflicht für Accounts mit Staff-Berechtigungen ist geplant (M7), aber nicht erzwungen.
