<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Domain\Combat\IdempotencyStore;
use Arcantis\Kernel\HttpException;

/**
 * Idempotenz gebunden an Charakter, Endpunkt und Inhalt (M3-A, Task 2).
 */
final class IdempotencyStoreTest extends DbTestCase
{
    private const KEY = '3f1c9a52-7b0e-4d6a-9c1d-5e2a8b7f4c10';
    private const KEY_B = '9a7e2b44-1c3d-4e5f-8a6b-0d9c8e7f6a51';

    private int $charA = 0;
    private int $charB = 0;
    private IdempotencyStore $store;

    protected function setUp(): void
    {
        parent::setUp();
        $accountId = $this->createAccount();
        $this->charA = $this->createCharacter($accountId, 'Mira Funkenweg');
        $this->charB = $this->createCharacter($accountId, 'Tarn Eisbart');
        $this->store = new IdempotencyStore(self::connection());
    }

    private function createCharacter(int $accountId, string $name): int
    {
        $db = self::connection();
        $db->run("INSERT INTO characters (account_id, name, school, appearance, map_key, created_at) VALUES (?, ?, 'frost', '{}', 'arcantis.plaza', UTC_TIMESTAMP(3))", [$accountId, $name]);
        return $db->lastId();
    }

    /**
     * @param array<string, mixed> $payload
     * @return array{status: int, body: array<string, mixed>, replayed: bool}
     */
    private function callOnce(int $char, string $endpoint, string $key, array $payload, int &$calls): array
    {
        return self::connection()->transaction(function () use ($char, $endpoint, $key, $payload, &$calls): array {
            return $this->store->once($char, $endpoint, $key, $payload, function () use (&$calls): array {
                $calls++;
                return ['status' => 201, 'body' => ['combatRef' => 'arena.training:' . $calls]];
            });
        });
    }

    private function rows(): int
    {
        return (int) self::connection()->scalar('SELECT COUNT(*) FROM combat_idempotency');
    }

    public function testFirstCallRunsEffectAndStores(): void
    {
        $calls = 0;
        $r = $this->callOnce($this->charA, 'combat.begin', self::KEY, ['spawnKey' => 'a'], $calls);
        self::assertSame(['status' => 201, 'body' => ['combatRef' => 'arena.training:1'], 'replayed' => false], $r);
        self::assertSame(1, $calls);
        $row = self::connection()->one('SELECT endpoint, request_hash, response_status, response_body FROM combat_idempotency WHERE character_id = ?', [$this->charA]);
        self::assertSame('combat.begin', $row['endpoint'] ?? null);
        self::assertSame(IdempotencyStore::canonicalHash(['spawnKey' => 'a']), $row['request_hash'] ?? null);
        self::assertSame(201, (int) ($row['response_status'] ?? 0));
        self::assertSame(['combatRef' => 'arena.training:1'], json_decode((string) ($row['response_body'] ?? ''), true));
    }

    public function testSameKeySamePayloadReplaysWithoutEffect(): void
    {
        $calls = 0;
        $first = $this->callOnce($this->charA, 'combat.begin', self::KEY, ['spawnKey' => 'a'], $calls);
        $second = $this->callOnce($this->charA, 'combat.begin', self::KEY, ['spawnKey' => 'a'], $calls);
        self::assertSame(1, $calls);
        self::assertTrue($second['replayed']);
        self::assertSame($first['status'], $second['status']);
        self::assertSame($first['body'], $second['body']);
        self::assertSame(1, $this->rows());
    }

    public function testSameKeyOtherPayloadIs422Conflict(): void
    {
        $calls = 0;
        $this->callOnce($this->charA, 'combat.begin', self::KEY, ['spawnKey' => 'a'], $calls);
        try {
            $this->callOnce($this->charA, 'combat.begin', self::KEY, ['spawnKey' => 'b'], $calls);
            self::fail('422 erwartet');
        } catch (HttpException $e) {
            self::assertSame(422, $e->status);
            self::assertSame('idempotency_conflict', $e->errorCode);
        }
        self::assertSame(1, $calls);
    }

    public function testSameKeyOtherEndpointIs422Conflict(): void
    {
        $calls = 0;
        $this->callOnce($this->charA, 'combat.begin', self::KEY, ['spawnKey' => 'a'], $calls);
        try {
            $this->callOnce($this->charA, 'combat.flee', self::KEY, ['spawnKey' => 'a'], $calls);
            self::fail('422 erwartet');
        } catch (HttpException $e) {
            self::assertSame(422, $e->status);
            self::assertSame('idempotency_conflict', $e->errorCode);
        }
        self::assertSame(1, $calls);
    }

    public function testKeysAreScopedPerCharacter(): void
    {
        $calls = 0;
        $this->callOnce($this->charA, 'combat.begin', self::KEY, ['spawnKey' => 'a'], $calls);
        $b = $this->callOnce($this->charB, 'combat.begin', self::KEY, ['spawnKey' => 'a'], $calls);
        self::assertFalse($b['replayed']);
        self::assertSame(2, $calls);
        self::assertSame(2, $this->rows());
    }

