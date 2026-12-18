# Architektur

> Status: Grundfassung, aus dem Code abgeleitet – Stand M1. Abschnitte sind als **Implementiert (M1)** oder **Geplant (Mx)** gekennzeichnet.

ARCANTIS besteht aus einem statisch ausgelieferten Browser-Client (React 19 + TypeScript + Vite 8, Phaser 4 als Abhängigkeit vorgesehen) und einem abhängigkeitsfreien PHP-8.2+-Backend mit MariaDB/MySQL. Zielplattform ist Hetzner-Webhosting (Apache, PHP, SSH, Cron) – **ohne** Node-, Redis- oder WebSocket-Prozesse im Produktionsbetrieb.

## Implementiert (M1)

### Monorepo-Aufbau (tatsächliche Ordner)

| Ordner | Inhalt |
|---|---|
| `client/` | Vite-Root des Spielclients: `index.html`, `design.html` (Designsystem-Seite, zweiter Vite-Entry), `public/` (Icons, Manifest, Service Worker, Kunst als WebP), `src/` |
| `client/src/app/` | React-Shell `App.tsx`, Screens (`screens/TitleScreen`, `LoadingScreen`, `AuthDialog`, `CharacterSelect`, `CharacterCreate`, `EnterScreen`, `MenuPanels`, `TitleBackdrop`), Texte (`content.ts`), Asset-Preload (`preload.ts`) |
| `client/src/ui/` | Designsystem-Komponenten (`components.tsx`, `Modal.tsx`, `Paperdoll.tsx`, `glyphs.tsx`, `ui.css`) |
| `client/src/net/` | Typisierter API-Client (`api.ts`), Backoff-Funktion (`reconnect.ts`) |
| `client/src/state/` | Zustand-Stores (`session.ts`, `settings.ts`) – reiner Darstellungs- und Cache-Zustand; `graphicsProfile.ts` = Grafikprofile als reine Funktion (`profileParams`) |
| `client/src/audio/` | Prozedurale WebAudio-Klangkulisse (`engine.ts`), keine Fremd-Audiodateien |
| `client/src/styles/`, `client/src/design/` | Design-Tokens/Basis-CSS bzw. Designsystem-Seite |
| `shared/data/` | Gemeinsame JSON-Definitionen: `ranks.json`, `permissions.json`, `schools.json`, `character-options.json` |
| `shared/src/data.ts` | TS-Typen und Exporte derselben JSON-Dateien (Alias `@shared`) |
| `backend/` | `bootstrap.php` (eigener PSR-4-Autoloader), `bin/arcantis` (CLI), `src/`, `tests/`, `tools/fetch-tools.sh`, `phpunit.xml`, `phpstan.neon` |
| `backend/src/Kernel/` | `App` (Dienst-Verdrahtung, Routen, Pipeline), `Router`, `Request`, `Response`, `HttpException` |
| `backend/src/Http/Controller/` | Dünne Controller: `AuthController`, `CharacterController`, `SystemController` |
| `backend/src/Domain/` | `Account/` (AccountService, OperatorGuard), `Character/`, `Security/` (Authorizer, Csrf, PasswordHasher, RateLimiter, SessionManager, Totp), `System/` (Audit, Seeder, Settings), `Content/SharedData` |
| `backend/src/Infra/` | `Database` (PDO-Wrapper), `Migrator`, `Crypto` (libsodium), `Config`, `Clock`, `Logger` |
| `backend/src/Cli/` | `Console` – alle CLI-Befehle |
| `database/migrations/` | `0001_core_accounts.up.sql` / `.down.sql` |
| `public/` | DocumentRoot: `.htaccess`, `api/index.php` (Front Controller), `router.php` (nur `php -S`), Vite-Build-Ausgabe (`index.html`, `assets/`, …; gitignored) |
| `config/` | `config.example.php` (Vorlage); `config.php` erzeugt der Installer (gitignored) |
| `storage/` | `logs/`, `cache/`, `uploads/`, `backups/`, `installed.lock` (außerhalb des DocumentRoots, gitignored) |
| `e2e/` | Playwright-Tests + `global-setup.ts` |
| `tools/` | `assets/build-art.php`, `screenshot.mjs` |
| `assets-src/` | Quellbilder (KI-generiert), Herkunft in `docs/ASSET_LICENSES.md` |
| `admin/`, `content/`, `.claude/agents`, `.claude/skills` | Leere Platzhalterordner (siehe Geplant) |

### Request-Pipeline (Backend)

`public/.htaccess` leitet `^api/` auf `public/api/index.php` um. Der Front Controller lädt `backend/bootstrap.php`, erzeugt `App(Config::load())` und ruft `App::handle(Request::fromGlobals())->send()` auf. Schlägt bereits der Aufbau fehl (z. B. keine Konfiguration oder keine DB), antwortet er mit `503 unavailable`.

