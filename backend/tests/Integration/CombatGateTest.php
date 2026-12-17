<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Cli\Console;
use Arcantis\Domain\Combat\CombatGate;
use Arcantis\Domain\Combat\CombatState;
use Arcantis\Domain\World\ContentRepository;
use Arcantis\Kernel\HttpException;
use Arcantis\Kernel\Response;
use Arcantis\Tests\Support\EngineFixture;
use Arcantis\Tests\Support\FakeClock;

/**
 * Kampfbeginn-Tor (M3-A): eine Transaktion aus Kampfsperre, Idempotenz, Zonenprüfung, Sitzungsfabrik (hier eine
 * Attrappe – die Engine folgt in M3-B) und Kampfeintritt. Es gibt bewusst keinen HTTP-Endpunkt.
 */
final class CombatGateTest extends DbTestCase
{
    private const APPEARANCE = ['body' => 'average', 'skin' => 's3', 'face' => 'soft', 'eyes' => 'bright', 'eyeColor' => 'green',
        'hair' => 'tousled', 'hairColor' => 'copper', 'outfit' => 'novice', 'robeColor' => 'arcane'];
    private const SPAWN = 'arcantis.arena:dummy_nw';
    private const KEY_A = '0b5c7f0e-6a3b-4c2d-9e8f-1a2b3c4d5e6f';
    private const KEY_B = '6f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b';

