<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\Engine\Formulas;
use Arcantis\Domain\Combat\Engine\Rng;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class FormulasTest extends TestCase
{
    private const CIRCLE = [
        'ring' => ['inferno', 'frost', 'tempest', 'nature', 'umbra', 'astral', 'chronos', 'celestial'],
        'bonus' => 15,
    ];

    /** @return array<string, array{int,int,int,int,int}> */
    public static function damageCases(): array
    {
        return [
            'plain' => [100, 0, 0, 0, 100],
            'bonus 50' => [100, 50, 0, 0, 150],
            'bonus 200 caps at 150' => [100, 200, 0, 0, 250],
            'resist 80 acts as 60' => [100, 0, 80, 0, 40],
            'penetration reduces' => [100, 0, 40, 20, 80],
            'penetration above resist' => [100, 0, 10, 30, 100],
            'floor after each factor' => [33, 15, 20, 0, 29],
            'zero base' => [0, 50, 0, 0, 0],
            'negative bonus floor' => [100, -300, 0, 0, 0],
        ];
    }

    #[DataProvider('damageCases')]
    public function testDamage(int $base, int $bonus, int $res, int $pen, int $expected): void
    {
        self::assertSame($expected, Formulas::damage($base, $bonus, $res, $pen));
    }

    public function testHeal(): void
    {
        self::assertSame(100, Formulas::heal(100, 0, 0));
        self::assertSame(124, Formulas::heal(100, 0, 24));
        self::assertSame(200, Formulas::heal(100, 500, 0));
        self::assertSame(133, Formulas::heal(100, 25, 8));
        self::assertSame(0, Formulas::heal(-5, 10, 10));
    }

    public function testHitRollCapsAccuracy(): void
    {
        $seed = str_repeat('ab', 16);
        $hits0 = $hits130 = 0;
        $r0 = Rng::fromSeed($seed);
        $r130 = Rng::fromSeed($seed);
        for ($i = 0; $i < 4000; $i++) {
            $hits0 += Formulas::hitRoll($r0, 0, 0) ? 1 : 0;
            self::assertTrue(Formulas::hitRoll($r130, 130, 0));
        }
        self::assertEqualsWithDelta(5.0, $hits0 * 100 / 4000, 1.5);
        self::assertSame($r0->cursor(), $r130->cursor());
        // Stat addiert sich
        $a = Rng::fromSeed($seed);
        $same = Rng::fromSeed($seed);
        for ($i = 0; $i < 200; $i++) {
            self::assertSame(Formulas::hitRoll($a, 80, 10), Formulas::hitRoll($same, 90, 0));
        }
    }

    public function testCritRollCapsAndBlock(): void
    {
        $seed = str_repeat('cd', 16);
        $capped = Rng::fromSeed($seed);
        $fifty = Rng::fromSeed($seed);
        for ($i = 0; $i < 500; $i++) {
            self::assertSame(Formulas::critRoll($fifty, 50, 0), Formulas::critRoll($capped, 70, 0));
        }
        $blocked = Rng::fromSeed($seed);
        for ($i = 0; $i < 200; $i++) {
            self::assertFalse(Formulas::critRoll($blocked, 30, 30));
        }
        $n = 5000;
        $rng = Rng::fromSeed($seed);
        $crits = 0;
        for ($i = 0; $i < $n; $i++) {
            $crits += Formulas::critRoll($rng, 70, 0) ? 1 : 0;
        }
        self::assertEqualsWithDelta(50.0, $crits * 100 / $n, 3.0);
        self::assertSame(150, Formulas::crit(100));
        self::assertSame(1, Formulas::crit(1));
    }

    public function testCircle(): void
    {
        self::assertSame(15, Formulas::circle('inferno', 'frost', self::CIRCLE));
        self::assertSame(-15, Formulas::circle('frost', 'inferno', self::CIRCLE));
        self::assertSame(0, Formulas::circle('inferno', 'tempest', self::CIRCLE));
        self::assertSame(15, Formulas::circle('celestial', 'inferno', self::CIRCLE), 'Ring schließt sich');
        self::assertSame(-15, Formulas::circle('inferno', 'celestial', self::CIRCLE));
        self::assertSame(0, Formulas::circle('inferno', 'inferno', self::CIRCLE));
        self::assertSame(0, Formulas::circle('neutral', 'frost', self::CIRCLE));
    }

    /**
     * M3-C Task 6 (hebt Ruling 48 auf): Der Kreis zählt je Paarung Charakter ↔ Gegner genau einmal – auf den Schaden
     * des Charakters. Ein elementarer Gegnerangriff trägt seine Schule (Resistenz, Resonanz), aber keinen Kreis.
     * Vorher: Inferno-Charakter gegen Frostling +15 auf den eigenen Schaden und −15 auf den Frostangriff = doppelt.
     */
    public function testCircleModifierAppliedOnce(): void
    {
        // Charakter greift an: ±15 wie bisher
        self::assertSame(15, Formulas::circleOnce('inferno', 'frost', false, self::CIRCLE));
        self::assertSame(-15, Formulas::circleOnce('frost', 'inferno', false, self::CIRCLE));
        // Gegner greift elementar an: kein zweiter Kreis in Gegenrichtung
        self::assertSame(0, Formulas::circleOnce('frost', 'inferno', true, self::CIRCLE));
        self::assertSame(0, Formulas::circleOnce('inferno', 'frost', true, self::CIRCLE));
        // Je Paarung (beide Richtungen zusammen) genau einmal ±15
        foreach (self::CIRCLE['ring'] as $player) {
            foreach (self::CIRCLE['ring'] as $enemy) {
                $total = abs(Formulas::circleOnce($player, $enemy, false, self::CIRCLE))
                    + abs(Formulas::circleOnce($enemy, $player, true, self::CIRCLE));
                self::assertSame(abs(Formulas::circle($player, $enemy, self::CIRCLE)), $total, "$player ↔ $enemy");
            }
        }
    }

    public function testCircleUsesRealConfig(): void
    {
        $cfg = json_decode((string) file_get_contents(dirname(__DIR__, 4) . '/shared/data/combat.json'), true, 16, JSON_THROW_ON_ERROR);
        self::assertSame(self::CIRCLE, $cfg['circle']);
    }
}
