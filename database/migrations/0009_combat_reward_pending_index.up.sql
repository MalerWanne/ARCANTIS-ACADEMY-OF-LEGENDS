-- M3-C Task 3 (Review-Fix): Index für ausstehende Belohnungen (combat_sessions.reward_pending, Migration 0008).
-- CombatRepository::pendingRewardIds läuft bei jeder schreibenden Welt- und Kampfanfrage. Die Abfrage geht von
-- combat_sessions aus (reward_pending = 1, über diesen Index) und prüft die Figur danach über den Primärschlüssel von
-- combat_participants (combat_id, slot). Die Kosten hängen damit von der Zahl der gerade ausstehenden Siege ab (meist 0),
-- nicht von der Kampfhistorie der Figur. Die Figur steht in combat_participants, nicht in combat_sessions; ein
-- zusammengesetzter Index mit character_id ist an dieser Tabelle deshalb nicht möglich. id ist explizit zweite Spalte
-- (Sortierung ORDER BY s.id aus dem Index).
-- Reine Indexergänzung: Bestandsdaten bleiben unverändert.
CREATE INDEX ix_combat_sessions_reward_pending ON combat_sessions (reward_pending, id);
