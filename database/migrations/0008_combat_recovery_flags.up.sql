-- M3-C Task 1: Markierungen der Kampf-Recovery an combat_sessions.
-- engine_error   = 1, wenn der Server den Kampf wegen eines Engine-/Programm- oder Speicherfehlers (z. B. JsonException
--                  beim Kodieren des Zustands) beendet hat; bei einer noch laufenden Sitzung erlaubt die Markierung den
--                  Notausgang POST /api/v1/combat/abandon (COMBAT_SYSTEM.md §15.3).
-- reward_pending = 1, wenn ein Sieg ohne eigene Anfrage des Spielers (Cron-Nachholen) entschieden wurde und die
--                  Belohnung bei der nächsten eigenen Anfrage vergeben wird (Entscheidung E1, nutzt M3-C Task 3).
-- Reine Spaltenergänzung mit Vorgabe 0: Bestandsdaten bleiben unverändert gültig.
ALTER TABLE combat_sessions
  ADD COLUMN engine_error TINYINT(1) NOT NULL DEFAULT 0 AFTER status,
  ADD COLUMN reward_pending TINYINT(1) NOT NULL DEFAULT 0 AFTER engine_error;
