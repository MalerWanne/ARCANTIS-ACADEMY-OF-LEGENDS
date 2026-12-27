<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\EffectEngine;
use Arcantis\Domain\Combat\Engine\EventLog;
use Arcantis\Domain\Combat\Engine\StatusEngine;
use Arcantis\Tests\Support\EngineFixture as F;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class StatusEngineTest extends TestCase
{
    private function roundStart(BattleState $s, EventLog $log): void
    {
        StatusEngine::trigger($s, 'round_start', $log, F::rng());
    }

    private function roundEnd(BattleState $s, EventLog $log): void
    {
        StatusEngine::trigger($s, 'round_end', $log, F::rng());
    }

    /** Zaubert mit sicherem Treffer und ohne Krit (Krit-Chance 0). */
    private function cast(BattleState $s, string $key, ?int $target = 1, array $override = [], ?EventLog $log = null): EventLog
    {
        $log ??= F::log();
        EffectEngine::cast($s, 0, F::spell($key, ['accuracy' => 100] + $override), $target, F::rng(), $log);
        return $log;
    }

    // --- Verbrennung / Vergiftung / Regeneration / Fluch / Zeitrunen ---

    public function testBurnTicksAtRoundStartAsValueTimesStacksWithoutSchool(): void
    {
        $s = F::duel();
        $log = F::log();
        StatusEngine::apply($s, 1, 'burn', 2, 2, 0, $log, 0, 6);
        StatusEngine::apply($s, 1, 'elemental_resist', 3, 1, 1, $log, 0, 50, 'all');
        $this->roundStart($s, $log);
        $ticks = F::ofType($log->all(), 'status_tick');
        self::assertSame('burn', $ticks[0]['key']);
        self::assertSame(12, $ticks[0]['amount']);
        self::assertNull($ticks[0]['school']);
        self::assertSame(288, $s->participants[1]->hp, 'Elementarresistenz wirkt nicht auf Schaden ohne Schule');
        self::assertSame(1, F::status($s->participants[1], 'burn')['turns'] ?? null);
        $this->roundStart($s, $log);
        self::assertSame(276, $s->participants[1]->hp);
        self::assertNull(F::status($s->participants[1], 'burn'));
        self::assertSame('burn', F::ofType($log->all(), 'status_expire')[0]['key']);
    }

    public function testPoisonStacksUpToFive(): void
    {
        $s = F::duel();
        $log = F::log();
        for ($i = 0; $i < 7; $i++) {
            StatusEngine::apply($s, 1, 'poison', 3, 1, 0, $log, 0, 4);
        }
        self::assertSame(5, F::status($s->participants[1], 'poison')['stacks'] ?? null);
        $this->roundStart($s, $log);
        self::assertSame(280, $s->participants[1]->hp);
    }

    public function testRegenerationHealsAtRoundStartCappedAtMax(): void
    {
        $s = F::state([F::player(0, 'nature', 190), F::enemy(1)]);
        $log = F::log();
        StatusEngine::apply($s, 0, 'regeneration', 2, 1, 0, $log, 0, 4);
        $this->roundStart($s, $log);
        self::assertSame(194, $s->participants[0]->hp);
        StatusEngine::apply($s, 0, 'regeneration', 2, 1, 0, $log, 0, 20);
        $this->roundStart($s, $log);
        self::assertSame(200, $s->participants[0]->hp);
        $ticks = F::ofType($log->all(), 'status_tick');
        self::assertSame(6, $ticks[1]['amount']);
    }

    public function testCurseEscalatesAtRoundEnd(): void
    {
        $s = F::duel();
        $log = F::log();
        StatusEngine::apply($s, 1, 'curse', 4, 1, 0, $log, 0, 12);
        $this->roundStart($s, $log);
        self::assertSame(300, $s->participants[1]->hp, 'Fluch tickt nicht zu Rundenbeginn');

        $s = F::duel();
        $log = F::log();
        StatusEngine::apply($s, 1, 'curse', 4, 1, 0, $log, 0, 12);
        $amounts = [];
        for ($r = 0; $r < 5; $r++) {
            $this->roundEnd($s, $log);
            $this->roundStart($s, $log);
        }
        foreach (F::ofType($log->all(), 'status_tick') as $t) {
            $amounts[] = $t['amount'];
        }
        self::assertSame([12, 24, 36, 48], $amounts);
        self::assertSame(300 - 120, $s->participants[1]->hp);
        self::assertNull(F::status($s->participants[1], 'curse'));
    }

    public function testTimeRunesDealChronosDamageOnExpire(): void
    {
        $s = F::duel();
        $log = F::log();
        StatusEngine::apply($s, 1, 'time_runes', 2, 1, 0, $log, 0, 20);
        $this->roundStart($s, $log);
        self::assertSame(300, $s->participants[1]->hp);
        $this->roundStart($s, $log);
        self::assertSame(280, $s->participants[1]->hp);
        $tick = F::ofType($log->all(), 'status_tick')[0];
        self::assertSame(['time_runes', 'chronos', 20], [$tick['key'], $tick['school'], $tick['amount']]);

        $s = F::duel();
        $log = F::log();
        StatusEngine::apply($s, 1, 'time_runes', 1, 1, 0, $log, 0, 20);
        StatusEngine::apply($s, 1, 'elemental_resist', 3, 1, 1, $log, 0, 50, 'chronos');
        $this->roundStart($s, $log);
        self::assertSame(290, $s->participants[1]->hp, 'Ablaufschaden ist Chronosschaden → Resistenz wirkt');
    }

    // --- Schild, Schadensreduktion, Lebensraub ---

    public function testShieldAbsorbsBeforeHpThenBreaks(): void
    {
        $s = F::duel();
        $log = F::log();
        StatusEngine::apply($s, 1, 'shield', 2, 1, 1, $log, 0, 50);
        EffectEngine::applyDamage($s, 0, 1, 30, 'frost', $log);
        self::assertSame(300, $s->participants[1]->hp);
        self::assertSame(20, F::status($s->participants[1], 'shield')['value'] ?? null);
        self::assertSame([], F::ofType($log->all(), 'damage'));
        EffectEngine::applyDamage($s, 0, 1, 30, 'frost', $log);
        self::assertSame(290, $s->participants[1]->hp);
        self::assertNull(F::status($s->participants[1], 'shield'));
        $types = array_column($log->all(), 'type');
        self::assertSame(['status_add', 'absorb', 'absorb', 'shield_break', 'damage'], $types);
    }

    public function testDamageReductionAppliesAfterResistance(): void
    {
        $s = F::duel();
        $log = F::log();
        StatusEngine::apply($s, 1, 'damage_reduction', 2, 1, 1, $log, 0, 15);
        StatusEngine::apply($s, 1, 'elemental_resist', 2, 1, 1, $log, 0, 10, 'all');
        $this->cast($s, 'frost.eissplitter', 1, ['effects' => [['type' => 'damage', 'target' => 'enemy', 'base' => 100]]], $log);
        // 100 × 90/100 = 90, dann × 85/100 = 76
        self::assertSame(224, $s->participants[1]->hp);
        $log2 = F::log();
        EffectEngine::applyDamage($s, 0, 1, 100, null, $log2);
        self::assertSame(224 - 85, $s->participants[1]->hp, 'Schadensreduktion gilt auch für Schaden ohne Schule');
    }

    public function testLifestealHealsShareOfDealtDamage(): void
    {
        $s = F::state([F::player(0, 'frost', 100), F::enemy(1)]);
        $log = F::log();
        StatusEngine::apply($s, 0, 'lifesteal', 2, 1, 0, $log, 0, 50);
        $this->cast($s, 'frost.eissplitter', 1, [], $log);
        self::assertSame(276, $s->participants[1]->hp);
        self::assertSame(112, $s->participants[0]->hp);
    }

    // --- Modifikatoren ---

    public function testEmpowerAndWeakenChangeDealtDamage(): void
    {
        $s = F::duel();
        StatusEngine::apply($s, 0, 'empower', 2, 1, 0, F::log(), 0, 15);
        $this->cast($s, 'frost.eissplitter');
        self::assertSame(300 - 27, $s->participants[1]->hp);

        $s = F::duel();
        StatusEngine::apply($s, 0, 'weaken', 2, 1, 1, F::log(), 0, 20);
        $this->cast($s, 'frost.eissplitter');
        self::assertSame(300 - 19, $s->participants[1]->hp);
    }

    public function testElementalResistAndVulnerabilityAffectOnlyTheirSchool(): void
    {
        $s = F::duel();
        StatusEngine::apply($s, 1, 'elemental_vulnerability', 2, 1, 0, F::log(), 0, 20, 'frost');
        $this->cast($s, 'frost.eissplitter');
        self::assertSame(300 - 28, $s->participants[1]->hp);
        $this->cast($s, 'inferno.glutfunke');
        self::assertSame(300 - 28 - 28, $s->participants[1]->hp, 'Frost-Verwundbarkeit wirkt nicht auf Inferno');

        $s = F::duel();
        StatusEngine::apply($s, 1, 'elemental_vulnerability', 2, 1, 0, F::log(), 0, 20, 'all');
        $this->cast($s, 'inferno.glutfunke');
        self::assertSame(300 - 33, $s->participants[1]->hp);

        $s = F::duel();
        StatusEngine::apply($s, 1, 'elemental_resist', 2, 1, 1, F::log(), 0, 50, 'inferno');
        $this->cast($s, 'frost.eissplitter');
        self::assertSame(300 - 24, $s->participants[1]->hp);
        $this->cast($s, 'inferno.glutfunke');
        self::assertSame(300 - 24 - 14, $s->participants[1]->hp);

        $s = F::duel();
        StatusEngine::apply($s, 1, 'elemental_resist', 2, 1, 1, F::log(), 0, 90, 'all');
        $this->cast($s, 'frost.eissplitter');
        self::assertSame(300 - 9, $s->participants[1]->hp, 'Resistenz gedeckelt auf 60 %');
    }

    public function testCritUpRaisesCritChanceCappedAt50(): void
    {
        $crits = ['none' => 0, 'up' => 0];
        foreach (['none' => 0, 'up' => 90] as $case => $value) {
            for ($i = 0; $i < 300; $i++) {
                $s = F::duel();
                if ($value > 0) {
                    StatusEngine::apply($s, 0, 'crit_up', 2, 1, 0, F::log(), 0, $value);
                }
                $log = F::log();
                EffectEngine::cast($s, 0, F::spell('frost.eissplitter', ['accuracy' => 100]), 1, F::rng(dechex(0x5000 + $i)), $log);
                $crits[$case] += count(F::ofType($log->all(), 'crit'));
            }
        }
        self::assertSame(0, $crits['none']);
        self::assertGreaterThan(110, $crits['up']);
        self::assertLessThan(190, $crits['up'], 'Krit-Chance auf 50 % gedeckelt');
    }

    public function testUmbralVeilLowersAccuracyOfTheVeiled(): void
    {
        $seed = F::seedWhereFirstRoll(static fn (int $r): bool => $r > 45 && $r <= 95);
        $s = F::duel();
        $log = F::log();
        EffectEngine::cast($s, 0, F::spell('frost.eissplitter'), 1, F::rng($seed), $log);
        self::assertCount(1, F::ofType($log->all(), 'hit'));

        $s = F::duel();
        StatusEngine::apply($s, 0, 'umbral_veil', 2, 1, 1, F::log(), 0, 50);
        $log = F::log();
        EffectEngine::cast($s, 0, F::spell('frost.eissplitter'), 1, F::rng($seed), $log);
        self::assertCount(1, F::ofType($log->all(), 'miss'));
        self::assertSame(300, $s->participants[1]->hp);
    }

    // --- Kontrolle ---

    public function testStunSkipsNextActionThenGrantsOneRoundImmunity(): void
    {
        $s = F::duel();
        $log = F::log();
        self::assertFalse(StatusEngine::skipsAction($s, 1, $log));
        StatusEngine::apply($s, 1, 'stun', 1, 1, 0, $log, 0);
        $this->roundStart($s, $log);
        self::assertNotNull(F::status($s->participants[1], 'stun'), 'Betäubung läuft nicht vor der nächsten Aktion ab');
        self::assertTrue(StatusEngine::skipsAction($s, 1, $log));
        self::assertNull(F::status($s->participants[1], 'stun'));
        self::assertFalse(StatusEngine::skipsAction($s, 1, $log));
        // Immun für den Rest dieser Runde und die ganze folgende Runde
        StatusEngine::apply($s, 1, 'stun', 1, 1, 0, $log, 0);
        self::assertNull(F::status($s->participants[1], 'stun'));
        $this->roundEnd($s, $log);
        $this->roundStart($s, $log);
        StatusEngine::apply($s, 1, 'stun', 1, 1, 0, $log, 0);
        self::assertNull(F::status($s->participants[1], 'stun'));
        $this->roundEnd($s, $log);
        $this->roundStart($s, $log);
        StatusEngine::apply($s, 1, 'stun', 1, 1, 0, $log, 0);
        self::assertNotNull(F::status($s->participants[1], 'stun'));
    }

    public function testStunAgainstImmuneTargetEmitsStatusResistImmune(): void
    {
        $s = F::duel();
        $log = F::log();
        StatusEngine::apply($s, 1, 'stun', 1, 1, 0, $log, 0);
        self::assertTrue(StatusEngine::skipsAction($s, 1, $log));
        $before = count($log->all());
        StatusEngine::apply($s, 1, 'stun', 1, 1, 0, $log, 0);
        $new = array_slice($log->all(), $before);
        self::assertCount(1, $new);
        self::assertSame('status_resist', $new[0]['type']);
        self::assertSame(['target' => 1, 'status' => 'stun', 'reason' => 'immune'], $new[0]['payload']);
        self::assertNull(F::status($s->participants[1], 'stun'));
    }

    public function testStatusOnDefeatedTargetBeyondDepthEmitsNothing(): void
    {
        $s = F::duel();
        $s->participants[1]->defeated = true;
        $s->participants[1]->hp = 0;
        $log = F::log();
        StatusEngine::apply($s, 1, 'burn', 2, 1, 0, $log, 3, 6);
        self::assertSame([], $log->all(), 'besiegtes Ziel: weder status_resist (depth_guard) noch status_add');
        self::assertNull(F::status($s->participants[1], 'burn'));
    }

    public function testStatusBeyondEffectDepthEmitsStatusResistDepthGuard(): void
    {
        $s = F::duel();
        $log = F::log();
        StatusEngine::apply($s, 1, 'burn', 2, 1, 0, $log, 3, 6);
        self::assertSame([['target' => 1, 'status' => 'burn', 'reason' => 'depth_guard']], F::ofType($log->all(), 'status_resist'));
        self::assertNull(F::status($s->participants[1], 'burn'));
        self::assertSame([], F::ofType($log->all(), 'status_add'));
        StatusEngine::apply($s, 1, 'burn', 2, 1, 0, $log, 2, 6);
        self::assertNotNull(F::status($s->participants[1], 'burn'), 'Tiefe 2 ist noch erlaubt');
        self::assertCount(1, F::ofType($log->all(), 'status_resist'));
    }

    public function testStatusResistCountsAgainstTheEventBudget(): void
    {
        $s = F::duel();
        $log = new EventLog(0, 1, 2);
        $log->beginAction();
        StatusEngine::apply($s, 1, 'burn', 2, 1, 0, $log, 3, 6);
        StatusEngine::apply($s, 1, 'burn', 2, 1, 0, $log, 3, 6);
        $this->expectException(\Arcantis\Domain\Combat\Engine\RuleViolation::class);
        StatusEngine::apply($s, 1, 'burn', 2, 1, 0, $log, 3, 6);
    }

    public function testStatusResistIsDeterministicForTheSameSeed(): void
    {
        $run = static function (): array {
            $s = F::combat('pve', 'training_dummy', 'frost', null, 'd373');
            $log = F::log();
            StatusEngine::apply($s, 1, 'stun', 1, 1, 0, $log, 0);
            StatusEngine::skipsAction($s, 1, $log);
            StatusEngine::apply($s, 1, 'stun', 1, 1, 0, $log, 0);
            StatusEngine::apply($s, 1, 'burn', 1, 1, 0, $log, 9, 1);
            return $log->all();
        };
        self::assertSame($run(), $run());
    }

    public function testSlowAndChilledLowerInitiative(): void
    {
        $s = F::duel();
        self::assertSame(5, StatusEngine::initiative($s, 1));
        StatusEngine::apply($s, 1, 'slow', 2, 1, 0, F::log(), 0, 4);
        self::assertSame(1, StatusEngine::initiative($s, 1));
        StatusEngine::apply($s, 1, 'chilled', 2, 1, 0, F::log(), 0, 3);
        self::assertSame(-2, StatusEngine::initiative($s, 1));
    }

    public function testCleanseRemovesMostRecentDebuffsAndIsNoDurableStatus(): void
    {
        $s = F::duel();
        $log = F::log();
        StatusEngine::apply($s, 0, 'burn', 2, 1, 1, $log, 0, 6);
        StatusEngine::apply($s, 0, 'weaken', 2, 1, 1, $log, 0, 5);
        StatusEngine::apply($s, 0, 'regeneration', 2, 1, 0, $log, 0, 4);
        StatusEngine::apply($s, 0, 'slow', 2, 1, 1, $log, 0, 2);
        $this->cast($s, 'celestial.lichtstrahl', 1, [], $log);
        $keys = array_column($s->participants[0]->statuses, 'key');
        self::assertSame(['burn', 'weaken', 'regeneration'], $keys, 'Lichtstrahl reinigt die zuletzt erhaltene Schwächung');
        $removed = StatusEngine::remove($s, 0, 'debuff', 5, 'cleanse', $log);
        self::assertSame(['weaken', 'burn'], $removed);
        self::assertSame(['regeneration'], array_column($s->participants[0]->statuses, 'key'));

        $this->expectException(\InvalidArgumentException::class);
        StatusEngine::apply($s, 0, 'cleanse', 1, 1, 0, $log, 0);
    }

    // --- Stapelregeln ---

    /** @return array<string, array{string, list<array{int, int, int}>, array{int, int, int}}> */
    public static function stackingCases(): array
    {
        // [Dauer, Stapel, Wert] je Anwendung → erwartet [turns, stacks, value]
        return [
            'refresh (Regeneration)' => ['regeneration', [[2, 1, 4], [4, 1, 12]], [4, 1, 12]],
            'refresh kürzer' => ['slow', [[3, 1, 4], [1, 1, 2]], [1, 1, 2]],
            'stack:3 (Verbrennung)' => ['burn', [[2, 2, 8], [3, 2, 6]], [3, 3, 8]],
            'stack:5 (Gift)' => ['poison', [[2, 4, 3], [2, 4, 3]], [2, 5, 3]],
            'max – größerer Schild bleibt' => ['shield', [[2, 1, 50], [3, 1, 30]], [2, 1, 50]],
            'max – größerer ersetzt' => ['shield', [[2, 1, 50], [1, 1, 60]], [1, 1, 60]],
            'max – gleich verlängert' => ['empower', [[1, 1, 15], [3, 1, 15]], [3, 1, 15]],
            'ignore (Betäubung)' => ['stun', [[1, 1, 0], [3, 1, 0]], [1, 1, 0]],
        ];
    }

    /** @param list<array{int, int, int}> $applications @param array{int, int, int} $expected */
    #[DataProvider('stackingCases')]
    public function testStackingRules(string $key, array $applications, array $expected): void
    {
        $s = F::duel();
        foreach ($applications as [$turns, $stacks, $value]) {
            StatusEngine::apply($s, 1, $key, $turns, $stacks, 0, F::log(), 0, $value);
        }
        $matching = array_values(array_filter($s->participants[1]->statuses, static fn (array $x): bool => $x['key'] === $key));
        self::assertCount(1, $matching);
        self::assertSame($expected, [$matching[0]['turns'], $matching[0]['stacks'], $matching[0]['value']]);
    }

    public function testElementalStatusesOfDifferentSchoolsCoexist(): void
    {
        $s = F::duel();
        StatusEngine::apply($s, 1, 'elemental_resist', 2, 1, 1, F::log(), 0, 10, 'all');
        StatusEngine::apply($s, 1, 'elemental_resist', 2, 1, 1, F::log(), 0, 20, 'frost');
        self::assertCount(2, $s->participants[1]->statuses);
        $this->cast($s, 'frost.eissplitter');
        self::assertSame(300 - 16, $s->participants[1]->hp, 'Resistenzen addieren sich: 30 %');
    }

    // --- Reihenfolge und Schleifenschutz ---

    /** @return array<string, array{list<array{int, string, string|null}>, list<string>}> */
    public static function orderCases(): array
    {
        // Einfügungen [Slot, Status, Schule] → erwartete Ereignisfolge "typ:slot:key[:schule]"
        $expected = [
            'status_tick:0:burn', 'status_tick:1:burn', 'status_tick:2:burn', 'status_tick:1:poison',
            'status_tick:2:regeneration',
        ];
        return [
            'natürliche Einfügung' => [
                [[0, 'burn', null], [1, 'burn', null], [1, 'poison', null], [2, 'burn', null], [2, 'regeneration', null], [2, 'curse', null]],
                $expected,
            ],
            'vertauschte Einfügung' => [
                [[2, 'curse', null], [2, 'regeneration', null], [1, 'poison', null], [2, 'burn', null], [1, 'burn', null], [0, 'burn', null]],
                $expected,
            ],
        ];
    }

    /**
     * @param list<array{int, string, string|null}> $inserts
     * @param list<string> $expected
     */
    #[DataProvider('orderCases')]
    public function testOrderIsTriggerPrioritySlotInsertion(array $inserts, array $expected): void
    {
        $s = F::state([F::player(0), F::enemy(1), F::enemy(2)]);
        foreach ($inserts as [$slot, $key, $school]) {
            StatusEngine::apply($s, $slot, $key, 3, 1, 0, F::log(), 0, 2, $school);
        }
        $log = F::log();
        StatusEngine::trigger($s, 'round_start', $log, F::rng());
        $seen = [];
        foreach ($log->all() as $e) {
            $seen[] = $e['type'] . ':' . $e['payload']['target'] . ':' . $e['payload']['key'];
        }
        self::assertSame($expected, $seen, 'Fluch (Rundenende) tickt nicht zu Rundenbeginn');
    }

    /** @return array<string, array{list<string>}> */
    public static function insertionCases(): array
    {
        return ['all zuerst' => [['all', 'frost']], 'frost zuerst' => [['frost', 'all']]];
    }

    /** Gleiche Priorität und gleicher Slot: die Einfügereihenfolge entscheidet (auch beim Ablauf). @param list<string> $schools */
    #[DataProvider('insertionCases')]
    public function testSamePrioritySameSlotFollowsInsertion(array $schools): void
    {
        $s = F::duel();
        foreach ($schools as $school) {
            StatusEngine::apply($s, 1, 'elemental_resist', 1, 1, 1, F::log(), 0, 10, $school);
        }
        StatusEngine::apply($s, 0, 'shield', 1, 1, 0, F::log(), 0, 10);
        $log = F::log();
        StatusEngine::trigger($s, 'round_start', $log, F::rng());
        $seen = [];
        foreach (F::ofType($log->all(), 'status_expire') as $p) {
            $seen[] = $p['target'] . ':' . $p['key'] . ':' . ($p['school'] ?? '-');
        }
        // Priorität: shield 30 < elemental_resist 32; danach Einfügung
        self::assertSame(['0:shield:-', '1:elemental_resist:' . $schools[0], '1:elemental_resist:' . $schools[1]], $seen);
    }

    public function testDepthAbove2Aborts(): void
    {
        $s = F::duel();
        $log = F::log();
        StatusEngine::apply($s, 1, 'burn', 2, 1, 0, $log, 3, 6);
        self::assertSame([], $s->participants[1]->statuses);
        self::assertSame(['status_resist'], array_column($log->all(), 'type'), 'nicht mehr still: Ereignis status_resist');
        StatusEngine::apply($s, 1, 'burn', 2, 1, 0, $log, 2, 6);
        self::assertNotNull(F::status($s->participants[1], 'burn'));
    }

    public function testUnknownTriggerIsRejected(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        StatusEngine::trigger(F::duel(), 'on_hit', F::log(), F::rng());
    }
}
