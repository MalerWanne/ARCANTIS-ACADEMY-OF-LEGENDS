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

    public function testNonOperatorGameMasterCannotDemoteOrBanOtherGameMastersOrSelf(): void
    {
        $op = $this->createAccount('op@arcantis.test');
        $guard = new OperatorGuard(self::connection(), $this->app->authorizer, $this->app->audit);
        $guard->createFirstOperator($op);
        $gmA = $this->createAccount('gm-a@arcantis.test');
        $gmB = $this->createAccount('gm-b@arcantis.test');
        $guard->grantPermission($op, $gmA, 'account.rank', 'grant', 'Rangverwaltung delegiert');
        self::connection()->run('UPDATE accounts SET role_id = 1 WHERE id IN (?, ?)', [$gmA, $gmB]);
        $this->app->authorizer->forget($gmA);
        $this->app->authorizer->forget($gmB);

        $attempts = [
            'demote' => [fn () => $guard->setRank($gmA, $gmB, 6, 'Degradierung'), 403],
            'ban_gm' => [fn () => $guard->setStatus($gmA, $gmB, 'banned', 'Sperrversuch'), 403],
            'ban_self' => [fn () => $guard->setStatus($gmA, $gmA, 'banned', 'Selbstsperre'), 409],
            'missing' => [fn () => $guard->setStatus($gmA, 999999, 'banned', 'Unbekannt'), 404],
        ];
        foreach ($attempts as $name => [$attempt, $status]) {
            try {
                $attempt();
                self::fail('Muss scheitern: ' . $name);
            } catch (HttpException $e) {
                self::assertSame($status, $e->status, $name);
            }
        }
        self::assertSame(1, (int) self::connection()->scalar('SELECT role_id FROM accounts WHERE id = ?', [$gmB]));
        self::assertSame('active', self::connection()->scalar('SELECT status FROM accounts WHERE id = ?', [$gmB]));

        // Der Betreiber darf beides
        $guard->setRank($op, $gmB, 6, 'Rückstufung durch Betreiber');
        self::assertSame(6, (int) self::connection()->scalar('SELECT role_id FROM accounts WHERE id = ?', [$gmB]));
    }

    public function testOperatorChangesValidateTargets(): void
    {
        $op = $this->createAccount('op@arcantis.test');
        $guard = new OperatorGuard(self::connection(), $this->app->authorizer, $this->app->audit);
        $guard->createFirstOperator($op);
        $second = $this->createAccount('zwei@arcantis.test');
        $player = $this->createAccount('spieler2@arcantis.test');
        $guard->addOperator($op, $second, 'Zweiter Betreiber');

        foreach ([fn () => $guard->addOperator($op, 999999, 'Unbekannt'), fn () => $guard->removeOperator($op, $player, 'Kein Betreiber')] as $attempt) {
            try {
                $attempt();
                self::fail('Muss scheitern');
            } catch (HttpException $e) {
                self::assertSame(404, $e->status);
            }
        }
        self::assertSame(2, (int) self::connection()->scalar('SELECT COUNT(*) FROM account_operators'));
    }

    public function testSeederRemovesStaleRolePermissions(): void
    {
        $permId = (int) self::connection()->scalar("SELECT id FROM permissions WHERE perm_key = 'world.spawn'");
        self::connection()->run('INSERT IGNORE INTO role_permissions (role_id, permission_id) VALUES (6, ?)', [$permId]);
        (new \Arcantis\Domain\System\Seeder(self::connection()))->run();
        self::assertNull(self::connection()->scalar('SELECT role_id FROM role_permissions WHERE role_id = 6 AND permission_id = ?', [$permId]));
    }

    public function testSeederRefreshesGameVersion(): void
    {
        self::connection()->run("UPDATE system_settings SET setting_value = '\"0.1.0-m1\"' WHERE setting_key = 'game.version'");
        // Betreiberwerte bleiben unangetastet: nur die Spielversion wird nachgezogen.
        self::connection()->run("UPDATE system_settings SET setting_value = 'false' WHERE setting_key = 'registration.open'");
        (new \Arcantis\Domain\System\Seeder(self::connection()))->run();
        self::assertSame('false', (string) self::connection()->scalar("SELECT setting_value FROM system_settings WHERE setting_key = 'registration.open'"));
        self::assertSame('"0.3.0-m2q"', (string) self::connection()->scalar("SELECT setting_value FROM system_settings WHERE setting_key = 'game.version'"));
        self::assertSame('0.3.0-m2q', ARCANTIS_VERSION);
    }
}
