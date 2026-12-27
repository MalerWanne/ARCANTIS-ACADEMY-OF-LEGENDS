<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Domain\Combat\CombatService;
use Arcantis\Infra\Config;
use Arcantis\Kernel\App;
use Arcantis\Kernel\Request;
use Arcantis\Kernel\Response;
use Arcantis\Tests\Support\FakeClock;

/**
 * HTTP-Kampfendpunkte (M3-B Task 9) über den echten Router: Sitzung, CSRF, Idempotency-Key, Validierung,
 * Fehlerabbildung, Ratenbegrenzung, Anti-Cheat-Meldungen, Testseed-Kopf und reines Lesen von GET state.
 */
final class CombatApiTest extends DbTestCase
{
    private const APPEARANCE = ['body' => 'average', 'skin' => 's3', 'face' => 'soft', 'eyes' => 'bright', 'eyeColor' => 'green',
        'hair' => 'tousled', 'hairColor' => 'copper', 'outfit' => 'novice', 'robeColor' => 'arcane'];
    private const SPAWN = 'arcantis.arena:dummy_nw';
    private const SEED = '5eed0009';
    private const POSTS = ['start', 'tutorial/start', 'tutorial/skip', 'resume', 'exchange', 'action', 'flee', 'abandon'];

    private FakeClock $clock;
    private string $sid = '';
    private int $accountId = 0;
    private int $charId = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = new FakeClock();
        $this->app = $this->testApp('testing');
    }

    // ------------------------------------------------------------------ Hilfen

    private function testApp(string $env): App
    {
        return new App(new Config([
            'app' => ['env' => $env, 'key' => base64_encode(str_repeat('k', 32)), 'allowed_origins' => ['http://arcantis.test']],
            'session' => ['secure' => false],
        ]), self::connection(), $this->clock);
    }

    private function player(string $email = 'arena@arcantis.test', string $name = 'Talin Eisglut'): void
    {
        self::connection()->run('DELETE FROM rate_limits'); // mehrere Konten je Test (Registrierung: 5 je Stunde und IP)
        $res = $this->request('POST', '/api/v1/auth/register', ['email' => $email, 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        $this->sid = self::sessionCookie($res);
        $res = $this->request('POST', '/api/v1/characters', ['name' => $name, 'school' => 'frost', 'appearance' => self::APPEARANCE], ['arc_sid' => $this->sid]);
        $this->charId = (int) self::body($res)['data']['character']['id'];
        $this->accountId = (int) self::connection()->scalar('SELECT account_id FROM characters WHERE id = ?', [$this->charId]);
        self::assertSame(200, $this->request('POST', '/api/v1/characters/' . $this->charId . '/select', [], ['arc_sid' => $this->sid])->status);
        self::assertSame(200, $this->request('POST', '/api/v1/world/arrival-complete', [], ['arc_sid' => $this->sid])->status);
        self::assertSame(200, $this->request('GET', '/api/v1/world/state', null, ['arc_sid' => $this->sid])->status);
        self::connection()->run('UPDATE character_positions SET map_key = ?, x = 7.5, y = 6.5 WHERE character_id = ?', ['arcantis.arena', $this->charId]);
        self::connection()->run('UPDATE characters SET map_key = ? WHERE id = ?', ['arcantis.arena', $this->charId]);
    }

    private static function key(): string
    {
        $b = random_bytes(16);
        $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
        $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
    }

    /**
     * Kampfanfrage über den echten Router. $key: null = neuer Schlüssel, '' = kein Kopf.
     * @param array<string, mixed>|null $body
     * @param array<string, string> $headers
     * @param array<string, mixed> $query
     */
    private function call(string $method, string $path, ?array $body = null, ?string $key = null, array $headers = [], array $query = [], bool $csrf = true, bool $session = true): Response
    {
        $h = ['content-type' => 'application/json', 'user-agent' => 'phpunit', 'origin' => 'http://arcantis.test'] + $headers;
        $cookies = $session ? ['arc_sid' => $this->sid] : [];
        if ($csrf) {
            $cookies['arc_csrf'] = str_repeat('c', 43);
            $h['x-csrf-token'] = $cookies['arc_csrf'];
        }
        if ($method === 'POST' && $key !== '') {
            $h['idempotency-key'] = $key ?? self::key();
        }
        $request = new Request($method, '/api/v1/combat/' . $path, $h, $cookies, $query, $body === null ? '' : (string) json_encode($body), '10.1.2.3');
        return $this->app->handle($request);
    }

    /** @return array<string, mixed> data bzw. error */
    private static function data(Response $res, int $status = 200): array
    {
        self::assertSame($status, $res->status, $res->body);
        $body = self::body($res);
        self::assertSame($status < 400, $body['ok']);
        return (array) ($status < 400 ? $body['data'] : $body['error']);
    }

    /** @return array<string, mixed> */
    private function start(string $seed = self::SEED): array
    {
        return self::data($this->call('POST', 'start', ['spawnKey' => self::SPAWN], null, ['x-arcantis-test-seed' => $seed]), 201);
    }

    /**
     * @param array<string, mixed> $view
     * @return array<string, mixed>
     */
    private static function nextAction(array $view): array
    {
        foreach ($view['you']['hand'] as $c) {
            if ($c['spell'] === 'frost.eissplitter' && $view['you']['essence'] >= 1) {
                return ['action' => 'cast', 'cardInstance' => $c['id'], 'targetSlot' => 1];
            }
        }
        return ['action' => 'pass'];
    }

    /**
     * @param array<string, mixed> $view
     * @param array<string, mixed> $action
     */
    private function act(array $view, array $action, ?string $key = null, ?int $expectedVersion = null, ?int $round = null): Response
    {
        return $this->call('POST', 'action', ['combatRef' => $view['combatRef'], 'round' => $round ?? $view['round'],
            'expectedVersion' => $expectedVersion ?? $view['stateVersion']] + $action, $key);
    }

    private function reports(string $kind): int
    {
        return (int) self::connection()->scalar('SELECT COUNT(*) FROM anti_cheat_events WHERE character_id = ? AND kind = ?', [$this->charId, $kind]);
    }

    private function rows(string $table): int
    {
        return (int) self::connection()->scalar("SELECT COUNT(*) FROM {$table}");
    }

    private function fillBucket(string $key, int $hits): void
    {
        $window = intdiv($this->clock->timestamp(), 60) * 60;
        self::connection()->run(
            'INSERT INTO rate_limits (bucket_key, window_start, hits) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE hits = VALUES(hits)',
            [hash('sha256', $key), $window, $hits],
        );
    }

    /** Zustand im Sessionsatz direkt ändern (Testaufbau). */
    private function patchState(callable $fn): void
    {
        $row = (array) self::connection()->one('SELECT id, state FROM combat_sessions ORDER BY id DESC LIMIT 1');
        $state = $fn(json_decode((string) $row['state'], true));
        self::connection()->run('UPDATE combat_sessions SET state = ? WHERE id = ?', [json_encode($state), $row['id']]);
    }

    // ------------------------------------------------------------------ Tests

    public function testFullFightToVictoryOverHttp(): void
    {
        $this->player();
        $view = $this->start();
        self::assertTrue($view['inCombat']);
        self::assertSame(1, $view['round']);
        $json = (string) json_encode($view);
        foreach (['"snapshot"', '"ai"', '"deck"', '"seed', '"rngCursor"', self::SEED] as $secret) {
            self::assertStringNotContainsString($secret, $json, $secret);
        }
        self::assertSame(self::SEED, $this->app->crypto->decrypt((string) self::connection()->scalar('SELECT seed_enc FROM combat_sessions')));

        $state = self::data($this->call('GET', 'state'));
        self::assertSame($view['combatRef'], $state['combatRef']);

        for ($i = 0; $i < 40 && ($view['inCombat'] ?? false); $i++) {
            $this->clock->advance(1.0);
            $view = self::data($this->act($view, self::nextAction($view)));
        }
        self::assertSame('victory', $view['result'] ?? null);
        // Task 25: Stand der Erfahrungsleiste vor/nach der Belohnung und Karten der Freischaltungen (hier keine).
        self::assertSame(['xp' => 2, 'gold' => 0, 'levelUp' => null, 'unlocks' => [], 'milestones' => [], 'progress' => ['before' => ['level' => 1, 'xp' => 0, 'xpLevelStart' => 0, 'xpNext' => 100], 'after' => ['level' => 1, 'xp' => 2, 'xpLevelStart' => 0, 'xpNext' => 100]], 'unlockedCards' => []], $view['rewards']);
        self::assertSame(1, $this->rows('combat_rewards'));
        self::assertSame(['inCombat' => false], self::data($this->call('GET', 'state')));
        self::assertSame(0, $this->rows('anti_cheat_events'));

        // Ein weiterer Aufruf auf den beendeten Kampf: 409 not_in_combat mit Endstand.
        $err = self::data($this->act($view, ['action' => 'pass']), 409);
        self::assertSame('not_in_combat', $err['code']);
        self::assertSame('victory', $err['details']['state']['status']);
    }

    public function testRequiresSessionAndCsrf(): void
    {
        $this->player();
        foreach (self::POSTS as $path) {
            self::assertSame('csrf_invalid', self::data($this->call('POST', $path, [], null, [], [], false), 403)['code'], $path);
            self::assertSame('unauthorized', self::data($this->call('POST', $path, [], null, [], [], true, false), 401)['code'], $path);
        }
        self::assertSame('unauthorized', self::data($this->call('GET', 'state', null, null, [], [], true, false), 401)['code']);
        self::assertSame(0, $this->rows('combat_sessions'));
    }

    public function testMissingOrInvalidIdempotencyKeyIs400(): void
    {
        $this->player();
        foreach (self::POSTS as $path) {
            foreach (['', 'nicht-uuid', '6ba7b810-9dad-11d1-80b4-00c04fd430c8'] as $key) {
                self::assertSame('invalid_idempotency_key', self::data($this->call('POST', $path, [], $key), 400)['code'], $path . ' ' . $key);
            }
        }
        self::assertSame(0, $this->rows('combat_sessions'));
        self::assertSame(0, $this->rows('combat_idempotency'));
    }

    public function testReplaySameKeyReturnsIdenticalResponse(): void
    {
        $this->player();
        $key = self::key();
        $a = $this->call('POST', 'start', ['spawnKey' => self::SPAWN], $key, ['x-arcantis-test-seed' => self::SEED]);
        $b = $this->call('POST', 'start', ['spawnKey' => self::SPAWN], $key, ['x-arcantis-test-seed' => self::SEED]);
        self::assertSame([201, 201], [$a->status, $b->status]);
        self::assertSame($a->body, $b->body);
        self::assertSame(1, $this->rows('combat_sessions'));

        $view = self::data($a, 201);
        $this->clock->advance(1.0);
        $actionKey = self::key();
        $x = $this->act($view, ['action' => 'pass'], $actionKey);
        $y = $this->act($view, ['action' => 'pass'], $actionKey);
        self::assertSame([200, 200], [$x->status, $y->status]);
        self::assertSame($x->body, $y->body);
        self::assertSame(1, $this->rows('combat_actions'));
    }

    public function testSameKeyDifferentBodyIs422(): void
    {
        $this->player();
        $view = $this->start();
        $key = self::key();
        $this->clock->advance(1.0);
        self::data($this->act($view, ['action' => 'pass'], $key));
        $err = self::data($this->act($view, ['action' => 'flee'], $key), 422);
        self::assertSame('idempotency_conflict', $err['code']);
        // Anderer Endpunkt mit demselben Schlüssel.
        $err = self::data($this->call('POST', 'flee', ['combatRef' => $view['combatRef'], 'expectedVersion' => 2], $key), 422);
        self::assertSame('idempotency_conflict', $err['code']);
    }

    public function testForeignCombatRefIs404(): void
    {
        $this->player('fremd@arcantis.test', 'Mira Sturmwind');
        $foreign = $this->start();
        $this->player();
        $this->start();
        foreach ([$foreign['combatRef'], '7f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b'] as $ref) {
            $cases = [
                ['resume', ['combatRef' => $ref]],
                ['exchange', ['combatRef' => $ref, 'round' => 1, 'expectedVersion' => 1, 'cardInstance' => 'c-1']],
                ['action', ['combatRef' => $ref, 'round' => 1, 'expectedVersion' => 1, 'action' => 'pass']],
                ['flee', ['combatRef' => $ref, 'expectedVersion' => 1]],
            ];
            foreach ($cases as [$path, $body]) {
                self::assertSame('not_in_combat', self::data($this->call('POST', $path, $body), 404)['code'], $path);
            }
        }
        // Der fremde Kampf ist unberührt.
        self::assertSame(1, (int) self::connection()->scalar('SELECT state_version FROM combat_sessions WHERE ref = ?', [$foreign['combatRef']]));
    }

    public function testEveryValidationRuleIs400(): void
    {
        $this->player();
        $ref = '7f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b';
        $act = ['combatRef' => $ref, 'round' => 1, 'expectedVersion' => 1, 'action' => 'pass'];
        $ex = ['combatRef' => $ref, 'round' => 1, 'expectedVersion' => 1, 'cardInstance' => 'c-1'];
        $cases = [
            ['start', []], ['start', ['spawnKey' => '']], ['start', ['spawnKey' => str_repeat('a', 65)]], ['start', ['spawnKey' => 12]],
            ['resume', []], ['resume', ['combatRef' => 'abc']], ['resume', ['combatRef' => 5]],
            ['exchange', ['combatRef' => 'kein-uuid'] + $ex],
            ['exchange', ['round' => -1] + $ex], ['exchange', ['round' => '1'] + $ex], ['exchange', ['round' => 1.5] + $ex],
            ['exchange', ['expectedVersion' => -1] + $ex], ['exchange', ['expectedVersion' => null] + $ex],
            ['exchange', ['cardInstance' => 'x-1'] + $ex], ['exchange', ['cardInstance' => 'c-12345'] + $ex], ['exchange', array_diff_key($ex, ['cardInstance' => 1])],
            ['action', ['action' => 'attack'] + $act], ['action', array_diff_key($act, ['action' => 1])],
            ['action', ['round' => -2] + $act], ['action', ['expectedVersion' => 'eins'] + $act],
            ['action', ['action' => 'cast', 'cardInstance' => 'c-a', 'targetSlot' => 1] + $act],
            ['action', ['action' => 'cast', 'targetSlot' => 1] + $act],
            ['action', ['action' => 'cast', 'cardInstance' => 'c-1', 'targetSlot' => 8] + $act],
            ['action', ['action' => 'cast', 'cardInstance' => 'c-1', 'targetSlot' => -1] + $act],
            ['action', ['action' => 'cast', 'cardInstance' => 'c-1', 'targetSlot' => '1'] + $act],
            ['flee', ['combatRef' => $ref]], ['flee', ['combatRef' => $ref, 'expectedVersion' => -1]],
        ];
        foreach ($cases as $i => [$path, $body]) {
            self::assertSame('validation', self::data($this->call('POST', $path, $body), 400)['code'], $i . ' ' . $path . ' ' . json_encode($body));
        }
        foreach (['-1', 'abc', '1.5', ['x']] as $since) {
            self::assertSame('validation', self::data($this->call('GET', 'state', null, null, [], ['since' => $since]), 400)['code']);
        }
        self::assertSame(0, $this->rows('combat_idempotency'));
    }

    public function testCardNotInHandIs400WithAntiCheatReportOnce(): void
    {
        $this->player();
        $view = $this->start();
        $this->clock->advance(1.0);
        $key = self::key();
        $res = $this->act($view, ['action' => 'cast', 'cardInstance' => 'c-999', 'targetSlot' => 1], $key);
        $err = self::data($res, 400);
        self::assertSame('invalid_card', $err['code']);
        self::assertSame($view['stateVersion'], $err['details']['state']['stateVersion']);
        self::assertSame(1, $this->reports('combat_card_not_in_hand'));
        $details = json_decode((string) self::connection()->scalar("SELECT details FROM anti_cheat_events WHERE kind = 'combat_card_not_in_hand'"), true);
        self::assertSame(['combatRef' => $view['combatRef'], 'endpoint' => 'combat.action', 'cardInstance' => 'c-999', 'round' => 1], $details);

        // Wiederholung: gleiche Antwort, keine zweite Meldung.
        $replay = $this->act($view, ['action' => 'cast', 'cardInstance' => 'c-999', 'targetSlot' => 1], $key);
        self::assertSame([$res->status, $res->body], [$replay->status, $replay->body]);
        self::assertSame(1, $this->reports('combat_card_not_in_hand'));

        // Tausch einer fremden Karte (Gegnerkarte c-12) ebenso.
        $err = self::data($this->call('POST', 'exchange', ['combatRef' => $view['combatRef'], 'round' => 1, 'expectedVersion' => 1, 'cardInstance' => 'c-12']), 400);
        self::assertSame('invalid_card', $err['code']);
        self::assertSame(2, $this->reports('combat_card_not_in_hand'));
        // Kampf unverändert, nichts gespielt.
        self::assertSame(0, $this->rows('combat_actions'));
        self::assertSame(1, (int) self::connection()->scalar('SELECT state_version FROM combat_sessions'));
    }

    /** Review Focus 1 (Ruling 31): Tab A tauscht und wirkt, Tab B schickt die alte Version → 409 ohne Meldung. */
    public function testTwoTabsExchangeThenCastBehindIsSilent(): void
    {
        $this->player();
        $view = $this->start();
        $this->clock->advance(1.0);
        // Tab A: Tausch (Version 1 → 2), dann Wirken (2 → 3).
        $ex = self::data($this->call('POST', 'exchange', ['combatRef' => $view['combatRef'], 'round' => 1, 'expectedVersion' => 1,
            'cardInstance' => $view['you']['hand'][0]['id']]));
        self::assertSame(2, $ex['stateVersion']);
        $this->clock->advance(1.0);
        $a = self::data($this->act($ex, self::nextAction($ex)));
        self::assertSame(3, $a['stateVersion']);
        // Tab B mit Version 1 (2 zurück): 409 stale_state mit aktuellem Zustand, keine Meldung, keine zweite Aktion.
        $this->clock->advance(1.0);
        $err = self::data($this->act($view, self::nextAction($view)), 409);
        self::assertSame('stale_state', $err['code']);
        self::assertSame([3, 2], [$err['details']['state']['stateVersion'], $err['details']['state']['round']]);
        self::assertSame(1, $this->rows('combat_actions'));
        // Noch eine Runde von Tab A: Tab B liegt jetzt 3 zurück, weiterhin ohne Meldung.
        $this->clock->advance(1.0);
        $a = self::data($this->act($a, ['action' => 'pass']));
        $this->clock->advance(1.0);
        self::assertSame('stale_state', self::data($this->act($view, ['action' => 'pass']), 409)['code']);
        self::assertSame(4, $a['stateVersion']);
        self::assertSame(0, $this->rows('anti_cheat_events'));
    }

    /** Ruling 31: nur ein Vorgriff um ≥ 2 (Version/Runde, die der Server nie ausgegeben hat) wird gemeldet. */
    public function testVersionAndRoundAheadByTwoOrMoreAreReportedBehindNever(): void
    {
        $this->player();
        $view = $this->start();
        $this->clock->advance(1.0);
        $a = self::data($this->act($view, self::nextAction($view)));
        self::assertSame([2, 2], [$a['stateVersion'], $a['round']]);
        $this->clock->advance(1.0);

        // Version: 1 voraus → ohne Meldung; 3 zurück ist bei Version 2 nicht möglich, 1 zurück → ohne Meldung.
        self::assertSame('stale_state', self::data($this->act($a, ['action' => 'pass'], null, 3), 409)['code']);
        self::assertSame('stale_state', self::data($this->act($a, ['action' => 'pass'], null, 1), 409)['code']);
        self::assertSame(0, $this->reports('combat_version_skew'));
        // 2 voraus → Meldung; Wiederholung mit demselben Schlüssel: gleiche Antwort, keine zweite Meldung.
        $key = self::key();
        $first = $this->act($a, ['action' => 'pass'], $key, 4);
        self::assertSame('stale_state', self::data($first, 409)['code']);
        self::assertSame(1, $this->reports('combat_version_skew'));
        $details = json_decode((string) self::connection()->scalar("SELECT details FROM anti_cheat_events WHERE kind = 'combat_version_skew'"), true);
        self::assertSame(['combatRef' => $a['combatRef'], 'endpoint' => 'combat.action', 'field' => 'expectedVersion', 'sent' => 4, 'actual' => 2], $details);
        $replay = $this->act($a, ['action' => 'pass'], $key, 4);
        self::assertSame([$first->status, $first->body], [$replay->status, $replay->body]);
        self::assertSame(1, $this->reports('combat_version_skew'));
        // 5 voraus → zweite Meldung.
        self::data($this->act($a, ['action' => 'pass'], null, 7), 409);
        self::assertSame(2, $this->reports('combat_version_skew'));

        // Runde bei richtiger Version: 1 voraus → ohne Meldung, 2 voraus → Meldung, zurück → ohne Meldung.
        self::assertSame('round_mismatch', self::data($this->act($a, ['action' => 'pass'], null, null, 3), 409)['code']);
        self::assertSame(2, $this->reports('combat_version_skew'));
        self::assertSame('round_mismatch', self::data($this->act($a, ['action' => 'pass'], null, null, 4), 409)['code']);
        self::assertSame(3, $this->reports('combat_version_skew'));
        self::assertSame('round_mismatch', self::data($this->act($a, ['action' => 'pass'], null, null, 0), 409)['code']);
        self::assertSame(3, $this->reports('combat_version_skew'));
        self::assertSame(1, $this->rows('combat_actions'));
    }

    public function testActionAfterMissedDeadlineIsRoundMismatchWithoutReport(): void
    {
        $this->player();
        $view = $this->start();
        $this->clock->advance(43);
        $err = self::data($this->act($view, self::nextAction($view)), 409);
        self::assertSame('round_mismatch', $err['code']);
        self::assertSame(2, $err['details']['state']['round']);
        self::assertSame(0, $this->rows('anti_cheat_events'));
        self::assertSame([['action' => 'pass', 'source' => 'timeout']], self::connection()->all('SELECT action, source FROM combat_actions'));
    }

    public function testThreeFastActionsInARowAreReported(): void
    {
        $this->player();
        $view = $this->start();
        // schnell, schnell, langsam: Serie unterbrochen, keine Meldung.
        foreach ([0.05, 0.1, 0.5] as $delay) {
            $this->clock->advance($delay);
            $view = self::data($this->act($view, ['action' => 'pass']));
        }
        self::assertSame(0, $this->reports('combat_fast_actions'));
        // drei schnelle Runden in Folge (< 150 ms nach Rundenöffnung): eine Meldung.
        foreach ([0.149, 0.0] as $delay) {
            $this->clock->advance($delay);
            $view = self::data($this->act($view, ['action' => 'pass']));
        }
        $this->clock->advance(0.1);
        $thirdKey = self::key();
        $before = $view;
        $third = $this->act($before, ['action' => 'pass'], $thirdKey);
        $view = self::data($third);
        self::assertSame(1, $this->reports('combat_fast_actions'));
        // Wiederholung der dritten Aktion mit demselben Schlüssel: gespeicherte Antwort, keine zweite Meldung.
        $replay = $this->act($before, ['action' => 'pass'], $thirdKey);
        self::assertSame([$third->status, $third->body], [$replay->status, $replay->body]);
        self::assertSame(1, $this->reports('combat_fast_actions'));
        $details = json_decode((string) self::connection()->scalar("SELECT details FROM anti_cheat_events WHERE kind = 'combat_fast_actions'"), true);
        self::assertSame($view['combatRef'], $details['combatRef']);
        self::assertSame(3, $details['streak']);
        self::assertSame(6, $details['round']);
        // Nur Meldung: der Kampf läuft normal weiter.
        $this->clock->advance(1.0);
        $view = self::data($this->act($view, ['action' => 'pass']));
        self::assertSame('active', self::connection()->scalar('SELECT status FROM combat_sessions'));

        // Eine verpasste Frist (nachgeholte Runde) unterbricht die Serie: schnell, schnell, Frist verpasst, schnell → keine Meldung.
        foreach ([0.05, 0.05] as $delay) {
            $this->clock->advance($delay);
            $view = self::data($this->act($view, ['action' => 'pass']));
        }
        // Genau auf die Frist: die nachgeholte Runde öffnet die nächste zur Fristzeit (= jetzt), die folgende Aktion
        // wäre ohne Zurücksetzen die dritte schnelle in Folge.
        $this->clock->advance(((int) $view['deadlineAt'] - (int) round($this->clock->micro() * 1000)) / 1000);
        $err = self::data($this->act($view, ['action' => 'pass']), 409);
        self::assertSame('round_mismatch', $err['code']);
        $view = $err['details']['state'];
        $this->clock->advance(0.05);
        self::data($this->act($view, ['action' => 'pass']));
        self::assertSame(1, $this->reports('combat_fast_actions'));
    }

    public function testTestSeedHeaderIgnoredInProductionConfig(): void
    {
        // config.example.php: Produktion, combat.allowTestSeed = false → kein Testseed.
        $example = new Config(require ARCANTIS_ROOT . '/config/config.example.php');
        self::assertFalse($example->bool('combat.allowTestSeed', true));
        self::assertFalse(CombatService::testSeedAllowed($example));

        $this->app = $this->testApp('production');
        $this->player();
        $first = $this->start('abcd');
        self::assertNotSame('abcd', $this->app->crypto->decrypt((string) self::connection()->scalar('SELECT seed_enc FROM combat_sessions')));
        // Auch ein ungültiger Kopf wird in Produktion nur ignoriert (kein 400).
        $this->clock->advance(1.0);
        self::data($this->call('POST', 'flee', ['combatRef' => $first['combatRef'], 'expectedVersion' => $first['stateVersion']]));
        $second = self::data($this->call('POST', 'start', ['spawnKey' => self::SPAWN], null, ['x-arcantis-test-seed' => 'kein hex!']), 201);
        $this->clock->advance(1.0);
        self::data($this->call('POST', 'flee', ['combatRef' => $second['combatRef'], 'expectedVersion' => $second['stateVersion']]));

        // Testbetrieb übernimmt den Seed; dort wird ein ungültiger Seed abgelehnt.
        $this->app = $this->testApp('testing');
        self::assertSame('validation', self::data($this->call('POST', 'start', ['spawnKey' => self::SPAWN], null, ['x-arcantis-test-seed' => 'kein hex!']), 400)['code']);
        $this->start('abcd');
        self::assertSame('abcd', $this->app->crypto->decrypt((string) self::connection()->scalar('SELECT seed_enc FROM combat_sessions ORDER BY id DESC LIMIT 1')));
    }

    public function testRateLimits(): void
    {
        $this->clock->alignToWindow(60);
        $this->player();
        $view = $this->start();
        $this->fillBucket('combat:' . $this->accountId, 180);
        $res = $this->call('POST', 'resume', ['combatRef' => $view['combatRef']]);
        self::assertSame('rate_limited', self::data($res, 429)['code']);
        self::assertArrayHasKey('Retry-After', $res->headers);
        // Lesen hat ein eigenes Limit.
        self::data($this->call('GET', 'state'));
        $this->fillBucket('combat-read:' . $this->accountId, 240);
        self::assertSame('rate_limited', self::data($this->call('GET', 'state'), 429)['code']);
        // Neues Fenster: wieder erlaubt.
        $this->clock->advance(60);
        self::data($this->call('GET', 'state'));
        self::data($this->call('POST', 'resume', ['combatRef' => $view['combatRef']]));
    }

    public function testGetStateChangesNoGameTable(): void
    {
        $this->player();
        $view = $this->start();
        $this->clock->advance(3600); // Frist längst abgelaufen: GET holt trotzdem nichts nach.
        $tables = array_values(array_filter(
            array_map(static fn (array $r): string => (string) array_values($r)[0], self::connection()->all('SHOW TABLES')),
            // Infrastruktur: Ratenbegrenzung zählt jeden Aufruf, die Sitzung merkt sich last_seen_at.
            static fn (string $t): bool => !in_array($t, ['rate_limits', 'account_sessions'], true),
        ));
        $sql = 'CHECKSUM TABLE ' . implode(', ', $tables);
        $before = self::connection()->all($sql);
        $state = self::data($this->call('GET', 'state', null, null, [], ['since' => '2']));
        self::data($this->call('GET', 'state'));
        self::assertSame($before, self::connection()->all($sql));
        self::assertTrue($state['deadlinePassed']);
        self::assertSame($view['lastSeq'] - 2, count($state['events']));
        self::assertStringNotContainsString(self::SEED, (string) json_encode($state));
    }

    public function testStateCarriesFrozenCardDefinitions(): void
    {
        // Eigene Inhaltswurzel (Kopie von content/), damit sich ein Wert nach dem Kampfstart ändern lässt.
        $root = sys_get_temp_dir() . '/arcantis-cards-' . bin2hex(random_bytes(4));
        mkdir($root, 0700, true);
        exec('cp -r ' . escapeshellarg(ARCANTIS_ROOT . '/content') . ' ' . escapeshellarg($root . '/content'), $out, $code);
        self::assertSame(0, $code);
        try {
            $this->app = new App(new Config([
                'app' => ['env' => 'testing', 'key' => base64_encode(str_repeat('k', 32)), 'allowed_origins' => ['http://arcantis.test']],
                'session' => ['secure' => false],
                'paths' => ['content' => $root . '/content'],
            ]), self::connection(), $this->clock);
            $this->player();
            $start = $this->start();

            // Schlüsselmenge = gesamtes Deck des Spielers (Ziehstapel + Hand + Ablage) laut gespeichertem Zustand.
            $stored = json_decode((string) self::connection()->scalar('SELECT state FROM combat_sessions ORDER BY id DESC LIMIT 1'), true);
            $deck = [];
            foreach (['deck', 'hand', 'discard'] as $pile) {
                foreach ($stored['participants'][0][$pile] as $c) {
                    $deck[$c['spell']] = true;
                }
            }
            self::assertNotEmpty($stored['participants'][0]['deck'], 'Ziehstapel nicht leer, sonst prüft der Test nichts');
            self::assertArrayHasKey('cards', $start);
            self::assertEqualsCanonicalizing(array_keys($deck), array_keys($start['cards']));
            self::assertArrayHasKey('frost.eissplitter', $start['cards']);
            $card = $start['cards']['frost.eissplitter'];
            foreach (['key', 'name', 'school', 'rarity', 'essence', 'mana', 'accuracy', 'target', 'speed', 'value', 'effects', 'text'] as $field) {
                self::assertArrayHasKey($field, $card);
            }
            self::assertSame('Eissplitter', $card['name']);
            self::assertSame('damage', $card['value']['kind']);
            self::assertSame(1, $card['essence']);
            self::assertSame(24, $card['value']['amount']);
            self::assertSame([['kind' => 'status', 'target' => 'enemy', 'status' => 'chilled', 'turns' => 2, 'amount' => 3]], $card['effects']);
            self::assertSame('', $card['text']);
            $before = $card['value']['amount'];
            self::assertGreaterThan(0, $before);

            // Gegner-KI und Decks erscheinen nirgends.
            $json = (string) json_encode($start['cards']);
            self::assertStringNotContainsString('"ai"', $json);
            self::assertArrayNotHasKey('ai', $start);

            // Inhalt ändern, nachdem der Kampf läuft: der eingefrorene Snapshot gewinnt.
            $file = $root . '/content/spells/frost.json';
            $data = json_decode((string) file_get_contents($file), true, 64, JSON_THROW_ON_ERROR);
            foreach ($data['spells'] as &$sp) {
                if ($sp['key'] === 'frost.eissplitter') {
                    foreach ($sp['effects'] as &$e) {
                        if ($e['type'] === 'damage') {
                            $e['base'] = $before + 500;
                        }
                    }
                    unset($e);
                    $sp['name'] = 'Geänderter Name';
                }
            }
            unset($sp);
            file_put_contents($file, json_encode($data, JSON_THROW_ON_ERROR));

            $state = self::data($this->call('GET', 'state'));
            self::assertSame($before, $state['cards']['frost.eissplitter']['value']['amount']);
            self::assertSame('Eissplitter', $state['cards']['frost.eissplitter']['name']);
            self::assertEqualsCanonicalizing(array_keys($start['cards']), array_keys($state['cards']));

            // Delta (since > 0): keine Kartendaten.
            $delta = self::data($this->call('GET', 'state', null, null, [], ['since' => '1']));
            self::assertArrayNotHasKey('cards', $delta);
        } finally {
            exec('rm -rf ' . escapeshellarg($root));
        }
    }

    public function testCardModelCarriesConditionsTargetsAndValueKinds(): void
    {
        $this->player();
        $this->start();
        // Deck um Karten ergänzen, die der Frost-Startdeck nicht enthält; der Snapshot kennt alle 24 Zauber.
        $this->patchState(static function (array $s): array {
            $s['snapshot']['spells']['test.nur_status'] = [
                'key' => 'test.nur_status', 'school' => 'frost', 'name' => 'Nur Status', 'rarity' => 'common', 'cost' => ['essence' => 1, 'mana' => 0],
                'accuracy' => 100, 'speed' => 'normal', 'target' => 'self',
                'effects' => [['type' => 'status', 'target' => 'self', 'status' => 'regeneration', 'duration' => 2, 'value' => 3]],
            ];
            $n = 900;
            foreach (['astral.sternenfunke', 'inferno.ruf_des_feuerwyrms', 'celestial.ruf_des_sonnenphoenix', 'nature.heilende_wurzeln',
                'frost.kristallschild', 'umbra.seelenraub', 'test.nur_status'] as $spell) {
                $s['participants'][0]['discard'][] = ['id' => 'c-' . $n++, 'spell' => $spell];
            }
            return $s;
        });
        $cards = self::data($this->call('GET', 'state'))['cards'];

        // Bedingter Zusatzschaden bleibt als Bedingung erhalten (nicht als unbedingt lesbar).
        $funke = $cards['astral.sternenfunke'];
        self::assertSame(['kind' => 'damage', 'amount' => 26], $funke['value']);
        self::assertSame(['kind' => 'damage', 'target' => 'enemy', 'amount' => 16, 'condition' => ['resonance_at_least' => 1]], $funke['effects'][0]);
        self::assertSame('elemental_vulnerability', $funke['effects'][1]['status']);
        self::assertSame('all', $funke['effects'][1]['school']);

        $wyrm = $cards['inferno.ruf_des_feuerwyrms'];
        self::assertSame(205, $wyrm['value']['amount']);
        self::assertSame('signature', $wyrm['rarity']);
        self::assertSame(['kind' => 'damage', 'target' => 'enemy', 'amount' => 40, 'condition' => ['target_has_status' => 'burn']], $wyrm['effects'][0]);
        self::assertSame(2, $wyrm['effects'][1]['stacks']);

        // Zweite Heilung nur unter 35 % LP; Selbstziele sind von Gegnerzielen unterscheidbar.
        $phoenix = $cards['celestial.ruf_des_sonnenphoenix'];
        self::assertSame(['kind' => 'damage', 'amount' => 110], $phoenix['value']);
        self::assertSame(['kind' => 'heal', 'target' => 'self', 'amount' => 25], $phoenix['effects'][0]);
        self::assertSame(['hp_below_pct' => 35], $phoenix['effects'][1]['condition']);
        self::assertSame('self', $phoenix['effects'][1]['target']);
        self::assertArrayNotHasKey('condition', $phoenix['effects'][0]);

        // Wertarten: heal, shield, damage (Entzug), none.
        self::assertSame(['kind' => 'heal', 'amount' => 30], $cards['nature.heilende_wurzeln']['value']);
        self::assertSame(['kind' => 'shield', 'amount' => 62], $cards['frost.kristallschild']['value']);
        $shield = $cards['frost.kristallschild'];
        self::assertSame(['kind' => 'status', 'target' => 'self', 'status' => 'elemental_resist', 'school' => 'elemental', 'turns' => 2, 'amount' => 25], $shield['effects'][0]);
        $drain = $cards['umbra.seelenraub'];
        self::assertSame(['kind' => 'damage', 'amount' => 58], $drain['value']);
        self::assertSame(['kind' => 'heal_pct', 'target' => 'self', 'amount' => 15], $drain['effects'][0]);
        self::assertSame(['kind' => 'none', 'amount' => 0], $cards['test.nur_status']['value']);
        self::assertSame('common', $cards['test.nur_status']['rarity']);
    }

    public function testEngineErrorAbortsWithReportAndLogLine(): void
    {
        $this->player();
        $view = $this->start();
        // Testaufbau: Ereigniszähler am Maximum → die Engine wirft beim nächsten Ereignis einen TypeError (Überlauf),
        // den CombatEngine::atomic als CorruptStateException verpackt. Kein Produktionshaken nötig.
        $this->patchState(static function (array $s): array {
            $s['seq'] = PHP_INT_MAX;
            return $s;
        });
        $log = ARCANTIS_ROOT . '/storage/logs/app-' . gmdate('Y-m-d') . '.log';
        $sizeBefore = is_file($log) ? (int) filesize($log) : 0;
        $this->clock->advance(1.0);
        $err = self::data($this->act($view, ['action' => 'pass']), 409);
        self::assertSame('not_in_combat', $err['code']);
        self::assertSame(['inCombat' => false, 'combatRef' => $view['combatRef'], 'status' => 'aborted', 'result' => 'aborted'], $err['details']['state']);
        self::assertSame('aborted', self::connection()->scalar('SELECT status FROM combat_sessions'));
        self::assertSame('idle', self::connection()->scalar('SELECT status FROM character_combat_state WHERE character_id = ?', [$this->charId]));
        $details = json_decode((string) self::connection()->scalar("SELECT details FROM anti_cheat_events WHERE kind = 'combat_invalid'"), true);
        self::assertSame($view['combatRef'], $details['combatRef']);
        self::assertStringStartsWith('TypeError: ', $details['engineError']);
        self::assertSame(0, $this->rows('combat_rewards'));
        clearstatcache();
        $written = (string) file_get_contents($log, false, null, $sizeBefore);
        self::assertStringContainsString('"msg":"combat_engine_error"', $written);
        self::assertStringContainsString($view['combatRef'], $written);
    }

    /**
     * I-1 (Fix-Welle): Eine Ausnahme, die NICHT über CombatEngine::atomic verpackt ist, beim Nachholen. Testaufbau:
     * roundOpenedAtMs am Maximum → CombatEngine::deadlineMs (direkt in CombatRecovery::catchUp, außerhalb der atomaren
     * Engine-Methoden) läuft über und wirft einen rohen TypeError. Vorher: jeder Kampf-POST (auch Flucht) 500 mit
     * Rollback, die Figur hing fest. Jetzt: normale 409, Sitzung aborted, combat_invalid mit engineError, Logzeile.
     */
    public function testUnexpectedThrowableDuringCatchUpAbortsInsteadOf500(): void
    {
        $this->player();
        $view = $this->start();
        $this->patchState(static function (array $s): array {
            $s['roundOpenedAtMs'] = PHP_INT_MAX;
            return $s;
        });
        // GET liest nur: kein 500, sondern {invalid: true}; der nächste schreibende Aufruf bricht ab.
        $read = self::data($this->call('GET', 'state'));
        self::assertSame(['inCombat' => true, 'combatRef' => $view['combatRef'], 'status' => 'active', 'invalid' => true], $read);
        $log = ARCANTIS_ROOT . '/storage/logs/app-' . gmdate('Y-m-d') . '.log';
        $sizeBefore = is_file($log) ? (int) filesize($log) : 0;
        $this->clock->advance(1.0);
        $res = $this->call('POST', 'flee', ['combatRef' => $view['combatRef'], 'expectedVersion' => $view['stateVersion']]);
        self::assertSame(409, $res->status, $res->body);
        $err = self::data($res, 409);
        self::assertSame('not_in_combat', $err['code']);
        self::assertSame(['inCombat' => false, 'combatRef' => $view['combatRef'], 'status' => 'aborted', 'result' => 'aborted'], $err['details']['state']);
        self::assertSame('aborted', self::connection()->scalar('SELECT status FROM combat_sessions'));
        self::assertSame('idle', self::connection()->scalar('SELECT status FROM character_combat_state WHERE character_id = ?', [$this->charId]));
        $details = json_decode((string) self::connection()->scalar("SELECT details FROM anti_cheat_events WHERE kind = 'combat_invalid'"), true);
        self::assertSame($view['combatRef'], $details['combatRef']);
        self::assertStringStartsWith('TypeError: ', $details['engineError']);
        self::assertStringContainsString('CombatEngine.php', $details['engineError']);
        self::assertSame(0, $this->rows('combat_rewards'));
        clearstatcache();
        $written = (string) file_get_contents($log, false, null, $sizeBefore);
        self::assertStringContainsString('"msg":"combat_engine_error"', $written);
        self::assertStringContainsString('"type":"TypeError"', $written);
        // Die Figur ist frei: ein neuer Kampf beginnt sofort.
        $this->start();
    }

    /**
     * M3-C Task 1: Ein Fehler beim SPEICHERN, der aus dem Zustand stammt. Testaufbau ohne Produktionshaken: im
     * eingefrorenen Snapshot steht die JSON-Zahl 1e400 – json_decode liefert INF, Laden und Engine laufen normal,
     * erst das Kodieren in CombatRepository::save wirft JsonException („Inf and NaN cannot be JSON encoded“).
     * Vorher: jeder Kampf-POST (auch Flucht) 500 mit Rollback, die Figur hing bis combat:release fest.
     * Jetzt: 409 not_in_combat, Sitzung aborted mit engine_error = 1, nichts halb gespeichert, Figur frei.
     */
    public function testSaveFailureFromStateBecomesCombatInvalid(): void
    {
        $this->player();
        $view = $this->start();
        $row = (array) self::connection()->one('SELECT id, state FROM combat_sessions ORDER BY id DESC LIMIT 1');
        $state = json_decode((string) $row['state'], true);
        $state['snapshot']['testOverflow'] = '__INF__';
        self::connection()->run('UPDATE combat_sessions SET state = ? WHERE id = ?', [str_replace('"__INF__"', '1e400', (string) json_encode($state)), $row['id']]);
        $eventsBefore = $this->rows('combat_events');
        $versionBefore = (int) self::connection()->scalar('SELECT state_version FROM combat_sessions WHERE id = ?', [$row['id']]);
        $log = ARCANTIS_ROOT . '/storage/logs/app-' . gmdate('Y-m-d') . '.log';
        $sizeBefore = is_file($log) ? (int) filesize($log) : 0;

        $res = $this->call('POST', 'flee', ['combatRef' => $view['combatRef'], 'expectedVersion' => $view['stateVersion']]);
        self::assertSame(409, $res->status, $res->body);
        $err = self::data($res, 409);
        self::assertSame('not_in_combat', $err['code']);
        self::assertSame(['inCombat' => false, 'combatRef' => $view['combatRef'], 'status' => 'aborted', 'result' => 'aborted'], $err['details']['state']);

        $session = (array) self::connection()->one('SELECT status, engine_error, state_version FROM combat_sessions WHERE id = ?', [$row['id']]);
        self::assertSame(['aborted', 1, $versionBefore], [$session['status'], (int) $session['engine_error'], (int) $session['state_version']]);
        // Rücksprung zum Savepoint: keine Flucht-Ereignisse und -Aktionen, nur das Abbruchereignis.
        self::assertSame($eventsBefore + 1, $this->rows('combat_events'));
        self::assertSame(0, $this->rows('combat_actions'));
        self::assertSame('idle', self::connection()->scalar('SELECT status FROM character_combat_state WHERE character_id = ?', [$this->charId]));
        $details = json_decode((string) self::connection()->scalar("SELECT details FROM anti_cheat_events WHERE kind = 'combat_invalid'"), true);
        self::assertSame([$view['combatRef'], 'save'], [$details['combatRef'], $details['stage']]);
        self::assertStringStartsWith('JsonException: ', $details['engineError']);
        self::assertSame(0, $this->rows('combat_rewards'));
        clearstatcache();
        $written = (string) file_get_contents($log, false, null, $sizeBefore);
        self::assertStringContainsString('"msg":"combat_engine_error"', $written);
        self::assertStringContainsString('"type":"JsonException"', $written);
        // Wiederholung mit demselben Schlüssel ist nicht nötig: die Figur ist frei.
        $this->start();
    }

    /**
     * M3-C Task 1: Ein INFRASTRUKTURfehler beim Speichern (hier ein Trigger-Fehler beim Einfügen eines Ereignisses,
     * also eine \PDOException) wird NICHT zum Abbruch: 500 mit vollem Rollback, der Kampf läuft unverändert weiter.
     */
    public function testSaveInfrastructureFailureStays500WithRollback(): void
    {
        $this->player();
        $view = $this->start();
        $db = self::connection();
        $db->pdo->exec('DROP TRIGGER IF EXISTS trg_test_save_failure');
        $db->pdo->exec("CREATE TRIGGER trg_test_save_failure BEFORE INSERT ON combat_events FOR EACH ROW
            BEGIN
              IF COALESCE(@arc_fail_save, 0) > 0 THEN
                SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'simulated storage failure';
              END IF;
            END");
        try {
            $db->pdo->exec('SET @arc_fail_save = 1');
            $before = $db->all('CHECKSUM TABLE combat_sessions, combat_events, combat_actions, character_combat_state, anti_cheat_events, combat_idempotency');
            $res = $this->call('POST', 'flee', ['combatRef' => $view['combatRef'], 'expectedVersion' => $view['stateVersion']]);
            self::assertSame(500, $res->status, $res->body);
            self::assertSame($before, $db->all('CHECKSUM TABLE combat_sessions, combat_events, combat_actions, character_combat_state, anti_cheat_events, combat_idempotency'));
            $session = (array) $db->one('SELECT status, engine_error FROM combat_sessions');
            self::assertSame(['active', 0], [$session['status'], (int) $session['engine_error']]);
            self::assertSame(0, $this->reports('combat_invalid'));
            $db->pdo->exec('SET @arc_fail_save = 0');
            self::data($this->call('POST', 'flee', ['combatRef' => $view['combatRef'], 'expectedVersion' => $view['stateVersion']]));
        } finally {
            $db->pdo->exec('DROP TRIGGER IF EXISTS trg_test_save_failure');
            $db->pdo->exec('SET @arc_fail_save = NULL');
        }
    }

    /** M3-B Abschlussreview (Kleinpunkt a): der GET-Fallback {invalid: true} schreibt eine Logzeile combat_view_error. */
    public function testGetStateFallbackLogsViewError(): void
    {
        $this->player();
        $view = $this->start();
        $this->patchState(static function (array $s): array {
            $s['roundOpenedAtMs'] = PHP_INT_MAX;
            return $s;
        });
        $log = ARCANTIS_ROOT . '/storage/logs/app-' . gmdate('Y-m-d') . '.log';
        $sizeBefore = is_file($log) ? (int) filesize($log) : 0;
        self::assertTrue(self::data($this->call('GET', 'state'))['invalid']);
        clearstatcache();
        $written = (string) file_get_contents($log, false, null, $sizeBefore);
        self::assertStringContainsString('"msg":"combat_view_error"', $written);
        self::assertStringContainsString((string) $view['combatRef'], $written);
        self::assertStringContainsString('"type":"TypeError"', $written);
    }

    public function testTutorialSkipAndStartOverHttp(): void
    {
        $this->player();
        self::connection()->run("INSERT INTO character_flags (character_id, flag_key, set_at) VALUES (?, 'riddle_solved', UTC_TIMESTAMP(3))", [$this->charId]);
        $view = self::data($this->call('POST', 'tutorial/start', [], null, ['x-arcantis-test-seed' => self::SEED]), 201);
        self::assertSame('tutorial', $view['kind']);
        // Während des Tutorialkampfs kein Überspringen; Flucht verboten (Ablehnung mit Zustand).
        self::assertSame('in_combat', self::data($this->call('POST', 'tutorial/skip', []), 409)['code']);
        $this->clock->advance(1.0);
        $err = self::data($this->call('POST', 'flee', ['combatRef' => $view['combatRef'], 'expectedVersion' => $view['stateVersion']]), 409);
        self::assertSame('flee_forbidden', $err['code']);
        self::assertTrue($err['details']['state']['inCombat']);
    }

    public function testTutorialSkipOutsideCombat(): void
    {
        $this->player();
        $done = self::data($this->call('POST', 'tutorial/skip', []));
        self::assertTrue($done['skipped']);
        self::assertSame('already_done', self::data($this->call('POST', 'tutorial/skip', []), 409)['code']);
    }

    // ------------------------------------------------------------------ M3-C Task 3 / Controller-Ruling 5

    /** @return array{status: int, data: array<string, mixed>} schreibende Weltanfrage (Bewegung ohne Wegpunkte) */
    private function worldSync(): array
    {
        $this->clock->advance(1.0);
        $res = $this->request('POST', '/api/v1/world/sync', ['map' => 'arcantis.arena', 'path' => [], 'dir' => 's'], ['arc_sid' => $this->sid]);
        $body = self::body($res);
        return ['status' => $res->status, 'data' => (array) ($body['data'] ?? $body['error'] ?? [])];
    }

    /** @return array<string, int> Belohnungszeilen und Fortschritt der Figur */
    private function grantState(): array
    {
        $db = self::connection();
        return [
            'combat_rewards' => $this->rows('combat_rewards'),
            'ledger' => $this->rows('character_wallet_ledger'),
            'milestones' => $this->rows('character_milestones'),
            'flags_done' => (int) $db->scalar("SELECT COUNT(*) FROM character_flags WHERE flag_key = 'tutorial.combat_done'"),
            'spells' => $this->rows('character_spells'),
            'xp' => (int) $db->scalar('SELECT xp FROM characters WHERE id = ?', [$this->charId]),
            'gold' => (int) ($db->scalar('SELECT gold FROM character_wallets WHERE character_id = ?', [$this->charId]) ?? 0),
            'pending' => (int) $db->scalar('SELECT COALESCE(SUM(reward_pending), 0) FROM combat_sessions'),
        ];
    }

    private function logSince(int $offset): string
    {
        clearstatcache();
        $log = ARCANTIS_ROOT . '/storage/logs/app-' . gmdate('Y-m-d') . '.log';
        return is_file($log) ? (string) file_get_contents($log, false, null, $offset) : '';
    }

    private function logSize(): int
    {
        clearstatcache();
        $log = ARCANTIS_ROOT . '/storage/logs/app-' . gmdate('Y-m-d') . '.log';
        return is_file($log) ? (int) filesize($log) : 0;
    }

    /**
     * Controller-Ruling 5: Ein im eigenen POST entschiedener Sieg, dessen Belohnungsschritt an einem Programm-/Datenfehler
     * scheitert, endet als victory mit reward_pending = 1 – nicht als combat_invalid ohne Belohnung. Teilweise
     * geschriebene Belohnungszeilen springen zum Savepoint zurück. Solange die Vergabe weiter scheitert, laufen die
     * Anfragen des Spielers normal (kein 500); die erste gelingende Anfrage zahlt genau einmal aus.
     *
     * Deterministischer Fehler ohne Test-Haken im Produktionscode: Die Figur trägt (per SQL, nach dem Kampfbeginn) eine
     * Schule, die es nicht gibt. grantTutorial schreibt Meilenstein, combat_rewards, Journal (10 Gold) und EP und scheitert
     * danach in completeTutorial → DeckBuilder::tutorialUnlocks mit UnexpectedValueException („Keine Partnerschule“).
     */
    public function testRewardStepFailureKeepsVictoryWithPendingReward(): void
    {
        $this->player();
        self::connection()->run("INSERT INTO character_flags (character_id, flag_key, set_at) VALUES (?, 'riddle_solved', UTC_TIMESTAMP(3))", [$this->charId]);
        $view = self::data($this->call('POST', 'tutorial/start', [], null, ['x-arcantis-test-seed' => self::SEED]), 201);
        $this->patchState(static function (array $s): array {
            $s['participants'][1]['hp'] = 1;
            $s['participants'][1]['statuses'][] = ['key' => 'poison', 'turns' => 3, 'stacks' => 1, 'sourceSlot' => 0, 'order' => 900,
                'value' => 50, 'school' => null, 'ticks' => 0];
            return $s;
        });
        self::connection()->run("UPDATE characters SET school = 'nullschule' WHERE id = ?", [$this->charId]);
        $before = $this->grantState();
        $offset = $this->logSize();

        // (a) Sieg im eigenen POST, Belohnungsschritt scheitert → victory, reward_pending = 1, keine Belohnungszeile.
        $this->clock->advance(1.0);
        $won = self::data($this->act($view, ['action' => 'pass']));
        self::assertSame(['victory', 'victory', false, true], [$won['status'], $won['result'], $won['inCombat'], $won['rewardPending']]);
        self::assertArrayNotHasKey('rewards', $won);
        self::assertArrayNotHasKey('rewardsGranted', $won);
        $session = (array) self::connection()->one('SELECT status, reward_pending, engine_error FROM combat_sessions WHERE ref = ?', [$view['combatRef']]);
        self::assertSame(['victory', 1, 0], [$session['status'], (int) $session['reward_pending'], (int) $session['engine_error']]);
        self::assertSame(array_merge($before, ['pending' => 1]), $this->grantState());
        self::assertSame(0, $this->rows('combat_rewards'));
        self::assertSame(0, $this->rows('character_wallet_ledger'));
        self::assertSame(0, $this->rows('character_milestones'));
        self::assertSame(0, $this->reports('combat_invalid'));
        self::assertSame('idle', self::connection()->scalar('SELECT status FROM character_combat_state WHERE character_id = ?', [$this->charId]));
        $log = $this->logSince($offset);
        self::assertStringContainsString('"msg":"combat_reward_failed"', $log);
        self::assertStringContainsString('"type":"UnexpectedValueException"', $log);

        // Die Vergabe scheitert weiter: die Anfrage läuft trotzdem (200), nichts halb geschrieben, Markierung bleibt.
        $offset = $this->logSize();
        $sync = $this->worldSync();
        self::assertSame(200, $sync['status'], json_encode($sync, JSON_THROW_ON_ERROR));
        self::assertArrayNotHasKey('rewardsGranted', $sync['data']);
        self::assertSame(array_merge($before, ['pending' => 1]), $this->grantState());
        self::assertStringContainsString('"msg":"combat_reward_pending_failed"', $this->logSince($offset));

        // (b) Ursache behoben → die nächste eigene Anfrage zahlt genau einmal aus, über denselben Belohnungsdienst.
        self::connection()->run("UPDATE characters SET school = 'frost' WHERE id = ?", [$this->charId]);
        $reward = self::tutorialReward();
        $sync = $this->worldSync();
        self::assertSame(200, $sync['status']);
        $granted = $sync['data']['rewardsGranted'];
        self::assertSame([[$view['combatRef']], $reward['xp'], $reward['gold'], ['tutorial.combat']],
            [$granted['combatRefs'], $granted['xp'], $granted['gold'], $granted['milestones']]);
        self::assertCount(3, $granted['unlocked']);
        $after = $this->grantState();
        self::assertSame([1, 1, 1, 1, $reward['xp'], $reward['gold'], 0],
            [$after['combat_rewards'], $after['ledger'], $after['milestones'], $after['flags_done'], $after['xp'], $after['gold'], $after['pending']]);

        // Genau einmal: weitere Anfragen (Welt und Kampf-POST) vergeben nichts mehr.
        self::assertArrayNotHasKey('rewardsGranted', $this->worldSync()['data']);
        $skip = self::data($this->call('POST', 'tutorial/skip', []), 409);
        self::assertSame('already_done', $skip['code']);
        self::assertSame($after, $this->grantState());
    }

    /** @return array{xp: int, gold: int} Tutorialbelohnung der Trainingspuppe laut content/enemies.json */
    private static function tutorialReward(): array
    {
        $enemies = json_decode((string) file_get_contents(ARCANTIS_ROOT . '/content/enemies.json'), true, 64, JSON_THROW_ON_ERROR);
        foreach ($enemies['enemies'] as $e) {
            if ($e['key'] === 'training_dummy') {
                return ['xp' => (int) $e['tutorialReward']['xp'], 'gold' => (int) $e['tutorialReward']['gold']];
            }
        }
        self::fail('Trainingspuppe fehlt');
    }
}
