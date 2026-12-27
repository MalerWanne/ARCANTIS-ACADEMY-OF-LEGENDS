# Datenbank

> Status: aus den Migrationen abgeleitet – Stand Paketabschluss M3-C (27.12.2026): Migrationen 0001–0009, zuletzt 0008 `combat_recovery_flags` (Notausgang `engine_error`, ausstehende Belohnung `reward_pending`) und 0009 `combat_reward_pending_index`. Der Kampf-Client aus M3-C brachte keine weitere Migration. **Implementiert (Mx)** und **Geplant (Mx)** sind getrennt.

## Konventionen (Implementiert)

- **Engine:** InnoDB für alle Tabellen.
- **Zeichensatz:** `utf8mb4` mit `utf8mb4_unicode_ci` (Ausnahme: `rate_limits` mit `ascii`, da nur Hex-Hashes).
  Folge der Kollation: E-Mail-Adressen und Charakternamen sind groß-/kleinschreibungs- und akzentunabhängig eindeutig („Élan“ kollidiert mit „elan“).
- **Zeit:** alle Zeitstempel `DATETIME(3)` in **UTC**. `Database::connect()` setzt `time_zone = '+00:00'`; geschrieben wird mit `UTC_TIMESTAMP(3)`. Ausnahme: `rate_limits.window_start` ist ein Unix-Zeitstempel (`INT UNSIGNED`).
- **SQL-Modus:** `STRICT_ALL_TABLES, NO_ZERO_DATE, NO_ENGINE_SUBSTITUTION, ERROR_FOR_DIVISION_BY_ZERO`.
- **Zugriff:** ausschließlich Prepared Statements mit echten Server-Prepares (`ATTR_EMULATE_PREPARES = false`).
- **Transaktionen:** `Database::transaction()` – verschachtelte Aufrufe laufen in der äußeren Transaktion; bei Deadlock (1213) oder Lock-Timeout (1205) bis zu 3 Versuche.
- **Geheimnisse:** nie im Klartext. Session-Token und IP-Adressen nur als HMAC-SHA256 (Schlüssel `app.key`), TOTP-Geheimnis mit libsodium verschlüsselt.
- **Unterstützte Server:** Ziel MariaDB 10.6+ / MySQL 8 (Hetzner-Version mit `doctor` prüfen).

## Tabellen der Migration 0001 (Implementiert)

### `roles` – genau sechs öffentliche Ränge
| Spalte | Typ | Bedeutung |
|---|---|---|
| `id` | TINYINT UNSIGNED PK | feste IDs 1–6 (kein AUTO_INCREMENT) |
| `role_key` | VARCHAR(32), UNIQUE `uq_roles_key` | technischer Schlüssel (`game_master` …) |
| `name` | VARCHAR(32), UNIQUE `uq_roles_name` | verbindliche Schreibweise |
| `color_primary`, `color_secondary` | CHAR(7) | Rangfarben (Hex) |
| `symbol` | VARCHAR(16) | Symbolschlüssel |
| `is_staff` | TINYINT(1) | Teamrang ja/nein |
| `sort_order` | TINYINT UNSIGNED | Anzeigereihenfolge |

Befüllt nur durch den `Seeder` aus `shared/data/ranks.json`.

### `permissions` – Berechtigungskatalog
`id` SMALLINT UNSIGNED PK AUTO_INCREMENT · `perm_key` VARCHAR(64) UNIQUE `uq_permissions_key` · `description` VARCHAR(255) · `is_critical` TINYINT(1). Befüllt aus `shared/data/permissions.json`.

### `role_permissions` – Standardrechte je Rang
PK `(role_id, permission_id)`; FKs auf `roles` und `permissions`, jeweils `ON DELETE CASCADE`. Kritische Rechte werden vom Seeder nie eingetragen und vom `Authorizer` über Rollen ohnehin ignoriert.

