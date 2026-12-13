<?php

declare(strict_types=1);

namespace Arcantis\Domain\Security;

use Arcantis\Infra\Clock;
use Arcantis\Infra\Crypto;
use Arcantis\Infra\Database;

/**
 * Serverseitige Sessions. Der Cookie trägt ein 256-Bit-Token, in der DB liegt nur dessen HMAC.
 */
final class SessionManager
{
    public const LIFETIME = 30 * 86400;
    private const TOUCH_INTERVAL = 60;

    public function __construct(
        private readonly Database $db,
        private readonly Crypto $crypto,
        private readonly Clock $clock,
        public readonly string $cookieName,
        public readonly bool $secureCookie,
    ) {
    }

    /** @return array{token: string, expires: int} */
    public function create(int $accountId, string $userAgent, string $ip): array
    {
        $token = Crypto::token(32);
        $expires = $this->clock->timestamp() + self::LIFETIME;
        $this->db->run(
            'INSERT INTO account_sessions (account_id, token_hash, user_agent, ip_hash, created_at, last_seen_at, expires_at)
             VALUES (?, ?, ?, ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3), FROM_UNIXTIME(?))',
            [$accountId, $this->crypto->hmac($token), mb_substr($userAgent, 0, 255), $this->ipHash($ip), $expires],
        );
        return ['token' => $token, 'expires' => $expires];
    }

    /** @return array{session_id: int, account_id: int}|null */
    public function resolve(?string $token): ?array
    {
        if ($token === null || $token === '' || strlen($token) > 100) {
            return null;
        }
        $row = $this->db->one(
            'SELECT s.id, s.account_id, UNIX_TIMESTAMP(s.last_seen_at) AS seen, a.status
               FROM account_sessions s JOIN accounts a ON a.id = s.account_id
              WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > UTC_TIMESTAMP(3)',
            [$this->crypto->hmac($token)],
        );
        if ($row === null || $row['status'] !== 'active') {
            return null;
        }
        if ($this->clock->timestamp() - (int) $row['seen'] > self::TOUCH_INTERVAL) {
            $this->db->run('UPDATE account_sessions SET last_seen_at = UTC_TIMESTAMP(3) WHERE id = ?', [(int) $row['id']]);
        }
        return ['session_id' => (int) $row['id'], 'account_id' => (int) $row['account_id']];
    }

    public function revoke(int $sessionId): void
    {
        $this->db->run('UPDATE account_sessions SET revoked_at = UTC_TIMESTAMP(3) WHERE id = ?', [$sessionId]);
    }

    public function revokeAll(int $accountId): void
    {
        $this->db->run('UPDATE account_sessions SET revoked_at = UTC_TIMESTAMP(3) WHERE account_id = ? AND revoked_at IS NULL', [$accountId]);
    }

    public function ipHash(string $ip): string
    {
        return $this->crypto->hmac('ip:' . $ip);
    }

    public function onlineAccounts(int $withinSeconds = 300): int
    {
        return (int) $this->db->scalar(
            'SELECT COUNT(DISTINCT account_id) FROM account_sessions WHERE revoked_at IS NULL AND last_seen_at > (UTC_TIMESTAMP(3) - INTERVAL ? SECOND)',
            [$withinSeconds],
        );
    }

    public function prune(): int
    {
        return $this->db->run('DELETE FROM account_sessions WHERE expires_at < UTC_TIMESTAMP(3) OR revoked_at < (UTC_TIMESTAMP(3) - INTERVAL 7 DAY)')->rowCount();
    }
}
