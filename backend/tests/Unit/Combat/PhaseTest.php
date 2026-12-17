<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\Engine\Phase;
use Arcantis\Domain\Combat\Engine\RuleViolation;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class PhaseTest extends TestCase
{
    /** @return array<string, array{Phase, Phase}> */
    public static function allowed(): array
    {
        $pairs = [
            ['INIT', 'ROUND_START'], ['ROUND_START', 'DRAW_CARDS'], ['DRAW_CARDS', 'SELECT_ACTION'],
            ['SELECT_ACTION', 'WAITING_FOR_ACTIONS'], ['WAITING_FOR_ACTIONS', 'SELECT_ACTION'],
            ['SELECT_ACTION', 'RESOLVE_ACTIONS'], ['WAITING_FOR_ACTIONS', 'RESOLVE_ACTIONS'],
            ['RESOLVE_ACTIONS', 'PLAY_ANIMATIONS'], ['RESOLVE_ACTIONS', 'APPLY_END_ROUND_EFFECTS'],
            ['PLAY_ANIMATIONS', 'APPLY_END_ROUND_EFFECTS'], ['APPLY_END_ROUND_EFFECTS', 'CHECK_RESULT'],
            ['CHECK_RESULT', 'NEXT_ROUND'], ['CHECK_RESULT', 'VICTORY'], ['CHECK_RESULT', 'DEFEAT'],
            ['NEXT_ROUND', 'ROUND_START'], ['SELECT_ACTION', 'FLED'], ['WAITING_FOR_ACTIONS', 'FLED'],
            ['SELECT_ACTION', 'PAUSED'], ['WAITING_FOR_ACTIONS', 'PAUSED'], ['PAUSED', 'SELECT_ACTION'],
            ['PAUSED', 'FLED'], ['PAUSED', 'ABORTED'], ['INIT', 'ABORTED'], ['CHECK_RESULT', 'ABORTED'],
        ];
        $out = [];
        foreach ($pairs as [$f, $t]) {
            $out["$f -> $t"] = [Phase::from($f), Phase::from($t)];
        }
        return $out;
    }

    #[DataProvider('allowed')]
    public function testAllowedTransition(Phase $from, Phase $to): void
    {
        Phase::assertTransition($from, $to);
        self::assertTrue(Phase::canTransition($from, $to));
    }

    /** @return array<string, array{Phase, Phase}> */
    public static function forbidden(): array
    {
        $pairs = [
            ['INIT', 'RESOLVE_ACTIONS'], ['ROUND_START', 'SELECT_ACTION'], ['DRAW_CARDS', 'RESOLVE_ACTIONS'],
            ['SELECT_ACTION', 'CHECK_RESULT'], ['RESOLVE_ACTIONS', 'VICTORY'], ['CHECK_RESULT', 'SELECT_ACTION'],
            ['APPLY_END_ROUND_EFFECTS', 'NEXT_ROUND'], ['NEXT_ROUND', 'DRAW_CARDS'], ['PLAY_ANIMATIONS', 'CHECK_RESULT'],
            ['VICTORY', 'ROUND_START'], ['DEFEAT', 'ABORTED'], ['FLED', 'SELECT_ACTION'], ['ABORTED', 'INIT'],
            ['PAUSED', 'RESOLVE_ACTIONS'], ['ROUND_START', 'FLED'], ['SELECT_ACTION', 'SELECT_ACTION'],
        ];
        $out = [];
        foreach ($pairs as [$f, $t]) {
            $out["$f -> $t"] = [Phase::from($f), Phase::from($t)];
        }
        return $out;
    }

    #[DataProvider('forbidden')]
    public function testForbiddenTransition(Phase $from, Phase $to): void
    {
        try {
            Phase::assertTransition($from, $to);
            self::fail('RuleViolation erwartet');
        } catch (RuleViolation $e) {
            self::assertSame('illegal_transition', $e->reason);
        }
    }

    public function testTerminalsAndAbortReachability(): void
    {
        foreach (Phase::cases() as $phase) {
            if ($phase->isTerminal()) {
                self::assertSame([], $phase->successors());
                continue;
            }
            self::assertTrue(Phase::canTransition($phase, Phase::ABORTED), $phase->value);
        }
        self::assertCount(4, array_filter(Phase::cases(), static fn (Phase $p): bool => $p->isTerminal()));
    }
}
