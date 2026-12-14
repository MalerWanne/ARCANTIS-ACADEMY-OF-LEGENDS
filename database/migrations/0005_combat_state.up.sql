-- M2 (Vorbereitung M3): Kampfzustand je Charakter. Fehlende Zeile = idle (wird erst beim ersten Kampfbeginn angelegt).
-- Im Kampf lehnt die Welt Bewegung und Aktionen mit 409 in_combat ab. return_* = Ort, an den die Figur nach dem Kampf
-- zurückkehrt. In M2 gibt es keinen Endpunkt, der einen Kampf beginnt; Belohnungen entstehen hier nicht.
CREATE TABLE character_combat_state (
  character_id INT UNSIGNED NOT NULL,
  status ENUM('idle','in_combat') NOT NULL DEFAULT 'idle',
  combat_ref VARCHAR(64) NULL,
  return_map VARCHAR(48) NULL,
  return_x DECIMAL(7,3) NULL,
  return_y DECIMAL(7,3) NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (character_id),
  CONSTRAINT fk_combat_state_character FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