    public function testPayloadKeyOrderDoesNotMatter(): void
    {
        $calls = 0;
        $this->callOnce($this->charA, 'combat.begin', self::KEY, ['a' => 1, 'nested' => ['x' => 1, 'y' => [3, 2]], 'b' => 2], $calls);
        $r = $this->callOnce($this->charA, 'combat.begin', self::KEY, ['b' => 2, 'nested' => ['y' => [3, 2], 'x' => 1], 'a' => 1], $calls);
        self::assertTrue($r['replayed']);
        self::assertSame(1, $calls);
        // Listenreihenfolge bleibt dagegen inhaltlich bedeutsam.
        self::assertNotSame(IdempotencyStore::canonicalHash(['l' => [1, 2]]), IdempotencyStore::canonicalHash(['l' => [2, 1]]));
        self::assertSame(64, strlen(IdempotencyStore::canonicalHash([])));
    }

    public function testFailedEffectStoresNothing(): void
    {
        try {
            self::connection()->transaction(fn (): array => $this->store->once($this->charA, 'combat.begin', self::KEY, [], static function (): array {
                throw HttpException::conflict('in_combat', 'Du kämpfst bereits.');
            }));
            self::fail('409 erwartet');
        } catch (HttpException $e) {
            self::assertSame('in_combat', $e->errorCode);
        }
        self::assertSame(0, $this->rows());
        // Derselbe Schlüssel darf danach regulär ausgeführt werden.
        $calls = 0;
        self::assertFalse($this->callOnce($this->charA, 'combat.begin', self::KEY, [], $calls)['replayed']);
    }

    public function testInvalidKeyRejected(): void
    {
        $calls = 0;
        foreach (['', 'abc', str_repeat('a', 200), '3F1C9A52-7B0E-4D6A-9C1D-5E2A8B7F4C10', '3f1c9a52-7b0e-1d6a-9c1d-5e2a8b7f4c10', '3f1c9a52-7b0e-4d6a-7c1d-5e2a8b7f4c10'] as $bad) {
            try {
                $this->callOnce($this->charA, 'combat.begin', $bad, [], $calls);
                self::fail('400 erwartet für ' . $bad);
            } catch (HttpException $e) {
                self::assertSame(400, $e->status);
                self::assertSame('invalid_idempotency_key', $e->errorCode);
            }
        }
        self::assertSame(0, $calls);
        self::assertSame(0, $this->rows());
    }

    public function testRequiresTransaction(): void
    {
        $this->expectException(\LogicException::class);
        $this->store->once($this->charA, 'combat.begin', self::KEY, [], static fn (): array => ['status' => 200, 'body' => []]);
    }

    public function testExpiredEntryIsRunAgain(): void
    {
        $calls = 0;
        $this->callOnce($this->charA, 'combat.begin', self::KEY, ['spawnKey' => 'a'], $calls);
        self::connection()->run('UPDATE combat_idempotency SET created_at = (UTC_TIMESTAMP(3) - INTERVAL 25 HOUR)');
        $r = $this->callOnce($this->charA, 'combat.begin', self::KEY, ['spawnKey' => 'other'], $calls);
        self::assertFalse($r['replayed']);
        self::assertSame(2, $calls);
        self::assertSame(1, $this->rows());
    }

    public function testCronPurgesOldEntries(): void
    {
        $calls = 0;
        $this->callOnce($this->charA, 'combat.begin', self::KEY, [], $calls);
        $this->callOnce($this->charA, 'combat.begin', self::KEY_B, [], $calls);
        self::connection()->run('UPDATE combat_idempotency SET created_at = (UTC_TIMESTAMP(3) - INTERVAL 25 HOUR) WHERE idem_key = ?', [self::KEY]);
        self::assertSame(1, IdempotencyStore::purgeExpired(self::connection()));
        self::assertSame(1, $this->rows());
        self::assertSame(self::KEY_B, self::connection()->scalar('SELECT idem_key FROM combat_idempotency'));
    }

    /**
     * Fix-Welle I1: Ein offener once() eines Charakters darf das once() eines ANDEREN Charakters nicht blockieren.
     * Vorher: SELECT … FOR UPDATE auf den fehlenden Schlüssel nahm eine Lückensperre (leere Tabelle), das INSERT des
     * zweiten Charakters wartete darauf (und lief bei gleichzeitigem Zugriff in Deadlock 1213). Zweite echte Verbindung.
     */
    public function testOpenOnceDoesNotBlockOtherCharacter(): void
    {
        $other = \Arcantis\Infra\Database::connect([
            'host' => (string) getenv('ARCANTIS_TEST_DB_HOST'),
            'name' => (string) getenv('ARCANTIS_TEST_DB_NAME'),
            'user' => (string) getenv('ARCANTIS_TEST_DB_USER'),
            'password' => (string) getenv('ARCANTIS_TEST_DB_PASSWORD'),
        ]);
        $other->pdo->exec('SET SESSION innodb_lock_wait_timeout = 2');
        $otherStore = new IdempotencyStore($other);
        $inner = null;
        self::connection()->transaction(function () use ($other, $otherStore, &$inner): void {
            $this->store->once($this->charA, 'combat.begin', self::KEY, [], function () use ($other, $otherStore, &$inner): array {
                // Transaktion A ist offen und hat ihren Schlüssel angefasst; B (anderer Charakter) muss sofort durchkommen.
                $started = microtime(true);
                $inner = $other->transaction(fn (): array => $otherStore->once($this->charB, 'combat.begin', self::KEY_B, [], static fn (): array => ['status' => 201, 'body' => ['b' => 1]]));
                self::assertLessThan(1.0, microtime(true) - $started, 'Charakter B hat auf die Sperre von Charakter A gewartet');
                return ['status' => 201, 'body' => ['a' => 1]];
            });
        });
        self::assertSame(['status' => 201, 'body' => ['b' => 1], 'replayed' => false], $inner);
        self::assertSame(2, $this->rows());
    }
}
