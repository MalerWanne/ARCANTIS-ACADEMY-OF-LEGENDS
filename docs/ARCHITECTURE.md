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

## Geplant

- **Kampf-Engine (M3)**, nur in PHP; der Client spielt das Ereignisprotokoll ab.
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
| ADR-4 | **Lazy-Kampfauflösung** ohne Daemon: die erste Anfrage nach Bestätigung aller bzw. nach Deadline löst die Runde per `SELECT … FOR UPDATE` auf; Cron räumt auf | Keine Hintergrundprozesse auf Shared Hosting | Geplant (M3) |
| ADR-5 | **Adaptives Polling** über einen einzigen Sync-Endpunkt statt WebSockets | Begrenzte gleichzeitige PHP-Prozesse; eine Antwort bündelt alle Deltas | Geplant (M6); Backoff-Baustein existiert |
| ADR-7 | **Gemeinsame Inhaltsdateien** (`content/`) für Server und Client statt Karten-API | Keine doppelte Pflege, Client kann sofort rendern; Autorität bleibt beim Server, der dieselben Daten prüft | Implementiert (M2); Versionierung über das Control Center folgt mit ADR-6 |
| ADR-8 | **Bewegungsuhr** statt Zeitstempeln des Clients | Clientzeit ist manipulierbar; die Serveruhr begrenzt die zurücklegbare Strecke, angesparte Zeit ist gedeckelt | Implementiert (M2) |
| ADR-9 | **Phaser nur in einem nachgeladenen Bundle** | Titel und Charakterauswahl bleiben schnell; Phaser (~420 kB gzip) lädt erst beim Betreten der Welt | Implementiert (M2); bei der Abnahme 0.3.0-m2q erneut geprüft: `createGame-*.js` 1.616 kB (436 kB gzip) enthält Phaser, das Startbundle `main-*.js` (305 kB, 97 kB gzip) nicht |
| ADR-10 | **Sprites mit prozeduralem Rückfall** | KI-Props sind kuratiert, aber nicht kachelbar; verbindende Blöcke (Mauer, Geländer, Hecke) bleiben prozedural, eigenständige Props und Böden kommen aus `client/public/world/`; ohne Manifest bleibt die Welt vollständig darstellbar | Implementiert (M2 Quality) |
| ADR-11 | **Spielversion gehört zum Code** (`ARCANTIS_VERSION` in `backend/bootstrap.php`); `seed` zieht die Einstellung `game.version` bei jedem Lauf nach, alle anderen Einstellungen bleiben `INSERT IGNORE` | `/status` und das Titelmenü zeigten auf bestehenden Installationen sonst dauerhaft die zuerst eingespielte Version; Betreiber sollen die Version nicht pflegen müssen | Implementiert (0.3.0-m2q, `RanksAndPermissionsTest::testSeederRefreshesGameVersion`) |
| ADR-12 | **Grafikprofile als reine Funktion, Wechsel per Szenen-Neuaufbau** (M3-A) | `profileParams({profile, powerSaver, reducedMotion})` liefert alle Darstellungswerte; Szene, Umgebung, Titelhintergrund und Audio lesen nur diese. Lichter, Partikel, Schatten und Leinwandauflösung werden beim Aufbau der Szene festgelegt; ein Profilwechsel baut die Szene derselben Karte über die Controller-Warteschlange neu auf (Wegpunkte vorher abgeglichen, Position/Zoom bleiben, kein Seiten-Neuladen). Die Leinwand wird mit `min(DPR, Deckel) × Auflösungsfaktor` Pixeln je CSS-Pixel angelegt und per CSS gestreckt (keine Phaser-`resolution`-Option) | Implementiert (M3-A Task 7) |
| ADR-6 | **Content-Versionierung** (Entwurf → Freigabe → Veröffentlichung, Pin der Version in laufenden Kämpfen/Quests) | Inhaltsupdates dürfen laufende Sitzungen nicht verändern; Rollback möglich | Geplant (M8) |