`App::handle()` in `backend/src/Kernel/App.php` arbeitet strikt in dieser Reihenfolge:

1. **Routing** – `Router::match()`; Platzhalter `{id}` matchen nur Ziffern. Unbekannter Pfad → `404 not_found`, falsche Methode → `405 method_not_allowed`.
2. **CSRF/Herkunft** – `Csrf::verify()` für alle Methoden außer GET/HEAD/OPTIONS (läuft also **vor** der Anmeldeprüfung).
3. **Session** – nur für Routen mit `auth = true`: `SessionManager::resolve()` über das Session-Cookie, sonst `401 unauthorized`.
4. **Wartungsmodus** – bei angemeldeten Routen: ist `maintenance.enabled` gesetzt und fehlt `admin.access`, folgt `503 maintenance`.
5. **Controller** – liefert `Response::json()`.
6. **Fehlerabbildung** – `HttpException` → Fehler-Envelope (bei 429 zusätzlich `Retry-After`); jede andere Ausnahme → `500 server_error` mit 8-stelliger Referenz, Details nur in `storage/logs/app-YYYY-MM-DD.log`.
7. **Pflicht-Header** – `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Server-Timing: app;dur=…`.

Ein Request entspricht einer `App`-Instanz; Caches (Settings, Rechte) leben nur für diesen Request.

### Prinzip der Serverautorität

Der Server ist die einzige Wahrheit. Der Client zeigt an und sendet Absichten; er entscheidet nichts. In M1 konkret umgesetzt:

- Charaktername, Schule und jedes Erscheinungsmerkmal werden serverseitig gegen `shared/data` validiert (`CharacterService::create`); manipulierte Werte ergeben `400 validation`.
- Slotlimit, Premium-Bonus, Registrierung offen/geschlossen und Wartung sind Servereinstellungen (`system_settings`).
- Besitzprüfung (IDOR) für jeden Charakterzugriff über die Account-ID der Session.
- Effektive Rechte berechnet nur der `Authorizer`; die Rechteliste in `GET /auth/me` dient dem Client lediglich zur Anzeige.

### Client-Schichten

| Schicht | Verantwortung | Regel |
|---|---|---|
| `app/screens` | Bildschirme, Navigation über `useSession().screen` (`loading → title → characters → create → enter`) | keine Spielregeln |
| `ui` | wiederverwendbare Komponenten, Paperdoll-Vorschau | keine Netzwerkzugriffe |
| `net` | `api()`-Wrapper: CSRF-Bootstrap, Timeout 12 s, Envelope-Auswertung, `ApiError`, Verbindungsstatus-Listener | einzige Stelle mit `fetch` auf `/api/v1` |
| `state` | Zustand-Stores (Session, Einstellungen inkl. reduzierter Bewegung) | nur Cache des Serverzustands |
| `audio` | prozedurale Musik/SFX, Start erst nach Nutzerinteraktion | – |

`App.tsx` enthält ein Verbindungsbanner, das bei Netzfehlern mit `backoffDelay()` (exponentiell, max. 30 s, 20 % Jitter) `GET /status` erneut versucht. Ein Service Worker (`client/public/sw.js`) cacht nur statische Assets, nie `/api/`.

### Gemeinsame Daten (TS und PHP)

`shared/data/*.json` ist die einzige Quelle für Ränge, Berechtigungen, Schulen und Erscheinungsoptionen. Der Client importiert sie über `shared/src/data.ts`, das Backend über `Domain/Content/SharedData` (zur Laufzeit von `ARCANTIS_ROOT/shared/data` gelesen – der Ordner muss daher mit deployt werden). Der `Seeder` schreibt Ränge und Berechtigungen idempotent in die Datenbank.

## Implementiert (M2) – Welt

### Inhalte als Dateien
`content/maps/*.json` sind Tiled-Karten (Ebenen `ground`/`blocks`, Objektebenen für Portale, Spawns, Lichter; Begehbarkeit über Tileset-Eigenschaften), erzeugt von `tools/content/build-maps.mjs`. Versperrte Bereiche sind Portale mit `barrier: true`, `requiresFlag` und `lockedText` vor einer Barrierekachel (`#`) mit Sprite (Runenwand/verschlossene Tür); ihr Ziel ist eine (noch) nicht vorhandene Karte, der Server lehnt sie deshalb immer mit `403 portal_locked` ab. `content/npcs.json`, `content/dialogues/*.json` und `content/tutorial.json` ergänzen sie. **Server und Client lesen dieselben Dateien:** PHP über `Domain/World/ContentRepository` + `MapGrid::fromTiled`, der Client gebündelt über den Vite-Alias `@content` (`client/src/game/map.ts` spiegelt die Rasterlogik). Dialogtexte schickt nur der Server; der Client kennt Karten, Platzierungen und Tutorialziele. Dialogbedingungen (`if` an Einstiegen und Antworten): `flag`, `notFlag`, `school` (Schule der Figur laut Datenbank, nie aus der Anfrage) und `all`; unbekannte Bedingungen gelten als nicht erfüllt. `content/` muss deshalb mit deployt werden.

