<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\Sim\Simulator;
use Arcantis\Tests\Support\EngineFixture;
use PHPUnit\Framework\TestCase;

/**
 * PvE-Zielwerte (Spec 9.7, Plan Task 13) mit `sim:combat`-Methode (Simulator + SimplePlayerPolicy, reine Engine):
 * je Schule × jeder der 8 Standardgegner und Boss, RUNS Läufe mit festen Seeds (Simulator::seedHex(SEED, …)).
 * - Standardgegner: Siegquote je Schule 75–95 % (Trainingspuppe ≥ 95 %), Ø 3–7 Runden.
 * - Boss (Stufe 3): Siegquote je Schule 35–65 %, Ø 8–14 Runden.
 * - „Ø Runden“ ist der Mittelwert über alle Schulen je Gegner (BALANCING.md „Simulation M3“: Tempest beendet
 *   Kämpfe schnell, Nature langsam – je Paarung gilt nur die Plausibilitätsgrenze PAIR_ROUNDS bzw. BOSS_PAIR_ROUNDS).
 * - Spanne beste–schlechteste Schule je Gegner ≤ 15 Prozentpunkte.
 * - Kampftutorial: jede Schule gewinnt jeden Lauf, Ø ≤ TUTORIAL_MAX_ROUNDS Runden.
 * - Schule gegen Schule (58-%-Grenze, BALANCING §5) wird nur informativ ausgegeben (Spec 9.7: PvP ab M9).
 * Laufzeit ≈ 40 s (Messung in BALANCING.md §9 „Simulation M3“); damit unter der 120-s-Grenze im Standardlauf.
 */
final class BalanceTargetsTest extends TestCase
{
    private const RUNS = 500;
    private const SEED = 1;
    private const MAX_SPAN = 15.0;
    private const TUTORIAL_MAX_ROUNDS = 12.0;
    /** Plausibilitätsgrenzen je einzelner Paarung (Runden) */
    private const PAIR_ROUNDS = [1.5, 12.0];
    private const BOSS_PAIR_ROUNDS = [6.0, 16.0];

    /** @var array<string, array<string, array<string, mixed>>> Ergebnisse je Gegner und Schule */
    private static array $results = [];

    /** @return array<string, array<string, array<string, mixed>>> */
    private static function results(): array
    {
        if (self::$results === []) {
            $sim = new Simulator(EngineFixture::content());
            foreach ([...$sim->enemies(), Simulator::TUTORIAL] as $enemy) {
                foreach ($sim->schools() as $school) {
                    self::$results[$enemy][$school] = $sim->pairing($school, $enemy, self::RUNS, self::SEED);
                }
            }
        }
        return self::$results;
    }

    public function testStandardEnemiesWithinTargets(): void
    {
        $fails = [];
        foreach (self::results() as $enemy => $bySchool) {
            if ($enemy === 'forgotten_guardian' || $enemy === Simulator::TUTORIAL) {
                continue;
            }
            $dummy = $enemy === 'training_dummy';
            foreach ($bySchool as $school => $r) {
                $okRate = $dummy ? $r['winRate'] >= 95 : $r['winRate'] >= 75 && $r['winRate'] <= 95;
                if (!$okRate || $r['avgRounds'] < self::PAIR_ROUNDS[0] || $r['avgRounds'] > self::PAIR_ROUNDS[1]) {
                    $fails[] = sprintf('%s/%s: %.1f %% in Ø %.2f Runden', $enemy, $school, $r['winRate'], $r['avgRounds']);
                }
            }
            $rounds = self::meanRounds($bySchool);
            if ($rounds < 3 || $rounds > 7) {
                $fails[] = sprintf('%s: Ø %.2f Runden über alle Schulen', $enemy, $rounds);
            }
        }
        self::assertSame([], $fails, self::table());
    }

    public function testBossWithinTargets(): void
    {
        $fails = [];
        $boss = self::results()['forgotten_guardian'];
        foreach ($boss as $school => $r) {
            if ($r['winRate'] < 35 || $r['winRate'] > 65
                || $r['avgRounds'] < self::BOSS_PAIR_ROUNDS[0] || $r['avgRounds'] > self::BOSS_PAIR_ROUNDS[1]) {
                $fails[] = sprintf('%s: %.1f %% in Ø %.2f Runden', $school, $r['winRate'], $r['avgRounds']);
            }
        }
        $rounds = self::meanRounds($boss);
        if ($rounds < 8 || $rounds > 14) {
            $fails[] = sprintf('Boss: Ø %.2f Runden über alle Schulen', $rounds);
        }
        self::assertSame([], $fails, self::table());
    }

    /** @param array<string, array<string, mixed>> $bySchool */
    private static function meanRounds(array $bySchool): float
    {
        $rounds = array_map(static fn (array $r): float => (float) $r['avgRounds'], $bySchool);
        return array_sum($rounds) / count($rounds);
    }

    public function testSpanBetweenSchoolsPerEnemy(): void
    {
        $fails = [];
        foreach (self::results() as $enemy => $bySchool) {
            $rates = array_column($bySchool, 'winRate');
            $span = max($rates) - min($rates);
            if ($span > self::MAX_SPAN) {
                $fails[] = sprintf('%s: Spanne %.1f Prozentpunkte', $enemy, $span);
            }
        }
        self::assertSame([], $fails, self::table());
    }

    public function testEverySchoolCompletesTheTutorial(): void
    {
        foreach (self::results()[Simulator::TUTORIAL] as $school => $r) {
            self::assertSame(self::RUNS, $r['wins'], $school . "\n" . self::table());
            self::assertLessThanOrEqual(self::TUTORIAL_MAX_ROUNDS, $r['avgRounds'], $school . "\n" . self::table());
        }
    }

    public function testNoFightStalls(): void
    {
        foreach (self::results() as $enemy => $bySchool) {
            foreach ($bySchool as $school => $r) {
                self::assertSame(0, $r['stalled'], "$enemy/$school\n" . self::table());
            }
        }
    }

    /** Spiegel Schule gegen Schule: nur informativ (keine Zusicherung), Ausgabe mit ARCANTIS_SIM_REPORT=1. */
    public function testSchoolVersusSchoolIsInformational(): void
    {
        $sim = new Simulator(EngineFixture::content());
        $line = [];
        foreach ($sim->schools() as $school) {
            $rate = $sim->duel($school, $school, 40, self::SEED);
            self::assertGreaterThanOrEqual(0.0, $rate);
            $line[] = sprintf('%s %.0f %%', $school, $rate);
        }
        if (getenv('ARCANTIS_SIM_REPORT') === '1') {
            fwrite(STDERR, "\nSpiegel (Slot 0 gewinnt, informativ): " . implode(', ', $line) . "\n" . self::table() . "\n");
        }
    }

    private static function table(): string
    {
        $out = [];
        foreach (self::results() as $enemy => $bySchool) {
            $cells = [];
            foreach ($bySchool as $school => $r) {
                $cells[] = sprintf('%s %5.1f%% %4.1fR', substr($school, 0, 3), $r['winRate'], $r['avgRounds']);
            }
            $out[] = sprintf('%-20s %s', $enemy, implode(' | ', $cells));
        }
        return implode("\n", $out);
    }
}
