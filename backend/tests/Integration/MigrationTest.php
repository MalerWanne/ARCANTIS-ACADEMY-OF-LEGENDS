<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Domain\Combat\Content\CombatContent;
use Arcantis\Infra\Migrator;

final class MigrationTest extends DbTestCase
{
    public function testRollbackAndReapply(): void
    {
        $m = new Migrator(self::connection(), ARCANTIS_ROOT . '/database/migrations');
        self::assertSame($m->available(), $m->applied());
        $last = $m->rollback();
        self::assertNotNull($last);
        self::assertNotContains($last, $m->applied());
        self::assertSame([$last], $m->migrate());
        self::assertSame($m->available(), $m->applied());
    }

    /** 0006: Up/Down/Up, Schema der neuen Tabellen, Rückfüllung einer idle-Zeile für Bestandsfiguren. */
    public function testCombatPreflightUpDownUp(): void
    {
        $m = new Migrator(self::connection(), ARCANTIS_ROOT . '/database/migrations');
        self::assertContains('0006_combat_preflight', $m->available());
        try {
            $this->verifyCombatPreflight($m);
        } finally {
            // Schema in jedem Fall wiederherstellen (auch wenn eine Zusicherung fehlschlägt).
            $m->migrate();
        }
    }

    /** Rollt zurück, bis 0006 zurückgenommen ist (spätere Migrationen 0007 … zuerst), und migriert wieder hoch. */
    private function verifyCombatPreflight(Migrator $m): void
    {
        $db = self::connection();
        $later = [];
        do {
            $undone = $m->rollback();
            self::assertNotNull($undone, '0006 muss zurückrollbar sein');
            $later[] = $undone;
        } while ($undone !== '0006_combat_preflight');
        foreach (['combat_idempotency', 'character_spawn_cooldowns', 'client_error_logs'] as $table) {
            self::assertNull($db->scalar('SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?', [$table]), $table);
        }
        self::assertNull($db->scalar("SHOW COLUMNS FROM character_combat_state LIKE 'state_version'"));

        // Bestandsfiguren ohne Kampfzeile (Stand M2): eine mit, eine ohne Zeile.
        $accountId = $this->createAccount('bestand@arcantis.test');
        $ids = [];
        foreach (['Alt Eins', 'Alt Zwei'] as $name) {
            $db->run("INSERT INTO characters (account_id, name, school, appearance, map_key, created_at) VALUES (?, ?, 'frost', '{}', 'arcantis.plaza', UTC_TIMESTAMP(3))", [$accountId, $name]);
            $ids[] = $db->lastId();
        }
        $db->run(
            "INSERT INTO character_combat_state (character_id, status, combat_ref, return_map, return_x, return_y, updated_at)
             VALUES (?, 'in_combat', 'arena.training:1', 'arcantis.arena', 12.0, 2.5, UTC_TIMESTAMP(3))",
            [$ids[1]],
        );

        self::assertSame(array_reverse($later), $m->migrate());
        self::assertSame($m->available(), $m->applied());
        self::assertSame(['status' => 'idle', 'combat_ref' => null, 'state_version' => 0], $db->one('SELECT status, combat_ref, state_version FROM character_combat_state WHERE character_id = ?', [$ids[0]]));
        // Bestehende Zeilen bleiben unverändert (nur Version 0 ergänzt).
        self::assertSame(['status' => 'in_combat', 'combat_ref' => 'arena.training:1', 'state_version' => 0], $db->one('SELECT status, combat_ref, state_version FROM character_combat_state WHERE character_id = ?', [$ids[1]]));

        self::assertSame(
            ['character_id' => 'int(10) unsigned', 'idem_key' => 'char(36)', 'endpoint' => 'varchar(48)', 'request_hash' => 'char(64)',
                'response_status' => 'smallint(5) unsigned', 'response_body' => 'mediumtext', 'created_at' => 'datetime(3)'],
            self::columnTypes('combat_idempotency'),
        );
        self::assertSame(['character_id', 'idem_key'], self::primaryKey('combat_idempotency'));
        self::assertSame(['character_id' => 'int(10) unsigned', 'spawn_key' => 'varchar(64)', 'available_at' => 'datetime(3)'], self::columnTypes('character_spawn_cooldowns'));
        self::assertSame(['character_id', 'spawn_key'], self::primaryKey('character_spawn_cooldowns'));
        self::assertSame(
            ['id' => 'bigint(20) unsigned', 'account_id' => 'int(10) unsigned', 'kind' => 'varchar(32)', 'asset' => 'varchar(128)', 'viewport' => 'varchar(16)',
                'profile' => 'varchar(16)', 'build' => 'varchar(32)', 'message' => 'varchar(255)', 'created_at' => 'datetime(3)'],
            self::columnTypes('client_error_logs'),
        );
        self::assertNotNull($db->scalar("SHOW INDEX FROM combat_idempotency WHERE Column_name = 'created_at'"));
        self::assertNotNull($db->scalar("SHOW INDEX FROM client_error_logs WHERE Column_name = 'created_at'"));

        // Kaskaden: Löschen der Figur entfernt Idempotenz-, Abklingzeit- und Kampfzeilen.
        $db->run("INSERT INTO combat_idempotency VALUES (?, '00000000-0000-4000-8000-000000000000', 'combat.begin', ?, 200, '{}', UTC_TIMESTAMP(3))", [$ids[0], str_repeat('a', 64)]);
        $db->run('INSERT INTO character_spawn_cooldowns VALUES (?, ?, UTC_TIMESTAMP(3))', [$ids[0], 'arena.training']);
        $db->run('DELETE FROM characters WHERE id = ?', [$ids[0]]);
        foreach (['combat_idempotency', 'character_spawn_cooldowns', 'character_combat_state'] as $table) {
            self::assertSame(0, (int) $db->scalar("SELECT COUNT(*) FROM {$table} WHERE character_id = ?", [$ids[0]]), $table);
        }
    }