### Bewegung und Serverautorität
Der Client bewegt die Figur sofort (A*-Wegfindung mit 8 Richtungen und Glättung, die strenger prüft als der Server) und meldet die tatsächlich gelaufenen Wegpunkte gebündelt jede Sekunde an `POST /world/sync` (`MoveRecorder`). Der Server ist die einzige Autorität: **Bewegungsuhr** je Charakter (`move_clock`), Geschwindigkeitsbudget mit Obergrenze für angesparte Zeit, Kollisionsprüfung je Abschnitt. Bei Verstößen gilt die Serverposition; der Client springt dorthin (`snap`). Portale, NPC-Gespräche und Dialogschritte prüfen Entfernung, Karte, Flags und den gespeicherten Dialogknoten. Siehe `ANTI_CHEAT.md`.

### Client-Aufbau der Welt
| Datei | Aufgabe |
|---|---|
| `app/screens/WorldScreen.tsx` | React-HUD (Plakette, Minimap, Zoom, Questziel mit Richtungspfeil, Kartenbanner, Joystick, Gesprächs- und Menüfenster); per `React.lazy` nachgeladen |
| `app/hud/` | Spiel-HUD (Task 8): `HudPlate` (Porträt = Rig-Ansicht „s“ über `characterDataUrl`, LP/Mana/EP/Gold nur aus der Serverantwort, `format.ts` formatiert nur), `Minimap` (Kartenbild `minimapImage` einmal je Karte, per Matrix als Iso-Raute gezeichnet; Punkte über `playerMoved`, höchstens alle 150 ms, ohne React-Rendern), `ZoomControls`, `interact.ts` (Kontext → Verb: `npc` Sprechen, `portal` Betreten, `examine` Untersuchen für Barrieren, `read` Lesen für spätere Entdeckungen), `menus.ts` (`MENUS` mit Meilenstein; nur `available` erscheint) |
| `game/zoom.ts` | Zoomstufen `[0.75, 1, 1.35]`. Kamerazoom = Grundzoom aus `fitCamera` (Bildschirmgröße/dpr) × Stufe; die Stufe lebt in der Szeneninstanz (Phaser startet beim Kartenwechsel dieselbe Instanz neu) und gilt auch nach Größenänderung und `cancelCut`. Zwei-Finger-Geste nur mit zwei Touch-Zeigern auf der Spielfläche (Joystick ist ein DOM-Element darüber); der zweite Finger bricht den Laufbefehl des ersten ab |
| `game/createGame.ts` | erzeugt das Phaser-Spiel; **eigenes Bundle**, erst beim Betreten der Welt geladen |
| `game/WorldScene.ts` | Iso-Darstellung (2:1, Tiefensortierung über x+y), Licht, Partikel, Verdeckung, Eingabe, Bewegung in Teilschritten mit echter Zeit. Liest nur die Profilwerte (`SceneInit.graphics`): Lichtbudget (größte Lichter dynamisch, übrige als statischer Fleck in den Boden gebacken), Partikelbudget über alle Emitter (`distributeParticles`, neu verteilt bei jedem hinzukommenden Emitter), Blob- oder Schlagschatten, Hintergrundanimation, Bodentextur in halber Auflösung bei Niedrig |
| `game/autoQuality.ts` | Automatik des Profils „Automatisch“: Median der gezählten Bildrate in den ersten 10 s einer Karte < 28 → genau ein Abstieg + Hinweis |
| `app/hud/PerfOverlay.tsx` | Messanzeige `?perf=1` (auch im Produktions-Build): gezählte fps, Profil, Leinwand-DPR, Partikel, Objekte |
| `game/WorldController.ts` | serialisiert alle Welt-Anfragen in einer Warteschlange, reagiert auf Serverkorrekturen und Fehler |
| `game/bus.ts` | typisierter Ereignisbus zwischen Phaser und React (kein DOM-Rendering pro Bild) |
| Entdeckungen (Task 12) | `content/discoveries.json` (Ort, Reichweite, Art, Titel, Text) liest der Server (`ContentRepository::discoveries`, `WorldService::discover`). Der Client bekommt über das Vite-Plugin `client/build/publicContent.ts` nur das virtuelle Modul `virtual:arcantis/discoveries` ohne `text` (`content.ts`); die Lesetexte kommen allein aus der Serverantwort. Die Szene zeichnet das Funkeln und meldet `nearDiscovery` nur bei Wechsel; `reach.ts` hält die Reichweiten des Knopfs (Entdeckung 0,15 Kacheln innerhalb der Serverreichweite). Fundzustand und versteckte Durchgänge folgen nur den Serverflags `discovered:<key>` (`setFound`); das Lesefenster `ui/BookWindow.tsx` (über `app/hud/discovery.tsx`) zeigt nur die Serverantwort und gibt den Fokus beim Schließen an den neu eingehängten Interaktionsknopf zurück. Gespräch und Lesefenster schließen sich im `WorldController` gegenseitig aus |
| `game/textures.ts`, `game/sprites.ts` | prozedurale Kachel-/Objektgrafik; Figuren-Texturen aus dem Rig |
| `game/rig/` | Richtungs-Rig: `views.ts` (Ansichten n/ne/e/se/s, `viewForDir` spiegelt w/sw/nw, Ebenenfolge, Texturschlüssel `rig:<owner>:<view>:<part>`), `rigSvg.ts` (je Teil ein SVG aus einem kleinen 3D-Modell: Querschnitte, Kopf-Ellipsoid, Haarsträhnen; Ausschnitt + Drehpunkt je Teil). Farben/Körperbau aus `ui/palette.ts` wie die Paperdoll. Texturen entstehen nach Phaser-READY einmal je Figur |
| `game/rig/animator.ts` | Animationszustände `idle`/`walk`/`magicIdle`/`interact`/`appear`/`teleport`: reine Übergangsfunktion `nextAnimState` (magischer Leerlauf ab 6 s Stillstand; Bewegung bricht `interact` ab, nicht `appear`/`teleport`), Laufzyklus mit 8 Phasen pro Schritt an die tatsächlich gelaufene Strecke gekoppelt; `RigActor` hält Container und Teile einer Figur (Spieler und NPCs), setzt Pose/Atmen/Effekte pro Bild ohne neue Objekte (wiederverwendete Puffer). Funken im magischen Leerlauf nur an der Spielfigur (Profil Niedrig halbiert), Partikelstoß und Lichtsäule entstehen erst beim ersten Teleport/Erscheinen. Teleport spielt erst nach der Portal-Zusage des Servers (`SceneHandle.teleport`, höchstens ~0,5 s, garantiert erfüllt auch bei Szenenende); abgelehnte Portale zeigen keinen Teleport. Erscheinen bei jedem Szenenstart. Reduzierte Bewegung: keine Funken, keine Lichtsäule, kein Atmen, Teleport nur Ausblenden |
| `game/npcBrain.ts` | Lebendige NPCs (Task 11), rein und kosmetisch: `npcStep(state, ctx)` mit `NpcState = { x, y, dir, mode: 'idle'|'walk'|'face', target?, until }`. Gehen ist zeitbasiert ohne eigenes Delta (Position = Ziel − Tempo × Restzeit), Ziele nur im Wanderbereich, geradlinig mit Wandabstand und nie durch Durchgänge; Spieler < 3 Kacheln → `face`. `ctx` trägt zusätzlich zu `{ now, player, map, rng }` das Pflichtfeld `npc` (Heimatpunkt mit Ruherichtung, Wanderbereich, ruhiger Modus – ohne Heimat fände ein NPC nach dem Hinschauen nicht zurück); `player: null` = Figur nicht anwesend (vor dem Erscheinen in der Ankunft), dann kein Hinschauen. Positionen werden nie gesendet; der Server misst die Gesprächsreichweite zum nächsten Punkt des Wanderbereichs (`WorldService::npcDistance`). Die Szene meldet Positionen gedrosselt über `npcsMoved` an die Minimap |
| `game/spriteManifest.ts`, `client/public/world/` | Weltgrafiken aus der Sprite-Pipeline (`tools/assets/build-world-sprites.mjs`, nur Entwicklung, sharp): Props mit Fußabdruck und Fußpunkt-Anker, Bodenkacheln als 4×4-Rautenraster einer nahtlosen Textur. Geladen nach Phaser-READY als `sprite:<key>`; fehlt eine Datei, zeichnet `textures.ts` prozedural. Mehrfeldrige Objekte stehen als Tiled-Objekte `prop` (Eigenschaft `sprite`) in der Karte; die Blockkacheln darunter bleiben für die Kollision, werden aber nicht gezeichnet |
| `game/ambience.ts` | lebendige Umgebung (reine Dekoration, keine Serveranfrage): Brunnengischt und -funken, schwebende Kristalle (Tiled-Licht mit `kind: crystal` auf einer Kristallkachel `C`; Sockel und Kristall sind zwei Ausschnitte desselben Sprites, der obere schwebt), Fahnen an Mauern (Tiled-Objekt `flag`, prozeduraler Bildstreifen), wiegende Bäume (Drehung um den Fußpunkt), Kreaturen über Außenkarten (Tiled-Objekt `creature_path` = Flugfläche; deterministischer Flugplan `creatureSchedule`), Staub im Lampenlicht innen, ADD-Glitzer auf Wasser/Marmor. Alles in `update()` ohne Zuweisung pro Bild; `AmbienceOptions` aus dem Grafikprofil: `quality: 'low'` (Profil Niedrig, auch Energiesparen) halbiert jede Partikelart, `backgroundAnimation: false` lässt Kristalle, Fahnen, Bäume und Glitzern ruhen, `creatures` begrenzt die Kreaturenarten (Niedrig 0, Hoch 2, Ultra alle); reduzierte Bewegung schaltet Bewegung ganz ab |

