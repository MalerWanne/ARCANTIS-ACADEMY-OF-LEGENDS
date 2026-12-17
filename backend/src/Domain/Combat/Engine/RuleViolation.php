<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Engine;

/** Verstoß gegen eine Engine-Regel; `reason` ist ein stabiler Code (z. B. illegal_transition, event_budget). */
final class RuleViolation extends \RuntimeException
{
    public function __construct(public readonly string $reason)
    {
        parent::__construct($reason);
    }
}
