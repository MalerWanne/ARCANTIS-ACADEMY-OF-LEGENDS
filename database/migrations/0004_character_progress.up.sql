-- Gold je Charakter. Startwert 0; Gold entsteht ausschließlich in Server-Transaktionen (kein Vergabe-Endpunkt).
CREATE TABLE character_wallets (
  character_id INT UNSIGNED NOT NULL,
  gold BIGINT UNSIGNED NOT NULL DEFAULT 0,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (character_id),
  CONSTRAINT fk_wallets_character FOREIGN KEY (character_id) REFERENCES characters (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
