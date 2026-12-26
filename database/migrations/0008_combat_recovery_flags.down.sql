-- Rücknahme von 0008. Die Markierungen sind reine Zusatzinformation; ohne sie gelten Sitzungen wie vor M3-C
-- (kein Notausgang über engine_error, keine ausstehende Belohnung).
ALTER TABLE combat_sessions
  DROP COLUMN reward_pending,
  DROP COLUMN engine_error;
