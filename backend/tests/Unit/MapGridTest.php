<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit;

use Arcantis\Domain\World\ContentRepository;
use Arcantis\Domain\World\MapGrid;
use PHPUnit\Framework\TestCase;

/** Karten mit Prop-Objekten (Sprite über mehreren Feldern) müssen dieselbe Kollision liefern wie ohne. */
final class MapGridTest extends TestCase
{
    /** @return array<string, array{string}> */
    public static function maps(): array
    {
        $out = [];
        foreach (glob(dirname(__DIR__, 3) . '/content/maps/*.json') ?: [] as $file) {
            $out[basename($file)] = [$file];
        }
        return $out;
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('maps')]
    public function testPropObjectsDoNotChangeCollision(string $file): void
    {
        /** @var array<string, mixed> $json */
        $json = json_decode((string) file_get_contents($file), true, 512, JSON_THROW_ON_ERROR);
        $with = MapGrid::fromTiled($json);

        $stripped = $json;
        $props = 0;
        foreach ($stripped['layers'] as $i => $layer) {
            if (($layer['type'] ?? '') !== 'objectgroup') {
                continue;
            }
            $kept = [];
            foreach ($layer['objects'] as $obj) {
                if (($obj['type'] ?? '') === 'prop') {
                    $props++;
                    continue;
                }
                $kept[] = $obj;
            }
            $stripped['layers'][$i]['objects'] = $kept;
        }
        self::assertGreaterThan(0, $props, 'jede Karte hat mindestens ein Prop');
        $without = MapGrid::fromTiled($stripped);

        self::assertSame(array_keys($without->portals), array_keys($with->portals));
        self::assertSame(array_keys($without->spawns), array_keys($with->spawns));
        for ($y = 0; $y < $with->height; $y++) {
            for ($x = 0; $x < $with->width; $x++) {
                self::assertSame($without->isWalkable($x + 0.5, $y + 0.5), $with->isWalkable($x + 0.5, $y + 0.5), "Feld $x,$y");
            }
        }
    }

    /** Kampfzonen (Rechteck) und Gegner-Startpunkte (Punkt) werden aus den Tiled-Objekten gelesen. */
    public function testCombatZonesAndEnemySpawnsAreParsed(): void
    {
        $prop = static fn (string $name, string $type, mixed $value): array => ['name' => $name, 'type' => $type, 'value' => $value];
        $json = [
            'orientation' => 'isometric', 'width' => 4, 'height' => 4, 'tileheight' => 32,
            'properties' => [$prop('key', 'string', 'test.map'), $prop('name', 'string', 'Test')],
            'tilesets' => [['firstgid' => 1, 'tiles' => [['id' => 0, 'properties' => [$prop('walkable', 'bool', true)]]]]],
            'layers' => [
                ['name' => 'ground', 'type' => 'tilelayer', 'data' => array_fill(0, 16, 1)],
                ['name' => 'objects', 'type' => 'objectgroup', 'objects' => [
                    ['name' => 'zone', 'type' => 'combat_zone', 'x' => 32, 'y' => 64, 'width' => 64, 'height' => 32,
                        'properties' => [$prop('zoneKey', 'string', 'test.zone'), $prop('minLevel', 'int', 3), $prop('enemyGroup', 'string', 'wisps')]],
                    ['name' => 'wisp_1', 'type' => 'enemy_spawn', 'x' => 48, 'y' => 80, 'width' => 0, 'height' => 0,
                        'properties' => [$prop('enemyKey', 'string', 'wisp'), $prop('zoneKey', 'string', 'test.zone')]],
                ]],
            ],
        ];
        $map = MapGrid::fromTiled($json);
        self::assertSame(['test.zone' => ['x' => 1.0, 'y' => 2.0, 'w' => 2.0, 'h' => 1.0, 'minLevel' => 3, 'enemyGroup' => 'wisps', 'requiresFlag' => null]], $map->combatZones);
        self::assertSame(['wisp_1' => ['x' => 1.5, 'y' => 2.5, 'enemyKey' => 'wisp', 'zoneKey' => 'test.zone', 'requiresFlag' => null, 'cooldownSeconds' => 60]], $map->enemySpawns);

        // Spawn-Lookup über den globalen Schlüssel <Karte>:<Name>.
        self::assertSame('test.map:wisp_1', $map->spawnKey('wisp_1'));
        self::assertSame(['key' => 'test.map:wisp_1', 'name' => 'wisp_1', 'x' => 1.5, 'y' => 2.5, 'enemyKey' => 'wisp', 'zoneKey' => 'test.zone',
            'requiresFlag' => null, 'cooldownSeconds' => 60], $map->enemySpawn('test.map:wisp_1'));
        self::assertNull($map->enemySpawn('other.map:wisp_1'));
        self::assertNull($map->enemySpawn('test.map:nobody'));
        self::assertNull($map->enemySpawn('wisp_1'));
        self::assertSame(['map' => 'test.map', 'name' => 'wisp_1'], MapGrid::parseSpawnKey('test.map:wisp_1'));
        self::assertNull(MapGrid::parseSpawnKey(''));
        self::assertNull(MapGrid::parseSpawnKey('test.map:' . str_repeat('a', 60)));
        self::assertNull(MapGrid::parseSpawnKey('a:b:c'));
    }

