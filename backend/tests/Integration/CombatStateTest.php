<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Domain\Combat\CombatLock;
use Arcantis\Domain\Combat\CombatState;
use Arcantis\Infra\Migrator;
use Arcantis\Kernel\HttpException;
use Arcantis\Kernel\Response;
use Arcantis\Tests\Support\EngineFixture;
use Arcantis\Tests\Support\FakeClock;

/**
 * Kampfzustand (Vorbereitung M3): Es gibt in M2 KEINEN HTTP-Endpunkt, der einen Kampf beginnt oder beendet –
 * die Tests rufen CombatState direkt. Im Kampf lehnen sync, portal, talk, choose, discover und arrival-complete
 * mit 409 in_combat ab (ohne Anti-Cheat-Meldung); GET /world/state bleibt erreichbar (Wiederverbinden).
 */
final class CombatStateTest extends DbTestCase
{
    private const APPEARANCE = ['body' => 'average', 'skin' => 's3', 'face' => 'soft', 'eyes' => 'bright', 'eyeColor' => 'green',
        'hair' => 'tousled', 'hairColor' => 'copper', 'outfit' => 'novice', 'robeColor' => 'arcane'];
    private const RETURN_POS = ['map' => 'arcantis.arena', 'x' => 12.0, 'y' => 2.5];

