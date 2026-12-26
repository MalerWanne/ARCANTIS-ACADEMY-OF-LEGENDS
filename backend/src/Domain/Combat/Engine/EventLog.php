<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Engine;

/** Ereignisprotokoll einer Anfrage; höchstens 32 Ereignisse je Aktion. */
final class EventLog
{
    public const TYPES = [
        'round_start', 'essence_gain', 'draw', 'mercy_draw', 'exchange', 'cast', 'hit', 'miss', 'crit', 'damage',
        'absorb', 'heal', 'status_add', 'status_tick', 'status_expire', 'reaction', 'summon', 'shield_break',
        'phase_change', 'announce', 'defeat', 'flee', 'pause', 'resume', 'timeout', 'result', 'reward',
        'status_resist', 'announce_cancel',
    ];

    /** @var list<array{seq: int, round: int, type: string, payload: array<string, mixed>}> */
    private array $events = [];
    private int $inAction = 0;

    /** @param int $seq zuletzt vergebene Folgenummer (BattleState::$seq) */
    public function __construct(private int $seq = 0, private int $round = 0, private readonly int $budget = 32)
    {
    }

    public function setRound(int $round): void
    {
        $this->round = $round;
    }

    /** Beginnt eine neue Aktion: setzt den Budgetzähler zurück. */
    public function beginAction(): void
    {
        $this->inAction = 0;
    }

    /**
     * @param array<string, mixed> $payload
     * @throws RuleViolation event_budget | unknown_event_type
     */
    public function push(string $type, array $payload = []): void
    {
        if (!in_array($type, self::TYPES, true)) {
            throw new RuleViolation('unknown_event_type');
        }
        if ($this->inAction >= $this->budget) {
            throw new RuleViolation('event_budget');
        }
        $this->inAction++;
        $this->events[] = ['seq' => ++$this->seq, 'round' => $this->round, 'type' => $type, 'payload' => $payload];
    }

    /** @return list<array{seq: int, round: int, type: string, payload: array<string, mixed>}> */
    public function all(): array
    {
        return $this->events;
    }

    /** Zuletzt vergebene Folgenummer. */
    public function seq(): int
    {
        return $this->seq;
    }
}
