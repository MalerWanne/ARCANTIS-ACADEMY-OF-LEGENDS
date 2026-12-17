<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Engine;

/** Kampfphasen (Spec 7.2) plus PAUSED (Spec 14.5). Übergänge stehen in TRANSITIONS; alles andere wirft. */
enum Phase: string
{
    case INIT = 'INIT';
    case ROUND_START = 'ROUND_START';
    case DRAW_CARDS = 'DRAW_CARDS';
    case SELECT_ACTION = 'SELECT_ACTION';
    case WAITING_FOR_ACTIONS = 'WAITING_FOR_ACTIONS';
    case RESOLVE_ACTIONS = 'RESOLVE_ACTIONS';
    case PLAY_ANIMATIONS = 'PLAY_ANIMATIONS';
    case APPLY_END_ROUND_EFFECTS = 'APPLY_END_ROUND_EFFECTS';
    case CHECK_RESULT = 'CHECK_RESULT';
    case NEXT_ROUND = 'NEXT_ROUND';
    case PAUSED = 'PAUSED';
    case VICTORY = 'VICTORY';
    case DEFEAT = 'DEFEAT';
    case FLED = 'FLED';
    case ABORTED = 'ABORTED';

    /**
     * PLAY_ANIMATIONS ist eine Client-Phase; der Server darf sie überspringen (RESOLVE_ACTIONS → APPLY_END_ROUND_EFFECTS).
     * ABORTED ist aus jeder nicht-terminalen Phase erreichbar. Flucht/Pause nur dort, wo der Spieler entscheidet.
     */
    private const TRANSITIONS = [
        'INIT' => ['ROUND_START', 'ABORTED'],
        'ROUND_START' => ['DRAW_CARDS', 'ABORTED'],
        'DRAW_CARDS' => ['SELECT_ACTION', 'ABORTED'],
        'SELECT_ACTION' => ['WAITING_FOR_ACTIONS', 'RESOLVE_ACTIONS', 'PAUSED', 'FLED', 'ABORTED'],
        'WAITING_FOR_ACTIONS' => ['SELECT_ACTION', 'RESOLVE_ACTIONS', 'PAUSED', 'FLED', 'ABORTED'],
        'RESOLVE_ACTIONS' => ['PLAY_ANIMATIONS', 'APPLY_END_ROUND_EFFECTS', 'ABORTED'],
        'PLAY_ANIMATIONS' => ['APPLY_END_ROUND_EFFECTS', 'ABORTED'],
        'APPLY_END_ROUND_EFFECTS' => ['CHECK_RESULT', 'ABORTED'],
        'CHECK_RESULT' => ['NEXT_ROUND', 'VICTORY', 'DEFEAT', 'ABORTED'],
        'NEXT_ROUND' => ['ROUND_START', 'ABORTED'],
        'PAUSED' => ['SELECT_ACTION', 'FLED', 'ABORTED'],
        'VICTORY' => [],
        'DEFEAT' => [],
        'FLED' => [],
        'ABORTED' => [],
    ];

    public function isTerminal(): bool
    {
        return self::TRANSITIONS[$this->value] === [];
    }

    public static function canTransition(self $from, self $to): bool
    {
        return in_array($to->value, self::TRANSITIONS[$from->value], true);
    }

    /** @throws RuleViolation illegal_transition */
    public static function assertTransition(self $from, self $to): void
    {
        if (!self::canTransition($from, $to)) {
            throw new RuleViolation('illegal_transition');
        }
    }

    /** @return list<self> */
    public function successors(): array
    {
        return array_map(static fn (string $v): self => self::from($v), self::TRANSITIONS[$this->value]);
    }
}
