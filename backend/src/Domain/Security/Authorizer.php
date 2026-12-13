<?php

declare(strict_types=1);

namespace Arcantis\Domain\Security;

use Arcantis\Infra\Database;
use Arcantis\Kernel\HttpException;

/**
 * Zentrale Berechtigungsprüfung.
 * Effektive Rechte = Rollenrechte + Account-Grants − Account-Denies.
 * Betreiberaccounts besitzen alle Rechte. Kritische Rechte kommen nie über Rollen.
 */
final class Authorizer
{
    /** @var array<int, array<string, true>> */
    private array $cache = [];

    public function __construct(private readonly Database $db)
    {
    }

    public function isOperator(int $accountId): bool
    {
        return $this->db->scalar('SELECT 1 FROM account_operators WHERE account_id = ?', [$accountId]) !== null;
    }

    /** @return array<string, true> */
    public function permissionsOf(int $accountId): array
    {
        if (isset($this->cache[$accountId])) {
            return $this->cache[$accountId];
        }
        if ($this->isOperator($accountId)) {
            $keys = array_column($this->db->all('SELECT perm_key FROM permissions'), 'perm_key');
        } else {
            $keys = array_column($this->db->all(
                'SELECT p.perm_key FROM accounts a
                   JOIN role_permissions rp ON rp.role_id = a.role_id
                   JOIN permissions p ON p.id = rp.permission_id AND p.is_critical = 0
                  WHERE a.id = :id
                 UNION
                 SELECT p.perm_key FROM account_permissions ap JOIN permissions p ON p.id = ap.permission_id
                  WHERE ap.account_id = :id2 AND ap.effect = \'grant\'',
                ['id' => $accountId, 'id2' => $accountId],
            ), 'perm_key');
            $denied = array_column($this->db->all(
                'SELECT p.perm_key FROM account_permissions ap JOIN permissions p ON p.id = ap.permission_id
                  WHERE ap.account_id = ? AND ap.effect = \'deny\'',
                [$accountId],
            ), 'perm_key');
            $keys = array_diff($keys, $denied);
        }
        $set = [];
        foreach ($keys as $k) {
            $set[(string) $k] = true;
        }
        return $this->cache[$accountId] = $set;
    }

    public function can(int $accountId, string $permission): bool
    {
        return isset($this->permissionsOf($accountId)[$permission]);
    }

    public function require(int $accountId, string $permission): void
    {
        if (!$this->can($accountId, $permission)) {
            throw HttpException::forbidden();
        }
    }

    public function forget(int $accountId): void
    {
        unset($this->cache[$accountId]);
    }
}
