# Changelog

Format angelehnt an „Keep a Changelog“. Versionen folgen den Meilensteinen.

## [0.1.0-m1] – unveröffentlicht

### Hinzugefügt
- Monorepo-Grundgerüst (client, shared, backend, database, public, config, storage, tools, e2e, docs)
- PHP-Kern ohne Framework: Router, Request/Response-Hülle, Fehlerabbildung, Sicherheitsheader
- Migrationen 0001 (Accounts, Ränge, Rechte, Sitzungen, Ratenbegrenzung, Sicherheitsereignisse, Charaktere, Einstellungen, Feature-Flags, Neuigkeiten, Audit-Log, Idempotenzschlüssel) und 0002 (TOTP-Replay-Schutz)
- Genau sechs Ränge und 37 granulare Berechtigungen; Betreiberaccount mit Schutz des letzten Betreibers
- Registrierung, Anmeldung (Argon2id, Zwei-Faktor-Prüfung per TOTP), Abmeldung, CSRF-Schutz, Ratenbegrenzung
- Charaktere: anlegen (Erscheinung, Schule, Name), wählen, löschen mit Namensbestätigung; Slots serverseitig konfigurierbar
- CLI `bin/arcantis`: install, doctor, migrate, migrate:rollback, seed, cron:run, maintenance, ratelimit:clear, news:add
- Designsystem „Arkane Buchmalerei“ mit SVG-Paperdoll, Rangabzeichen, Schulsiegeln
- Titelbildschirm mit animierter Szene, Ladebildschirm, Menüpanels mit Serverdaten, Prolog mit Brief und NPC-Dialog
- Prozedurale Musik und Klänge (WebAudio), PWA-Manifest und Service Worker
- Tests: PHPUnit (Unit + MariaDB-Integration), PHPStan Level 8, Vitest, Playwright-E2E
