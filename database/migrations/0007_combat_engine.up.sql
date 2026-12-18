-- M3-B (Task 2): Kampfsitzungen, Teilnehmer, Aktionen, Ereignisse, Belohnungen, Goldjournal, Zauber und Meilensteine.
-- Sperrreihenfolge überall: character_combat_state → character_positions → combat_sessions →
-- combat_participants/combat_actions/combat_events → characters (UPDATE der eigenen Figur in CombatGate::finish)
-- → character_spawn_cooldowns → Belohnungstabellen (combat_rewards, character_wallets, character_wallet_ledger,
-- character_spells, character_milestones, character_flags); anti_cheat_events per INSERT … SELECT FROM characters
-- (gemeinsame Sperre der Charakterzeile). Nie characters vor character_combat_state sperren (COMBAT_SYSTEM.md §15.2).
-- Alle Zeitstempel DATETIME(3) in UTC. Alle character_id-Fremdschlüssel ON DELETE CASCADE, außer
-- combat_participants (SET NULL: die Sitzung bleibt bis zum Abbruch durch cron:run lesbar).

-- Eine Kampfsitzung. state = serialisierter Engine-Zustand (JSON), seed_enc = Crypto::encrypt(Seed),
-- content_hash = CombatContent::hash() beim Start (eingefrorene Definitionen), state_version für 409 stale_state.
CREATE TABLE combat_sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  ref CHAR(36) NOT NULL,
  kind ENUM('pve','tutorial','boss') NOT NULL,
  arena VARCHAR(48) NOT NULL,
  spawn_key VARCHAR(64) NULL,
  status ENUM('active','paused','victory','defeat','fled','aborted') NOT NULL DEFAULT 'active',
  phase VARCHAR(32) NOT NULL,
  round SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  state_version INT UNSIGNED NOT NULL DEFAULT 0,
  deadline_at DATETIME(3) NULL,
  paused_at DATETIME(3) NULL,
  seed_enc VARCHAR(255) NOT NULL,
  rules_version SMALLINT UNSIGNED NOT NULL,
  content_hash CHAR(64) NOT NULL,
  state MEDIUMTEXT NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  ended_at DATETIME(3) NULL,
  UNIQUE KEY uq_combat_sessions_ref (ref),
  KEY ix_combat_sessions_deadline (status, deadline_at),
  KEY ix_combat_sessions_paused (status, paused_at),
  KEY ix_combat_sessions_updated (status, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Teilnehmer je Slot (0–7). character_id wird beim Löschen der Figur NULL; cron:run bricht die Sitzung dann ab.
CREATE TABLE combat_participants (
  combat_id BIGINT UNSIGNED NOT NULL,
  slot TINYINT UNSIGNED NOT NULL,
  team ENUM('players','enemies') NOT NULL,
  kind ENUM('character','enemy','summon') NOT NULL,
  character_id INT UNSIGNED NULL,
  enemy_key VARCHAR(48) NULL,
  PRIMARY KEY (combat_id, slot),
  KEY ix_combat_participants_character (character_id),
  CONSTRAINT ck_combat_participants_slot CHECK (slot <= 7),
  CONSTRAINT fk_combat_participants_session FOREIGN KEY (combat_id) REFERENCES combat_sessions (id) ON DELETE CASCADE,
  CONSTRAINT fk_combat_participants_character FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Genau eine verbindliche Aktion je Runde und Slot (Primärschlüssel = Eindeutigkeit (combat_id, round, slot)).
CREATE TABLE combat_actions (
  combat_id BIGINT UNSIGNED NOT NULL,
  round SMALLINT UNSIGNED NOT NULL,
  slot TINYINT UNSIGNED NOT NULL,
  action ENUM('cast','pass','flee') NOT NULL,
  card_instance VARCHAR(16) NULL,
  target_slot TINYINT UNSIGNED NULL,
  source ENUM('player','timeout','ai') NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (combat_id, round, slot),
  CONSTRAINT fk_combat_actions_session FOREIGN KEY (combat_id) REFERENCES combat_sessions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Ereignisprotokoll (vom Client in M3-C abgespielt), fortlaufend je Kampf.
CREATE TABLE combat_events (
  combat_id BIGINT UNSIGNED NOT NULL,
  seq INT UNSIGNED NOT NULL,
  round SMALLINT UNSIGNED NOT NULL,
  type VARCHAR(24) NOT NULL,
  payload JSON NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (combat_id, seq),
  CONSTRAINT fk_combat_events_session FOREIGN KEY (combat_id) REFERENCES combat_sessions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Belohnung genau einmal je Kampf und Figur (Primärschlüssel), nur im Übergang zu victory.
CREATE TABLE combat_rewards (
  combat_id BIGINT UNSIGNED NOT NULL,
  character_id INT UNSIGNED NOT NULL,
  xp INT UNSIGNED NOT NULL,
  gold INT UNSIGNED NOT NULL,
  unlocks JSON NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (combat_id, character_id),
  CONSTRAINT fk_combat_rewards_session FOREIGN KEY (combat_id) REFERENCES combat_sessions (id) ON DELETE CASCADE,
  CONSTRAINT fk_combat_rewards_character FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Goldjournal: jede Änderung an character_wallets mit genau einer Zeile; ref ist eindeutig (doppelte Gutschrift unmöglich).
CREATE TABLE character_wallet_ledger (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  character_id INT UNSIGNED NOT NULL,
  delta BIGINT NOT NULL,
  reason VARCHAR(32) NOT NULL,
  ref VARCHAR(80) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  UNIQUE KEY uq_wallet_ledger_ref (ref),
  CONSTRAINT fk_wallet_ledger_character FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Freigeschaltete Zauber (Schlüssel aus content/spells/<schule>.json).
CREATE TABLE character_spells (
  character_id INT UNSIGNED NOT NULL,
  spell_key VARCHAR(48) NOT NULL,
  source VARCHAR(32) NOT NULL,
  unlocked_at DATETIME(3) NOT NULL,
  PRIMARY KEY (character_id, spell_key),
  CONSTRAINT fk_character_spells_character FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Meilensteine (z. B. tutorial.combat, boss.forgotten_guardian.first), je Figur höchstens einmal.
CREATE TABLE character_milestones (
  character_id INT UNSIGNED NOT NULL,
  milestone_key VARCHAR(64) NOT NULL,
  source VARCHAR(64) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (character_id, milestone_key),
  CONSTRAINT fk_character_milestones_character FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Kampfzeile verweist auf die laufende Sitzung (combat_ref bleibt die öffentliche Referenz).
ALTER TABLE character_combat_state
  ADD COLUMN combat_id BIGINT UNSIGNED NULL,
  ADD CONSTRAINT fk_combat_state_session FOREIGN KEY (combat_id) REFERENCES combat_sessions (id) ON DELETE SET NULL;

-- Rückfüllung: jede vorhandene Figur bekommt ihren Stufe-1-Grundzauber (erster Zauber mit unlock level1 der Schule).
-- Die Zuordnung muss content/spells/*.json entsprechen (geprüft in MigrationTest::testCombatEngineUpDownUp).
INSERT IGNORE INTO character_spells (character_id, spell_key, source, unlocked_at)
  SELECT id,
         CASE school
           WHEN 'inferno' THEN 'inferno.glutfunke'
           WHEN 'frost' THEN 'frost.eissplitter'
           WHEN 'tempest' THEN 'tempest.blitzschlag'
           WHEN 'nature' THEN 'nature.lebensfunke'
           WHEN 'umbra' THEN 'umbra.schattenklinge'
           WHEN 'celestial' THEN 'celestial.lichtstrahl'
           WHEN 'astral' THEN 'astral.sternenfunke'
           WHEN 'chronos' THEN 'chronos.zeitimpuls'
         END,
         'level1', UTC_TIMESTAMP(3)
    FROM characters
   WHERE school IN ('inferno','frost','tempest','nature','umbra','celestial','astral','chronos');
