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

    /**
     * Stellt die Uhr auf den Beginn des nächsten Fensters von $windowSeconds (plus $offset Sekunden), damit ein Test
     * mit festen Zeitfenstern (Ratenbegrenzung) nie über eine Fenstergrenze läuft.
     */
    public function alignToWindow(int $windowSeconds, float $offset = 1.0): void
    {
        $t = (float) $this->now->format('U.u');
        $this->advance($windowSeconds - fmod($t, $windowSeconds) + $offset);
    }

    public function advance(float $seconds): void
    {
        $this->now = $this->now->modify(sprintf('%+d milliseconds', (int) round($seconds * 1000)));
    }
}