    /** Optionales requiresFlag an Kampfzone und Gegner-Startpunkt wird gelesen. */
    public function testZoneAndSpawnRequiresFlagAreParsed(): void
    {
        $prop = static fn (string $name, string $type, mixed $value): array => ['name' => $name, 'type' => $type, 'value' => $value];
        $map = MapGrid::fromTiled([
            'orientation' => 'isometric', 'width' => 4, 'height' => 4, 'tileheight' => 32,
            'properties' => [$prop('key', 'string', 'test.map'), $prop('name', 'string', 'Test')],
            'tilesets' => [['firstgid' => 1, 'tiles' => [['id' => 0, 'properties' => [$prop('walkable', 'bool', true)]]]]],
            'layers' => [
                ['name' => 'ground', 'type' => 'tilelayer', 'data' => array_fill(0, 16, 1)],
                ['name' => 'objects', 'type' => 'objectgroup', 'objects' => [
                    ['name' => 'zone', 'type' => 'combat_zone', 'x' => 0, 'y' => 0, 'width' => 128, 'height' => 128,
                        'properties' => [$prop('zoneKey', 'string', 'gated.zone'), $prop('requiresFlag', 'string', 'quest.gate')]],
                    ['name' => 'boss', 'type' => 'enemy_spawn', 'x' => 48, 'y' => 48, 'width' => 0, 'height' => 0,
                        'properties' => [$prop('enemyKey', 'string', 'warden'), $prop('zoneKey', 'string', 'gated.zone'),
                            $prop('requiresFlag', 'string', 'quest.inner'), $prop('cooldownSeconds', 'int', 600)]],
                ]],
            ],
        ]);
        self::assertSame('quest.gate', $map->combatZones['gated.zone']['requiresFlag']);
        self::assertSame(1, $map->combatZones['gated.zone']['minLevel']);
        self::assertSame('quest.inner', $map->enemySpawns['boss']['requiresFlag']);
        self::assertSame(600, $map->enemySpawns['boss']['cooldownSeconds']);
    }

    /** Optionale Spawn-Eigenschaften requiresFlag und cooldownSeconds (Trainingspuppen: 0). */
    public function testArenaDummiesHaveNoCooldown(): void
    {
        $arena = (new ContentRepository())->map('arcantis.arena');
        self::assertNotNull($arena);
        foreach ($arena->enemySpawns as $name => $s) {
            self::assertSame(0, $s['cooldownSeconds'], $name);
            self::assertNull($s['requiresFlag'], $name);
        }
    }

    /** Trainingsarena: Zone arena.training mit Übungspuppen; jeder Spawn gehört zu einer Zone seiner Karte und liegt darin. */
    public function testArenaHasTrainingZoneWithDummies(): void
    {
        $repo = new \Arcantis\Domain\World\ContentRepository();
        $arena = $repo->map('arcantis.arena');
        self::assertNotNull($arena);
        $zone = $arena->combatZones['arena.training'] ?? null;
        self::assertNotNull($zone);
        self::assertSame(1, $zone['minLevel']);
        self::assertSame('training_dummies', $zone['enemyGroup']);
        $dummies = array_filter($arena->enemySpawns, static fn (array $s): bool => $s['zoneKey'] === 'arena.training');
        self::assertGreaterThanOrEqual(3, count($dummies));
        foreach ($dummies as $s) {
            self::assertSame('training_dummy', $s['enemyKey']);
        }
        foreach (self::maps() as [$file]) {
            $map = $repo->map(basename($file, '.json'));
            self::assertNotNull($map);
            foreach ($map->enemySpawns as $name => $s) {
                $z = $map->combatZones[$s['zoneKey']] ?? null;
                self::assertNotNull($z, "$name → {$s['zoneKey']}");
                self::assertTrue($s['x'] >= $z['x'] && $s['x'] <= $z['x'] + $z['w'] && $s['y'] >= $z['y'] && $s['y'] <= $z['y'] + $z['h'], "$name liegt in der Zone");
                // Puppen stehen auf einem eigenen Block (nicht begehbar), damit niemand hindurchläuft.
                self::assertFalse($map->isWalkable($s['x'], $s['y']), "$name blockiert");
            }
        }
    }
}
