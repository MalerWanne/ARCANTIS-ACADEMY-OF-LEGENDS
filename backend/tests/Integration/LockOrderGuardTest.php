<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Domain\Combat\CombatGate;
use Arcantis\Domain\Combat\CombatLock;
use Arcantis\Domain\Combat\CombatState;
use Arcantis\Domain\World\ContentRepository;
use Arcantis\Domain\World\WorldService;
use Arcantis\Infra\Database;
use Arcantis\Kernel\HttpException;
use Arcantis\Tests\Support\FakeClock;

/**
 * Erzwungene Sperrreihenfolge (M3-B, Task 2): WorldService::lockPosition (und künftig CombatRepository::lockSession)
 * wirft \LogicException('lock_order'), wenn die Kampfzeile des Charakters in der laufenden Transaktion nicht über
 * CombatLock::acquire gesperrt wurde. Die Registrierung gilt je Database-Instanz und nur für die offene Transaktion.
 */
final class LockOrderGuardTest extends DbTestCase
{
    private const APPEARANCE = ['body' => 'average', 'skin' => 's3', 'face' => 'soft', 'eyes' => 'bright', 'eyeColor' => 'green',
        'hair' => 'tousled', 'hairColor' => 'copper', 'outfit' => 'novice', 'robeColor' => 'arcane'];
    private const KEY = '0b5c7f0e-6a3b-4c2d-9e8f-1a2b3c4d5e6f';