    private FakeClock $clock;
    private string $sid = '';
    private int $charId = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = new FakeClock();
        $this->app = $this->makeApp($this->clock);
    }

    private function player(string $email = 'kampf@arcantis.test', string $name = 'Talin Eisglut', bool $arrived = true): void
    {
        $res = $this->request('POST', '/api/v1/auth/register', ['email' => $email, 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        $this->sid = self::sessionCookie($res);
        $res = $this->request('POST', '/api/v1/characters', ['name' => $name, 'school' => 'frost', 'appearance' => self::APPEARANCE], ['arc_sid' => $this->sid]);
        $this->charId = (int) self::body($res)['data']['character']['id'];
        self::assertSame(200, $this->request('POST', '/api/v1/characters/' . $this->charId . '/select', [], ['arc_sid' => $this->sid])->status);
        if ($arrived) {
            $this->data($this->call('POST', 'arrival-complete', []));
        }
    }

    /** @param array<string, mixed>|null $body */
    private function call(string $method, string $path, ?array $body = null): Response
    {
        return $this->request($method, '/api/v1/world/' . $path, $body, ['arc_sid' => $this->sid]);
    }

    /** @return array<string, mixed> */
    private function data(Response $res, int $status = 200): array
    {
        self::assertSame($status, $res->status, $res->body);
        return (array) (self::body($res)['data'] ?? self::body($res)['error']);
    }

    /** Figur in die Arena stellen (Testaufbau), als wäre sie dorthin gelaufen. */
    private function placeInArena(float $x = 12.0, float $y = 2.5): void
    {
        $this->data($this->call('GET', 'state'));
        self::connection()->run('UPDATE character_positions SET map_key = ?, x = ?, y = ? WHERE character_id = ?', ['arcantis.arena', $x, $y, $this->charId]);
        self::connection()->run('UPDATE characters SET map_key = ? WHERE id = ?', ['arcantis.arena', $this->charId]);
    }

    /** @return array<string, mixed>|null */
    private function storedPosition(): ?array
    {
        return self::connection()->one('SELECT map_key, x, y, dir, move_clock FROM character_positions WHERE character_id = ?', [$this->charId]);
    }

    private function combatRows(): int
    {
        return (int) self::connection()->scalar('SELECT COUNT(*) FROM character_combat_state WHERE character_id = ?', [$this->charId]);
    }

    private function cheatEvents(): int
    {
        return (int) self::connection()->scalar('SELECT COUNT(*) FROM anti_cheat_events WHERE character_id = ?', [$this->charId]);
    }

    private static function combat(): CombatState
    {
        return new CombatState(self::connection());
    }

    public function testMigrationUpDownUp(): void
    {
        $m = new Migrator(self::connection(), ARCANTIS_ROOT . '/database/migrations');
        self::assertContains('0005_combat_state', $m->available());
        $rolledBack = [];
        while (in_array('0005_combat_state', $m->applied(), true)) {
            $rolledBack[] = $m->rollback();
        }
        self::assertContains('0005_combat_state', $rolledBack);
        self::assertNull(self::connection()->scalar("SHOW TABLES LIKE 'character_combat_state'"));
        self::assertContains('0005_combat_state', $m->migrate());
        self::assertSame($m->available(), $m->applied());

        $cols = [];
        foreach (self::connection()->all('SHOW COLUMNS FROM character_combat_state') as $c) {
            $cols[(string) $c['Field']] = $c;
        }
        self::assertSame(['character_id', 'status', 'combat_ref', 'return_map', 'return_x', 'return_y', 'updated_at', 'state_version', 'combat_id'], array_keys($cols), 'combat_id seit 0007');
        self::assertSame('int(10) unsigned', $cols['state_version']['Type']);
        self::assertSame('0', (string) $cols['state_version']['Default']);
        self::assertSame('NO', $cols['state_version']['Null']);
        self::assertSame("enum('idle','in_combat')", $cols['status']['Type']);
        self::assertSame('idle', $cols['status']['Default']);
        self::assertSame('NO', $cols['status']['Null']);
        self::assertSame('PRI', $cols['character_id']['Key']);
        self::assertSame('decimal(7,3)', $cols['return_x']['Type']);
        self::assertSame('varchar(48)', $cols['return_map']['Type']);
        self::assertSame('varchar(64)', $cols['combat_ref']['Type']);
        self::assertSame('datetime(3)', $cols['updated_at']['Type']);
    }

    /** Seit M3-B Task 9 gibt es Kampfendpunkte – ausschließlich unter /api/v1/combat/ (CombatController); M3-C Task 1: + abandon. */
    public function testCombatEndpointsOnlyUnderCombatPrefix(): void
    {
        $combat = 0;
        foreach ($this->app->routePaths() as $route) {
            self::assertStringNotContainsStringIgnoringCase('kampf', $route);
            if (stripos($route, 'combat') !== false) {
                self::assertStringContainsString('#^/api/v1/combat/', $route);
                $combat++;
            }
        }
        self::assertSame(9, $combat);
    }

    public function testMissingRowIsIdleAndStateDoesNotWriteIt(): void
    {
        $this->player();
        // Seit 0006 legt die Charakteranlage die idle-Zeile an; ältere Figuren ohne Zeile gelten weiter als idle.
        self::connection()->run('DELETE FROM character_combat_state WHERE character_id = ?', [$this->charId]);
        self::assertFalse(self::combat()->isInCombat($this->charId));
        $state = $this->data($this->call('GET', 'state'));
        self::assertSame(['status' => 'idle'], $state['combat']);
        self::assertSame(0, $this->combatRows(), 'GET /world/state legt keine Kampfzeile an');
    }

    public function testEnterBlocksWorldActionsWith409InCombat(): void
    {
        $this->player();
        $this->placeInArena();
        $before = $this->storedPosition();
        self::combat()->enter($this->charId, 'arena.training:1', self::RETURN_POS);
        EngineFixture::persistSession(self::connection(), $this->app->crypto, $this->clock, $this->charId, 'arena.training:1');
        self::assertTrue(self::combat()->isInCombat($this->charId));

        $this->clock->advance(2.5);
        $requests = [
            ['sync', ['map' => 'arcantis.arena', 'path' => [[12.0, 3.5]], 'dir' => 's']],
            ['portal', ['portal' => 'to_plaza', 'map' => 'arcantis.arena', 'path' => null, 'dir' => 'n']],
            ['talk', ['npc' => 'vaelorian', 'map' => 'arcantis.arena', 'path' => [[12.0, 3.5]], 'dir' => 's']],
            ['choose', ['npc' => 'vaelorian', 'node' => 'start', 'choice' => 0]],
            ['discover', ['key' => 'arena_constellations', 'map' => 'arcantis.arena', 'path' => null, 'dir' => 's']],
            ['arrival-complete', []],
            ['prolog-complete', []],
        ];
        foreach ($requests as [$path, $body]) {
            $err = $this->data($this->call('POST', $path, $body), 409);
            self::assertSame('in_combat', $err['code'], $path);
        }
        self::assertEquals($before, $this->storedPosition(), 'Position bleibt im Kampf unverändert');
        self::assertSame(0, (int) self::connection()->scalar("SELECT COUNT(*) FROM character_flags WHERE character_id = ? AND flag_key LIKE 'discovered:%'", [$this->charId]));

        // GET /world/state bleibt erreichbar (Wiederverbinden) und meldet den Zustand.
        $state = $this->data($this->call('GET', 'state'));
        self::assertSame(['status' => 'in_combat'], $state['combat']);
    }

    /** Ohne arrival_seen holt GET /world/state die Figur sonst zum Ankunftspunkt – im Kampf nicht (keine Positionsänderung). */
    public function testStateDoesNotPlaceInCombatCharacterForArrival(): void
    {
        $this->player('ankunft-kampf@arcantis.test', 'Ondra Sturmlicht', false);
        $this->placeInArena(17.5, 9.5);
        // Gegenprobe ohne Kampf: GET holt die Figur zum Ankunftspunkt des Akademieplatzes.
        self::assertSame('arcantis.plaza', $this->data($this->call('GET', 'state'))['position']['map']);
        self::connection()->run('UPDATE character_positions SET map_key = ?, x = ?, y = ? WHERE character_id = ?', ['arcantis.arena', 17.5, 9.5, $this->charId]);
        self::connection()->run('UPDATE characters SET map_key = ? WHERE id = ?', ['arcantis.arena', $this->charId]);
        self::combat()->enter($this->charId, 'arena.training:1', self::RETURN_POS);
        $before = $this->storedPosition();

        $state = $this->data($this->call('GET', 'state'));
        self::assertSame(['map' => 'arcantis.arena', 'x' => 17.5, 'y' => 9.5], array_intersect_key($state['position'], ['map' => 1, 'x' => 1, 'y' => 1]));
        self::assertSame(['status' => 'in_combat'], $state['combat']);
        self::assertEquals($before, $this->storedPosition());
        self::assertSame('arcantis.arena', self::connection()->scalar('SELECT map_key FROM characters WHERE id = ?', [$this->charId]));
        self::assertNotContains('arrival_seen', $state['flags']);
    }

    public function testHammeringSyncInCombatIsNotCheating(): void
    {
        $this->player();
        $this->placeInArena();
        self::combat()->enter($this->charId, 'arena.training:1', self::RETURN_POS);
        EngineFixture::persistSession(self::connection(), $this->app->crypto, $this->clock, $this->charId, 'arena.training:1');
        for ($i = 0; $i < 10; $i++) {
            // Absichtlich unmögliche Strecke (durch das Geländer, weit über dem Guthaben): ohne Kampf wäre das ein Verstoß.
            $err = $this->data($this->call('POST', 'sync', ['map' => 'arcantis.arena', 'path' => [[1.5, 15.5], [22.5, 2.5]], 'dir' => 's']), 409);
            self::assertSame('in_combat', $err['code']);
        }
        self::assertSame(0, $this->cheatEvents());
    }

    public function testLeaveReturnsStoredPositionAndFreesMovement(): void
    {
        $this->player();
        $this->placeInArena();
        $combat = self::combat();
        $combat->enter($this->charId, 'arena.training:7', ['map' => 'arcantis.arena', 'x' => 12.25, 'y' => 2.75]);
        $row = self::connection()->one('SELECT status, combat_ref, return_map, return_x, return_y FROM character_combat_state WHERE character_id = ?', [$this->charId]);
        self::assertSame(['status' => 'in_combat', 'combat_ref' => 'arena.training:7', 'return_map' => 'arcantis.arena', 'return_x' => '12.250', 'return_y' => '2.750'], $row);
        $before = $this->storedPosition();

        self::assertSame(['map' => 'arcantis.arena', 'x' => 12.25, 'y' => 2.75], $combat->leave($this->charId));
        self::assertFalse($combat->isInCombat($this->charId));
        $row = self::connection()->one('SELECT status, combat_ref, return_map, return_x, return_y FROM character_combat_state WHERE character_id = ?', [$this->charId]);
        self::assertSame(['status' => 'idle', 'combat_ref' => null, 'return_map' => null, 'return_x' => null, 'return_y' => null], $row);
        // leave schreibt die Rückkehrposition NICHT selbst in character_positions (das entscheidet der Aufrufer in M3).
        self::assertEquals($before, $this->storedPosition());

        $this->clock->advance(2.5);
        $res = $this->data($this->call('POST', 'sync', ['map' => 'arcantis.arena', 'path' => [[12.0, 3.5]], 'dir' => 's']));
        self::assertFalse($res['corrected']);
        self::assertSame(3.5, $res['position']['y']);
        self::assertSame(['status' => 'idle'], $this->data($this->call('GET', 'state'))['combat']);
    }

    public function testLeaveWithoutCombatIs409NotInCombat(): void
    {
        $this->player();
        $combat = self::combat();
        foreach (['ohne Zeile', 'nach leave'] as $case) {
            try {
                $combat->leave($this->charId);
                self::fail('leave ohne Kampf muss scheitern: ' . $case);
            } catch (HttpException $e) {
                self::assertSame(409, $e->status, $case);
                self::assertSame('not_in_combat', $e->errorCode, $case);
            }
            $combat->enter($this->charId, 'arena.training:1', self::RETURN_POS);
            $combat->leave($this->charId);
        }
    }

    public function testEnterTwiceAndInvalidInputAreRejected(): void
    {
        $this->player();
        $combat = self::combat();
        $combat->enter($this->charId, 'arena.training:1', self::RETURN_POS);
        try {
            $combat->enter($this->charId, 'arena.training:2', ['map' => 'arcantis.plaza', 'x' => 7.5, 'y' => 8.5]);
            self::fail('Doppelter Kampfbeginn muss scheitern');
        } catch (HttpException $e) {
            self::assertSame('in_combat', $e->errorCode);
        }
        // Erster Kampf bleibt unverändert.
        self::assertSame('arena.training:1', self::connection()->scalar('SELECT combat_ref FROM character_combat_state WHERE character_id = ?', [$this->charId]));
        self::assertSame(self::RETURN_POS, $combat->leave($this->charId));

        $bad = [
            ['', self::RETURN_POS],
            [str_repeat('a', 65), self::RETURN_POS],
            ['arena training', self::RETURN_POS],
            ['arena.training:1', ['map' => '', 'x' => 1.0, 'y' => 1.0]],
            ['arena.training:1', ['map' => str_repeat('m', 49), 'x' => 1.0, 'y' => 1.0]],
            ['arena.training:1', ['map' => 'arcantis.arena', 'x' => INF, 'y' => 1.0]],
            ['arena.training:1', ['map' => 'arcantis.arena', 'x' => 1.0, 'y' => -1.0]],
            ['arena.training:1', ['map' => 'arcantis.arena', 'x' => 10000.0, 'y' => 1.0]],
            ['arena.training:1', ['map' => 'arcantis.arena', 'x' => 1.0]],
        ];
        foreach ($bad as $i => [$ref, $pos]) {
            try {
                /** @phpstan-ignore argument.type */
                $combat->enter($this->charId, $ref, $pos);
                self::fail("Ungültige Eingabe #$i angenommen");
            } catch (\InvalidArgumentException) {
                self::assertFalse($combat->isInCombat($this->charId), "#$i");
            }
        }
    }

    public function testEnterLockedRejectsStaleVersion(): void
    {
        $this->player();
        $db = self::connection();
        try {
            $db->transaction(function () use ($db): void {
                $state = (new CombatLock($db))->acquire($this->charId);
                self::assertSame(0, $state['stateVersion']);
                self::combat()->enterLocked($this->charId, 'arena.training:1', self::RETURN_POS, $state['stateVersion'] + 1);
            });
            self::fail('Veraltete Zustandsversion muss scheitern');
        } catch (HttpException $e) {
            self::assertSame(409, $e->status);
            self::assertSame('stale_state', $e->errorCode);
        }
        self::assertFalse(self::combat()->isInCombat($this->charId));
        self::assertSame(0, (int) $db->scalar('SELECT state_version FROM character_combat_state WHERE character_id = ?', [$this->charId]));
    }

    public function testEnterAndLeaveBumpVersion(): void
    {
        $this->player();
        $db = self::connection();
        $version = fn (): int => (int) $db->scalar('SELECT state_version FROM character_combat_state WHERE character_id = ?', [$this->charId]);
        self::assertSame(0, $version());

        $new = $db->transaction(function () use ($db): int {
            $state = (new CombatLock($db))->acquire($this->charId);
            return self::combat()->enterLocked($this->charId, 'arena.training:3', self::RETURN_POS, $state['stateVersion']);
        });
        self::assertSame(1, $new);
        self::assertSame(1, $version());

        // Falsche Kampfreferenz beendet nichts.
        try {
            $db->transaction(function () use ($db): void {
                (new CombatLock($db))->acquire($this->charId);
                self::combat()->leaveLocked($this->charId, 'arena.training:9');
            });
            self::fail('Fremde Kampfreferenz darf den Kampf nicht beenden');
        } catch (HttpException $e) {
            self::assertSame(409, $e->status);
            self::assertSame('combat_mismatch', $e->errorCode);
        }
        self::assertTrue(self::combat()->isInCombat($this->charId));

        $pos = $db->transaction(function () use ($db): array {
            $state = (new CombatLock($db))->acquire($this->charId);
            self::assertSame(['status' => 'in_combat', 'combatRef' => 'arena.training:3', 'stateVersion' => 1], $state);
            return self::combat()->leaveLocked($this->charId, 'arena.training:3');
        });
        self::assertSame(self::RETURN_POS, $pos);
        self::assertSame(2, $version());

        // Hüllen enter/leave erhöhen ebenfalls.
        self::combat()->enter($this->charId, 'arena.training:4', self::RETURN_POS);
        self::combat()->leave($this->charId);
        self::assertSame(4, $version());
    }

    public function testEnterLockedRequiresAcquire(): void
    {
        $this->player();
        $this->expectException(\LogicException::class);
        self::combat()->enterLocked($this->charId, 'arena.training:1', self::RETURN_POS, 0);
    }

    public function testRowIsDeletedWithCharacter(): void
    {
        $this->player();
        self::combat()->enter($this->charId, 'arena.training:1', self::RETURN_POS);
        self::assertSame(1, $this->combatRows());
        self::connection()->run('DELETE FROM characters WHERE id = ?', [$this->charId]);
        self::assertSame(0, $this->combatRows());
    }
}