    /**
     * 0007: Up/Down/Up, Schema der Kampftabellen, Fremdschlüssel (CASCADE bzw. SET NULL) und Rückfüllung des
     * Stufe-1-Grundzaubers je Schule. Die in der Migration fest eingetragenen Schlüssel müssen den Inhaltsdateien entsprechen.
     */
    public function testCombatEngineUpDownUp(): void
    {
        $m = new Migrator(self::connection(), ARCANTIS_ROOT . '/database/migrations');
        self::assertContains('0007_combat_engine', $m->available());
        try {
            $this->verifyCombatEngine($m);
        } finally {
            $m->migrate();
        }
    }

    private const ENGINE_TABLES = ['combat_sessions', 'combat_participants', 'combat_actions', 'combat_events', 'combat_rewards',
        'character_wallet_ledger', 'character_spells', 'character_milestones'];

    private function verifyCombatEngine(Migrator $m): void
    {
        $db = self::connection();
        $later = [];
        do {
            $undone = $m->rollback();
            self::assertNotNull($undone, '0007 muss zurückrollbar sein');
            $later[] = $undone;
        } while ($undone !== '0007_combat_engine');
        $this->assertEngineSchemaAbsent();

        // Bestandsfiguren aller acht Schulen (Stand M3-A), dazu eine gelöschte.
        $accountId = $this->createAccount('kampf-bestand@arcantis.test');
        $basic = CombatContent::basicSpellKeys(ARCANTIS_ROOT . '/content');
        $ids = [];
        foreach (array_keys($basic) as $i => $school) {
            $db->run("INSERT INTO characters (account_id, name, school, appearance, map_key, created_at) VALUES (?, ?, ?, '{}', 'arcantis.plaza', UTC_TIMESTAMP(3))", [$accountId, 'Alt ' . $i, $school]);
            $ids[$school] = $db->lastId();
        }

        self::assertSame(array_reverse($later), $m->migrate());
        self::assertSame($m->available(), $m->applied());

        // Rückfüllung: jede Figur hat genau ihren Grundzauber (z. B. frost → frost.eissplitter), Quelle level1.
        self::assertSame('frost.eissplitter', $basic['frost']);
        foreach ($ids as $school => $id) {
            self::assertSame(
                [['spell_key' => $basic[$school], 'source' => 'level1']],
                $db->all('SELECT spell_key, source FROM character_spells WHERE character_id = ?', [$id]),
                $school,
            );
        }
        // Die Zuordnung der Migration entspricht den Inhaltsdateien (Grundzauber = erster Zauber mit unlock level1).
        $content = CombatContent::load(ARCANTIS_ROOT . '/content', ARCANTIS_ROOT . '/shared/data');
        $fromContent = [];
        foreach ($content->spells() as $spell) {
            if ($spell['unlock'] === 'level1') {
                $fromContent[$spell['school']] ??= $spell['key'];
            }
        }
        ksort($fromContent);
        $sorted = $basic;
        ksort($sorted);
        self::assertSame($fromContent, $sorted);
        self::assertCount(8, $sorted);

        $this->assertEngineSchema();

        // Daten anlegen, dann Down mit Daten und wieder Up (Up/Down/Up).
        $frost = $ids['frost'];
        $nature = $ids['nature'];
        $db->run(
            "INSERT INTO combat_sessions (ref, kind, arena, spawn_key, status, phase, round, state_version, seed_enc, rules_version, content_hash, state, created_at, updated_at)
             VALUES ('5f0e8a2c-1d3b-4c5a-9e7f-0a1b2c3d4e5f', 'pve', 'arena.training', 'arcantis.arena:dummy_nw', 'active', 'player', 1, 0, 'x', 1, ?, '{}', UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))",
            [str_repeat('c', 64)],
        );
        $combatId = $db->lastId();
        $db->run("INSERT INTO combat_participants (combat_id, slot, team, kind, character_id, enemy_key) VALUES (?, 0, 'players', 'character', ?, NULL), (?, 4, 'enemies', 'enemy', NULL, 'training_dummy')", [$combatId, $frost, $combatId]);
        $db->run("INSERT INTO combat_actions (combat_id, round, slot, action, card_instance, target_slot, source, created_at) VALUES (?, 1, 0, 'cast', 'c1', 4, 'player', UTC_TIMESTAMP(3))", [$combatId]);
        $db->run("INSERT INTO combat_events (combat_id, seq, round, type, payload, created_at) VALUES (?, 1, 1, 'cast', '{}', UTC_TIMESTAMP(3))", [$combatId]);
        $db->run("INSERT INTO combat_rewards (combat_id, character_id, xp, gold, unlocks, created_at) VALUES (?, ?, 10, 5, '[]', UTC_TIMESTAMP(3))", [$combatId, $frost]);
        $db->run("INSERT INTO character_wallet_ledger (character_id, delta, reason, ref, created_at) VALUES (?, 5, 'combat', ?, UTC_TIMESTAMP(3))", [$frost, 'combat:' . $combatId . ':' . $frost]);
        $db->run("INSERT INTO character_milestones (character_id, milestone_key, source, created_at) VALUES (?, 'tutorial.combat', 'combat', UTC_TIMESTAMP(3))", [$frost]);
        $db->run('UPDATE character_combat_state SET combat_id = ? WHERE character_id = ?', [$combatId, $frost]);