    private FakeClock $clock;
    private string $sid = '';
    private int $accountId = 0;
    private int $charId = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = new FakeClock();
        $this->app = $this->makeApp($this->clock);
        $res = $this->request('POST', '/api/v1/auth/register', ['email' => 'ordnung@arcantis.test', 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        $this->sid = self::sessionCookie($res);
        $res = $this->request('POST', '/api/v1/characters', ['name' => 'Ilva Reifglanz', 'school' => 'frost', 'appearance' => self::APPEARANCE], ['arc_sid' => $this->sid]);
        $this->charId = (int) self::body($res)['data']['character']['id'];
        self::assertSame(200, $this->request('POST', '/api/v1/characters/' . $this->charId . '/select', [], ['arc_sid' => $this->sid])->status);
        $this->accountId = (int) self::connection()->scalar('SELECT account_id FROM characters WHERE id = ?', [$this->charId]);
    }

    private function world(): WorldService
    {
        return new WorldService(self::connection(), $this->clock, new ContentRepository(), new CombatState(self::connection()));
    }

    /** @return array{id: int, map_key: string} */
    private function char(): array
    {
        return ['id' => $this->charId, 'map_key' => (string) self::connection()->scalar('SELECT map_key FROM characters WHERE id = ?', [$this->charId])];
    }

    private static function assertLockOrder(callable $fn): void
    {
        try {
            $fn();
            self::fail('lock_order erwartet');
        } catch (\LogicException $e) {
            self::assertSame('lock_order', $e->getMessage());
        }
    }

    public function testLockPositionWithoutAcquireThrows(): void
    {
        $world = $this->world();
        self::assertLockOrder(fn () => self::connection()->transaction(fn (): array => $world->lockPosition($this->char())));
        // Außerhalb einer Transaktion ist ebenfalls nichts gehalten.
        self::assertLockOrder(fn () => $world->lockPosition($this->char()));
        self::assertFalse((new CombatLock(self::connection()))->isHeld($this->charId));
    }

    public function testLockPositionAfterAcquireWorks(): void
    {
        $world = $this->world();
        $pos = self::connection()->transaction(function () use ($world): array {
            $lock = new CombatLock(self::connection());
            self::assertFalse($lock->isHeld($this->charId));
            $lock->acquire($this->charId);
            // Registrierung gilt je Database-Instanz, nicht je CombatLock-Objekt.
            self::assertTrue((new CombatLock(self::connection()))->isHeld($this->charId));
            CombatLock::assertHeld(self::connection(), $this->charId);
            self::assertFalse($lock->isHeld($this->charId + 1000), 'nur der gesperrte Charakter gilt als gehalten');
            return $world->lockPosition($this->char());
        });
        self::assertSame('arcantis.plaza', $pos['map']);
    }

    public function testHeldResetsAfterCommitAndRollback(): void
    {
        $db = self::connection();
        $lock = new CombatLock($db);
        $world = $this->world();

        // Commit.
        $db->transaction(fn (): array => $lock->acquire($this->charId));
        self::assertFalse($lock->isHeld($this->charId), 'nach Commit nichts gehalten');
        $db->transaction(function () use ($lock, $world): void {
            self::assertFalse($lock->isHeld($this->charId), 'neue Transaktion erbt nichts');
            self::assertLockOrder(fn () => $world->lockPosition($this->char()));
        });

        // Rollback durch Ausnahme in Database::transaction.
        try {
            $db->transaction(function () use ($lock): void {
                $lock->acquire($this->charId);
                self::assertTrue($lock->isHeld($this->charId));
                throw new \RuntimeException('abbrechen');
            });
        } catch (\RuntimeException $e) {
            self::assertSame('abbrechen', $e->getMessage());
        }
        self::assertFalse($lock->isHeld($this->charId), 'nach Rollback nichts gehalten');
        $db->transaction(function () use ($lock, $world): void {
            self::assertFalse($lock->isHeld($this->charId));
            self::assertLockOrder(fn () => $world->lockPosition($this->char()));
        });

        // Andere Database-Instanz (eigene Verbindung) sieht die Registrierung nicht.
        $other = Database::connect([
            'host' => (string) getenv('ARCANTIS_TEST_DB_HOST'),
            'name' => (string) getenv('ARCANTIS_TEST_DB_NAME'),
            'user' => (string) getenv('ARCANTIS_TEST_DB_USER'),
            'password' => (string) getenv('ARCANTIS_TEST_DB_PASSWORD'),
        ]);
        $db->transaction(function () use ($lock, $other): void {
            $lock->acquire($this->charId);
            self::assertFalse((new CombatLock($other))->isHeld($this->charId));
            $other->transaction(fn () => self::assertLockOrder(fn () => CombatLock::assertHeld($other, $this->charId)));
        });
    }

    public function testEveryWorldWritePathAcquiresFirst(): void
    {
        $world = $this->world();
        self::assertSame(200, $this->request('GET', '/api/v1/world/state', null, ['arc_sid' => $this->sid])->status);
        $path = [[7.5, 8.5]];
        $actions = [
            'state' => fn () => $world->state($this->accountId),
            'sync' => fn () => $world->sync($this->accountId, 'arcantis.plaza', $path, 's'),
            'usePortal' => fn () => $world->usePortal($this->accountId, 'nirgendwo', 'arcantis.plaza', null, 's'),
            'talk' => fn () => $world->talk($this->accountId, 'vaelorian', 'arcantis.plaza', $path, 's'),
            'choose' => fn () => $world->choose($this->accountId, 'vaelorian', 'start', 0),
            'discover' => fn () => $world->discover($this->accountId, 'arena_constellations', 'arcantis.plaza', $path, 's'),
            'completeProlog' => fn () => $world->completeProlog($this->accountId),
            'completeArrival' => fn () => $world->completeArrival($this->accountId),
        ];
        foreach ($actions as $name => $action) {
            $this->clock->advance(2.5);
            try {
                $action();
            } catch (HttpException) {
                // Fachliche Ablehnung ist erlaubt – nur lock_order darf nicht auftreten (\LogicException fliegt durch).
            }
            self::assertFalse((new CombatLock(self::connection()))->isHeld($this->charId), $name);
        }

        // Kampfbeginn und -ende mit echtem Guard: neben die Übungspuppe stellen.
        self::connection()->run('UPDATE character_positions SET map_key = ?, x = ?, y = ? WHERE character_id = ?', ['arcantis.arena', 7.5, 6.5, $this->charId]);
        self::connection()->run('UPDATE characters SET map_key = ? WHERE id = ?', ['arcantis.arena', $this->charId]);
        $gate = new CombatGate(self::connection(), $this->clock, new ContentRepository(), $world);
        $res = $gate->begin($this->accountId, 'arcantis.arena:dummy_nw', self::KEY, fn (array $char): array => ['combatRef' => 'guard-1', 'body' => []]);
        self::assertSame(201, $res['status']);
        $back = $gate->finish($this->charId, 'guard-1', 'victory', 'arcantis.arena:dummy_nw', 0);
        self::assertSame('arcantis.arena', $back['map']);
    }
}