### `accounts`
| Spalte | Typ | Bedeutung |
|---|---|---|
| `id` | INT UNSIGNED PK AI | |
| `email` | VARCHAR(190), UNIQUE `uq_accounts_email` | normalisiert (trim + Kleinschreibung) |
| `password_hash` | VARCHAR(255) | Argon2id (Fallback bcrypt) |
| `role_id` | TINYINT UNSIGNED, Default 6, FK `fk_accounts_role`, Index `ix_accounts_role` | öffentlicher Rang |
| `status` | ENUM('active','suspended','banned') | Sperrstatus |
| `totp_secret_enc` | VARCHAR(255) NULL | TOTP-Geheimnis, libsodium-`secretbox` mit `app.key`; gesetzt ⇒ Login verlangt Code |
| `totp_last_step` | BIGINT UNSIGNED NULL | **Migration 0002:** zuletzt akzeptierter 30-s-Zeitschritt; gleiche/ältere Schritte werden abgelehnt (Replay-Schutz) |
| `chat_safety` | ENUM('strict','standard'), Default `strict` | Chatfilterstufe (Nutzung ab M6) |
| `premium_until` | DATETIME(3) NULL | zeitlich begrenztes Premium |
| `last_character_id` | INT UNSIGNED NULL | zuletzt gewählter Charakter (ohne FK) |
| `last_login_at`, `created_at`, `updated_at` | DATETIME(3) | |

### `account_permissions` – individuelle Overrides
PK `(account_id, permission_id)` · `effect` ENUM('grant','deny') · `granted_by` INT NULL · `created_at`. FKs auf `accounts` und `permissions` mit `ON DELETE CASCADE`. Ein `deny` schlägt Rollenrechte; ein `grant` kann auch kritische Rechte enthalten (nur durch Betreiber vergeben, siehe `PERMISSIONS.md`).

### `account_operators` – Betreiberaccounts
`account_id` PK (FK auf `accounts`, ohne Cascade) · `created_at` · `created_by` NULL. Betreiber besitzen implizit alle Berechtigungen. Hinweis: Der Plan nannte die Tabelle `account_operator` – der Code verwendet `account_operators`.

### `account_sessions`
| Spalte | Typ | Bedeutung |
|---|---|---|
| `id` | BIGINT UNSIGNED PK AI | |
| `account_id` | INT UNSIGNED, FK cascade, Index `ix_sessions_account` | |
| `token_hash` | CHAR(64), UNIQUE `uq_sessions_token` | HMAC-SHA256 des Cookie-Tokens |
| `user_agent` | VARCHAR(255) | gekürzt |
| `ip_hash` | CHAR(64) | HMAC der IP |
| `created_at`, `expires_at` | DATETIME(3) | Laufzeit 30 Tage |
| `last_seen_at` | DATETIME(3), Index `ix_sessions_seen` | höchstens alle 60 s aktualisiert; Basis für „online“ |
| `revoked_at` | DATETIME(3) NULL | Logout/Sperre |

### `rate_limits`
PK `(bucket_key CHAR(64), window_start INT UNSIGNED)` · `hits` INT UNSIGNED · Index `ix_rate_window`. `bucket_key` ist SHA-256 des Schlüssels (z. B. `login-ip:<IP>`). Bereinigung durch `cron:run` (älter als 24 h) bzw. `ratelimit:clear`.

### `security_events`
`id` BIGINT PK · `event_type` VARCHAR(48) · `account_id` NULL · `ip_hash` NULL · `details` JSON NULL · `created_at`. Indizes `ix_secev_type_time (event_type, created_at)`, `ix_secev_account`. Aktuell geschrieben: `login_failed`.

### `characters`
| Spalte | Typ | Bedeutung |
|---|---|---|
| `id` | INT UNSIGNED PK AI | |
| `account_id` | INT UNSIGNED, FK (ohne Cascade) | Besitzer |
| `name` | VARCHAR(16) NULL, UNIQUE `uq_characters_name` | NULL nach Löschung → Name wird frei |
| `deleted_name` | VARCHAR(16) NULL | ursprünglicher Name gelöschter Charaktere |
| `school` | VARCHAR(16) | Schlüssel aus `schools.json` |
| `level` | SMALLINT UNSIGNED, Default 1 | |
| `xp` | INT UNSIGNED, Default 0 | |
| `appearance` | JSON | validierte Erscheinungsmerkmale |
| `is_staff_character` | TINYINT(1) | Dienstcharakter (Nutzung ab M7) |
| `map_key` | VARCHAR(48), Default `arcantis.portal_hall` | Startort. **Der Spaltendefault `arcantis.portal_hall` ist ein Altbestand:** jedes INSERT (`CharacterService::create`) setzt die Karte ausdrücklich (`WorldService::START_MAP` = `arcantis.plaza`, Ankunft seit M2 Task 7) |
| `created_at`, `last_played_at`, `deleted_at` | DATETIME(3) | weiche Löschung |

Index `ix_characters_account (account_id, deleted_at)`.

