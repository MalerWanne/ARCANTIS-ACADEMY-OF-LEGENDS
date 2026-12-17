<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit;

use Arcantis\Domain\Combat\ChallengeRules;
use Arcantis\Domain\World\MapGrid;
use Arcantis\Kernel\HttpException;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * Zonenprüfung beim Herausfordern (M3-A, Spec 6.3): je Fehlercode ein Fall, dazu die Grenzen (2,2 Kacheln inklusive).
 */
final class ChallengeRulesTest extends TestCase
{
    private const CHAR = ['id' => 7, 'level' => 3];

    private static function map(): MapGrid
    {
        $prop = static fn (string $name, string $type, mixed $value): array => ['name' => $name, 'type' => $type, 'value' => $value];
        return MapGrid::fromTiled([
            'orientation' => 'isometric', 'width' => 20, 'height' => 20, 'tileheight' => 32,
            'properties' => [$prop('key', 'string', 'test.map'), $prop('name', 'string', 'Test')],
            'tilesets' => [['firstgid' => 1, 'tiles' => [['id' => 0, 'properties' => [$prop('walkable', 'bool', true)]]]]],
            'layers' => [
                ['name' => 'ground', 'type' => 'tilelayer', 'data' => array_fill(0, 400, 1)],
                ['name' => 'objects', 'type' => 'objectgroup', 'objects' => [
                    ['name' => 'zone', 'type' => 'combat_zone', 'x' => 64, 'y' => 64, 'width' => 320, 'height' => 320,
                        'properties' => [$prop('zoneKey', 'string', 'test.zone'), $prop('minLevel', 'int', 3), $prop('enemyGroup', 'string', 'wisps')]],
                    ['name' => 'wisp_1', 'type' => 'enemy_spawn', 'x' => 176, 'y' => 176, 'width' => 0, 'height' => 0,
                        'properties' => [$prop('enemyKey', 'string', 'wisp'), $prop('zoneKey', 'string', 'test.zone')]],
                    ['name' => 'warden', 'type' => 'enemy_spawn', 'x' => 272, 'y' => 176, 'width' => 0, 'height' => 0,
                        'properties' => [$prop('enemyKey', 'string', 'warden'), $prop('zoneKey', 'string', 'test.zone'),
                            $prop('requiresFlag', 'string', 'tutorial.combat_done'), $prop('cooldownSeconds', 'int', 600)]],
                    ['name' => 'gate', 'type' => 'combat_zone', 'x' => 416, 'y' => 64, 'width' => 192, 'height' => 320,
                        'properties' => [$prop('zoneKey', 'string', 'gated.zone'), $prop('minLevel', 'int', 1), $prop('enemyGroup', 'string', 'wisps'),
                            $prop('requiresFlag', 'string', 'quest.gate')]],
                    ['name' => 'gated_open', 'type' => 'enemy_spawn', 'x' => 496, 'y' => 176, 'width' => 0, 'height' => 0,
                        'properties' => [$prop('enemyKey', 'string', 'wisp'), $prop('zoneKey', 'string', 'gated.zone')]],
                    ['name' => 'gated_both', 'type' => 'enemy_spawn', 'x' => 560, 'y' => 176, 'width' => 0, 'height' => 0,
                        'properties' => [$prop('enemyKey', 'string', 'wisp'), $prop('zoneKey', 'string', 'gated.zone'), $prop('requiresFlag', 'string', 'quest.inner')]],
                    ['name' => 'stray', 'type' => 'enemy_spawn', 'x' => 496, 'y' => 496, 'width' => 0, 'height' => 0,
                        'properties' => [$prop('enemyKey', 'string', 'wisp'), $prop('zoneKey', 'string', 'missing.zone')]],
                ]],
            ],
        ]);
    }

    /** @return array{map: string, x: float, y: float} */
    private static function pos(float $x, float $y, string $map = 'test.map'): array
    {
        return ['map' => $map, 'x' => $x, 'y' => $y];
    }

    private static function now(): \DateTimeImmutable
    {
        return new \DateTimeImmutable('2026-12-17 12:00:00.000', new \DateTimeZone('UTC'));
    }

    /**
     * @param array{id: int, level: int} $char
     * @param array{map: string, x: float, y: float} $pos
     * @param list<string> $flags
     * @return array{status: int, code: string, details: array<string, mixed>}
     */
    private static function reject(array $char, array $pos, array $flags, string $spawnKey, ?\DateTimeImmutable $cooldownUntil = null): array
    {
        try {
            ChallengeRules::check($char, $pos, $flags, self::map(), $spawnKey, $cooldownUntil, self::now());
        } catch (HttpException $e) {
            return ['status' => $e->status, 'code' => $e->errorCode, 'details' => $e->details];
        }
        self::fail('Erwartete Ablehnung blieb aus.');
    }

    public function testExactly22TilesIsInRangeAndReturnsSpawnAndZone(): void
    {
        $result = ChallengeRules::check(self::CHAR, self::pos(5.5 + 2.2, 5.5), [], self::map(), 'test.map:wisp_1', null, self::now());
        self::assertSame('test.map:wisp_1', $result['spawn']['key']);
        self::assertSame('wisp', $result['spawn']['enemyKey']);
        self::assertSame(60, $result['spawn']['cooldownSeconds']);
        self::assertSame('test.zone', $result['zone']['key']);
        self::assertSame(3, $result['zone']['minLevel']);
        self::assertNull($result['zone']['requiresFlag']);
    }

