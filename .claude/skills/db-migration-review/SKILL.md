---
name: db-migration-review
description: Prüft neue oder geänderte MariaDB-Migrationen von ARCANTIS auf Korrektheit, Up/Down-Symmetrie, Indizes, Constraints gegen Dupes, Rang-Invariante und Hetzner-Tauglichkeit und führt den Up/Down/Up-Test aus. Wird ausgelöst, wenn eine Datei in database/migrations/ angelegt oder geändert wird oder vor einem Deployment mit Schemaänderung.
---

# Migrations-Review

## Grundlagen im Repo
- Dateien: `database/migrations/NNNN_name.up.sql` und `NNNN_name.down.sql` (vorhanden: `0001_core_accounts`).
- Ausführung: `backend/src/Infra/Migrator.php`, Buchführung in `schema_migrations`.
- CLI: `php backend/bin/arcantis migrate`, `php backend/bin/arcantis migrate:rollback` (rollt die letzte zurück – vorher Backup!), `php backend/bin/arcantis seed`.
- Test: `backend/tests/Integration/MigrationTest.php`, Rang-Invariante: `RanksAndPermissionsTest.php`.

## 1. Struktur prüfen
```bash
ls database/migrations/
```
- [ ] Up und Down existieren paarweise, Nummer fortlaufend vierstellig, keine Lücke/Doppelung
- [ ] Bereits ausgelieferte Migrationen wurden **nicht** verändert (`git diff --stat -- database/migrations/` zeigt nur neue Dateien)
- [ ] Kopfkommentar mit Zweck und Meilenstein

## 2. Inhalt prüfen (Up)
- [ ] `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
- [ ] Zeiten `DATETIME(3)` (UTC), Geld `BIGINT UNSIGNED`, Booleans `TINYINT(1)`
- [ ] Primärschlüssel, Fremdschlüssel mit bewusst gewähltem `ON DELETE`
- [ ] Unique-Constraints für alles, was nur einmal passieren darf (Belohnungen, Einlösungen, Idempotenzschlüssel, Charaktername)
- [ ] CHECK-Constraints für nicht-negative Bestände (MariaDB ≥ 10.2 erzwingt CHECK)
- [ ] Indizes passend zu den Hot-Path-Abfragen (Sync, Combat-Poll, Inventar, Chat-Paginierung); keine redundanten Indizes
- [ ] Namenskonvention `uq_`, `fk_`, `ix_`
- [ ] Keine Trigger, Stored Procedures, Events, `DEFINER` – Rechte auf Shared Hosting unsicher
- [ ] Kein `INSERT`/`UPDATE` in `roles`, das Ränge hinzufügt, umbenennt oder entfernt. Es bleiben genau sechs: Game Master, Game Assistent, Helper, BETA TESTER, Premium, Spieler. Neue Rechte gehören nach `shared/data/permissions.json` (Seed), nicht in neue Ränge
- [ ] Keine echten Daten, E-Mails, Passwörter, Hostnamen

## 3. Inhalt prüfen (Down)
- [ ] Macht das Up vollständig rückgängig (Reihenfolge: abhängige Tabellen/FKs zuerst)
- [ ] Datenverlust ist kommentiert (`-- ACHTUNG: löscht Daten aus …`)
- [ ] Nach Down ist `schema_migrations` konsistent (übernimmt der Migrator)

## 4. Große Tabellen / Betrieb
- [ ] `ALTER TABLE` auf potenziell großen Tabellen: Sperrdauer abschätzen; ggf. `ALGORITHM=INPLACE, LOCK=NONE` prüfen (MariaDB-Version am Server unbekannt → mit `doctor` ermitteln)
- [ ] Daten-Backfill in kleinen Batches statt einer Riesentransaktion (`max_execution_time` beachten; ggf. über `cron:run` verteilen)

## 5. Ausführen (lokal)
Voraussetzung: lokale MariaDB mit `arcantis_test` (Zugang aus `backend/phpunit.xml`). Prüfen:
```bash
php backend/bin/arcantis doctor
cd backend && php tools/phpunit.phar -c phpunit.xml --testsuite integration
```
Manueller Up/Down/Up-Durchlauf gegen die lokale Entwicklungsdatenbank (nie gegen Produktion):
```bash
php backend/bin/arcantis migrate
php backend/bin/arcantis migrate:rollback
php backend/bin/arcantis migrate
php backend/bin/arcantis seed
```
Ohne verfügbare DB: im Bericht „nicht ausgeführt – keine MariaDB“ schreiben, nicht „ok“.

## 6. Anwendungscode gegenprüfen
- [ ] Neue Spalten/Tabellen werden nur über Prepared Statements (`Infra/Database`) angesprochen
- [ ] Sperrreihenfolge in Transaktionen (aufsteigend `character_id`) dokumentiert
- [ ] `cd backend && php tools/phpstan.phar analyse -c phpstan.neon` grün

## 7. Produktion (nur Hinweis, nicht ausführen ohne Freigabe)
Reihenfolge: `maintenance on` → Backup → `migrate` → Smoke-Test → `maintenance off`.
Ein `backup`-Befehl existiert **noch nicht**; Ersatz: `mysqldump --single-transaction --routines=false <db> > ~/backups/arcantis-<datum>.sql` per SSH (Zugangsdaten nur aus der Server-Config, nie ins Repo).

## Bericht
1. Urteil: freigegeben / mit Auflagen / blockiert.
2. Befunde mit Datei und Zeile.
3. Protokoll des Up/Down/Up-Laufs oder Grund des Nicht-Ausführens.
4. Betriebsrisiken (Sperrdauer, Datenverlust im Down).
