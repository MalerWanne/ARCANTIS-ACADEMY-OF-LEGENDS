-- M3-A (Task 1): Sperrreihenfolge und Zustandsversion, Vorbereitungstabellen für Kampfbeginn und Ladefehler.
-- Sperrreihenfolge überall: character_combat_state → character_positions → combat_sessions → Teilnehmer/Belohnungen.
-- state_version zählt jeden Zustandswechsel (enter/leave); eine veraltete erwartete Version ergibt 409 stale_state.
ALTER TABLE character_combat_state
  ADD COLUMN state_version INT UNSIGNED NOT NULL DEFAULT 0;

-- Rückfüllung: Jede Figur bekommt eine idle-Zeile, damit CombatLock immer eine Zeile zum Sperren findet.
-- Bestehende Zeilen (auch in_combat) bleiben unverändert.
INSERT IGNORE INTO character_combat_state (character_id, status, updated_at)
  SELECT id, 'idle', UTC_TIMESTAMP(3) FROM characters;

-- Idempotenz für Kampfanfragen (Task 2): gleicher Schlüssel + gleicher Inhalt → gespeicherte Antwort; 24 h Aufbewahrung.
CREATE TABLE combat_idempotency (
  character_id INT UNSIGNED NOT NULL,
  idem_key CHAR(36) NOT NULL,
  endpoint VARCHAR(48) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  response_status SMALLINT UNSIGNED NOT NULL,
  response_body MEDIUMTEXT NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (character_id, idem_key),
  KEY ix_combat_idem_created (created_at),
  CONSTRAINT fk_combat_idem_character FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Abklingzeit je Figur und Spawn nach einem Sieg (Task 3): Standard 60 s, Trainingspuppe 0, Boss 600 s.
CREATE TABLE character_spawn_cooldowns (
  character_id INT UNSIGNED NOT NULL,
  spawn_key VARCHAR(64) NOT NULL,
  available_at DATETIME(3) NOT NULL,
  PRIMARY KEY (character_id, spawn_key),
  CONSTRAINT fk_spawn_cd_character FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Ladefehler des Clients (Task 5): nur Konto-ID der Sitzung, keine IP, kein User-Agent; 30 Tage Aufbewahrung.
CREATE TABLE client_error_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  account_id INT UNSIGNED NULL,
  kind VARCHAR(32) NOT NULL,
  asset VARCHAR(128) NOT NULL,
  viewport VARCHAR(16) NOT NULL,
  profile VARCHAR(16) NOT NULL,
  build VARCHAR(32) NOT NULL,
  message VARCHAR(255) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  KEY ix_client_errors_created (created_at),
  CONSTRAINT fk_client_errors_account FOREIGN KEY (account_id) REFERENCES accounts (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
