<?php

declare(strict_types=1);

namespace Arcantis\Domain\System;

use Arcantis\Infra\Database;

/** Append-only Audit-Log für administrative und sicherheitsrelevante Aktionen. */
final class Audit
{
    public function __construct(private readonly Database $db)
    {
    }

    /** @param array<string, mixed> $details */
    public function record(?int $actor, string $action, ?string $targetType = null, ?string $targetId = null, ?string $reason = null, array $details = []): void
    {
        $this->db->run(
            'INSERT INTO admin_audit_logs (actor_account_id, action, target_type, target_id, reason, details, created_at)
             VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))',
            [$actor, $action, $targetType, $targetId, $reason, $details === [] ? null : json_encode($details, JSON_UNESCAPED_UNICODE)],
        );
    }

    /** @param array<string, mixed> $details */
    public function security(string $type, ?int $accountId, ?string $ipHash, array $details = []): void
    {
        $this->db->run(
            'INSERT INTO security_events (event_type, account_id, ip_hash, details, created_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP(3))',
            [$type, $accountId, $ipHash, $details === [] ? null : json_encode($details, JSON_UNESCAPED_UNICODE)],
        );
    }
}
