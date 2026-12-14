<?php

declare(strict_types=1);

namespace Arcantis\Domain\Security;

use Arcantis\Infra\Clock;
use Arcantis\Infra\Database;
use Arcantis\Kernel\HttpException;

/** Festfenster-Rate-Limit in der Datenbank (funktioniert ohne APCu/Redis). */
final class RateLimiter
{
    public function __construct(private readonly Database $db, private readonly Clock $clock)
    {
    }

    /** Wirft 429, wenn $key im aktuellen Fenster mehr als $max Treffer hat. */
    public function hit(string $key, int $max, int $windowSeconds): void
    {
        $window = intdiv($this->clock->timestamp(), $windowSeconds) * $windowSeconds;
        $bucket = hash('sha256', $key);
        $this->db->run(
            'INSERT INTO rate_limits (bucket_key, window_start, hits) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE hits = hits + 1',
            [$bucket, $window],
        );
        $hits = (int) $this->db->scalar('SELECT hits FROM rate_limits WHERE bucket_key = ? AND window_start = ?', [$bucket, $window]);
        if ($hits > $max) {
            $retry = $window + $windowSeconds - $this->clock->timestamp();
            throw new HttpException(429, 'rate_limited', 'Zu viele Versuche. Bitte warte einen Moment.', ['retryAfter' => $retry]);
        }
    }

    public function prune(): int
    {
        return $this->db->run('DELETE FROM rate_limits WHERE window_start < ?', [$this->clock->timestamp() - 86400])->rowCount();
    }
}
