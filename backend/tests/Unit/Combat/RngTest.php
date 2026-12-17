<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\Engine\Rng;
use PHPUnit\Framework\TestCase;

final class RngTest extends TestCase
{
    private const SEED = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';

    public function testSameSeedSameSequence(): void
    {
        $a = Rng::fromSeed(self::SEED);
        $b = Rng::fromSeed(self::SEED);
        for ($i = 0; $i < 10000; $i++) {
            self::assertSame($a->int(1, 100), $b->int(1, 100));
        }
        self::assertSame($a->cursor(), $b->cursor());
        $c = Rng::fromSeed('ff' . substr(self::SEED, 2));
        $d = Rng::fromSeed(self::SEED);
        $same = 0;
        for ($i = 0; $i < 50; $i++) {
            $same += $c->int(1, 1000) === $d->int(1, 1000) ? 1 : 0;
        }
        self::assertLessThan(10, $same);
    }

    public function testDistributionRoughlyUniform(): void
    {
        $rng = Rng::fromSeed(self::SEED);
        $counts = array_fill(1, 100, 0);
        $n = 100000;
        for ($i = 0; $i < $n; $i++) {
            $counts[$rng->int(1, 100)]++;
        }
        $lowCount = 0;
        foreach ($counts as $v => $c) {
            self::assertGreaterThan(0, $c, "Wert $v fehlt");
            $lowCount += $v <= 50 ? $c : 0;
        }
        self::assertEqualsWithDelta(50.0, $lowCount * 100 / $n, 2.0);
        self::assertGreaterThan(600, min($counts));
        self::assertLessThan(1400, max($counts));
    }

    public function testCursorContinuation(): void
    {
        $full = Rng::fromSeed(self::SEED);
        $part = Rng::fromSeed(self::SEED);
        $expected = [];
        for ($i = 0; $i < 300; $i++) {
            $expected[] = $full->int(0, 999);
        }
        $got = [];
        for ($i = 0; $i < 123; $i++) {
            $got[] = $part->int(0, 999);
        }
        $resumed = Rng::fromSeed(self::SEED, $part->cursor());
        for ($i = 123; $i < 300; $i++) {
            $got[] = $resumed->int(0, 999);
        }
        self::assertSame($expected, $got);
        self::assertSame($full->cursor(), $resumed->cursor());
    }

    public function testRangeBoundsAndSingleValue(): void
    {
        $rng = Rng::fromSeed(self::SEED);
        for ($i = 0; $i < 500; $i++) {
            $v = $rng->int(-3, 3);
            self::assertGreaterThanOrEqual(-3, $v);
            self::assertLessThanOrEqual(3, $v);
        }
        $before = $rng->cursor();
        self::assertSame(7, $rng->int(7, 7));
        self::assertSame($before, $rng->cursor());
    }

    public function testChanceExtremes(): void
    {
        $rng = Rng::fromSeed(self::SEED);
        for ($i = 0; $i < 200; $i++) {
            self::assertFalse($rng->chance(0));
            self::assertTrue($rng->chance(100));
        }
        self::assertSame(400, $rng->cursor());
    }

    public function testShuffleIsDeterministicPermutation(): void
    {
        $list = range(1, 20);
        $a = Rng::fromSeed(self::SEED)->shuffle($list);
        $b = Rng::fromSeed(self::SEED)->shuffle($list);
        self::assertSame($a, $b);
        self::assertNotSame($list, $a);
        $sorted = $a;
        sort($sorted);
        self::assertSame($list, $sorted);
    }

    public function testInvalidSeedRejected(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        Rng::fromSeed('xyz');
    }
}
