---
name: release-preparation
description: Bereitet ein ARCANTIS-Release für Hetzner-Shared-Webhosting vor – Qualitätstore, Build, Paketzusammenstellung ohne Secrets und Dev-Dateien, Migrations- und Backup-Plan, Update- und Rollback-Anleitung sowie ehrliche Statusdokumentation. Wird ausgelöst vor einem Deployment, einer Alpha/Beta-Auslieferung oder einem Meilenstein-Abschluss mit Auslieferung.
---

# Release vorbereiten

## Ist-Stand (ehrlich)
- Vorhanden: `npm run build`, `npm run check`, PHPUnit/PHPStan, `npm run e2e`, CLI `php backend/bin/arcantis` mit `install`, `doctor`, `migrate`, `migrate:rollback`, `seed`, `cron:run`, `maintenance on|off`, `ratelimit:clear`, `news:add`.
- **Noch nicht vorhanden:** `npm run release` (geplant: `dist/arcantis-<version>.zip`), `php backend/bin/arcantis backup`, `.htaccess`-Sperren für Nicht-Public-Ordner, CI, gitleaks, `CHANGELOG.md`, `docs/DEPLOYMENT.md`, `docs/PROGRESS.md`. Nicht so tun, als gäbe es sie – unten steht das manuelle Ersatzverfahren.
- Kein Schritt auf dem Produktionsserver ohne ausdrückliche Freigabe des Nutzers.

## 1. Qualitätstore (alle müssen grün sein oder begründet offen)
```bash
npm run check                                        # typecheck + lint + vitest
cd backend && php tools/phpunit.phar -c phpunit.xml   # unit + integration (MariaDB nötig)
cd backend && php tools/phpstan.phar analyse -c phpstan.neon
npm run e2e                                          # Playwright, --trace off; simulierte Geräte
```
- [ ] Skill `security-audit` durchgeführt, keine offenen kritischen/hohen Befunde
- [ ] Skill `db-migration-review` für jede neue Migration
- [ ] Skill `content-validation` für geänderte Daten; Rangliste = genau sechs Ränge

## 2. Version festlegen
- [ ] `version` in `package.json` anheben (SemVer); Änderungsnotizen sammeln (`git log --oneline <letzter-tag>..HEAD`)

## 3. Build
```bash
npm run build      # schreibt nach public/ (index.html, design.html, assets/ …)
```
- [ ] `public/design.html` ist Dev-Seite – im Paket weglassen oder serverseitig sperren
- [ ] `public/router.php` ist nur für `php -S` – nicht als Produktions-Front-Controller nutzen

## 4. Paket manuell zusammenstellen (Ersatz für `npm run release`)
Im Scratchpad, nicht im Repo:
```bash
V=$(node -p "require('./package.json').version"); OUT=<scratchpad>/arcantis-$V
mkdir -p "$OUT"
rsync -a --exclude tests --exclude tools --exclude .phpunit.cache backend/ "$OUT/backend/"
rsync -a database/ "$OUT/database/"; rsync -a shared/data/ "$OUT/shared/data/"
rsync -a --exclude design.html --exclude router.php public/ "$OUT/public/"
mkdir -p "$OUT/config" && cp config/config.example.php "$OUT/config/"
mkdir -p "$OUT/storage"/{logs,cache,uploads,backups}
(cd <scratchpad> && zip -qr arcantis-$V.zip arcantis-$V)
```
Pfade vor Verwendung mit der tatsächlichen Struktur (`backend/bin/arcantis`, `backend/bootstrap.php`) abgleichen. `rsync`/`zip` vorher mit `command -v rsync zip` prüfen; fehlen sie, `cp -r` bzw. `tar czf` verwenden.

## 5. Paketinhalt prüfen
```bash
unzip -l <scratchpad>/arcantis-$V.zip | grep -Ei '(config\.php$|\.env|\.sql\.gz|\.log$|node_modules|\.phar$|tests/|screenshots|test-results|\.git/|installed\.lock)'
```
- [ ] Keine Treffer (außer `config.example.php`)
- [ ] Keine echten Hostnamen, Zugangsdaten, Dumps, Logs
- [ ] PHP-8.2-kompatibel; keine Laufzeit-Composer-Pakete nötig
- [ ] Kein Node-/Redis-/WebSocket-Bedarf in Produktion

## 6. Deployment-Anleitung erstellen (für den Nutzer)
Erstinstallation:
1. Upload per SFTP nach `~/arcantis/`, entpacken per SSH.
2. DocumentRoot in der Hetzner-Konsole auf `~/arcantis/public` setzen (Fallback: `.htaccess` mit `Require all denied` in Nicht-Public-Ordnern – noch zu erstellen).
3. `php ~/arcantis/backend/bin/arcantis doctor`, dann `install` (erzeugt `config/config.php`, migriert, legt Betreiberaccount als Game Master + Operator an, 2FA-Einrichtung).
4. Cron: `* * * * * php ~/arcantis/backend/bin/arcantis cron:run`.
5. HTTPS (Let's Encrypt) aktivieren; HSTS erst danach.

Update:
1. `php backend/bin/arcantis maintenance on`
2. Backup – Ersatz für fehlendes `backup`: `mysqldump --single-transaction <db> | gzip > ~/backups/arcantis-<datum>.sql.gz` und `tar czf ~/backups/storage-<datum>.tgz -C ~/arcantis storage`
3. Dateien tauschen (vorherige Version als Ordner behalten)
4. `php backend/bin/arcantis migrate`, ggf. `seed`
5. Smoke-Test: `/api/v1/status`, Login, Charakterliste
6. `php backend/bin/arcantis maintenance off`

Rollback: vorherigen Ordner zurück, `migrate:rollback` je Migration oder Backup einspielen. Vorher prüfen, ob Down-Migrationen Daten löschen.

## 7. Dokumentation und Status
- [ ] `docs/PROGRESS.md`: Status „Produktiv“ erst nach tatsächlichem Deployment und Smoke-Test
- [ ] Mobile-Ergebnisse als „simuliert“ gekennzeichnet; Kapazität nur nach Messung auf dem echten Tarif
- [ ] Bekannte Probleme vollständig aufgeführt

## Bericht
1. Ergebnis aller Qualitätstore (grün/rot/nicht ausgeführt + Grund).
2. Paketpfad und Größe, Ergebnis der Inhaltsprüfung.
3. Anleitung (Installation/Update/Rollback) mit Befehlen.
4. Offene Punkte, die am echten Hetzner-Tarif verifiziert werden müssen.
