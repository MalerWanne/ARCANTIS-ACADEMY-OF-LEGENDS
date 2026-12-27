<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\CombatSummary;
use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\Participant;
use Arcantis\Domain\Combat\Engine\Phase;
use PHPUnit\Framework\TestCase;

/** Kampfstatistik des Sieg-/Niederlagenbildschirms (Task 25): nur aus den gespeicherten Ereignissen. */
final class CombatSummaryTest extends TestCase
{
    /** @param array<string, mixed> $statuses Statusdefinitionen im Snapshot */
    private function state(array $statuses = []): BattleState
    {
        $player = new Participant(0, 'player', 'player', 42, null, 'Mira', 'frost', 1, 50, 120, 30, 40, 3, 10);
        $enemy = new Participant(1, 'enemy', 'enemy', null, 'frostling', 'Frostling', 'frost', 2, 0, 90, 0, 0, 0, 5);
        $crystal = new Participant(2, 'enemy', 'summon', null, 'arcane_crystal', 'Kristall', 'neutral', 3, 10, 30, 0, 0, 0, 0);
        return new BattleState('pve', 6, Phase::VICTORY, 3, 40, 1, [0 => $player, 1 => $enemy, 2 => $crystal], $statuses === [] ? [] : ['statuses' => $statuses]);
    }

    /** @param array<string, mixed> $payload @return array{seq: int, round: int, type: string, payload: array<string, mixed>} */
    private static function e(string $type, array $payload): array
    {
        static $seq = 0;
        return ['seq' => ++$seq, 'round' => 1, 'type' => $type, 'payload' => $payload];
    }

    public function testCountsOnlyTheViewersShare(): void
    {
        $events = [
            self::e('cast', ['actor' => 0, 'spell' => 'frost.eissplitter']),
            self::e('crit', ['actor' => 0, 'target' => 1]),
            self::e('damage', ['source' => 0, 'target' => 1, 'amount' => 30, 'hp' => 60, 'crit' => true]),
            self::e('damage', ['source' => 0, 'target' => 2, 'amount' => 20, 'hp' => 10]),
            self::e('status_tick', ['source' => 0, 'target' => 1, 'amount' => 6, 'hp' => 54, 'key' => 'burn', 'school' => 'inferno']),
            self::e('damage', ['source' => 1, 'target' => 0, 'amount' => 25, 'hp' => 95]),
            self::e('status_tick', ['source' => 1, 'target' => 0, 'amount' => 4, 'hp' => 91, 'key' => 'frostbite', 'school' => 'frost']),
            self::e('heal', ['source' => 0, 'target' => 0, 'amount' => 12, 'hp' => 103]),
            self::e('heal', ['source' => 2, 'target' => 1, 'amount' => 9, 'hp' => 63]),
            self::e('crit', ['actor' => 1, 'target' => 0]),
            self::e('reaction', ['key' => 'steam', 'contributors' => [0], 'target' => 1]),
            self::e('reaction', ['key' => 'other', 'contributors' => [1], 'target' => 0]),
            self::e('damage', ['source' => 0, 'target' => 1, 'amount' => 54, 'hp' => 0, 'reaction' => 'steam']),
            self::e('absorb', ['target' => 0, 'amount' => 10, 'remaining' => 0]),
        ];
        self::assertSame(
            ['rounds' => 6, 'damageDealt' => 110, 'damageTaken' => 29, 'healing' => 12, 'crits' => 1, 'reactions' => 1],
            CombatSummary::of($events, $this->state(), 0),
        );
    }

    /** Fix-Runde 1: Regeneration (hot) tickt als status_tick über applyHeal – das ist Heilung, kein erlittener Schaden. */
    public function testRegenerationTicksCountAsHealingAndDotTicksAsDamage(): void
    {
        $state = $this->state(['regeneration' => ['rule' => ['kind' => 'hot']], 'burn' => ['rule' => ['kind' => 'dot']],
            'frostbite' => ['rule' => ['kind' => 'dot']]]);
        $events = [
            // Form wie StatusEngine::tick: hot ohne `school`, dot mit `school`.
            self::e('status_tick', ['key' => 'regeneration', 'source' => 0, 'target' => 0, 'amount' => 8, 'hp' => 58]),
            self::e('status_tick', ['key' => 'regeneration', 'source' => 1, 'target' => 1, 'amount' => 5, 'hp' => 5]),
            self::e('status_tick', ['key' => 'frostbite', 'source' => 1, 'target' => 0, 'amount' => 4, 'hp' => 54, 'school' => 'frost']),
            self::e('status_tick', ['key' => 'burn', 'source' => 0, 'target' => 1, 'amount' => 6, 'hp' => 0, 'school' => null]),
            self::e('status_tick', ['target' => 0, 'effect' => 'modify_duration', 'side' => 'buffs', 'delta' => 1, 'statuses' => []]),
        ];
        self::assertSame(
            ['rounds' => 6, 'damageDealt' => 6, 'damageTaken' => 4, 'healing' => 8, 'crits' => 0, 'reactions' => 0],
            CombatSummary::of($events, $state, 0),
        );
        // Ohne Snapshot-Eintrag entscheidet die Ereignisform (Heilereignisse tragen nie `school`).
        self::assertSame(
            ['rounds' => 6, 'damageDealt' => 6, 'damageTaken' => 4, 'healing' => 8, 'crits' => 0, 'reactions' => 0],
            CombatSummary::of($events, $this->state(), 0),
        );
    }

    public function testEmptyFightHasZeroes(): void
    {
        self::assertSame(['rounds' => 6, 'damageDealt' => 0, 'damageTaken' => 0, 'healing' => 0, 'crits' => 0, 'reactions' => 0], CombatSummary::of([], $this->state(), 0));
    }
}
