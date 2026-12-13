<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Domain\Account\OperatorGuard;
use Arcantis\Domain\System\Seeder;
use Arcantis\Kernel\HttpException;

final class RanksAndPermissionsTest extends DbTestCase
{
    public function testExactlySixPublicRanksWithBindingSpelling(): void
    {
        (new Seeder(self::connection()))->run(); // idempotent
        $names = array_column(self::connection()->all('SELECT name FROM roles ORDER BY sort_order'), 'name');
        self::assertSame(['Game Master', 'Game Assistent', 'Helper', 'BETA TESTER', 'Premium', 'Spieler'], $names);
    }

    public function testNewAccountsArePlayersWithoutStaffRights(): void
    {
        $id = $this->createAccount();
        self::assertSame(6, (int) self::connection()->scalar('SELECT role_id FROM accounts WHERE id = ?', [$id]));
        self::assertFalse($this->app->authorizer->can($id, 'admin.access'));
        self::assertSame([], $this->app->authorizer->permissionsOf($id));
    }

    public function testCriticalPermissionsNeverComeFromRoles(): void
    {
        $gm = $this->createAccount('gm@arcantis.test');
        self::connection()->run('UPDATE accounts SET role_id = 1 WHERE id = ?', [$gm]);
        self::assertTrue($this->app->authorizer->can($gm, 'player.ban'));
        self::assertFalse($this->app->authorizer->can($gm, 'perm.grant.critical'));
        self::assertFalse($this->app->authorizer->can($gm, 'system.settings'));
        self::assertFalse($this->app->authorizer->can($gm, 'economy.grant'));
    }

    public function testBetaTesterAndPremiumHaveNoAdministrativeRights(): void
    {
        $beta = $this->createAccount('beta@arcantis.test');
        $premium = $this->createAccount('premium@arcantis.test');
        self::connection()->run('UPDATE accounts SET role_id = 4 WHERE id = ?', [$beta]);
        self::connection()->run('UPDATE accounts SET role_id = 5 WHERE id = ?', [$premium]);
        self::assertSame(['beta.access', 'feedback.beta'], array_keys($this->app->authorizer->permissionsOf($beta)));
        self::assertSame([], $this->app->authorizer->permissionsOf($premium));
    }

    public function testOperatorHasAllPermissionsAndIsGameMaster(): void
    {
        $op = $this->createAccount('op@arcantis.test');
        $guard = new OperatorGuard(self::connection(), $this->app->authorizer, $this->app->audit);
        $guard->createFirstOperator($op);
        self::assertSame(1, (int) self::connection()->scalar('SELECT role_id FROM accounts WHERE id = ?', [$op]));
        self::assertTrue($this->app->authorizer->can($op, 'perm.grant.critical'));
        $this->expectException(HttpException::class);
        $guard->createFirstOperator($this->createAccount('second@arcantis.test'));
    }

    public function testLastOperatorCannotBeRemovedOrBanned(): void
    {
        $op = $this->createAccount('op@arcantis.test');
        $guard = new OperatorGuard(self::connection(), $this->app->authorizer, $this->app->audit);
        $guard->createFirstOperator($op);
        try {
            $guard->removeOperator($op, $op, 'Testentfernung');
            self::fail('Letzter Betreiber darf nicht entfernt werden');
        } catch (HttpException $e) {
            self::assertSame('last_operator', $e->errorCode);
        }
        try {
            $guard->setStatus($op, $op, 'banned', 'Testsperre');
            self::fail('Betreiber darf nicht gesperrt werden');
        } catch (HttpException $e) {
            self::assertSame('operator_protected', $e->errorCode);
        }
        try {
            $guard->setRank($op, $op, 6, 'Testdegradierung');
            self::fail('Betreiber bleibt Game Master');
        } catch (HttpException $e) {
            self::assertSame('operator_rank', $e->errorCode);
        }
    }

    public function testOnlyOperatorGrantsCriticalPermissionsAndGameMasterRank(): void
    {
        $op = $this->createAccount('op@arcantis.test');
        $guard = new OperatorGuard(self::connection(), $this->app->authorizer, $this->app->audit);
        $guard->createFirstOperator($op);
        $gm = $this->createAccount('gm@arcantis.test');
        $target = $this->createAccount('target@arcantis.test');

        $guard->grantPermission($op, $gm, 'account.rank', 'grant', 'Rangverwaltung delegiert');
        $guard->grantPermission($op, $gm, 'perm.grant', 'grant', 'Rechteverwaltung delegiert');
        self::connection()->run('UPDATE accounts SET role_id = 1 WHERE id = ?', [$gm]);
        $this->app->authorizer->forget($gm);

        $guard->setRank($gm, $target, 3, 'Neuer Helper');
        self::assertSame(3, (int) self::connection()->scalar('SELECT role_id FROM accounts WHERE id = ?', [$target]));

        foreach ([fn () => $guard->setRank($gm, $target, 1, 'Beförderung'), fn () => $guard->grantPermission($gm, $target, 'system.settings', 'grant', 'Systemzugriff')] as $attempt) {
            try {
                $attempt();
                self::fail('Nicht-Betreiber darf das nicht');
            } catch (HttpException $e) {
                self::assertSame(403, $e->status);
            }
        }
        self::assertGreaterThanOrEqual(3, (int) self::connection()->scalar('SELECT COUNT(*) FROM admin_audit_logs'));
    }

    public function testDenyOverridesRolePermission(): void
    {
        $op = $this->createAccount('op@arcantis.test');
        $guard = new OperatorGuard(self::connection(), $this->app->authorizer, $this->app->audit);
        $guard->createFirstOperator($op);
        $helper = $this->createAccount('helper@arcantis.test');
        self::connection()->run('UPDATE accounts SET role_id = 3 WHERE id = ?', [$helper]);
        self::assertTrue($this->app->authorizer->can($helper, 'chat.moderate'));
        $guard->grantPermission($op, $helper, 'chat.moderate', 'deny', 'Vorübergehend entzogen');
        self::assertFalse($this->app->authorizer->can($helper, 'chat.moderate'));
    }

    public function testReasonIsMandatory(): void
    {
        $op = $this->createAccount('op@arcantis.test');
        $guard = new OperatorGuard(self::connection(), $this->app->authorizer, $this->app->audit);
        $guard->createFirstOperator($op);
        $this->expectException(HttpException::class);
        $guard->setRank($op, $this->createAccount('x@arcantis.test'), 4, '');
    }
}