### `system_settings`
`setting_key` VARCHAR(64) PK · `setting_value` JSON · `updated_at` · `updated_by` NULL. Standardwerte (`Seeder::DEFAULT_SETTINGS`): `registration.open`=true, `beta.only`=false, `maintenance.enabled`=false, `maintenance.message`, `character.slots`=3, `character.slots.premium_bonus`=2, `level.max`=20, `game.version`=`ARCANTIS_VERSION` (derzeit `0.3.0-m2q`). Der Seeder überschreibt bestehende Werte nicht (`INSERT IGNORE`) – außer `game.version`: Die Spielversion gehört zum Code und wird bei jedem `seed` aus `ARCANTIS_VERSION` (`backend/bootstrap.php`) nachgezogen (seit 0.3.0-m2q; vorher blieb eine bestehende Installation auf der zuerst eingespielten Version stehen).

### `feature_flags`
`flag_key` PK · `enabled` · `description` · `updated_at`. Angelegt, im Code noch nicht verwendet.

### `announcements`
`id` PK · `kind` ENUM('news','event','maintenance','patch') · `title` VARCHAR(120) · `body` TEXT · `published_at` NULL (Index `ix_announcements_pub`) · `expires_at` NULL · `created_by` NULL · `created_at`. Gelesen von `GET /api/v1/news`, geschrieben von `news:add`.

### `admin_audit_logs` – append-only
`id` BIGINT PK · `actor_account_id` NULL (NULL = CLI/System) · `action` VARCHAR(64) · `target_type` VARCHAR(32) · `target_id` VARCHAR(64) · `reason` VARCHAR(500) · `details` JSON · `created_at`. Indizes `ix_audit_actor (actor_account_id, created_at)`, `ix_audit_action (action, created_at)`. Die Anwendung führt kein UPDATE/DELETE aus; eine Absicherung auf DB-Ebene (Trigger/Rechte) gibt es nicht.

### `idempotency_keys`
PK `(account_id, idem_key CHAR(36))` · `endpoint` · `response_status` · `response_body` MEDIUMTEXT · `created_at` (Index `ix_idem_created`). Vorbereitet für Gameplay-Requests; aktuell nur von `cron:run` bereinigt (älter als 1 Tag), sonst ungenutzt.

### `schema_migrations` (vom Migrator)
`version` VARCHAR(128) PK · `applied_at` DATETIME(3). Wird von `Migrator::ensureTable()` angelegt, nicht von einer Migration.

## Migration 0002 `totp_replay` (Implementiert)

- Up: `ALTER TABLE accounts ADD COLUMN totp_last_step BIGINT UNSIGNED NULL AFTER totp_secret_enc;`
- Down: `ALTER TABLE accounts DROP COLUMN totp_last_step;`
- Zweck: Einmalverwendung von TOTP-Codes beim Login (siehe `SECURITY.md`).

## Migration 0003 `world` (Implementiert)

| Tabelle | Zweck | Schlüssel / Indizes |
|---|---|---|
| `character_positions` | Serverseitige Position: `map_key`, `instance_id` (vorbereitet für M6, derzeit `1`), `x`/`y` `DECIMAL(7,3)`, `dir` (0–7), `move_clock` `DECIMAL(16,3)` (Bewegungsuhr in Unix-Sekunden), `updated_at` | PK `character_id`, Index `(map_key, instance_id, updated_at)`, FK → `characters` (CASCADE) |
| `character_flags` | Story- und Tutorialfortschritt als Schlüssel (`met_liora`, `visited:arcantis.plaza` …) | PK `(character_id, flag_key)` |
| `character_dialogue_state` | aktueller Dialogknoten je NPC – verhindert das Überspringen | PK `(character_id, npc_key)` |
| `anti_cheat_events` | Meldungen (`move_speed`, `move_blocked`) mit Belegdaten als JSON; keine automatischen Sperren | PK `id`, Indizes `(account_id, created_at)` und `(kind, created_at)` |

Die Down-Migration entfernt alle vier Tabellen. Getestet über `MigrationTest` (up → down → up) und `WorldApiTest`.

## Migration 0004 `character_progress` (Implementiert)

| Tabelle | Zweck | Schlüssel / Indizes |
|---|---|---|
| `character_wallets` | Gold je Charakter (`gold` `BIGINT UNSIGNED`, Start 0, `updated_at`); Zeile wird beim ersten `GET /world/state` lazy angelegt. Kein API-Endpunkt vergibt Gold. | PK `character_id`, FK → `characters` (CASCADE) |

