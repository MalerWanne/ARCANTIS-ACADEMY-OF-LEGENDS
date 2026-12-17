<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\CorruptStateException;
use Arcantis\Domain\Combat\Engine\EventLog;
use Arcantis\Domain\Combat\Engine\Participant;
use Arcantis\Domain\Combat\Engine\Phase;
use Arcantis\Domain\Combat\Engine\RuleViolation;
use PHPUnit\Framework\TestCase;

final class BattleStateTest extends TestCase
{
    private function state(): BattleState
    {
        $player = new Participant(
            0, 'player', 'player', 42, null, 'Mira', 'frost', 3, 120, 150, 30, 40, 3, 10,
            [['id' => 'c-1', 'spell' => 'frost.eissplitter'], ['id' => 'c-2', 'spell' => 'frost.eissplitter']],
            [['id' => 'c-3', 'spell' => 'nature.lebensfunke']],
            [['id' => 'c-4', 'spell' => 'frost.kristallschild']],
            [['key' => 'burn', 'turns' => 2, 'stacks' => 1, 'sourceSlot' => 1, 'order' => 0, 'value' => 6, 'school' => null, 'ticks' => 0]],
            ['school' => 'frost', 'count' => 2],
            1, 2,
        );
        $enemy = new Participant(1, 'enemy', 'enemy', null, 'dummy', 'Puppe', 'neutral', 1, 80, 80, 0, 0, 0, 5);
        return new BattleState(
            'training_dummy', 2, Phase::SELECT_ACTION, 7, 41, 12,
            [0 => $player, 1 => $enemy],
            ['spells' => ['frost.eissplitter' => ['effects' => [['type' => 'damage', 'target' => 'enemy', 'base' => 24]]]]],
            ['phase' => 1],
            1, 1700000000000, 0, ['step' => 'intro'],
        );
    }

    public function testRoundTripIsIdentical(): void
    {
        $state = $this->state();
        $arr = $state->toArray();
        $copy = BattleState::fromArray($arr);
        self::assertSame($arr, $copy->toArray());
        $viaJson = json_decode(json_encode($arr, JSON_THROW_ON_ERROR), true, 64, JSON_THROW_ON_ERROR);
        self::assertSame($arr, BattleState::fromArray($viaJson)->toArray());
    }

    /** @return array<string, array{callable(array<string,mixed>): array<string,mixed>}> */
    public static function corruptions(): array
    {
        return [
            'missing kind' => [static function (array $a): array { unset($a['kind']); return $a; }],
            'bad phase' => [static function (array $a): array { $a['phase'] = 'NOPE'; return $a; }],
            'negative round' => [static function (array $a): array { $a['round'] = -1; return $a; }],
            'string version' => [static function (array $a): array { $a['version'] = '7'; return $a; }],
            'negative cursor' => [static function (array $a): array { $a['rngCursor'] = -5; return $a; }],
            'missing snapshot' => [static function (array $a): array { unset($a['snapshot']); return $a; }],
            'no participants' => [static function (array $a): array { $a['participants'] = []; return $a; }],
            'slot key mismatch' => [static function (array $a): array { $a['participants'][5] = $a['participants'][1]; unset($a['participants'][1]); return $a; }],
            'negative hp' => [static function (array $a): array { $a['participants'][0]['hp'] = -1; return $a; }],
            'hp above max' => [static function (array $a): array { $a['participants'][0]['hp'] = 999; return $a; }],
            'negative essence' => [static function (array $a): array { $a['participants'][0]['essence'] = -1; return $a; }],
            'negative mana' => [static function (array $a): array { $a['participants'][0]['mana'] = -1; return $a; }],
            'duplicate card id' => [static function (array $a): array { $a['participants'][0]['hand'][0]['id'] = 'c-1'; return $a; }],
            'duplicate card across participants' => [static function (array $a): array { $a['participants'][1]['deck'] = [['id' => 'c-3', 'spell' => 'x.y']]; return $a; }],
            'bad card id' => [static function (array $a): array { $a['participants'][0]['hand'][0]['id'] = 'x'; return $a; }],
            'status unknown source' => [static function (array $a): array { $a['participants'][0]['statuses'][0]['sourceSlot'] = 9; return $a; }],
            'negative status turns' => [static function (array $a): array { $a['participants'][0]['statuses'][0]['turns'] = -1; return $a; }],
            'missing resonance' => [static function (array $a): array { unset($a['participants'][0]['resonance']); return $a; }],
            'defeated not bool' => [static function (array $a): array { $a['participants'][0]['defeated'] = 0; return $a; }],
            'missing boss key' => [static function (array $a): array { unset($a['boss']); return $a; }],
            'tutorial wrong type' => [static function (array $a): array { $a['tutorial'] = 'x'; return $a; }],
        ];
    }

    /** @param callable(array<string,mixed>): array<string,mixed> $mutate */
    #[\PHPUnit\Framework\Attributes\DataProvider('corruptions')]
    public function testCorruptStateRejected(callable $mutate): void
    {
        $this->expectException(CorruptStateException::class);
        BattleState::fromArray($mutate($this->state()->toArray()));
    }

    public function testEventLogBudgetAndSeq(): void
    {
        $log = new EventLog(10, 3);
        $log->beginAction();
        for ($i = 0; $i < 32; $i++) {
            $log->push('damage', ['n' => $i]);
        }
        try {
            $log->push('damage');
            self::fail('event_budget erwartet');
        } catch (RuleViolation $e) {
            self::assertSame('event_budget', $e->reason);
        }
        $log->beginAction();
        $log->push('heal');
        $all = $log->all();
        self::assertCount(33, $all);
        self::assertSame(11, $all[0]['seq']);
        self::assertSame(43, $log->seq());
        self::assertSame(3, $all[0]['round']);
    }

    public function testEventLogRejectsUnknownType(): void
    {
        $this->expectException(RuleViolation::class);
        (new EventLog())->push('boom');
    }

    public function testEventTypesExact(): void
    {
        self::assertCount(27, EventLog::TYPES);
        foreach (EventLog::TYPES as $t) {
            $log = new EventLog();
            $log->push($t);
            self::assertSame($t, $log->all()[0]['type']);
        }
    }
}
