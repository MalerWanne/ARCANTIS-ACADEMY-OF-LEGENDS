-- Rücknahme von 0007. Verwirft Kampfsitzungen, Ereignisse, Belohnungsnachweise, Goldjournal, Zauber und Meilensteine
-- (Gold in character_wallets und Flags bleiben). In Produktion nur mit Backup und Freigabe.
ALTER TABLE character_combat_state
  DROP FOREIGN KEY fk_combat_state_session,
  DROP COLUMN combat_id;
DROP TABLE character_milestones;
DROP TABLE character_spells;
DROP TABLE character_wallet_ledger;
DROP TABLE combat_rewards;
DROP TABLE combat_events;
DROP TABLE combat_actions;
DROP TABLE combat_participants;
DROP TABLE combat_sessions;
