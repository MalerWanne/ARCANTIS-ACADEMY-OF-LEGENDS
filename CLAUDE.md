# CLAUDE.md – Arbeitsregeln für ARCANTIS – Academy of Legends

Originelles, mobil-first Fantasy-MMORPG mit rundenbasiertem Zauberkartenkampf.
Sprache im Spiel und in der Doku: **Deutsch**. Code-Bezeichner: Englisch.

## Harte Grenzen (nie verletzen)

1. **Server ist die einzige Autorität.** Der Client wird nie vertraut: jede Eingabe wird serverseitig validiert, Besitz wird über die Sitzung geprüft (IDOR), Belohnungen und Währung entstehen nur in Server-Transaktionen.
2. **Hetzner-Webhosting ist Pflicht:** PHP 8.2+ und MySQL/MariaDB, SSH + Cron. In Produktion **kein** Node, Redis, WebSocket oder anderer Dauerprozess. Mehrspieler über Polling.
3. **Genau sechs öffentliche Ränge:** `Game Master`, `Game Assistent`, `Helper`, `BETA TESTER`, `Premium`, `Spieler` (Schreibweise verbindlich, `shared/data/ranks.json`). Niemals weitere Ränge, keine Owner/Admin/Developer-Ränge, keine API zum Anlegen von Rängen. Rechte laufen getrennt über `shared/data/permissions.json`. Der Dienstmodus ersetzt nie eine Berechtigung. Gildenrechte haben keinen Bezug zu Adminrechten.
4. **Keine Geheimnisse im Repository** (es ist öffentlich). `config/config.php` erzeugt der Installer (gitignored, 0600). Keine Standardpasswörter.
5. **SQL nur mit Prepared Statements** (`Database::run/one/all/scalar`). Keine String-Verkettung mit Nutzerdaten.
6. **Keine fremden Spielassets**, keine Namen/Texte/Bilder bestehender Spiele. Jedes Asset in `docs/ASSET_LICENSES.md` mit Herkunft.
7. **Ehrlichkeit:** keine funktionslosen Buttons, keine erfundenen API-Antworten oder Spielerzahlen, nichts als getestet markieren, was nicht getestet ist. Simulierte Mobile-Tests (Playwright-Emulation) sind keine Tests auf echten Geräten. `docs/PROGRESS.md` und `docs/KNOWN_ISSUES.md` aktuell halten.
8. **Keine destruktiven Produktionsmigrationen** ohne Backup und Freigabe. Jede Migration hat `.up.sql` und `.down.sql`.
9. Keine frei ausführbaren Code-Felder in Content-Editoren. Webhooks nur serverseitig.

## Struktur

```
client/      React 19 + TS strict + Vite 8 (+ Phaser 4 ab M2); src/app (Screens), src/ui (Designsystem), src/net, src/state, src/audio
shared/      data/*.json (Ränge, Rechte, Schulen, Charakteroptionen) – von TS und PHP gelesen; src/data.ts
backend/     eigener PHP-Kern: src/Kernel (App, Router, Request, Response), src/Domain/*, src/Infra/*, src/Http/Controller, bin/arcantis (CLI)
database/    migrations/NNNN_name.{up,down}.sql
public/      DocumentRoot: api/index.php, .htaccess; Build-Ausgabe des Clients (gitignored)
config/ storage/   außerhalb des DocumentRoots
e2e/         Playwright-Tests     tools/   Screenshot- und Asset-Werkzeuge     docs/   Dokumentation
```

Routen stehen gesammelt in `backend/src/Kernel/App.php`. Neue schreibende Endpunkte: CSRF greift automatisch für Nicht-GET; Authentifizierung, Berechtigung (`Authorizer`), Ratenbegrenzung und Audit bewusst ergänzen.

## Befehle

```bash
npm run dev            # Vite (5173, Proxy /api → 8080)
npm run dev:api        # php -S 127.0.0.1:8080 -t public public/router.php
npm run typecheck && npm run lint && npm test     # tsc, ESLint, Vitest
npm run e2e            # Playwright (trace off), braucht lokale Installation + MariaDB
cd backend && sh tools/fetch-tools.sh             # PHPUnit-/PHPStan-PHARs holen
cd backend && php tools/phpunit.phar -c phpunit.xml
cd backend && php tools/phpstan.phar analyse -c phpstan.neon   # Level 8
php backend/bin/arcantis help                      # install, doctor, migrate, seed, cron:run, maintenance, ratelimit:clear, news:add
node tools/screenshot.mjs <url> <datei> [breite] [höhe]
```

## Arbeitsweise

- In überprüfbaren Meilensteinen (M0–M11, `docs/ROADMAP.md`) arbeiten; kritische Fehler vor abhängigen Meilensteinen beheben.
- Nach jeder relevanten Änderung Tests laufen lassen; bei UI-Änderungen Screenshots auf 667×375, 844×390, 1180×820, 1920×1080 prüfen.
- Commits erst nach geprüften Schritten; Architekturentscheidungen in `docs/ARCHITECTURE.md` festhalten.
- Spezialisierte Subagenten: `.claude/agents/`, Abläufe: `.claude/skills/`.