    public function testDiagonalDistanceCounts(): void
    {
        // 1,5 / 1,5 diagonal = 2,12 Kacheln → noch in Reichweite.
        $result = ChallengeRules::check(self::CHAR, self::pos(7.0, 7.0), [], self::map(), 'test.map:wisp_1', null, self::now());
        self::assertSame('wisp_1', $result['spawn']['name']);
    }

    public function test221TilesIsTooFar(): void
    {
        self::assertSame(['status' => 409, 'code' => 'too_far'], array_slice(self::reject(self::CHAR, self::pos(5.5 + 2.21, 5.5), [], 'test.map:wisp_1'), 0, 2));
    }

    public function testSpawnOnOtherMapIsWrongMap(): void
    {
        $r = self::reject(self::CHAR, self::pos(5.5, 5.5, 'arcantis.plaza'), [], 'test.map:wisp_1');
        self::assertSame([409, 'wrong_map'], [$r['status'], $r['code']]);
    }

    /** @return array<string, array{string}> */
    public static function unknownKeys(): array
    {
        return [
            'leer' => [''],
            'überlang' => [str_repeat('a', 200)],
            'unbekannter Name' => ['test.map:nobody'],
            'fremde Karte' => ['arcantis.arena:wisp_1'],
            'ohne Karte' => ['wisp_1'],
            'Spawn ohne Zone' => ['test.map:stray'],
            'Großbuchstaben' => ['test.map:WISP_1'],
        ];
    }

    #[DataProvider('unknownKeys')]
    public function testUnknownSpawnIs404(string $key): void
    {
        $r = self::reject(self::CHAR, self::pos(5.5, 5.5), [], $key);
        self::assertSame([404, 'unknown_spawn'], [$r['status'], $r['code']]);
    }

    public function testLevelBelowZoneMinimumIsRejected(): void
    {
        $r = self::reject(['id' => 7, 'level' => 2], self::pos(5.5, 6.5), [], 'test.map:wisp_1');
        self::assertSame([403, 'level_too_low'], [$r['status'], $r['code']]);
    }

    public function testMissingRequiredFlagIsLocked(): void
    {
        $r = self::reject(self::CHAR, self::pos(8.5, 6.5), ['arrival_seen'], 'test.map:warden');
        self::assertSame([403, 'locked'], [$r['status'], $r['code']]);
        $ok = ChallengeRules::check(self::CHAR, self::pos(8.5, 6.5), ['tutorial.combat_done'], self::map(), 'test.map:warden', null, self::now());
        self::assertSame(600, $ok['spawn']['cooldownSeconds']);
        self::assertSame('tutorial.combat_done', $ok['spawn']['requiresFlag']);
    }

    public function testMissingZoneFlagIsLocked(): void
    {
        $r = self::reject(self::CHAR, self::pos(15.5, 6.5), ['quest.inner'], 'test.map:gated_open');
        self::assertSame([403, 'locked'], [$r['status'], $r['code']]);
        $ok = ChallengeRules::check(self::CHAR, self::pos(15.5, 6.5), ['quest.gate'], self::map(), 'test.map:gated_open', null, self::now());
        self::assertSame('quest.gate', $ok['zone']['requiresFlag']);
    }

    public function testZoneFlagPresentButSpawnFlagMissingIsLocked(): void
    {
        $r = self::reject(self::CHAR, self::pos(17.5, 6.5), ['quest.gate'], 'test.map:gated_both');
        self::assertSame([403, 'locked'], [$r['status'], $r['code']]);
    }

    public function testZoneAndSpawnFlagsPresentAllowChallenge(): void
    {
        $ok = ChallengeRules::check(self::CHAR, self::pos(17.5, 6.5), ['quest.gate', 'quest.inner'], self::map(), 'test.map:gated_both', null, self::now());
        self::assertSame(['quest.gate', 'quest.inner'], [$ok['zone']['requiresFlag'], $ok['spawn']['requiresFlag']]);
    }

    public function testCooldownIn30SecondsReportsRetryAfter(): void
    {
        $r = self::reject(self::CHAR, self::pos(5.5, 6.5), [], 'test.map:wisp_1', self::now()->modify('+30 seconds'));
        self::assertSame([409, 'cooldown', ['retryAfter' => 30]], [$r['status'], $r['code'], $r['details']]);
    }

    public function testPartialSecondCooldownRoundsUp(): void
    {
        $r = self::reject(self::CHAR, self::pos(5.5, 6.5), [], 'test.map:wisp_1', self::now()->modify('+250 milliseconds'));
        self::assertSame(['retryAfter' => 1], $r['details']);
    }

    public function testExpiredCooldownAllowsChallenge(): void
    {
        $result = ChallengeRules::check(self::CHAR, self::pos(5.5, 6.5), [], self::map(), 'test.map:wisp_1', self::now(), self::now());
        self::assertSame('wisp_1', $result['spawn']['name']);
    }
}
