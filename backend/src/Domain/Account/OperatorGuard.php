<?php

declare(strict_types=1);

namespace Arcantis\Domain\Account;

use Arcantis\Domain\Security\Authorizer;
use Arcantis\Domain\System\Audit;
use Arcantis\Infra\Database;
use Arcantis\Kernel\HttpException;

/**
 * Schützt die kritischsten Operationen: Betreiberstatus, kritische Rechte, öffentliche Ränge.
 * Alle Methoden verlangen eine Begründung und schreiben ins Audit-Log.
 */
final class OperatorGuard
{
    public const RANK_GAME_MASTER = 1;

    public function __construct(
        private readonly Database $db,
        private readonly Authorizer $authorizer,
        private readonly Audit $audit,
    ) {
    }

    public function createFirstOperator(int $accountId): void
    {
        $this->db->transaction(function (Database $db) use ($accountId): void {
            if ((int) $db->scalar('SELECT COUNT(*) FROM account_operators FOR UPDATE') > 0) {
                throw HttpException::conflict('operator_exists', 'Es existiert bereits ein Betreiberaccount.');
            }
            $db->run('UPDATE accounts SET role_id = ? WHERE id = ?', [self::RANK_GAME_MASTER, $accountId]);
            $db->run('INSERT INTO account_operators (account_id, created_at) VALUES (?, UTC_TIMESTAMP(3))', [$accountId]);
            $this->audit->record($accountId, 'operator.create_first', 'account', (string) $accountId, 'Installation');
        });
        $this->authorizer->forget($accountId);
    }

    public function addOperator(int $actor, int $target, string $reason): void
    {
        $this->requireOperator($actor, $reason);
        $this->db->transaction(function (Database $db) use ($actor, $target, $reason): void {
            if ($db->scalar('SELECT id FROM accounts WHERE id = ? FOR UPDATE', [$target]) === null) {
                throw HttpException::notFound('Account nicht gefunden.');
            }
            $db->run('UPDATE accounts SET role_id = ? WHERE id = ?', [self::RANK_GAME_MASTER, $target]);
            $db->run('INSERT IGNORE INTO account_operators (account_id, created_at, created_by) VALUES (?, UTC_TIMESTAMP(3), ?)', [$target, $actor]);
            $this->audit->record($actor, 'operator.add', 'account', (string) $target, $reason);
        });
        $this->authorizer->forget($target);
    }

    public function removeOperator(int $actor, int $target, string $reason): void
    {
        $this->requireOperator($actor, $reason);
        $this->db->transaction(function (Database $db) use ($actor, $target, $reason): void {
            $count = (int) $db->scalar('SELECT COUNT(*) FROM account_operators FOR UPDATE');
            if ($db->scalar('SELECT account_id FROM account_operators WHERE account_id = ?', [$target]) === null) {
                throw HttpException::notFound('Dieser Account ist kein Betreiber.');
            }
            if ($count <= 1) {
                throw HttpException::conflict('last_operator', 'Der letzte Betreiberaccount kann nicht entfernt werden.');
            }
            $db->run('DELETE FROM account_operators WHERE account_id = ?', [$target]);
            $this->audit->record($actor, 'operator.remove', 'account', (string) $target, $reason);
        });
        $this->authorizer->forget($target);
    }

    /** Öffentlichen Rang setzen. Game Master darf nur ein Betreiber vergeben; Betreiber bleiben Game Master. */
    public function setRank(int $actor, int $target, int $rankId, string $reason): void
    {
        $this->requireReason($reason);
        if ($rankId < 1 || $rankId > 6) {
            throw HttpException::badRequest('invalid_rank', 'Unbekannter Rang.');
        }
        if (!$this->authorizer->can($actor, 'account.rank')) {
            throw HttpException::forbidden();
        }
        if ($rankId === self::RANK_GAME_MASTER && !$this->authorizer->isOperator($actor)) {
            throw HttpException::forbidden('Nur ein Betreiber kann den Rang Game Master vergeben.');
        }
        $current = (int) $this->db->scalar('SELECT role_id FROM accounts WHERE id = ?', [$target]);
        if ($current === 0) {
            throw HttpException::notFound('Account nicht gefunden.');
        }
        if ($current === self::RANK_GAME_MASTER && !$this->authorizer->isOperator($actor)) {
            throw HttpException::forbidden('Nur ein Betreiber kann einem Game Master den Rang entziehen.');
        }
        if ($this->authorizer->isOperator($target) && $rankId !== self::RANK_GAME_MASTER) {
            throw HttpException::conflict('operator_rank', 'Betreiberaccounts tragen öffentlich den Rang Game Master.');
        }
        $this->db->run('UPDATE accounts SET role_id = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?', [$rankId, $target]);
        $this->audit->record($actor, 'account.rank', 'account', (string) $target, $reason, ['rank' => $rankId]);
        $this->authorizer->forget($target);
    }