        // Eindeutigkeiten.
        foreach ([
            "INSERT INTO combat_actions (combat_id, round, slot, action, source, created_at) VALUES ({$combatId}, 1, 0, 'pass', 'timeout', UTC_TIMESTAMP(3))",
            "INSERT INTO combat_rewards (combat_id, character_id, xp, gold, unlocks, created_at) VALUES ({$combatId}, {$frost}, 1, 0, '[]', UTC_TIMESTAMP(3))",
            "INSERT INTO character_wallet_ledger (character_id, delta, reason, ref, created_at) VALUES ({$nature}, 1, 'combat', 'combat:{$combatId}:{$frost}', UTC_TIMESTAMP(3))",
            "INSERT INTO character_milestones (character_id, milestone_key, source, created_at) VALUES ({$frost}, 'tutorial.combat', 'x', UTC_TIMESTAMP(3))",
            "INSERT INTO character_spells (character_id, spell_key, source, unlocked_at) VALUES ({$frost}, 'frost.eissplitter', 'x', UTC_TIMESTAMP(3))",
            "INSERT INTO combat_participants (combat_id, slot, team, kind, enemy_key) VALUES ({$combatId}, 8, 'enemies', 'enemy', 'x')",
        ] as $sql) {
            try {
                $db->run($sql);
                self::fail('Muss abgelehnt werden: ' . $sql);
            } catch (\PDOException $e) {
                self::assertContains((int) ($e->errorInfo[1] ?? 0), [1062, 4025], $sql);
            }
        }

        $later = [];
        do {
            $undone = $m->rollback();
            self::assertNotNull($undone, '0007 muss mit Daten zurückrollbar sein');
            $later[] = $undone;
        } while ($undone !== '0007_combat_engine');
        $this->assertEngineSchemaAbsent();
        self::assertSame(array_reverse($later), $m->migrate());
        $this->assertEngineSchema();
        self::assertSame(1, (int) $db->scalar('SELECT COUNT(*) FROM character_spells WHERE character_id = ?', [$frost]), 'Rückfüllung erneut');

