<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Domain\System\Seeder;
use Arcantis\Infra\Clock;
use Arcantis\Infra\Config;
use Arcantis\Infra\Database;
use Arcantis\Infra\Migrator;
use Arcantis\Kernel\App;
use Arcantis\Kernel\Request;
use Arcantis\Kernel\Response;
use PHPUnit\Framework\TestCase;

/**
 * Integrationstests gegen eine echte MariaDB/MySQL-Testdatenbank.
 * Das Schema wird pro Testklasse frisch migriert, Daten pro Test geleert.
 */
abstract class DbTestCase extends TestCase
{
    protected static ?Database $db = null;
    protected App $app;

    public static function setUpBeforeClass(): void
    {
        $db = self::connection();
        $db->pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
        foreach ($db->all('SHOW TABLES') as $row) {
            $db->pdo->exec('DROP TABLE `' . str_replace('`', '', (string) array_values($row)[0]) . '`');
        }
        $db->pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
        (new Migrator($db, ARCANTIS_ROOT . '/database/migrations'))->migrate();
    }

    protected static function connection(): Database
    {
        return self::$db ??= Database::connect([
            'host' => (string) getenv('ARCANTIS_TEST_DB_HOST'),
            'name' => (string) getenv('ARCANTIS_TEST_DB_NAME'),
            'user' => (string) getenv('ARCANTIS_TEST_DB_USER'),
            'password' => (string) getenv('ARCANTIS_TEST_DB_PASSWORD'),
        ]);
    }

    protected function setUp(): void
    {
        $db = self::connection();
        $db->pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
        foreach (['combat_events', 'combat_actions', 'combat_rewards', 'combat_participants', 'combat_sessions', 'character_wallet_ledger', 'character_spells', 'character_milestones', 'combat_idempotency', 'character_spawn_cooldowns', 'client_error_logs', 'character_combat_state', 'character_wallets', 'character_positions', 'character_flags', 'character_dialogue_state', 'anti_cheat_events', 'characters', 'account_sessions', 'account_permissions', 'account_operators', 'accounts', 'rate_limits',
            'security_events', 'admin_audit_logs', 'announcements', 'system_settings', 'idempotency_keys'] as $table) {
            $db->pdo->exec("DELETE FROM {$table}");
        }
        $db->pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
        (new Seeder($db))->run();
        $this->app = $this->makeApp();
    }

    protected function makeApp(?Clock $clock = null): App
    {
        return new App(new Config([
            'app' => ['key' => base64_encode(str_repeat('k', 32)), 'allowed_origins' => ['http://arcantis.test']],
            'session' => ['secure' => false],
        ]), self::connection(), $clock);
    }

    protected function createAccount(string $email = 'spieler@arcantis.test', string $password = 'sternenstaub42'): int
    {
        return $this->app->accounts->register($email, $password, true, '10.0.0.' . random_int(1, 250));
    }

    /**
     * Simuliert einen HTTP-Request inkl. Cookies und CSRF.
     * @param array<string, mixed>|null $body
     * @param array<string, string> $cookies
     */
    protected function request(string $method, string $path, ?array $body = null, array $cookies = [], bool $withCsrf = true, ?string $origin = 'http://arcantis.test'): Response
    {
        $headers = ['content-type' => 'application/json', 'user-agent' => 'phpunit'];
        if ($origin !== null) {
            $headers['origin'] = $origin;
        }
        if ($withCsrf) {
            $cookies['arc_csrf'] ??= str_repeat('c', 43);
            $headers['x-csrf-token'] = $cookies['arc_csrf'];
        }
        $request = new Request($method, $path, $headers, $cookies, [], $body === null ? '' : (string) json_encode($body), '10.1.2.3');
        return $this->app->handle($request);
    }

    /** @return array<string, mixed> */
    protected static function body(Response $response): array
    {
        return (array) json_decode($response->body, true);
    }

    protected static function sessionCookie(Response $response): string
    {
        foreach ($response->cookies() as $cookie) {
            if (str_starts_with($cookie, 'arc_sid=')) {
                return rawurldecode(explode(';', substr($cookie, 8))[0]);
            }
        }
        self::fail('Kein Session-Cookie gesetzt');
    }
}