    public function grantPermission(int $actor, int $target, string $permKey, string $effect, string $reason): void
    {
        $this->requireReason($reason);
        $perm = $this->db->one('SELECT id, is_critical FROM permissions WHERE perm_key = ?', [$permKey]);
        if ($perm === null || !in_array($effect, ['grant', 'deny'], true)) {
            throw HttpException::badRequest('invalid_permission', 'Unbekannte Berechtigung.');
        }
        $needed = (int) $perm['is_critical'] === 1 ? 'perm.grant.critical' : 'perm.grant';
        if (!$this->authorizer->can($actor, $needed)) {
            throw HttpException::forbidden();
        }
        if ((int) $perm['is_critical'] === 1 && !$this->authorizer->isOperator($actor)) {
            throw HttpException::forbidden('Kritische Berechtigungen vergibt nur ein Betreiber.');
        }
        $this->db->run(
            'INSERT INTO account_permissions (account_id, permission_id, effect, granted_by, created_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP(3))
             ON DUPLICATE KEY UPDATE effect = VALUES(effect), granted_by = VALUES(granted_by), created_at = VALUES(created_at)',
            [$target, (int) $perm['id'], $effect, $actor],
        );
        $this->audit->record($actor, 'permission.' . $effect, 'account', (string) $target, $reason, ['permission' => $permKey]);
        $this->authorizer->forget($target);
    }

    /** Status ändern (Sperre). Betreiber sind geschützt; Game Master sperrt nur ein Betreiber; keine Selbstsperre. */
    public function setStatus(int $actor, int $target, string $status, string $reason): void
    {
        $this->requireReason($reason);
        if (!in_array($status, ['active', 'suspended', 'banned'], true)) {
            throw HttpException::badRequest('invalid_status', 'Unbekannter Accountstatus.');
        }
        if (!$this->authorizer->can($actor, 'player.ban')) {
            throw HttpException::forbidden();
        }
        if ($this->authorizer->isOperator($target)) {
            throw HttpException::conflict('operator_protected', 'Betreiberaccounts können nicht gesperrt werden.');
        }
        if ($actor === $target) {
            throw HttpException::conflict('self_status', 'Der eigene Account kann nicht gesperrt werden.');
        }
        $targetRank = $this->db->scalar('SELECT role_id FROM accounts WHERE id = ?', [$target]);
        if ($targetRank === null) {
            throw HttpException::notFound('Account nicht gefunden.');
        }
        if ((int) $targetRank === self::RANK_GAME_MASTER && !$this->authorizer->isOperator($actor)) {
            throw HttpException::forbidden('Einen Game Master kann nur ein Betreiber sperren.');
        }
        $this->db->run('UPDATE accounts SET status = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?', [$status, $target]);
        if ($status !== 'active') {
            $this->db->run('UPDATE account_sessions SET revoked_at = UTC_TIMESTAMP(3) WHERE account_id = ? AND revoked_at IS NULL', [$target]);
        }
        $this->audit->record($actor, 'account.status', 'account', (string) $target, $reason, ['status' => $status]);
    }

    private function requireOperator(int $actor, string $reason): void
    {
        $this->requireReason($reason);
        if (!$this->authorizer->isOperator($actor)) {
            throw HttpException::forbidden('Nur ein Betreiber darf das.');
        }
    }

    private function requireReason(string $reason): void
    {
        if (mb_strlen(trim($reason)) < 5) {
            throw HttpException::badRequest('reason_required', 'Bitte gib eine Begründung an (mindestens 5 Zeichen).');
        }
    }
}
