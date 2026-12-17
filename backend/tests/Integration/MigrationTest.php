<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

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