Licht und Schatten: Jede Lichtquelle wird zweimal gezeichnet – ein Lichtfleck knapp über dem Boden (unter Figuren) und ein schwächerer Schein über allem. Dadurch decken die Schlagschatten der Figuren (`shadowFor`: Keil weg von der nächsten Lichtquelle innerhalb 1,6 × Radius, sonst kurzer Mondschatten) das Bodenlicht sichtbar ab.

Bildschirmfolge: `loading → title → characters → create → enter → world`. `EnterScreen` zeigt den Prolog nur, solange das Flag `prolog_seen` fehlt. In der Welt spielt `WorldScreen` die Ankunftssequenz, solange `arrival_seen` fehlt: `client/src/game/cutscene.ts` ist reine Ablaufsteuerung (`runCutscene(host, steps, onDone, signal)`, `onDone` genau einmal mit `completed`/`aborted`); die Bildschritte spielt `WorldScene.playCut` (Kamera `pan`/`zoomTo`, Abblende, Partikel, Portalring, `RigActor.play('appear')`), den Dialog führt der Bildschirm über das normale Server-Gespräch. Erst nach dem Dialog ruft der Client `arrival-complete` (genau einmal); Abbruch durch Verlassen setzt kein Flag. Die Szene bekommt `arrival: true` und spielt dann beim Start kein eigenes `appear`.

