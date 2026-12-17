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
 * - Boss-Mechanik (Spec §14.6): Phase 3 und „Urteil der Ewigkeit“ kommen in einem nennenswerten Anteil der Kämpfe vor.
 * - Kampftutorial: jede Schule gewinnt jeden Lauf, Ø ≤ TUTORIAL_MAX_ROUNDS Runden.
 * - Schule gegen Schule (58-%-Grenze, BALANCING §5) wird nur informativ ausgegeben (Spec 9.7: PvP ab M9).
 * Der Test prüft mit RUNS = 500 Läufen und Seed 1; maßgeblich für die Doku ist der Referenzlauf mit 2000 Läufen
 * (BALANCING §9.2). Die Werte weichen um wenige Punkte ab: größte Spanne hier 13,4 (Besen), im
 * Referenzlauf 14,4 (Schattengeist). Ein Bestehen hier ersetzt den Abgleich der Referenztabelle nicht.
 * Laufzeit ≈ 40–60 s (Messung in BALANCING.md §9 „Simulation M3“); damit unter der 120-s-Grenze im Standardlauf.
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
    /** Boss-Mechanik je Schule bzw. im Mittel (Prozent der Kämpfe), Herleitung an testBossPhaseThreeAndJudgementOccur */
    private const BOSS_MIN_PHASE3_PCT = 75.0;
    private const BOSS_MIN_JUDGEMENT_PCT = 20.0;
    private const BOSS_MIN_JUDGEMENT_MEAN_PCT = 35.0;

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

    /**
     * Boss-Mechanik muss erlebt werden (Ruling 46, Spec §14.6): je Schule erreichen mindestens BOSS_MIN_PHASE3_PCT
     * der Kämpfe Phase 3, mindestens BOSS_MIN_JUDGEMENT_PCT sehen ein Urteil, im Mittel über die Schulen mindestens
     * BOSS_MIN_JUDGEMENT_MEAN_PCT. Herleitung aus dem Referenzlauf (2000 Läufe, BALANCING §9.2): Phase 3 84–95 %,
     * Kämpfe mit Urteil 26–70 % (Umbra 26,4, Tempest 33,5; Mittel 45,9). Das Urteil kommt erst in Phase 3, alle zwei
     * Runden nach einer Runde Ankündigung – schnelle Schulen beenden Phase 3 oft vorher, deshalb liegt die
     * Untergrenze je Schule niedriger als das Mittel. Die Grenzen haben ≈ 6–10 Punkte Abstand zu den Messwerten und
     * schlagen an, wenn Phase 3 übersprungen wird oder das Urteil zur Ausnahme verkommt.
     */
    public function testBossPhaseThreeAndJudgementOccur(): void
    {
        $fails = [];
        $boss = self::results()['forgotten_guardian'];
        $judgement = [];
        foreach ($boss as $school => $r) {
            $judgement[] = (float) $r['judgementFightPct'];
            if ($r['phase3Pct'] < self::BOSS_MIN_PHASE3_PCT || $r['judgementFightPct'] < self::BOSS_MIN_JUDGEMENT_PCT) {
                $fails[] = sprintf('%s: Phase 3 in %.1f %%, Urteil in %.1f %% der Kämpfe', $school, $r['phase3Pct'], $r['judgementFightPct']);
            }
        }
        $mean = array_sum($judgement) / count($judgement);
        if ($mean < self::BOSS_MIN_JUDGEMENT_MEAN_PCT) {
            $fails[] = sprintf('Urteil im Mittel in %.1f %% der Kämpfe', $mean);
        }
        self::assertSame([], $fails);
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

    /**
     * Spiegel Schule gegen Schule: nur informativ (keine Zusicherung, Spec 9.7: PvP ab M9). Läuft nur mit
     * ARCANTIS_SIM_REPORT=1 und gibt dann die Spiegelquoten und die Zieltabelle aus; sonst übersprungen
     * (dieselbe Ausgabe liefert `sim:combat --mirror`).
     */
    public function testSchoolVersusSchoolIsInformational(): void
    {
        if (getenv('ARCANTIS_SIM_REPORT') !== '1') {
            self::markTestSkipped('nur informativ: mit ARCANTIS_SIM_REPORT=1 ausführen');
        }
        $sim = new Simulator(EngineFixture::content());
        $line = [];
        foreach ($sim->schools() as $school) {
            $line[] = sprintf('%s %.0f %%', $school, $sim->duel($school, $school, 40, self::SEED));
        }
        fwrite(STDERR, "\nSpiegel (Slot 0 gewinnt, informativ): " . implode(', ', $line) . "\n" . self::table() . "\n");
        self::assertCount(count($sim->schools()), $line);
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
