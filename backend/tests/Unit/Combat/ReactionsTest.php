<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\EffectEngine;
use Arcantis\Domain\Combat\Engine\EventLog;
use Arcantis\Domain\Combat\Engine\Reactions;
use Arcantis\Domain\Combat\Engine\StatusEngine;
use Arcantis\Tests\Support\EngineFixture as F;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class ReactionsTest extends TestCase
{
    private function cast(BattleState $s, string $key, ?int $target = 1, string $seed = 'abc123'): EventLog
    {
        $log = F::log();
        EffectEngine::cast($s, 0, F::spell($key, ['accuracy' => 100]), $target, F::rng($seed), $log);
        return $log;
    }

    /** @return array<string, array{string, string, int, string, list<string>, string}> */
    public static function reactions(): array
    {
        // Reaktion, Status, Wert, auslösender Partnerzauber, Paar, Zauber einer anderen Schule
        return [
            'Wildfeuer' => ['wildfire', 'burn', 6, 'nature.lebensfunke', ['inferno', 'nature'], 'frost.eissplitter'],
            'Kristallentladung' => ['crystal_discharge', 'chilled', 3, 'tempest.blitzschlag', ['frost', 'tempest'], 'inferno.glutfunke'],
            'Arkane Finsternis' => ['arcane_eclipse', 'umbral_veil', 5, 'celestial.lichtstrahl', ['umbra', 'celestial'], 'astral.sternenfunke'],
            'Raumzeitbruch' => ['spacetime_rift', 'time_runes', 20, 'astral.sternenfunke', ['astral', 'chronos'], 'celestial.lichtstrahl'],
        ];
    }

    /** @param list<string> $pair */
    #[DataProvider('reactions')]
    public function testTriggersWithPartnerSchoolAndConsumesStatus(string $key, string $status, int $value, string $spell, array $pair, string $other): void
    {
        $s = F::state([F::player(0, 'frost', 150), F::enemy(1, 'neutral', 500, 500)]);
        StatusEngine::apply($s, 1, $status, 3, 1, 1, F::log(), 0, $value);
        $order = F::status($s->participants[1], $status)['order'] ?? null;
        $log = $this->cast($s, $spell, $spell === 'nature.lebensfunke' ? 0 : 1);
        $reactions = F::ofType($log->all(), 'reaction');
        self::assertCount(1, $reactions);
        self::assertSame($key, $reactions[0]['key']);
        self::assertSame($pair, $reactions[0]['pair']);
        self::assertSame([0], $reactions[0]['contributors']);
        self::assertSame(1, $reactions[0]['target']);
        self::assertSame($status, $reactions[0]['consumed']);
        $after = F::status($s->participants[1], $status);
        self::assertTrue($after === null || $after['order'] !== $order, 'auslösender Status verbraucht');
    }

    /** @param list<string> $pair */
    #[DataProvider('reactions')]
    public function testNoReactionWithOtherSchool(string $key, string $status, int $value, string $spell, array $pair, string $other): void
    {
        $s = F::state([F::player(0), F::enemy(1, 'neutral', 500, 500)]);
        StatusEngine::apply($s, 1, $status, 3, 1, 1, F::log(), 0, $value);
        $log = $this->cast($s, $other);
        self::assertSame([], F::ofType($log->all(), 'reaction'));
        self::assertNotNull(F::status($s->participants[1], $status));
    }

    public function testStatusSchoolItselfDoesNotTrigger(): void
    {
        // Inferno auf brennendes Ziel: Inferno ist die Statusseite von Wildfeuer
        $s = F::state([F::player(0, 'inferno'), F::enemy(1, 'neutral', 500, 500)]);
        StatusEngine::apply($s, 1, 'burn', 3, 1, 1, F::log(), 0, 6);
        $log = $this->cast($s, 'inferno.glutfunke');
        self::assertSame([], F::ofType($log->all(), 'reaction'));
    }

    public function testWildfireSpreadsBurnToAllEnemiesWithoutChain(): void
    {
        $s = F::state([F::player(0, 'nature'), F::enemy(1), F::enemy(2)]);
        StatusEngine::apply($s, 1, 'burn', 3, 2, 1, F::log(), 0, 8);
        $log = $this->cast($s, 'nature.lebensfunke', 0);
        self::assertCount(1, F::ofType($log->all(), 'reaction'), 'Gegner 2 erhielt die Verbrennung erst in diesem Zauber → keine Kettenreaktion');
        foreach ([1, 2] as $slot) {
            $burn = F::status($s->participants[$slot], 'burn');
            self::assertNotNull($burn);
            self::assertSame([2, 2, 3], [$burn['turns'], $burn['stacks'], $burn['value']]);
        }
        // Gegner 1: 12 Funken + 10 Reaktion; Gegner 2: nur 12
        self::assertSame(300 - 22, $s->participants[1]->hp);
        self::assertSame(300 - 12, $s->participants[2]->hp);
        $reactionDamage = F::ofType($log->all(), 'damage')[1];
        self::assertNull($reactionDamage['school'], 'Reaktionsschaden ohne Schule');
    }

    public function testCrystalDischargeStunsWithSeedChance(): void
    {
        $stunned = 0;
        $runs = 200;
        for ($i = 0; $i < $runs; $i++) {
            $seed = dechex(0x7000 + $i);
            $s = F::state([F::player(0, 'tempest'), F::enemy(1, 'neutral', 500, 500)]);
            StatusEngine::apply($s, 1, 'chilled', 2, 1, 1, F::log(), 0, 3);
            $this->cast($s, 'tempest.blitzschlag', 1, $seed);
            self::assertSame(500 - 36 - 29, $s->participants[1]->hp);
            $hit = F::status($s->participants[1], 'stun') !== null;
            $stunned += $hit ? 1 : 0;
            // gleicher Seed → gleiches Ergebnis
            $s2 = F::state([F::player(0, 'tempest'), F::enemy(1, 'neutral', 500, 500)]);
            StatusEngine::apply($s2, 1, 'chilled', 2, 1, 1, F::log(), 0, 3);
            $this->cast($s2, 'tempest.blitzschlag', 1, $seed);
            self::assertSame($hit, F::status($s2->participants[1], 'stun') !== null);
        }
        self::assertGreaterThan(70, $stunned);
        self::assertLessThan(130, $stunned, '50 % Chance');
    }

    public function testArcaneEclipsePurgesTwoBuffsAndLifesteals(): void
    {
        $s = F::state([F::player(0, 'celestial', 100), F::enemy(1, 'neutral', 500, 500)]);
        StatusEngine::apply($s, 1, 'umbral_veil', 2, 1, 0, F::log(), 0, 5);
        StatusEngine::apply($s, 1, 'regeneration', 3, 1, 1, F::log(), 0, 5);
        StatusEngine::apply($s, 1, 'shield', 3, 1, 1, F::log(), 0, 40);
        StatusEngine::apply($s, 1, 'empower', 3, 1, 1, F::log(), 0, 10);
        $this->cast($s, 'celestial.lichtstrahl');
        self::assertSame(['regeneration'], array_column($s->participants[1]->statuses, 'key'), 'die 2 zuletzt erhaltenen Stärkungen');
        // Lichtstrahl 30 wird vom Schild (40) absorbiert; die Reaktion entfernt den Rest-Schild, dann trifft sie voll
        self::assertSame(500 - 24, $s->participants[1]->hp, 'Schild entfernt, bevor der Reaktionsschaden trifft');
        self::assertSame(106, $s->participants[0]->hp, 'Lebensraub 25 % von 24');
    }

    public function testSpacetimeRiftShiftsDurationsWithoutRuneDamage(): void
    {
        $s = F::state([F::player(0, 'astral'), F::enemy(1, 'neutral', 500, 500)]);
        StatusEngine::apply($s, 1, 'time_runes', 1, 1, 1, F::log(), 0, 20);
        StatusEngine::apply($s, 1, 'burn', 2, 1, 1, F::log(), 0, 6);
        StatusEngine::apply($s, 1, 'shield', 2, 1, 1, F::log(), 0, 1);
        StatusEngine::apply($s, 1, 'regeneration', 1, 1, 1, F::log(), 0, 3);
        $log = $this->cast($s, 'astral.sternenfunke');
        $e = $s->participants[1];
        self::assertNull(F::status($e, 'time_runes'));
        self::assertSame(3, F::status($e, 'burn')['turns'] ?? null);
        self::assertNull(F::status($e, 'shield'), 'Schild vom Treffer gebrochen');
        self::assertNull(F::status($e, 'regeneration'), 'Stärkung −1 → abgelaufen');
        // Elementare Verwundbarkeit kommt nach der Reaktion und gehört nicht zur Verschiebung
        self::assertSame(2, F::status($e, 'elemental_vulnerability')['turns'] ?? null);
        self::assertSame(500 - 25 - 27, $e->hp, '26 − 1 Schild; Reaktion 27; keine 20 Ablaufschaden');
        self::assertSame([], array_filter(F::ofType($log->all(), 'status_tick'), static fn (array $t): bool => ($t['key'] ?? '') === 'time_runes'));
    }

    public function testAtMostOneReactionPerHit(): void
    {
        $s = F::state([F::player(0, 'astral'), F::enemy(1, 'neutral', 500, 500)]);
        $s->participants[0]->resonance = ['school' => 'astral', 'count' => 1];
        StatusEngine::apply($s, 1, 'time_runes', 3, 1, 1, F::log(), 0, 20);
        $log = $this->cast($s, 'astral.sternenfunke');
        self::assertCount(3, F::ofType($log->all(), 'damage'), 'zwei Schadensbausteine + ein Reaktionsschaden');
        self::assertCount(1, F::ofType($log->all(), 'reaction'));
    }

    public function testDirectCheckIsNoOpWithoutTriggerStatus(): void
    {
        $s = F::duel();
        $log = F::log();
        Reactions::check($s, 0, 'nature', 1, F::rng(), $log);
        self::assertSame([], $log->all());
    }

    public function testEnemiesCanTriggerReactionsOnPlayers(): void
    {
        $s = F::duel();
        StatusEngine::apply($s, 0, 'chilled', 2, 1, 1, F::log(), 0, 3);
        $log = F::log();
        Reactions::check($s, 1, 'tempest', 0, F::rng(), $log);
        $r = F::ofType($log->all(), 'reaction');
        self::assertCount(1, $r);
        self::assertSame([1], $r[0]['contributors']);
        self::assertSame(200 - 29, $s->participants[0]->hp, 'Kristallentladung 29 ohne Schule');
    }
}