## Implementiert (M3-A) – Fundament für den Kampf

(Stand M3-A, historisch: Das Paket brachte keine Kampf-Engine und keinen HTTP-Endpunkt; seit M3-B existieren beide, siehe den Abschnitt „Implementiert (M3-B)“ unten.) Es härtet das Fundament, auf dem M3-B aufsetzt.

- **Sperrreihenfolge (überall, verbindlich):** `character_combat_state` → `combat_idempotency` (nur die Zeile desselben Charakters, über `IdempotencyStore::once`; nie an anderer Stelle sperren) → `character_positions` → `combat_sessions` → `combat_participants`/`combat_actions`/`combat_events` → `characters` (eigene Figur, `UPDATE` in `CombatGate::finish`) → `character_spawn_cooldowns` → Belohnungstabellen (vollständig mit Begründung: `COMBAT_SYSTEM.md` §15.2). `CombatLock::acquire(charId)` (nur innerhalb einer Transaktion) sperrt zuerst die Kampfzeile per `SELECT … FOR UPDATE`; fehlt sie, legt es eine idle-Zeile an (`INSERT IGNORE`) und sperrt erneut – das vermeidet den Deadlock durch ein Hochstufen der Sperre. Jede schreibende Weltaktion (`sync`, `portal`, `talk`, `choose`, `discover`, `prolog-complete`, `arrival-complete`, `moveFirst`) ruft als erste Anweisung ihrer Transaktion `WorldService::lockWorld` auf und antwortet im Kampf mit `409 in_combat`. `GET /world/state` schreibt keinen Kampfzustand. Die Reihenfolge ist durch `CombatLockTest` (zweite Verbindung mit `FOR UPDATE NOWAIT`) für alle Pfade geprüft; `WorldService::lockPosition` ist öffentlich, **nur nach `acquire`** zu verwenden (die Reihenfolge ist dort nur dokumentiert, nicht erzwungen).
- **Zustandsversion:** `character_combat_state.state_version` zählt jeden Wechsel (`enterLocked`/`leaveLocked`); eine veraltete erwartete Version ergibt `409 stale_state`.
- **Idempotenz (`IdempotencyStore::once`):** Eintrag je `(character_id, idem_key)` mit Endpunkt, SHA-256 des kanonischen Inhalts und gespeicherter Antwort (Status + Body), 24 h; derselbe Schlüssel mit demselben Inhalt liefert die gespeicherte Antwort, anderer Inhalt oder Endpunkt → `422 idempotency_conflict`. Der Eintrag entsteht in derselben Transaktion wie die Wirkung. Ein paralleler Aufruf mit gleichem Schlüssel wartet auf die Kampfsperre und bekommt danach die gespeicherte Antwort (Replay statt 409). Abgelaufene Einträge löscht `cron:run` (`combat_idempotency=N`). **Erst einfügen, dann lesen (Fix-Welle M3-A, I1):** `once()` legt zuerst einen Platzhalter an (`INSERT … ON DUPLICATE KEY UPDATE character_id = character_id`), liest bei vorhandenem Schlüssel die nun exklusiv gesperrte Zeile und überschreibt den Platzhalter nach der Wirkung mit Status und Antwort. Grund: Das frühere `SELECT … FOR UPDATE` auf einen **fehlenden** Schlüssel nahm unter REPEATABLE READ eine Lückensperre; zwei *verschiedene* Charaktere mit neuen Schlüsseln in derselben Indexlücke (leere Tabelle, Supremum = alle neuesten Figuren) blockierten gegenseitig ihr INSERT → Deadlock 1213 (auf MariaDB 10.11 nachgestellt; `ConcurrencyTest::testBeginManyCharactersParallel` scheiterte vorher in 5 von 5 Läufen an der Wiederholungsgrenze). Verworfen: (a) einfaches `SELECT` unter der gehaltenen Kampfsperre – hinge davon ab, dass es das erste konsistente Lesen der Transaktion ist (Snapshot), eine stille Vorbedingung für jeden M3-B-Aufrufer; (c) `READ COMMITTED` – ändert die Isolationsstufe für alle Pfade der Transaktion. Der Platzhalter ist nie für andere sichtbar (eigene Datensatzsperre bis Commit; wirft die Wirkung, rollt er mit zurück). Gleicher Charakter + gleicher Schlüssel bleibt über die bereits gehaltene Kampfzeile serialisiert. Abweisungen, die trotzdem etwas festhalten sollen (Anti-Cheat in M3-B), müssen den 4xx-Status **zurückgeben** statt zu werfen.
- **Kampfbeginn-Tor (`CombatGate::begin/finish`):** Reihenfolge Charakter wählen → `CombatLock::acquire` → `IdempotencyStore::once` → idle-Prüfung → Position sperren → `ChallengeRules::check` (Spawn-Schlüssel `<mapKey>:<name>` gültig und mit Zone, gleiche Karte, Abstand ≤ 2,2 Kacheln, `minLevel`, `requiresFlag` an Zone **oder** Spawn, Abklingzeit) → Sitzungsfabrik (seit M3-B die Engine, in Tests teils eine Attrappe) → `enterLocked` mit der aktuellen Position als Rückkehrposition. `finish` löst den Kampf, schreibt die Rückkehrposition und setzt nach einem Sieg die Abklingzeit (Standard 60 s, Trainingspuppe 0, Boss 600 s). Seit M3-B erreichen Spieler das Tor über `POST /api/v1/combat/start`, `tutorial/start` und `tutorial/skip` (`API.md`). Fehlercodes: `unknown_spawn` 404, `wrong_map`/`too_far`/`cooldown`/`in_combat` 409, `level_too_low`/`locked` 403.
- **Festhängender Kampf:** `php backend/bin/arcantis combat:release <characterId>` beendet einen Kampf mit Ergebnis `aborted`, stellt die Rückkehrposition wieder her und schreibt einen Audit-Eintrag (`combat.release`); ohne Kampf Exit 1. (Stand M3-A) Die Recovery mit echten Kampfsitzungen (Spec 6.2/14.5) gehört zu M3-B.
- **Ladefehler-Protokoll:** `POST /api/v1/client-errors` (siehe `API.md`), Tabelle `client_error_logs`, 30 Tage Aufbewahrung.
- **Client:** Ladeaufgaben mit Zeitlimit (15 s je Asset, 60 s gesamt, eine automatische Wiederholung), Ersatzgrafik für entbehrliche Assets, Fehlerseite mit „Erneut laden“, „Zum Hauptmenü“, „Technische Details“; Grafikprofile siehe ADR-12. Läuft das Gesamtlimit ab, während nur noch entbehrliche Aufgaben offen sind, gelten sie als gescheitert (Ersatzgrafik), nur eine offene kritische Aufgabe führt zur Fehlerseite. **Szenen-Wächter** (Fix-Welle): Der Ladebildschirm bleibt bis zum ersten `sceneReady`; wirft `createGame` oder fällt bis dahin ein unbehandelter Seitenfehler, sofort Fehlerseite (Fehlerart `scene`), sonst nach dem restlichen Gesamtlimit Fehlerseite `timeout`; beides ins Fehlerprotokoll. **Schilder** (Namen, Durchgänge, „versperrt“) sind eine DOM-Ebene über der Leinwand (`game/domLabels.ts`), damit sie unabhängig vom Leinwand-Auflösungsfaktor des Profils scharf bleiben; die Szene führt sie nach jedem Rendern (`POST_RENDER`) mit Kamera und Kamera-Blende nach. Preis: Sperrschilder werden nicht mehr von Figuren davor verdeckt.

