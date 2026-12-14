<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit;

use Arcantis\Domain\Character\CharacterStats;
use Arcantis\Domain\Content\SharedData;
use PHPUnit\Framework\TestCase;

final class CharacterStatsTest extends TestCase
{
    public function testLevelOneFrostHasBaseValues(): void
    {
        $school = SharedData::load('stats')['schools']['frost'];
        $s = CharacterStats::for(1, 0, 'frost');
        self::assertSame($school['hpBase'], $s['hpMax']);
        self::assertSame($s['hpMax'], $s['hp']);
        self::assertSame($school['manaBase'], $s['manaMax']);
        self::assertSame($s['manaMax'], $s['mana']);
        self::assertSame(0, $s['xpLevelStart']);
        self::assertSame(SharedData::load('stats')['xpCurve'][1], $s['xpNext']);
    }

    public function testLevelTwentyAddsNineteenGrowthSteps(): void
    {
        $school = SharedData::load('stats')['schools']['inferno'];
        $curve = SharedData::load('stats')['xpCurve'];
        $s = CharacterStats::for(20, 99999, 'inferno');
        self::assertSame($school['hpBase'] + 19 * $school['hpPerLevel'], $s['hpMax']);
        self::assertSame($school['manaBase'] + 19 * $school['manaPerLevel'], $s['manaMax']);
        self::assertSame($curve[19], $s['xpLevelStart']);
        self::assertSame($s['xpLevelStart'], $s['xpNext']);
    }

    public function testXpNextIsCurveEntryForLevel(): void
    {
        $curve = SharedData::load('stats')['xpCurve'];
        $s = CharacterStats::for(5, 10, 'nature');
        self::assertSame($curve[4], $s['xpLevelStart']);
        self::assertSame($curve[5], $s['xpNext']);
        self::assertSame(10, $s['xp']);
    }

    public function testCurveIsStrictlyIncreasingWithTwentyEntriesFromZero(): void
    {
        $curve = SharedData::load('stats')['xpCurve'];
        self::assertCount(20, $curve);
        self::assertSame(0, $curve[0]);
        for ($i = 1; $i < 20; $i++) {
            self::assertGreaterThan($curve[$i - 1], $curve[$i]);
        }
    }

    public function testAllSchoolsDefinedAndLevelClamped(): void
    {
        foreach (SharedData::schoolKeys() as $key) {
            self::assertGreaterThan(0, CharacterStats::for(1, 0, $key)['hpMax']);
        }
        self::assertSame(CharacterStats::for(20, 0, 'frost')['hpMax'], CharacterStats::for(99, 0, 'frost')['hpMax']);
        self::assertSame(CharacterStats::for(1, 0, 'frost')['hpMax'], CharacterStats::for(0, 0, 'frost')['hpMax']);
    }
}
