-- M2: Welt – Positionen, Fortschritts-Flags, Dialogzustand, Anti-Cheat-Meldungen.

CREATE TABLE character_positions (
  character_id INT UNSIGNED NOT NULL PRIMARY KEY,
  map_key VARCHAR(48) NOT NULL,
  instance_id INT UNSIGNED NOT NULL DEFAULT 1,
  x DECIMAL(7,3) NOT NULL,
  y DECIMAL(7,3) NOT NULL,
  dir TINYINT UNSIGNED NOT NULL DEFAULT 4,
  -- Bewegungsuhr (Unix-Sekunden): Strecke verbraucht Zeit, Guthaben ist gedeckelt (siehe WorldService).
  move_clock DECIMAL(16,3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  KEY ix_positions_instance (map_key, instance_id, updated_at),
  CONSTRAINT fk_positions_character FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE character_flags (
  character_id INT UNSIGNED NOT NULL,
  flag_key VARCHAR(64) NOT NULL,
  set_at DATETIME(3) NOT NULL,
  PRIMARY KEY (character_id, flag_key),
  CONSTRAINT fk_flags_character FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE character_dialogue_state (
  character_id INT UNSIGNED NOT NULL,
  npc_key VARCHAR(32) NOT NULL,
  node_key VARCHAR(48) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (character_id, npc_key),
  CONSTRAINT fk_dialogue_character FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Nur Meldungen zur Prüfung durch das Team – keine automatischen Sperren.
CREATE TABLE anti_cheat_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  character_id INT UNSIGNED NOT NULL,
  account_id INT UNSIGNED NOT NULL,
  kind VARCHAR(32) NOT NULL,
  details JSON NULL,
  created_at DATETIME(3) NOT NULL,
  KEY ix_anticheat_account (account_id, created_at),
  KEY ix_anticheat_kind (kind, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