Level und XP liegen weiter in `characters`; HP/Mana werden aus `shared/data/stats.json` berechnet, nicht gespeichert. `arrival_seen` ist ein Eintrag in `character_flags`. Down: `DROP TABLE character_wallets`.

## Migration 0005 `combat_state` (Implementiert, Vorbereitung M3)

| Tabelle | Zweck | Schlüssel / Indizes |
|---|---|---|
| `character_combat_state` | Kampfzustand je Charakter: `status ENUM('idle','in_combat') NOT NULL DEFAULT 'idle'`, `combat_ref VARCHAR(64) NULL`, Rückkehrposition `return_map VARCHAR(48)`, `return_x`/`return_y DECIMAL(7,3)` (alle `NULL` außerhalb eines Kampfs), `updated_at DATETIME(3) NOT NULL`. Eine fehlende Zeile gilt als `idle`; sie entstand in M2 erst bei `CombatState::enter`; seit Migration 0006 hat jede Figur eine idle-Zeile (Rückfüllung, `CharacterService::create` legt sie an), ein Lesezugriff schreibt weiterhin nichts. In M2 ruft kein Endpunkt `enter`/`leave` auf. | PK `character_id`, FK → `characters` (CASCADE) |

Im Kampf antworten die schreibenden Welt-Endpunkte mit `409 in_combat` (siehe `COMBAT_SYSTEM.md` Abschnitt 14). Down: `DROP TABLE character_combat_state`. Getestet über `MigrationTest` (letzte Migration up → down → up) und `CombatStateTest::testMigrationUpDownUp` (gezielt 0005, inklusive Spaltentypen).

## Migration 0006 `combat_preflight` (Implementiert, M3-A)

| Objekt | Zweck | Schlüssel / Indizes |
|---|---|---|
| `character_combat_state.state_version` | `INT UNSIGNED NOT NULL DEFAULT 0`; steigt bei jedem `enterLocked`/`leaveLocked`; veraltete erwartete Version → `409 stale_state` | – |
| Rückfüllung | Jede vorhandene Figur bekommt eine idle-Zeile (`INSERT IGNORE`), damit `CombatLock` immer eine Zeile zum Sperren findet; vorhandene Zeilen (auch `in_combat`) bleiben unverändert. Neue Figuren legen die Zeile in `CharacterService::create` an | – |
| `combat_idempotency` | `character_id`, `idem_key CHAR(36)`, `endpoint VARCHAR(48)`, `request_hash CHAR(64)` (SHA-256 des kanonischen Inhalts), `response_status`, `response_body MEDIUMTEXT`, `created_at DATETIME(3)`; 24 h Aufbewahrung (`cron:run`) | PK `(character_id, idem_key)`, KEY `created_at`, FK → `characters` ON DELETE CASCADE |
| `character_spawn_cooldowns` | `character_id`, `spawn_key VARCHAR(64)`, `available_at DATETIME(3)`; gesetzt nach einem Sieg | PK `(character_id, spawn_key)`, FK → `characters` ON DELETE CASCADE |
| `client_error_logs` | Ladefehler des Clients: `account_id` (NULL erlaubt), `kind`, `asset`, `viewport`, `profile`, `build`, `message VARCHAR(255)`, `created_at`; keine IP, kein User-Agent; 30 Tage Aufbewahrung (`cron:run`) | PK `id`, KEY `created_at`, FK `account_id` → `accounts` ON DELETE SET NULL |

Down: die drei Tabellen löschen und die Spalte entfernen; die rückgefüllten idle-Zeilen bleiben (nach 0005 gleichbedeutend mit „keine Zeile“). Getestet über `MigrationTest` (up → down → up) und `CombatLockTest`.

## Migration 0007 `combat_engine` (Implementiert, M3-B)

Sperrreihenfolge beim Schreiben: `character_combat_state` → `character_positions` → `combat_sessions` → `combat_participants`/`combat_actions`/`combat_events`/Belohnungstabellen (`combat_rewards`, `character_wallets`, `character_wallet_ledger`, `character_spells`, `character_milestones`, `character_flags`); `combat_idempotency` (0006) nur als Platzhalterzeile desselben Charakters innerhalb von `IdempotencyStore::once`, nach der Kampfzeile. Alle Zeitstempel `DATETIME(3)` in UTC.

