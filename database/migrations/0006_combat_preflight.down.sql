-- Rücknahme von 0006. Die rückgefüllten idle-Zeilen bleiben bestehen: Nach 0005 gilt eine idle-Zeile
-- genauso wie eine fehlende Zeile als „nicht im Kampf“ (kein Datenverlust, kein Verhaltensunterschied).
DROP TABLE client_error_logs;
DROP TABLE character_spawn_cooldowns;
DROP TABLE combat_idempotency;
ALTER TABLE character_combat_state DROP COLUMN state_version;
