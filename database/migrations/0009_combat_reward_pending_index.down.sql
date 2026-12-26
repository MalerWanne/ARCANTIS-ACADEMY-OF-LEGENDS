-- Rücknahme von 0009: nur der Index; Spalte reward_pending (0008) und Daten bleiben.
DROP INDEX ix_combat_sessions_reward_pending ON combat_sessions;