    private FakeClock $clock;
    private string $sid = '';
    private int $accountId = 0;
    private int $charId = 0;
    private int $sessions = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = new FakeClock();
        $this->app = $this->makeApp($this->clock);
        $this->sessions = 0;
    }

    private function player(): void
    {
        $res = $this->request('POST', '/api/v1/auth/register', ['email' => 'tor@arcantis.test', 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        $this->sid = self::sessionCookie($res);
        $res = $this->request('POST', '/api/v1/characters', ['name' => 'Talin Eisglut', 'school' => 'frost', 'appearance' => self::APPEARANCE], ['arc_sid' => $this->sid]);
        $this->charId = (int) self::body($res)['data']['character']['id'];
        $this->accountId = (int) self::connection()->scalar('SELECT account_id FROM characters WHERE id = ?', [$this->charId]);
        self::assertSame(200, $this->request('POST', '/api/v1/characters/' . $this->charId . '/select', [], ['arc_sid' => $this->sid])->status);
        self::assertSame(200, $this->call('POST', 'arrival-complete', [])->status);
    }

    /** @param array<string, mixed>|null $body */
    private function call(string $method, string $path, ?array $body = null): Response
    {
        return $this->request($method, '/api/v1/world/' . $path, $body, ['arc_sid' => $this->sid]);
    }

    /** Figur neben die Übungspuppe dummy_nw (6,5/6,5) stellen – 1 Kachel Abstand. */
    private function placeInArena(float $x = 7.5, float $y = 6.5): void
    {
        self::assertSame(200, $this->call('GET', 'state')->status);
        self::connection()->run('UPDATE character_positions SET map_key = ?, x = ?, y = ? WHERE character_id = ?', ['arcantis.arena', $x, $y, $this->charId]);
        self::connection()->run('UPDATE characters SET map_key = ? WHERE id = ?', ['arcantis.arena', $this->charId]);
    }

    private function gate(): CombatGate
    {
        return new CombatGate(self::connection(), $this->clock, new ContentRepository(), $this->app->world);
    }

    /** Attrappe der Sitzungsfabrik (M3-B: Engine); zählt Aufrufe. */
    private function factory(): \Closure
    {
        return function (array $char, array $spawn, array $zone): array {
            $this->sessions++;
            return ['combatRef' => 'test-' . $this->sessions, 'body' => ['enemy' => $spawn['enemyKey'], 'zone' => $zone['key'], 'character' => $char['id']]];
        };
    }

    /** @return array{status: int, body: array<string, mixed>} */
    private function begin(string $key = self::KEY_A, string $spawn = self::SPAWN): array
    {
        return $this->gate()->begin($this->accountId, $spawn, $key, $this->factory());
    }

    private function expectHttp(int $status, string $code, callable $fn): HttpException
    {
        try {
            $fn();
        } catch (HttpException $e) {
            self::assertSame([$status, $code], [$e->status, $e->errorCode], $e->getMessage());
            return $e;
        }
        self::fail("Erwartet: {$status} {$code}");
    }

    /** @return array<string, mixed>|null */
    private function combatRow(): ?array
    {
        return self::connection()->one('SELECT status, combat_ref, return_map, return_x, return_y, state_version FROM character_combat_state WHERE character_id = ?', [$this->charId]);
    }

    /** @return array{map: string, x: float, y: float} */
    private function position(): array
    {
        $row = self::connection()->one('SELECT map_key, x, y FROM character_positions WHERE character_id = ?', [$this->charId]);
        self::assertNotNull($row);
        return ['map' => (string) $row['map_key'], 'x' => (float) $row['x'], 'y' => (float) $row['y']];
    }

    public function testBeginEntersCombatWithReturnPosition(): void
    {
        $this->player();
        $this->placeInArena();
        $res = $this->begin();
        self::assertSame(201, $res['status']);
        self::assertSame('test-1', $res['body']['combatRef']);
        self::assertSame('training_dummy', $res['body']['enemy']);
        self::assertSame('arena.training', $res['body']['zone']);
        $row = $this->combatRow();
        self::assertNotNull($row);
        self::assertSame(['in_combat', 'test-1', 'arcantis.arena'], [$row['status'], $row['combat_ref'], $row['return_map']]);
        self::assertEqualsWithDelta(7.5, (float) $row['return_x'], 1e-9);
        self::assertEqualsWithDelta(6.5, (float) $row['return_y'], 1e-9);
        self::assertSame(1, (int) self::connection()->scalar('SELECT COUNT(*) FROM combat_idempotency WHERE character_id = ? AND endpoint = ?', [$this->charId, 'combat.start']));
    }

    public function testBeginTwiceSecondIs409InCombat(): void
    {
        $this->player();
        $this->placeInArena();
        $this->begin();
        $this->expectHttp(409, 'in_combat', fn () => $this->begin(self::KEY_B));
        self::assertSame(1, $this->sessions);
        self::assertSame('test-1', $this->combatRow()['combat_ref'] ?? null);
    }

    public function testBeginReplaySameKeyReturnsSameBodyAndCreatesOneSession(): void
    {
        $this->player();
        $this->placeInArena();
        $first = $this->begin();
        $second = $this->begin();
        self::assertSame($first, $second);
        self::assertSame(1, $this->sessions);
        // Anderer Inhalt unter demselben Schlüssel → 422.
        $this->expectHttp(422, 'idempotency_conflict', fn () => $this->begin(self::KEY_A, 'arcantis.arena:dummy_ne'));
    }

    public function testFailingCreateSessionLeavesCharacterIdle(): void
    {
        $this->player();
        $this->placeInArena();
        $before = $this->combatRow();
        try {
            $this->gate()->begin($this->accountId, self::SPAWN, self::KEY_A, static function (): array {
                throw new \RuntimeException('Engine nicht verfügbar');
            });
            self::fail('Ausnahme erwartet');
        } catch (\RuntimeException $e) {
            self::assertSame('Engine nicht verfügbar', $e->getMessage());
        }
        self::assertEquals($before, $this->combatRow());
        self::assertSame('idle', $this->combatRow()['status'] ?? null);
        self::assertSame(0, (int) self::connection()->scalar('SELECT COUNT(*) FROM combat_idempotency'));
        // Derselbe Schlüssel funktioniert danach (es wurde keine Antwort gespeichert).
        self::assertSame(201, $this->begin()['status']);
    }

    public function testRejectedChallengeWritesNothing(): void
    {
        $this->player();
        $this->placeInArena(9.5, 6.5); // 3 Kacheln
        $before = $this->combatRow();
        $this->expectHttp(409, 'too_far', fn () => $this->begin());
        $this->expectHttp(404, 'unknown_spawn', fn () => $this->begin(self::KEY_A, str_repeat('x', 200)));
        $this->expectHttp(404, 'unknown_spawn', fn () => $this->begin(self::KEY_A, ''));
        $this->expectHttp(404, 'unknown_spawn', fn () => $this->begin(self::KEY_A, 'arcantis.plaza:dummy_nw'));
        self::assertEquals($before, $this->combatRow());
        self::assertSame(0, (int) self::connection()->scalar('SELECT COUNT(*) FROM combat_idempotency'));
        self::assertSame(0, $this->sessions);
    }

    public function testWorldActionsBlockedAfterBegin(): void
    {
        $this->player();
        $this->placeInArena();
        $this->begin();
        EngineFixture::persistSession(self::connection(), $this->app->crypto, $this->clock, $this->charId, 'test-1');
        $before = $this->position();
        $this->clock->advance(2.5);
        $sync = $this->call('POST', 'sync', ['map' => 'arcantis.arena', 'path' => [[8.5, 6.5]], 'dir' => 'e']);
        self::assertSame(409, $sync->status);
        self::assertSame('in_combat', self::body($sync)['error']['code']);
        $portal = $this->call('POST', 'portal', ['portal' => 'to_plaza', 'map' => 'arcantis.arena', 'path' => null, 'dir' => 'n']);
        self::assertSame(409, $portal->status);
        self::assertSame('in_combat', self::body($portal)['error']['code']);
        self::assertEquals($before, $this->position());
    }

    public function testFinishVictorySetsCooldownAndReturnsPosition(): void
    {
        $this->player();
        $this->placeInArena();
        $ref = (string) $this->begin()['body']['combatRef'];
        // Simulierter Kampfort: die Figur wurde während des Kampfes woanders geführt.
        self::connection()->run('UPDATE character_positions SET x = 4.5, y = 4.5 WHERE character_id = ?', [$this->charId]);

        $back = $this->gate()->finish($this->charId, $ref, 'victory', self::SPAWN, 60);
        self::assertSame(['map' => 'arcantis.arena', 'x' => 7.5, 'y' => 6.5], $back);
        self::assertSame(['map' => 'arcantis.arena', 'x' => 7.5, 'y' => 6.5], $this->position());
        self::assertSame('idle', $this->combatRow()['status'] ?? null);
        $until = self::connection()->scalar('SELECT available_at FROM character_spawn_cooldowns WHERE character_id = ? AND spawn_key = ?', [$this->charId, self::SPAWN]);
        self::assertSame($this->clock->now()->modify('+60 seconds')->format('Y-m-d H:i:s.v'), (string) $until);

        // Abklingzeit greift beim nächsten Herausfordern; nach Ablauf geht es wieder.
        $this->clock->advance(30);
        $e = $this->expectHttp(409, 'cooldown', fn () => $this->begin(self::KEY_B));
        self::assertSame(['retryAfter' => 30], $e->details);
        $this->clock->advance(30);
        self::assertSame(201, $this->begin(self::KEY_B)['status']);
    }

    public function testFinishWithoutVictoryOrZeroCooldownSetsNoCooldown(): void
    {
        $this->player();
        $this->placeInArena();
        $ref = (string) $this->begin()['body']['combatRef'];
        $back = $this->gate()->finish($this->charId, $ref, 'defeat', self::SPAWN, 60);
        // M3-B: Niederlage führt zum Spawn `safe` der Karte, sonst zum Standard-Spawn (Arena: from_plaza).
        $spawn = (new ContentRepository())->map('arcantis.arena')?->spawns['from_plaza'];
        self::assertNotNull($spawn);
        self::assertSame(['map' => 'arcantis.arena', 'x' => $spawn['x'], 'y' => $spawn['y']], $back);
        self::assertSame($back, $this->position());
        $this->placeInArena();
        $ref = (string) $this->begin(self::KEY_B)['body']['combatRef'];
        $this->gate()->finish($this->charId, $ref, 'victory', self::SPAWN, 0);
        self::assertSame(0, (int) self::connection()->scalar('SELECT COUNT(*) FROM character_spawn_cooldowns'));
        $this->expectHttp(409, 'not_in_combat', fn () => $this->gate()->finish($this->charId, $ref, 'victory', self::SPAWN, 0));
    }

    public function testFinishWritesNoGoldOrXp(): void
    {
        $this->player();
        $this->placeInArena();
        $xp = self::connection()->one('SELECT level, xp FROM characters WHERE id = ?', [$this->charId]);
        $gold = self::connection()->scalar('SELECT gold FROM character_wallets WHERE character_id = ?', [$this->charId]);
        $flags = self::connection()->scalar('SELECT COUNT(*) FROM character_flags WHERE character_id = ?', [$this->charId]);
        $ref = (string) $this->begin()['body']['combatRef'];
        $this->gate()->finish($this->charId, $ref, 'victory', self::SPAWN, 60);
        self::assertEquals($xp, self::connection()->one('SELECT level, xp FROM characters WHERE id = ?', [$this->charId]));
        self::assertEquals($gold, self::connection()->scalar('SELECT gold FROM character_wallets WHERE character_id = ?', [$this->charId]));
        // Belohnungstabellen (combat_rewards, Gold-Journal) entstehen erst in M3-B; Flags bleiben ebenfalls unberührt.
        self::assertSame($flags, self::connection()->scalar('SELECT COUNT(*) FROM character_flags WHERE character_id = ?', [$this->charId]));
    }

    public function testFinishRejectsForeignCombatRef(): void
    {
        $this->player();
        $this->placeInArena();
        $this->begin();
        $this->expectHttp(409, 'combat_mismatch', fn () => $this->gate()->finish($this->charId, 'other-ref', 'victory', self::SPAWN, 60));
        self::assertSame('in_combat', $this->combatRow()['status'] ?? null);
    }

    public function testReleaseCliFreesStuckCharacter(): void
    {
        $this->player();
        $this->placeInArena();
        $this->begin();
        self::connection()->run('UPDATE character_positions SET x = 4.5, y = 4.5 WHERE character_id = ?', [$this->charId]);

        $out = fopen('php://memory', 'w+');
        self::assertNotFalse($out);
        $console = new Console(self::connection(), $out, $this->app->crypto, $this->clock);
        self::assertSame(0, $console->run(['combat:release', (string) $this->charId]));
        self::assertSame('idle', $this->combatRow()['status'] ?? null);
        self::assertSame(['map' => 'arcantis.arena', 'x' => 7.5, 'y' => 6.5], $this->position());
        self::assertSame(0, (int) self::connection()->scalar('SELECT COUNT(*) FROM character_spawn_cooldowns'));
        $audit = self::connection()->one("SELECT action, target_type, target_id, details FROM admin_audit_logs WHERE action = 'combat.release'");
        self::assertNotNull($audit);
        self::assertSame(['character', (string) $this->charId], [$audit['target_type'], $audit['target_id']]);
        self::assertStringContainsString('test-1', (string) $audit['details']);

        // Zweiter Aufruf: nicht im Kampf, kein weiterer Audit-Eintrag.
        self::assertSame(1, $console->run(['combat:release', (string) $this->charId]));
        rewind($out);
        self::assertStringContainsString('nicht im Kampf', (string) stream_get_contents($out));
        self::assertSame(1, (int) self::connection()->scalar("SELECT COUNT(*) FROM admin_audit_logs WHERE action = 'combat.release'"));
        self::assertSame(1, $console->run(['combat:release', 'abc']));
        self::assertFalse((new CombatState(self::connection()))->isInCombat($this->charId));
    }
}
