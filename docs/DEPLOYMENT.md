# Deployment auf Hetzner-Webhosting

> Status: Grundfassung – Stand M1. Die Schritte entsprechen dem aktuellen Code (`backend/bin/arcantis`, `backend/src/Cli/Console.php`, `public/.htaccess`), sind aber **noch nicht auf einem echten Hetzner-Tarif verifiziert**. **Implementiert (M1)** und **Geplant (Mx)** sind getrennt.

## Voraussetzungen

- Hetzner-Webhosting mit **SSH und Cron**, Apache mit `mod_rewrite` und `mod_headers`.
- PHP **8.2+** (Ziel 8.3) auf der Kommandozeile und im Webserver, Erweiterungen: `pdo`, `pdo_mysql`, `mbstring`, `json`, `sodium`, `intl` (prüft `install`/`doctor`).
- MariaDB 10.6+ oder MySQL 8, leere Datenbank mit eigenem Benutzer.
- Lokal zum Bauen: Node 22 + npm (nur auf dem Entwicklungsrechner, **nie** auf dem Server nötig).

## Implementiert (M1)

### 1. Client bauen (lokal)

```bash
npm ci
npm run build        # tsc + vite build → schreibt index.html, design.html, assets/, art/, icons/, sw.js nach public/
```

### 2. Verzeichnisstruktur auf dem Server

Empfohlen ist `~/arcantis/` mit genau diesen Ordnern:

```
~/arcantis/
  backend/      (ohne tests/, tools/*.phar, .phpunit.cache)
  config/       (nur config.example.php hochladen)
  database/     (migrations/)
  public/       ← DocumentRoot
  shared/data/  (wird vom PHP-Server zur Laufzeit gelesen – zwingend!)
  storage/      (leer; logs/, cache/, uploads/, backups/ legt der Installer an)
```

Nicht hochladen: `node_modules/`, `client/`, `e2e/` (inkl. `e2e/fixtures/`), `assets-src/`, `screenshots/`, `test-results/`, eine lokale `config/config.php`, `storage/installed.lock`.
`public/router.php` wird nur für `php -S` gebraucht ist per `.htaccess` gesperrt und kann auf dem Server gelöscht werden (siehe Hinweis am Ende).

### 3. DocumentRoot setzen

In der Hetzner-Konsole (konsoleH) den DocumentRoot der Domain auf `~/arcantis/public` stellen. Alles außer `public/` liegt damit außerhalb des Webzugriffs. `public/.htaccess` leitet `/api/*` an `api/index.php`, sperrt versteckte Dateien und liefert sonst die SPA (`index.html`) aus.

### 4. Hochladen

Per SFTP/rsync, z. B.:
```bash
rsync -av --delete --exclude 'tests' --exclude 'tools/*.phar' --exclude '.phpunit.cache' backend database shared/data public user@host:~/arcantis/
```
(`shared/data` muss als `~/arcantis/shared/data` ankommen; ggf. `rsync -R` verwenden.)

### 5. Installieren (per SSH)

```bash
cd ~/arcantis
php backend/bin/arcantis doctor
php backend/bin/arcantis install
```

Der Installer fragt interaktiv (Passwörter ohne Echo) – oder liest Umgebungsvariablen:

| Variable | Bedeutung | Standard |
|---|---|---|
| `ARCANTIS_INSTALL_URL` | öffentliche URL, z. B. `https://arcantis.example` | – |
| `ARCANTIS_INSTALL_DB_HOST` | DB-Host | `localhost` |
| `ARCANTIS_INSTALL_DB_PORT` | DB-Port | `3306` |
| `ARCANTIS_INSTALL_DB_NAME` | DB-Name | – |
| `ARCANTIS_INSTALL_DB_USER` | DB-Benutzer | – |
| `ARCANTIS_INSTALL_DB_PASSWORD` | DB-Passwort | – |
| `ARCANTIS_INSTALL_ADMIN_EMAIL` | E-Mail des Betreiberaccounts | – |
| `ARCANTIS_INSTALL_ADMIN_PASSWORD` | Betreiberpasswort (10–128 Zeichen) | – |

Achtung: Variablen mit Passwörtern landen ggf. in der Shell-History – interaktive Eingabe ist vorzuziehen.

Ablauf des Installers:
1. Abbruch, falls `storage/installed.lock` existiert.
2. Prüft PHP-Version, Erweiterungen und legt `storage/logs|cache|uploads|backups` sowie `config/` an (0750).
3. Testet die DB-Verbindung.
4. Schreibt `config/config.php` (neuer 32-Byte-`app.key`, `allowed_origins = [URL]`, `session.secure = true` nur bei `https://`-URL) mit Rechten **0600** – zuerst als `config.php.installing` (umask 0077), erst nach erfolgreicher Migration und Betreiber-Anlage umbenannt. Scheitert ein Schritt, bleibt keine `config.php` zurück. Bricht ab, wenn die Datei schon existiert.
5. Führt alle Migrationen aus und spielt Stammdaten ein (6 Ränge, Berechtigungen, Einstellungen).
6. Legt den Betreiberaccount an (öffentlicher Rang Game Master) und erzeugt ein **TOTP-Geheimnis**, das einmalig angezeigt wird – sofort in einer Authenticator-App speichern, ab jetzt verlangt der Login einen Code.
7. Schreibt `storage/installed.lock`.