| Tabelle | Zweck | Schlüssel / Besonderheiten |
|---|---|---|
| `combat_sessions` | eine Sitzung: `ref CHAR(36)` (öffentliche Referenz), `kind` (`pve`/`tutorial`/`boss`), `arena`, `spawn_key`, `status` (`active`/`paused`/`victory`/`defeat`/`fled`/`aborted`), `phase`, `round`, `state_version`, `deadline_at`, `paused_at`, `seed_enc` (`Crypto::encrypt`, nie ausgeliefert), `rules_version`, `content_hash` (Prüfsumme der eingefrorenen Inhalte), `state MEDIUMTEXT` (serialisierter Engine-Zustand **mit Inhalts-Snapshot** – statt einer Versionstabelle) | UNIQUE `ref`; Indizes `(status, deadline_at)`, `(status, paused_at)`, `(status, updated_at)` für `cron:run` |
| `combat_participants` | Teilnehmer je Slot 0–7 (`team`, `kind` character/enemy/summon, `character_id`, `enemy_key`) | PK `(combat_id, slot)`; `character_id` FK **ON DELETE SET NULL** (Sitzung bleibt lesbar, `cron:run` bricht sie ab: `character_deleted`) |
| `combat_actions` | genau eine verbindliche Aktion je Runde und Slot (`cast`/`pass`/`flee`, `source` player/timeout/ai) | PK `(combat_id, round, slot)` |
| `combat_events` | Ereignisprotokoll mit fortlaufender `seq`, `type`, `payload JSON` | PK `(combat_id, seq)` |
| `combat_rewards` | Belohnung genau einmal (`xp`, `gold`, `unlocks JSON`) | PK `(combat_id, character_id)` |
| `character_wallet_ledger` | Goldjournal, jede Änderung eine Zeile (`delta`, `reason`, `ref`) | UNIQUE `ref` (doppelte Gutschrift unmöglich) |
| `character_spells` | freigeschaltete Zauber (`spell_key`, `source`) | PK `(character_id, spell_key)`; Rückfüllung: Stufe-1-Grundzauber je vorhandener Figur |
| `character_milestones` | Meilensteine (`tutorial.combat`, `boss.forgotten_guardian.first`) | PK `(character_id, milestone_key)` |
| `character_combat_state.combat_id` | verweist auf die laufende Sitzung | FK ON DELETE SET NULL |

`character_wallets` stammt aus Migration 0004, `character_flags` aus 0003. Alle `character_id`-Fremdschlüssel sind `ON DELETE CASCADE` (außer `combat_participants`). Down: Spalte und Tabellen in umgekehrter Reihenfolge entfernen. Getestet: `MigrationTest::testCombatEngineUpDownUp` (up → down → up, Rückfüllung gegen `content/spells/*.json`).

## Migration 0008 `combat_recovery_flags` (Implementiert, M3-C)

Zwei Markierungen an `combat_sessions`, beide `TINYINT(1) NOT NULL DEFAULT 0` (Bestandssitzungen erhalten 0, keine Datenänderung):

| Spalte | Bedeutung |
|---|---|
| `engine_error` | Der Server hat den Kampf wegen eines Engine-/Programm- oder Speicherfehlers beendet (`CombatRecovery::abortInvalid` mit `engineError`, z. B. `JsonException` beim Kodieren des Zustands in `CombatRepository::save`). Eine schon gesetzte Markierung bleibt erhalten. Trägt eine **laufende** Sitzung die Markierung, darf der Spieler sie über `POST combat/abandon` beenden. |
| `reward_pending` | Ein Sieg wurde ohne eigene Anfrage des Spielers entschieden (Cron-Nachholen); die Belohnung folgt bei der nächsten eigenen Anfrage (Entscheidung E1, gesetzt und gelesen seit M3-C Task 3; ebenso nach einem gescheiterten Belohnungsschritt im eigenen POST). |

Down: beide Spalten entfernen (Sitzungen bleiben erhalten). Getestet: `MigrationTest::testCombatRecoveryFlagsUpDownUp` (up → down mit gesetzten Markierungen → up).

## Migration 0009 `combat_reward_pending_index` (Implementiert, M3-C)

Index `ix_combat_sessions_reward_pending (reward_pending, id)` an `combat_sessions`. `CombatRepository::pendingRewardIds` prüft bei **jeder** schreibenden Welt- und Kampfanfrage, ob der Figur eine Belohnung aussteht. Die Abfrage geht per `STRAIGHT_JOIN` von `combat_sessions` aus (`reward_pending = 1` über diesen Index, `id` als zweite Spalte liefert die Sortierung) und prüft die Figur danach über den Primärschlüssel `combat_participants (combat_id, slot)`. Die Kosten hängen damit von der Zahl der gerade ausstehenden Siege ab (im Normalfall 0), nicht von der Kampfhistorie der Figur. Ein zusammengesetzter Index mit der Figur ist an `combat_sessions` nicht möglich, weil die Figur nur in `combat_participants` steht; ein Index dort (`character_id`, schon vorhanden) wüchse mit der Zahl der Kämpfe.

