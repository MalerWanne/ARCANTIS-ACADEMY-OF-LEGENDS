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
| `client/src/state/` | Zustand-Stores (`session.ts`, `settings.ts`) – reiner Darstellungs- und Cache-Zustand |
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

## Geplant

- **Phaser-Welt (M2):** `phaser` ist bereits in `package.json`, wird aber im Code noch nicht importiert. Geplant ist `client/src/game` (Scenes Boot/World/Battle, Iso-Renderer) mit React-Overlay und typisiertem Event-Bus. `EnterScreen` weist offen darauf hin, dass die begehbare Akademie mit M2 folgt.
- **Kampf-Engine (M3)**, nur in PHP; der Client spielt das Ereignisprotokoll ab.
- **Sync/Multiplayer (M6)** – siehe `MULTIPLAYER.md`.
- **Control Center `/admin` (M7/M8)** – eigener Vite-Entry, Ordner `admin/` ist noch leer.
- **Versionierte Inhalte (M8)** in `content/` (noch leer) – siehe `CONTENT_EDITORS.md`.
- **Cache-Schicht** (APCu → Datei-Fallback) aus dem Plan existiert noch nicht; `doctor` meldet APCu nur.

## Architekturentscheidungen (ADR-Kurzliste)

| # | Entscheidung | Begründung | Status |
|---|---|---|---|
| ADR-1 | **Eigener PHP-Kernel statt Framework** (Laravel/Symfony) | Shared Hosting mit knappem RAM/CPU pro Request, minimale Bootzeit, volle Kontrolle über Transaktionen, keine Laufzeitabhängigkeiten (kein `vendor/` nötig) | Implementiert |
| ADR-2 | **Double-Submit-CSRF** (Cookie `arc_csrf` ↔ Header `X-CSRF-Token`) plus `Sec-Fetch-Site`/`Origin`-Prüfung | Funktioniert zustandslos und vor dem Login; ergänzt SameSite-Cookies | Implementiert. Abweichung vom Plan: Token ist **nicht** an die Session gebunden |
| ADR-3 | **Rate-Limiting in der Datenbank** (Tabelle `rate_limits`, festes Zeitfenster) | Kein APCu/Redis garantiert auf dem Tarif; funktioniert prozessübergreifend | Implementiert. Plan nannte Token-Bucket – Code nutzt Festfenster |
| ADR-4 | **Lazy-Kampfauflösung** ohne Daemon: die erste Anfrage nach Bestätigung aller bzw. nach Deadline löst die Runde per `SELECT … FOR UPDATE` auf; Cron räumt auf | Keine Hintergrundprozesse auf Shared Hosting | Geplant (M3) |
| ADR-5 | **Adaptives Polling** über einen einzigen Sync-Endpunkt statt WebSockets | Begrenzte gleichzeitige PHP-Prozesse; eine Antwort bündelt alle Deltas | Geplant (M6); Backoff-Baustein existiert |
| ADR-6 | **Content-Versionierung** (Entwurf → Freigabe → Veröffentlichung, Pin der Version in laufenden Kämpfen/Quests) | Inhaltsupdates dürfen laufende Sitzungen nicht verändern; Rollback möglich | Geplant (M8) |
