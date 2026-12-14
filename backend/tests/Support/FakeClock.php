<?php

declare(strict_types=1);

namespace Arcantis\Tests\Support;

use Arcantis\Infra\Clock;

/** Steuerbare Uhr für Tests. */
final class FakeClock extends Clock
{
    private \DateTimeImmutable $now;

    public function __construct()
    {
        $this->now = new \DateTimeImmutable('now', new \DateTimeZone('UTC'));
    }

    public function now(): \DateTimeImmutable
    {
        return $this->now;
    }

    public function advance(float $seconds): void
    {
        $this->now = $this->now->modify(sprintf('%+d milliseconds', (int) round($seconds * 1000)));
    }
}