Schlägt ein Schritt nach Punkt 4 fehl, muss `config/config.php` vor einem neuen Versuch manuell entfernt werden (und ggf. die DB geleert).

**Wichtig:** Ohne HTTPS-URL wird `session.secure = false` gesetzt – für Produktion immer eine `https://`-URL angeben. Der `app.key` in `config/config.php` muss gesichert werden (Verlust = alle Sessions ungültig, 2FA nicht mehr prüfbar).

### 6. Cron einrichten

```
* * * * * php ~/arcantis/backend/bin/arcantis cron:run
```
`cron:run` löscht abgelaufene bzw. seit 7 Tagen widerrufene Sessions, Rate-Limit-Fenster älter als 24 h, Idempotenzschlüssel älter als 1 Tag und Logdateien älter als 14 Tage. Der Pfad zur PHP-CLI kann je nach Tarif abweichen (z. B. `/usr/bin/php83`).

### 7. HTTPS und HSTS

1. In der Hetzner-Konsole Let's Encrypt aktivieren.
2. In `public/.htaccess` die HTTPS-Weiterleitung einkommentieren:
   ```
   RewriteCond %{HTTPS} !=on
   RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]
   ```
3. Erst wenn HTTPS dauerhaft funktioniert, HSTS einkommentieren:
   `Header always set Strict-Transport-Security "max-age=31536000"`

### Betriebsbefehle

| Befehl | Wirkung |
|---|---|
| `php backend/bin/arcantis doctor` | PHP-Version, `memory_limit`, `max_execution_time`, Upload-Limits, OPcache, APCu, Argon2id, DB-Version, ausstehende Migrationen |
| `php backend/bin/arcantis maintenance on` / `off` | Wartungsmodus (auditiert). Spieler ohne `admin.access` erhalten 503; `/status` bleibt öffentlich |
| `php backend/bin/arcantis ratelimit:clear` | alle Rate-Limits aufheben, z. B. nach Fehlalarm bei geteilter IP (auditiert) |
| `php backend/bin/arcantis news:add "Titel" "Text" [news\|event\|maintenance\|patch]` | Neuigkeit sofort veröffentlichen (Titel 3–120 Zeichen, auditiert) |
| `php backend/bin/arcantis migrate` | ausstehende Migrationen |
| `php backend/bin/arcantis migrate:rollback` | letzte Migration zurückrollen |
| `php backend/bin/arcantis seed` | Stammdaten idempotent nachziehen (nach Änderungen an `shared/data`) |

### Update-Ablauf

1. `php backend/bin/arcantis maintenance on`
2. **Backup zuerst** (es gibt noch keinen `backup`-Befehl):
   ```bash
   mysqldump --single-transaction -h HOST -u USER -p DBNAME > ~/arcantis/storage/backups/db-$(date +%F-%H%M).sql
   tar czf ~/arcantis/storage/backups/files-$(date +%F-%H%M).tgz -C ~/arcantis config storage/uploads
   ```
3. Neue Dateien hochladen (`backend/`, `database/`, `shared/data/`, `public/`) – `config/` und `storage/` nicht überschreiben.
4. `php backend/bin/arcantis migrate` und `php backend/bin/arcantis seed`
5. `php backend/bin/arcantis doctor`
6. `php backend/bin/arcantis maintenance off`

### Rollback

1. `maintenance on`.
2. Vorherige Dateien wieder hochladen.
3. Falls die neue Version Migrationen hatte: `migrate:rollback` (je Migration einmal) **oder** – sicherer – das Backup einspielen: `mysql -u USER -p DBNAME < storage/backups/db-….sql`.
4. `maintenance off`.

Hinweis: DDL wird von MariaDB/MySQL implizit committet; eine fehlgeschlagene Migration kann einen Zwischenstand hinterlassen. Deshalb vor jeder Produktionsmigration ein Backup.

## Geplant

- **Release-Paket:** `npm run release` → `dist/arcantis-<version>.zip` ist im Plan vorgesehen, existiert aber **nicht** in `package.json` (vorhanden sind nur `dev`, `dev:api`, `build`, `typecheck`, `lint`, `test`, `e2e`, `check`).
- **Backup-Befehl** `bin/arcantis backup` (mysqldump + Storage-Archiv) – geplant.
- Release-Ordner mit Symlink `current` (falls der Tarif Symlinks erlaubt).
- SMTP über Hetzner-Mailbox (Felder in `config.php` vorhanden, Mailversand nicht implementiert).
- Staging-Subdomain für Lasttests (M10).
- Abweichung zum Plan: Der Plan nennt `~/arcantis/bin/arcantis`; tatsächlich liegt die CLI unter `~/arcantis/backend/bin/arcantis`.

## Vor dem Go-Live auf dem echten Tarif prüfen

PHP- und MariaDB-Version, APCu, `memory_limit`, `max_execution_time`, Limit gleichzeitiger PHP-Prozesse, Symlink-Unterstützung, ob `stty` für die verdeckte Passworteingabe verfügbar ist, und ob Apache `mod_headers` aktiv ist (sonst fehlen CSP und Sicherheitsheader).

Hinweis: `public/router.php` liegt im DocumentRoot, ist aber per `.htaccess` (`<Files "router.php"> Require all denied`) gesperrt. Zusätzlich darf die Datei auf dem Server gelöscht werden.