        // Fremdschlüssel: Sitzung löschen → combat_id NULL; Figur löschen → Teilnehmer SET NULL, Rest CASCADE.
        $db->run("INSERT INTO combat_sessions (ref, kind, arena, status, phase, round, state_version, seed_enc, rules_version, content_hash, state, created_at, updated_at)
             VALUES ('6f0e8a2c-1d3b-4c5a-9e7f-0a1b2c3d4e5f', 'boss', 'arena.archive', 'active', 'p1', 1, 0, 'x', 1, ?, '{}', UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))", [str_repeat('d', 64)]);
        $combatId = $db->lastId();
        $db->run('UPDATE character_combat_state SET combat_id = ? WHERE character_id = ?', [$combatId, $frost]);
        $db->run("INSERT INTO combat_participants (combat_id, slot, team, kind, character_id) VALUES (?, 0, 'players', 'character', ?)", [$combatId, $frost]);
        $db->run("INSERT INTO combat_rewards (combat_id, character_id, xp, gold, unlocks, created_at) VALUES (?, ?, 1, 0, '[]', UTC_TIMESTAMP(3))", [$combatId, $frost]);
        $db->run("INSERT INTO character_wallet_ledger (character_id, delta, reason, ref, created_at) VALUES (?, 1, 'combat', 'r1', UTC_TIMESTAMP(3))", [$frost]);
        $db->run("INSERT INTO character_milestones (character_id, milestone_key, source, created_at) VALUES (?, 'boss.forgotten_guardian.first', 'combat', UTC_TIMESTAMP(3))", [$frost]);
        $db->run('DELETE FROM characters WHERE id = ?', [$frost]);
        self::assertSame(['combat_id' => $combatId, 'slot' => 0, 'character_id' => null], $db->one('SELECT combat_id, slot, character_id FROM combat_participants WHERE combat_id = ?', [$combatId]));
        foreach (['combat_rewards', 'character_wallet_ledger', 'character_spells', 'character_milestones', 'character_combat_state'] as $table) {
            self::assertSame(0, (int) $db->scalar("SELECT COUNT(*) FROM {$table} WHERE character_id = ?", [$frost]), $table);
        }
        $db->run('UPDATE character_combat_state SET combat_id = ? WHERE character_id = ?', [$combatId, $nature]);
        $db->run('DELETE FROM combat_sessions WHERE id = ?', [$combatId]);
        self::assertNull($db->scalar('SELECT combat_id FROM character_combat_state WHERE character_id = ?', [$nature]));
        self::assertSame(0, (int) $db->scalar('SELECT COUNT(*) FROM combat_participants WHERE combat_id = ?', [$combatId]));
    }

    private const RECOVERY_FLAGS = ['engine_error', 'reward_pending'];

    /**
     * 0008 (M3-C Task 1): Up/Down/Up der Recovery-Markierungen combat_sessions.engine_error und reward_pending
     * (TINYINT(1) NOT NULL DEFAULT 0). Bestandssitzungen bekommen 0, Down entfernt beide Spalten mit Daten.
     */
    public function testCombatRecoveryFlagsUpDownUp(): void
    {
        $m = new Migrator(self::connection(), ARCANTIS_ROOT . '/database/migrations');
        self::assertContains('0008_combat_recovery_flags', $m->available());
        try {
            $this->verifyRecoveryFlags($m);
        } finally {
            $m->migrate();
        }
    }

    private function verifyRecoveryFlags(Migrator $m): void
    {
        $db = self::connection();
        $later = [];
        do {
            $undone = $m->rollback();
            self::assertNotNull($undone, '0008 muss zurückrollbar sein');
            $later[] = $undone;
        } while ($undone !== '0008_combat_recovery_flags');
        $this->assertRecoveryFlagsAbsent();

        // Bestandssitzung aus der Zeit vor 0008.
        $db->run(
            "INSERT INTO combat_sessions (ref, kind, arena, status, phase, round, state_version, seed_enc, rules_version, content_hash, state, created_at, updated_at)
             VALUES ('7f0e8a2c-1d3b-4c5a-9e7f-0a1b2c3d4e5f', 'pve', 'arena.training', 'active', 'select_action', 1, 0, 'x', 1, ?, '{}', UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))",
            [str_repeat('e', 64)],
        );
        $id = $db->lastId();

        self::assertSame(array_reverse($later), $m->migrate());
        $this->assertRecoveryFlags();
        self::assertSame(['engine_error' => 0, 'reward_pending' => 0], $db->one('SELECT engine_error, reward_pending FROM combat_sessions WHERE id = ?', [$id]));

        // Down mit gesetzten Markierungen, dann wieder Up (Up/Down/Up).
        $db->run('UPDATE combat_sessions SET engine_error = 1, reward_pending = 1 WHERE id = ?', [$id]);
        $later = [];
        do {
            $undone = $m->rollback();
            self::assertNotNull($undone, '0008 muss mit Daten zurückrollbar sein');
            $later[] = $undone;
        } while ($undone !== '0008_combat_recovery_flags');
        $this->assertRecoveryFlagsAbsent();
        self::assertSame(1, (int) $db->scalar('SELECT COUNT(*) FROM combat_sessions WHERE id = ?', [$id]), 'Sitzung bleibt erhalten');
        self::assertSame(array_reverse($later), $m->migrate());
        $this->assertRecoveryFlags();
        self::assertSame(['engine_error' => 0, 'reward_pending' => 0], $db->one('SELECT engine_error, reward_pending FROM combat_sessions WHERE id = ?', [$id]));
        $db->run('DELETE FROM combat_sessions WHERE id = ?', [$id]);
    }

    private const REWARD_PENDING_INDEX = 'ix_combat_sessions_reward_pending';

    /**
     * 0009 (M3-C Task 3, Review-Fix): Up/Down/Up des Index ix_combat_sessions_reward_pending (reward_pending, id).
     * Down entfernt nur den Index (Spalte und Daten bleiben), Up legt ihn wieder an; mit Daten in beiden Richtungen.
     */
    public function testCombatRewardPendingIndexUpDownUp(): void
    {
        $m = new Migrator(self::connection(), ARCANTIS_ROOT . '/database/migrations');
        self::assertContains('0009_combat_reward_pending_index', $m->available());
        $db = self::connection();
        $index = fn (): ?string => self::indexColumns('combat_sessions', self::REWARD_PENDING_INDEX);
        try {
            self::assertSame('reward_pending,id', $index());
            $db->run(
                "INSERT INTO combat_sessions (ref, kind, arena, status, reward_pending, phase, round, state_version, seed_enc, rules_version, content_hash, state, created_at, updated_at)
                 VALUES ('8a1f9b3d-2e4c-4d6b-8f80-1b2c3d4e5f60', 'pve', 'arena.training', 'victory', 1, 'victory', 1, 0, 'x', 1, ?, '{}', UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))",
                [str_repeat('e', 64)],
            );
            $id = $db->lastId();
            for ($round = 0; $round < 2; $round++) {
                $later = [];
                do {
                    $undone = $m->rollback();
                    self::assertNotNull($undone, '0009 muss zurückrollbar sein');
                    $later[] = $undone;
                } while ($undone !== '0009_combat_reward_pending_index');
                self::assertNull($index(), 'Index nach Down entfernt');
                self::assertSame(1, (int) $db->scalar('SELECT reward_pending FROM combat_sessions WHERE id = ?', [$id]), 'Daten bleiben');
                self::assertSame(array_reverse($later), $m->migrate());
                self::assertSame('reward_pending,id', $index());
                self::assertSame(1, (int) $db->scalar('SELECT reward_pending FROM combat_sessions WHERE id = ?', [$id]));
            }
            $db->run('DELETE FROM combat_sessions WHERE id = ?', [$id]);
        } finally {
            $m->migrate();
        }
    }

    private static function indexColumns(string $table, string $name): ?string
    {
        foreach (self::secondaryIndexes($table) as [$key, $cols]) {
            if ($key === $name) {
                return $cols;
            }
        }
        return null;
    }

    private function assertRecoveryFlagsAbsent(): void
    {
        foreach (self::RECOVERY_FLAGS as $col) {
            self::assertArrayNotHasKey($col, self::columnTypes('combat_sessions'), $col);
        }
    }

    private function assertRecoveryFlags(): void
    {
        $db = self::connection();
        foreach (self::RECOVERY_FLAGS as $col) {
            $c = $db->one("SHOW COLUMNS FROM combat_sessions WHERE Field = ?", [$col]);
            self::assertNotNull($c, $col);
            self::assertSame(['tinyint(1)', 'NO', '0'], [(string) $c['Type'], (string) $c['Null'], (string) $c['Default']], $col);
        }
    }

    private function assertEngineSchemaAbsent(): void
    {
        $db = self::connection();
        foreach (self::ENGINE_TABLES as $table) {
            self::assertNull($db->scalar('SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?', [$table]), $table);
        }
        self::assertNull($db->scalar("SHOW COLUMNS FROM character_combat_state LIKE 'combat_id'"));
    }

    private function assertEngineSchema(): void
    {
        $db = self::connection();
        self::assertSame(
            ['id' => 'bigint(20) unsigned', 'ref' => 'char(36)', 'kind' => "enum('pve','tutorial','boss')", 'arena' => 'varchar(48)', 'spawn_key' => 'varchar(64)',
                'status' => "enum('active','paused','victory','defeat','fled','aborted')", 'phase' => 'varchar(32)', 'round' => 'smallint(5) unsigned',
                'state_version' => 'int(10) unsigned', 'deadline_at' => 'datetime(3)', 'paused_at' => 'datetime(3)', 'seed_enc' => 'varchar(255)',
                'rules_version' => 'smallint(5) unsigned', 'content_hash' => 'char(64)', 'state' => 'mediumtext', 'created_at' => 'datetime(3)',
                'updated_at' => 'datetime(3)', 'ended_at' => 'datetime(3)'],
            array_diff_key(self::columnTypes('combat_sessions'), array_flip(self::RECOVERY_FLAGS)), // Spalten von 0008 prüft testCombatRecoveryFlagsUpDownUp
        );
        self::assertSame(['id'], self::primaryKey('combat_sessions'));
        self::assertSame(
            [['ix_combat_sessions_deadline', 'status,deadline_at'], ['ix_combat_sessions_paused', 'status,paused_at'], ['ix_combat_sessions_updated', 'status,updated_at'], ['uq_combat_sessions_ref', 'ref']],
            array_values(array_filter(self::secondaryIndexes('combat_sessions'), static fn (array $i): bool => $i[0] !== self::REWARD_PENDING_INDEX)), // 0009 prüft testCombatRewardPendingIndexUpDownUp
        );
        self::assertSame(
            ['combat_id' => 'bigint(20) unsigned', 'slot' => 'tinyint(3) unsigned', 'team' => "enum('players','enemies')", 'kind' => "enum('character','enemy','summon')",
                'character_id' => 'int(10) unsigned', 'enemy_key' => 'varchar(48)'],
            self::columnTypes('combat_participants'),
        );
        self::assertSame(['combat_id', 'slot'], self::primaryKey('combat_participants'));
        self::assertNotNull($db->scalar("SHOW INDEX FROM combat_participants WHERE Column_name = 'character_id'"));
        self::assertSame(
            ['combat_id' => 'bigint(20) unsigned', 'round' => 'smallint(5) unsigned', 'slot' => 'tinyint(3) unsigned', 'action' => "enum('cast','pass','flee')",
                'card_instance' => 'varchar(16)', 'target_slot' => 'tinyint(3) unsigned', 'source' => "enum('player','timeout','ai')", 'created_at' => 'datetime(3)'],
            self::columnTypes('combat_actions'),
        );
        self::assertSame(['combat_id', 'round', 'slot'], self::primaryKey('combat_actions'));
        self::assertSame(
            ['combat_id' => 'bigint(20) unsigned', 'seq' => 'int(10) unsigned', 'round' => 'smallint(5) unsigned', 'type' => 'varchar(24)', 'payload' => 'longtext', 'created_at' => 'datetime(3)'],
            self::columnTypes('combat_events'),
        );
        self::assertSame(['combat_id', 'seq'], self::primaryKey('combat_events'));
        self::assertSame(
            ['combat_id' => 'bigint(20) unsigned', 'character_id' => 'int(10) unsigned', 'xp' => 'int(10) unsigned', 'gold' => 'int(10) unsigned', 'unlocks' => 'longtext', 'created_at' => 'datetime(3)'],
            self::columnTypes('combat_rewards'),
        );
        self::assertSame(['combat_id', 'character_id'], self::primaryKey('combat_rewards'));
        self::assertSame(
            ['id' => 'bigint(20) unsigned', 'character_id' => 'int(10) unsigned', 'delta' => 'bigint(20)', 'reason' => 'varchar(32)', 'ref' => 'varchar(80)', 'created_at' => 'datetime(3)'],
            self::columnTypes('character_wallet_ledger'),
        );
        self::assertSame(['id'], self::primaryKey('character_wallet_ledger'));
        self::assertSame(['character_id' => 'int(10) unsigned', 'spell_key' => 'varchar(48)', 'source' => 'varchar(32)', 'unlocked_at' => 'datetime(3)'], self::columnTypes('character_spells'));
        self::assertSame(['character_id', 'spell_key'], self::primaryKey('character_spells'));
        self::assertSame(['character_id' => 'int(10) unsigned', 'milestone_key' => 'varchar(64)', 'source' => 'varchar(64)', 'created_at' => 'datetime(3)'], self::columnTypes('character_milestones'));
        self::assertSame(['character_id', 'milestone_key'], self::primaryKey('character_milestones'));
        self::assertSame('bigint(20) unsigned', self::columnTypes('character_combat_state')['combat_id'] ?? null);
        foreach (self::ENGINE_TABLES as $table) {
            self::assertSame(
                ['InnoDB', 'utf8mb4_unicode_ci'],
                array_values((array) $db->one('SELECT engine, table_collation FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?', [$table])),
                $table,
            );
        }
        // Fremdschlüsselregeln.
        $rules = [];
        foreach ($db->all("SELECT k.table_name AS t, k.column_name AS c, k.referenced_table_name AS r, rc.delete_rule AS d
                             FROM information_schema.key_column_usage k
                             JOIN information_schema.referential_constraints rc ON rc.constraint_schema = k.constraint_schema AND rc.constraint_name = k.constraint_name
                            WHERE k.table_schema = DATABASE() AND k.referenced_table_name IS NOT NULL
                              AND (k.table_name IN ('combat_sessions','combat_participants','combat_actions','combat_events','combat_rewards','character_wallet_ledger','character_spells','character_milestones')
                                   OR (k.table_name = 'character_combat_state' AND k.column_name = 'combat_id'))") as $r) {
            $rules[] = $r['t'] . '.' . $r['c'] . '→' . $r['r'] . ':' . $r['d'];
        }
        sort($rules);
        self::assertSame([
            'character_combat_state.combat_id→combat_sessions:SET NULL',
            'character_milestones.character_id→characters:CASCADE',
            'character_spells.character_id→characters:CASCADE',
            'character_wallet_ledger.character_id→characters:CASCADE',
            'combat_actions.combat_id→combat_sessions:CASCADE',
            'combat_events.combat_id→combat_sessions:CASCADE',
            'combat_participants.character_id→characters:SET NULL',
            'combat_participants.combat_id→combat_sessions:CASCADE',
            'combat_rewards.character_id→characters:CASCADE',
            'combat_rewards.combat_id→combat_sessions:CASCADE',
        ], $rules);
    }

    /** @return list<array{0: string, 1: string}> Nicht-primäre Indizes (Name, Spalten in Reihenfolge), ohne reine FK-Indizes */
    private static function secondaryIndexes(string $table): array
    {
        $byName = [];
        foreach (self::connection()->all("SHOW INDEX FROM {$table} WHERE Key_name <> 'PRIMARY'") as $r) {
            $byName[(string) $r['Key_name']][(int) $r['Seq_in_index']] = (string) $r['Column_name'];
        }
        $out = [];
        foreach ($byName as $name => $cols) {
            ksort($cols);
            $out[] = [$name, implode(',', $cols)];
        }
        sort($out);
        return $out;
    }

    /** @return array<string, string> */
    private static function columnTypes(string $table): array
    {
        $out = [];
        foreach (self::connection()->all("SHOW COLUMNS FROM {$table}") as $c) {
            $out[(string) $c['Field']] = (string) $c['Type'];
        }
        return $out;
    }

    /** @return list<string> */
    private static function primaryKey(string $table): array
    {
        $rows = self::connection()->all("SHOW INDEX FROM {$table} WHERE Key_name = 'PRIMARY'");
        usort($rows, static fn (array $a, array $b): int => (int) $a['Seq_in_index'] <=> (int) $b['Seq_in_index']);
        return array_map(static fn (array $r): string => (string) $r['Column_name'], $rows);
    }
}