## Implementiert (M3-B) – Kampf-Engine (Server)

- **Schnitt Engine/Dienst:** Die Regeln liegen in einer **reinen** Engine (`Arcantis\Domain\Combat\Engine\*`: `CombatEngine`, `RoundResolver`, `EffectEngine`, `StatusEngine`, `Reactions`, `BossRules`, `EnemyAi`, `DeckBuilder`, `Formulas`, `Rng`) ohne Datenbank, Uhr und äußeren Zufall. Sie bekommt einen serialisierbaren `BattleState` und einen Seed-Zufall, erzeugt Ereignisse (`EventLog`) und ist **atomar** (wirft eine öffentliche Methode, wird der Zustand wiederhergestellt, Ruling 17). Darüber liegt `CombatService`: eine Transaktion in fester Sperrreihenfolge laden → Engine → speichern → Ereignisse anhängen → bei Sieg `RewardService`. `CombatController` ist dünn; `sim:combat` (`Combat\Sim`) nutzt dieselbe Engine; `CombatRecovery` holt nach und bricht ab (kein Dauerprozess, `cron:run` + `checkCharacter` vor jeder Kampfanfrage).
- **Snapshot statt Versionstabelle:** Die beim Start gültigen Inhalte (Zauber, Status, Reaktionen, Gegner, Konstanten) stehen als Snapshot im Kampfzustand (`combat_sessions.state`, Prüfsumme `content_hash`). Ein Deployment mit neuen Werten verändert laufende Kämpfe nicht; eine Versionstabelle (ADR-6) gibt es erst mit M8.
- **Sperrreihenfolge (vollständig, verbindlich):** `character_combat_state` → `character_positions` → `combat_sessions` → `combat_participants`/`combat_actions`/`combat_events`/Belohnungstabellen (`combat_rewards`, `character_wallets`, `character_wallet_ledger`, `character_spells`, `character_milestones`, `character_flags`); `combat_idempotency` als Platzhalterzeile desselben Charakters innerhalb von `IdempotencyStore::once` **nach** der Kampfzeile. `CombatLock::assertHeld` erzwingt das für `lockPosition` und `finish` (Task 1). **Bekannte Ausnahme:** `grantTutorial` schreibt den Meilenstein vor `combat_rewards` (KNOWN_ISSUES Nr. 52).
- **Recovery:** `CombatRecovery::sweep` (Cron, ≤ 50 Kämpfe je Lauf) und `checkCharacter` (eigene Transaktion vor jedem schreibenden Kampfaufruf und im Hook von `WorldService::lockWorld`); Abbruchgründe `inactive`, `combat_invalid`, `character_deleted`, `operator_release` (Details `COMBAT_SYSTEM.md` §15.3). Unerwartete Ausnahmen beim Nachholen brechen als `combat_invalid` ab, scheiternde Kämpfe rücken ans Ende der Reihenfolge (Nr. 48, behoben in der Abschlussreview-Welle).
- **Konfiguration:** `paths.content` (optional, Ruling 32) und `combat.allowTestSeed` (Standard `false`) in `config/config.example.php`; `paths.content` wird nicht überall beachtet (Nr. 49).
- **Client:** unverändert; spielt erst in M3-C das Ereignisprotokoll ab.

