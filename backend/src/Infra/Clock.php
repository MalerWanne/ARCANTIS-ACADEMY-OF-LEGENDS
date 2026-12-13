<?php

declare(strict_types=1);

namespace Arcantis\Infra;

/** Zentrale UTC-Zeitquelle (in Tests ersetzbar). */
class Clock
{
    public function now(): \DateTimeImmutable
    {
        return new \DateTimeImmutable('now', new \DateTimeZone('UTC'));
    }

    public function timestamp(): int
    {
        return $this->now()->getTimestamp();
    }

    public function sql(?int $offsetSeconds = 0): string
    {
        return $this->now()->modify(sprintf('%+d seconds', $offsetSeconds ?? 0))->format('Y-m-d H:i:s.v');
    }
}
