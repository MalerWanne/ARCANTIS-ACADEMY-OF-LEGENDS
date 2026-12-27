<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Domain\Combat\CombatLock;
use Arcantis\Domain\Combat\CombatState;
use Arcantis\Domain\World\ContentRepository;
use Arcantis\Domain\World\WorldService;
use Arcantis\Infra\Database;
use Arcantis\Kernel\HttpException;
use Arcantis\Tests\Support\FakeClock;

/**
 * Sperrreihenfolge (M3-A, Task 1): character_combat_state → character_positions → combat_sessions → Teilnehmer/Belohnungen.
 * Jede schreibende Weltaktion sperrt als ERSTE Anweisung ihrer Transaktion die Kampfzeile (CombatLock::acquire);
 * GET /world/state schreibt keine Kampfzeile. Schließt die M2-Wettlaufbedingung (KNOWN_ISSUES #28).
 */
final class CombatLockTest extends DbTestCase
{
    private const APPEARANCE = ['body' => 'average', 'skin' => 's3', 'face' => 'soft', 'eyes' => 'bright', 'eyeColor' => 'green',
        'hair' => 'tousled', 'hairColor' => 'copper', 'outfit' => 'novice', 'robeColor' => 'arcane'];

    private FakeClock $clock;
    private string $sid = '';
    private int $accountId = 0;
    private int $charId = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = new FakeClock();
        $this->app = $this->makeApp($this->clock);
    }

    private function player(): void
    {
        $res = $this->request('POST', '/api/v1/auth/register', ['email' => 'sperre@arcantis.test', 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        $this->sid = self::sessionCookie($res);
        $res = $this->request('POST', '/api/v1/characters', ['name' => 'Mira Funkenweg', 'school' => 'frost', 'appearance' => self::APPEARANCE], ['arc_sid' => $this->sid]);
        $this->charId = (int) self::body($res)['data']['character']['id'];
        self::assertSame(200, $this->request('POST', '/api/v1/characters/' . $this->charId . '/select', [], ['arc_sid' => $this->sid])->status);
        $this->accountId = (int) self::connection()->scalar('SELECT account_id FROM characters WHERE id = ?', [$this->charId]);
    }

    private function lock(): CombatLock
    {
        return new CombatLock(self::connection());
    }

    private function combatRows(): int
    {
        return (int) self::connection()->scalar('SELECT COUNT(*) FROM character_combat_state WHERE character_id = ?', [$this->charId]);
    }

    /** Zweite, unabhängige Verbindung (eigene Sitzung, eigene Sperren). */
    private static function secondConnection(): Database
    {
        return Database::connect([
            'host' => (string) getenv('ARCANTIS_TEST_DB_HOST'),
            'name' => (string) getenv('ARCANTIS_TEST_DB_NAME'),
            'user' => (string) getenv('ARCANTIS_TEST_DB_USER'),
            'password' => (string) getenv('ARCANTIS_TEST_DB_PASSWORD'),
        ]);
    }

    /** Versucht die Zeile sofort zu sperren; true = gesperrt (von der anderen Verbindung gehalten). */
    private static function isLockedElsewhere(Database $other, string $table, int $characterId): bool
    {
        try {
            // Autocommit: eine gelungene Sperre wird sofort wieder freigegeben.
            $other->one("SELECT character_id FROM {$table} WHERE character_id = ? FOR UPDATE NOWAIT", [$characterId]);
            return false;
        } catch (\PDOException $e) {
            $code = (int) ($e->errorInfo[1] ?? 0);
            self::assertContains($code, [1205, 3572], 'Unerwarteter Fehler: ' . $e->getMessage());
            return true;
        }
    }

    public function testAcquireOutsideTransactionThrows(): void
    {
        $this->player();
        $this->expectException(\LogicException::class);
        $this->lock()->acquire($this->charId);
    }

    public function testAcquireCreatesIdleRowAndReturnsVersion0(): void
    {
        $this->player();
        self::connection()->run('DELETE FROM character_combat_state WHERE character_id = ?', [$this->charId]);
        self::assertSame(0, $this->combatRows());
        $state = self::connection()->transaction(fn (): array => $this->lock()->acquire($this->charId));
        self::assertSame(['status' => 'idle', 'combatRef' => null, 'stateVersion' => 0], $state);
        self::assertSame(1, $this->combatRows());
        // Zweiter Aufruf liest dieselbe Zeile, legt keine weitere an.
        self::assertSame($state, self::connection()->transaction(fn (): array => $this->lock()->acquire($this->charId)));
    }

    /** M3-B: isHeld nur innerhalb der Transaktion, die acquire() gerufen hat; außerhalb nie. */
    public function testIsHeldOnlyWithinAcquiringTransaction(): void
    {
        $this->player();
        $lock = $this->lock();
        self::assertFalse($lock->isHeld($this->charId), 'außerhalb einer Transaktion');
        self::connection()->transaction(function () use ($lock): void {
            self::assertFalse($lock->isHeld($this->charId), 'vor acquire');
            $lock->acquire($this->charId);
            self::assertTrue($lock->isHeld($this->charId), 'nach acquire');
            // Verschachtelte Transaktion läuft in der äußeren: weiterhin gehalten.
            self::connection()->transaction(fn () => self::assertTrue($lock->isHeld($this->charId), 'verschachtelt'));
        });
        self::assertFalse($lock->isHeld($this->charId), 'nach Commit');
    }

    /** M3-B: assertHeld wirft \LogicException('lock_order') ohne vorheriges acquire, sonst nichts. */
    public function testAssertHeldThrowsLockOrderWithoutAcquire(): void
    {
        $this->player();
        $db = self::connection();
        foreach ([false, true] as $inTransaction) {
            try {
                $inTransaction ? $db->transaction(fn () => CombatLock::assertHeld($db, $this->charId)) : CombatLock::assertHeld($db, $this->charId);
                self::fail('lock_order erwartet');
            } catch (\LogicException $e) {
                self::assertSame('lock_order', $e->getMessage());
            }
        }
        $db->transaction(function () use ($db): void {
            $this->lock()->acquire($this->charId);
            CombatLock::assertHeld($db, $this->charId);
        });
        $this->addToAssertionCount(1);
    }

    public function testNewCharacterHasIdleRow(): void
    {
        $this->player();
        $row = self::connection()->one('SELECT status, combat_ref, state_version FROM character_combat_state WHERE character_id = ?', [$this->charId]);
        self::assertSame(['status' => 'idle', 'combat_ref' => null, 'state_version' => 0], $row);
    }

    public function testWorldStateGetWritesNoCombatRow(): void
    {
        $this->player();
        self::connection()->run('DELETE FROM character_combat_state WHERE character_id = ?', [$this->charId]);
        $res = $this->request('GET', '/api/v1/world/state', null, ['arc_sid' => $this->sid]);
        self::assertSame(200, $res->status, $res->body);
        self::assertSame(['status' => 'idle'], self::body($res)['data']['combat']);
        self::assertSame(0, $this->combatRows(), 'GET /world/state legt keine Kampfzeile an');
    }

    /**
     * Haltepunkt direkt nach CombatLock::acquire: Eine zweite Verbindung findet die Kampfzeile gesperrt,
     * die Positionszeile aber noch frei – die Kampfzeile ist also die ERSTE Sperre jeder schreibenden Weltaktion.
     */
    public function testWorldWriteActionsLockCombatRowFirst(): void
    {
        $this->player();
        // Positionszeile anlegen (GET schreibt Position, keine Kampfzeile).
        self::assertSame(200, $this->request('GET', '/api/v1/world/state', null, ['arc_sid' => $this->sid])->status);
        $other = self::secondConnection();
        $other->pdo->exec('SET SESSION innodb_lock_wait_timeout = 1');
        $seen = [];
        $hook = function (int $characterId) use ($other, &$seen): void {
            self::assertSame($this->charId, $characterId);
            $seen[] = [
                'combat' => self::isLockedElsewhere($other, 'character_combat_state', $characterId),
                'position' => self::isLockedElsewhere($other, 'character_positions', $characterId),
            ];
        };
        $world = new WorldService(self::connection(), $this->clock, new ContentRepository(), new CombatState(self::connection()), $hook);
        $path = [[7.5, 8.5]];
        $actions = [
            'sync' => fn () => $world->sync($this->accountId, 'arcantis.plaza', $path, 's'),
            'usePortal' => fn () => $world->usePortal($this->accountId, 'nirgendwo', 'arcantis.plaza', null, 's'),
            'talk' => fn () => $world->talk($this->accountId, 'vaelorian', 'arcantis.plaza', null, 's'),
            'choose' => fn () => $world->choose($this->accountId, 'vaelorian', 'start', 0),
            'completeProlog' => fn () => $world->completeProlog($this->accountId),
            'completeArrival' => fn () => $world->completeArrival($this->accountId),
            'discover' => fn () => $world->discover($this->accountId, 'arena_constellations', 'arcantis.plaza', null, 's'),
            // moveFirst: mitgeschickte Wegpunkte laufen in einer eigenen Transaktion – auch sie sperrt zuerst.
            'moveFirst' => fn () => $world->talk($this->accountId, 'vaelorian', 'arcantis.plaza', $path, 's'),
        ];
        foreach ($actions as $name => $action) {
            $seen = [];
            $this->clock->advance(2.5);
            try {
                $action();
            } catch (HttpException) {
                // Fachliche Ablehnung NACH der Sperre ist hier egal; geprüft wird nur die Sperrreihenfolge.
            }
            $expected = $name === 'moveFirst' ? 2 : 1;
            self::assertCount($expected, $seen, $name . ': Haltepunkt nach acquire nicht erreicht');
            foreach ($seen as $s) {
                self::assertTrue($s['combat'], $name . ': Kampfzeile muss gesperrt sein');
                self::assertFalse($s['position'], $name . ': Positionszeile darf vor der Kampfzeile nicht gesperrt sein');
            }
        }
    }

    public function testGrantMarkerIsClearedWhenTheWorldWriteFails(): void
    {
        $this->player();
        self::assertSame(200, $this->request('GET', '/api/v1/world/state', null, ['arc_sid' => $this->sid])->status);
        $grants = 0;
        // Vergabe-Haken liefert eine Auszahlung, danach scheitert die Anfrage (unbekannter Durchgang → 404, Rollback).
        $world = new WorldService(self::connection(), $this->clock, new ContentRepository(), new CombatState(self::connection()), null, null,
            function () use (&$grants): array {
                $grants++;
                return ['xp' => 5, 'gold' => 1];
            });
        $granted = new \ReflectionProperty(WorldService::class, 'granted');
        foreach (['usePortal' => fn () => $world->usePortal($this->accountId, 'nirgendwo', 'arcantis.plaza', null, 's'),
            'choose' => fn () => $world->choose($this->accountId, 'vaelorian', 'kein_knoten', 0)] as $name => $action) {
            try {
                $action();
                self::fail($name . ' muss scheitern');
            } catch (HttpException) {
            }
            self::assertNull($granted->getValue($world), $name . ': zurückgerollte Vergabe darf nicht im Merker bleiben');
        }
        self::assertSame(2, $grants);
    }

    public function testWorldWriteInCombatIs409WithoutTouchingPosition(): void
    {
        $this->player();
        self::assertSame(200, $this->request('GET', '/api/v1/world/state', null, ['arc_sid' => $this->sid])->status);
        (new CombatState(self::connection()))->enter($this->charId, 'arena.training:1', ['map' => 'arcantis.plaza', 'x' => 7.5, 'y' => 8.5]);
        $calls = 0;
        $world = new WorldService(self::connection(), $this->clock, new ContentRepository(), new CombatState(self::connection()), function () use (&$calls): void {
            $calls++;
        });
        try {
            $world->sync($this->accountId, 'arcantis.plaza', [[7.5, 9.5]], 's');
            self::fail('Bewegung im Kampf muss scheitern');
        } catch (HttpException $e) {
            self::assertSame(409, $e->status);
            self::assertSame('in_combat', $e->errorCode);
        }
        self::assertSame(0, $calls, 'Im Kampf bricht die Aktion vor dem Haltepunkt ab');
    }
}