Messung auf der lokalen Entwicklungsdatenbank (synthetisch: 15 000 Sitzungen, davon eine Figur mit 5 000 Kämpfen, 4 ausstehend; `ANALYZE SELECT`): ohne 0009 liest die Abfrage alle 15 000 Zeilen (`type=index` über den Primärschlüssel), mit 0009 4 Zeilen (`type=ref`, `key=ix_combat_sessions_reward_pending`, `Using index`) plus je eine Primärschlüssel-Abfrage in `combat_participants`. Down: nur den Index entfernen (Spalte und Daten bleiben). Getestet: `MigrationTest::testCombatRewardPendingIndexUpDownUp` (up → down → up, zweimal, mit einer ausstehenden Sitzung).

## Migrations-Workflow (Implementiert)

- Vorhandene Migrationen: `0001_core_accounts`, `0002_totp_replay`, `0003_world`, `0004_character_progress`, `0005_combat_state`, `0006_combat_preflight`, `0007_combat_engine`, `0008_combat_recovery_flags`, `0009_combat_reward_pending_index`.
- Dateien: `database/migrations/NNNN_name.up.sql` und `NNNN_name.down.sql`. Reihenfolge = lexikalische Sortierung.
- `php backend/bin/arcantis migrate` – führt alle ausstehenden Up-Dateien aus und trägt sie in `schema_migrations` ein.
- `php backend/bin/arcantis migrate:rollback` – führt die Down-Datei der **zuletzt** angewendeten Version aus (vorher Backup!).
- `php backend/bin/arcantis seed` – Stammdaten idempotent einspielen (auch Teil von `install`).
- `php backend/bin/arcantis doctor` – zeigt u. a. die Zahl ausstehender Migrationen.
- Der Runner entfernt `--`-Kommentarzeilen und trennt Anweisungen an `;` am Zeilenende.
- **Wichtig:** MariaDB/MySQL committen DDL implizit. Scheitert eine Migration mittendrin, bleiben die bereits ausgeführten Anweisungen bestehen, ohne Eintrag in `schema_migrations`. Migrationen daher klein halten und vor Produktionsmigrationen immer ein Backup ziehen.
- Test: `MigrationTest::testRollbackAndReapply` prüft up → down → up.

## Geplante Tabellen je Meilenstein

| Meilenstein | Tabellen (laut Plan, Namen vorläufig) |
|---|---|
| M2 | umgesetzt als Migration 0003 (siehe oben); Dialoge liegen als Dateien in `content/dialogues/`, nicht in Tabellen |
| M3 | **M3-B umgesetzt als Migration 0007 (siehe oben); die folgende Planliste ist überholt.** (`character_combat_state` liegt seit M2 als Migration 0005 vor, `combat_idempotency`, `character_spawn_cooldowns` und `client_error_logs` seit M3-A als Migration 0006) `combat_sessions`, `combat_participants`, `combat_actions` (unique `(combat_id, round, participant_id)` + Idempotenzschlüssel), `combat_events`, `combat_rewards` (unique `(combat_id, character_id)`), `character_stats` |
| M4 | `item_instances`, `character_equipment`, `currency_balances` (CHECK ≥ 0), `currency_transactions` (Journal, unique Idempotenzschlüssel), Deck-Tabellen |
| M5 | `character_quests`, Laufzeittabellen `spells`, `items`, `npcs`, `quests`, `enemies`, `dungeons`, `loot_tables`, `maps` |
| M6 | `friends`, `parties`, `party_members`, `chat_messages` (Retention 30 Tage), `player_blocks`, `player_reports` |
| M7 | `staff_duty_sessions`, `moderation_actions`, `support_tickets`, `ticket_messages` |
| M8 | `content_entities`, `content_versions`, `events`, `event_rewards` |
| M9 | `trade_sessions`, `auction_listings`, `mail`, `guilds`, `guild_members` sowie Pets/Mounts/Housing/Berufe |

Der Plan erwähnt außerdem `login_attempts`; im Code übernimmt `security_events` (+ `rate_limits`) diese Rolle.