## Geplant

- **Kampf-Darstellung (M3-C/M3-D):** die Engine steht (siehe oben); der Client spielt das Ereignisprotokoll ab, Arena und Gegnerplatzierung fehlen.
- **Sync/Multiplayer (M6)** – siehe `MULTIPLAYER.md`.
- **Control Center `/admin` (M7/M8)** – eigener Vite-Entry, Ordner `admin/` ist noch leer.
- **Versionierte Inhalte (M8)** – `content/` enthält bisher die Welt-Startinhalte als Dateien; Entwurf/Freigabe/Rollback folgen, siehe `CONTENT_EDITORS.md`.
- **Cache-Schicht** (APCu → Datei-Fallback) aus dem Plan existiert noch nicht; `doctor` meldet APCu nur.

## Architekturentscheidungen (ADR-Kurzliste)

| # | Entscheidung | Begründung | Status |
|---|---|---|---|
| ADR-1 | **Eigener PHP-Kernel statt Framework** (Laravel/Symfony) | Shared Hosting mit knappem RAM/CPU pro Request, minimale Bootzeit, volle Kontrolle über Transaktionen, keine Laufzeitabhängigkeiten (kein `vendor/` nötig) | Implementiert |
| ADR-2 | **Double-Submit-CSRF** (Cookie `arc_csrf` ↔ Header `X-CSRF-Token`) plus `Sec-Fetch-Site`/`Origin`-Prüfung | Funktioniert zustandslos und vor dem Login; ergänzt SameSite-Cookies | Implementiert. Abweichung vom Plan: Token ist **nicht** an die Session gebunden |
| ADR-3 | **Rate-Limiting in der Datenbank** (Tabelle `rate_limits`, festes Zeitfenster) | Kein APCu/Redis garantiert auf dem Tarif; funktioniert prozessübergreifend | Implementiert. Plan nannte Token-Bucket – Code nutzt Festfenster |
| ADR-4 | **Lazy-Kampfauflösung** ohne Daemon: die erste Anfrage nach Bestätigung aller bzw. nach Deadline löst die Runde per `SELECT … FOR UPDATE` auf; Cron räumt auf | Keine Hintergrundprozesse auf Shared Hosting | Implementiert (M3-B): kein `combat/poll`, schreibende Anfragen und Cron holen nach; `GET combat/state` schreibt nichts |
| ADR-5 | **Adaptives Polling** über einen einzigen Sync-Endpunkt statt WebSockets | Begrenzte gleichzeitige PHP-Prozesse; eine Antwort bündelt alle Deltas | Geplant (M6); Backoff-Baustein existiert |
| ADR-7 | **Gemeinsame Inhaltsdateien** (`content/`) für Server und Client statt Karten-API | Keine doppelte Pflege, Client kann sofort rendern; Autorität bleibt beim Server, der dieselben Daten prüft | Implementiert (M2); Versionierung über das Control Center folgt mit ADR-6 |
| ADR-8 | **Bewegungsuhr** statt Zeitstempeln des Clients | Clientzeit ist manipulierbar; die Serveruhr begrenzt die zurücklegbare Strecke, angesparte Zeit ist gedeckelt | Implementiert (M2) |
| ADR-9 | **Phaser nur in einem nachgeladenen Bundle** | Titel und Charakterauswahl bleiben schnell; Phaser (~420 kB gzip) lädt erst beim Betreten der Welt | Implementiert (M2); bei der Abnahme 0.3.0-m2q erneut geprüft: `createGame-*.js` 1.616 kB (436 kB gzip) enthält Phaser, das Startbundle `main-*.js` (305 kB, 97 kB gzip) nicht |
| ADR-10 | **Sprites mit prozeduralem Rückfall** | KI-Props sind kuratiert, aber nicht kachelbar; verbindende Blöcke (Mauer, Geländer, Hecke) bleiben prozedural, eigenständige Props und Böden kommen aus `client/public/world/`; ohne Manifest bleibt die Welt vollständig darstellbar | Implementiert (M2 Quality) |
| ADR-11 | **Spielversion gehört zum Code** (`ARCANTIS_VERSION` in `backend/bootstrap.php`); `seed` zieht die Einstellung `game.version` bei jedem Lauf nach, alle anderen Einstellungen bleiben `INSERT IGNORE` | `/status` und das Titelmenü zeigten auf bestehenden Installationen sonst dauerhaft die zuerst eingespielte Version; Betreiber sollen die Version nicht pflegen müssen | Implementiert (0.3.0-m2q, `RanksAndPermissionsTest::testSeederRefreshesGameVersion`) |
| ADR-12 | **Grafikprofile als reine Funktion, Wechsel per Szenen-Neuaufbau** (M3-A) | `profileParams({profile, powerSaver, reducedMotion})` liefert alle Darstellungswerte; Szene, Umgebung, Titelhintergrund und Audio lesen nur diese. Lichter, Partikel, Schatten und Leinwandauflösung werden beim Aufbau der Szene festgelegt; ein Profilwechsel baut die Szene derselben Karte über die Controller-Warteschlange neu auf (Wegpunkte vorher abgeglichen, Position/Zoom bleiben, kein Seiten-Neuladen). Die Leinwand wird mit `min(DPR, Deckel) × Auflösungsfaktor` Pixeln je CSS-Pixel angelegt und per CSS gestreckt (keine Phaser-`resolution`-Option) | Implementiert (M3-A Task 7) |
| ADR-13 | **Eine Sperrreihenfolge und Zustandsversion für alle Schreibpfade** (M3-A) | Kampfzustand zuerst, dann Position, dann Sitzungen/Belohnungen; so kann ein Kampfbeginn nie mit einem Portal oder einer Bewegung aus einer zweiten Verbindung verschränken (genau ein Ausgang). Mit zwei Datenbankverbindungen getestet (`ConcurrencyTest`, 20 Wiederholungen je Szenario) | Jede künftige Schreibroute muss `CombatLock::acquire` zuerst aufrufen; die Reihenfolge ist nur für die Weltpfade und per Test erzwungen, nicht durch den Typ |
| ADR-14 | **Idempotenz an Charakter, Endpunkt und Inhalts-Hash gebunden** (M3-A) | Eigene Tabelle `combat_idempotency` statt der ungenutzten `idempotency_keys`: Schlüssel-Wiederverwendung über Charaktere oder Endpunkte hinweg ist ausgeschlossen, die Antwort wird mit gespeichert | Der Schlüssel kommt als Kopf `Idempotency-Key` (UUID v4) bei jedem schreibenden Kampfendpunkt (M3-B, `API.md`); die Tabelle `combat_idempotency` ist Kampf-spezifisch, ein allgemeiner Mechanismus für die Wirtschaft (M4) bleibt offen |
| ADR-6 | **Content-Versionierung** (Entwurf → Freigabe → Veröffentlichung, Pin der Version in laufenden Kämpfen/Quests) | Inhaltsupdates dürfen laufende Sitzungen nicht verändern; Rollback möglich | Geplant (M8); in M3-B ersetzt durch einen Inhalts-Snapshot im Kampfzustand |
