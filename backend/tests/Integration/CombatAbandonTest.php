<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Infra\Config;
use Arcantis\Kernel\App;
use Arcantis\Kernel\Request;
use Arcantis\Kernel\Response;
use Arcantis\Tests\Support\FakeClock;

/**
 * Notausgang POST /api/v1/combat/abandon (M3-C Task 1, Entscheidung E2) über den echten Router: nur der eigene Kampf,
 * nur wenn der Server den Zustand selbst als nicht ladbar/nicht fortsetzbar erkennt (oder engine_error = 1), sonst
 * 409 not_abandonable. Ergebnis: aborted ohne Belohnung und ohne Verlust, Figur frei, Meldung combat_invalid,
 * Audit combat.abandon; idempotent, ratenbegrenzt, CSRF-geschützt.
 */
final class CombatAbandonTest extends DbTestCase
{
    private const APPEARANCE = ['body' => 'average', 'skin' => 's3', 'face' => 'soft', 'eyes' => 'bright', 'eyeColor' => 'green',
        'hair' => 'tousled', 'hairColor' => 'copper', 'outfit' => 'novice', 'robeColor' => 'arcane'];
    private const SPAWN = 'arcantis.arena:dummy_nw';
    private const SEED = '5eed000a';

    private FakeClock $clock;
    private string $sid = '';
    private int $accountId = 0;
    private int $charId = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = new FakeClock();
        $this->app = new App(new Config([
            'app' => ['env' => 'testing', 'key' => base64_encode(str_repeat('k', 32)), 'allowed_origins' => ['http://arcantis.test']],
            'session' => ['secure' => false],
        ]), self::connection(), $this->clock);
    }

    // ------------------------------------------------------------------ Hilfen

    private function player(string $email = 'notausgang@arcantis.test', string $name = 'Talin Eisglut'): void
    {
        self::connection()->run('DELETE FROM rate_limits');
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
     * @param array<string, mixed>|null $body
     * @param array<string, string> $headers
     */
    private function call(string $method, string $path, ?array $body = null, ?string $key = null, array $headers = [], bool $csrf = true): Response
    {
        $h = ['content-type' => 'application/json', 'user-agent' => 'phpunit', 'origin' => 'http://arcantis.test'] + $headers;
        $cookies = ['arc_sid' => $this->sid];
        if ($csrf) {
            $cookies['arc_csrf'] = str_repeat('c', 43);
            $h['x-csrf-token'] = $cookies['arc_csrf'];
        }
        if ($method === 'POST' && $key !== '') {
            $h['idempotency-key'] = $key ?? self::key();
        }
        return $this->app->handle(new Request($method, '/api/v1/combat/' . $path, $h, $cookies, [], $body === null ? '' : (string) json_encode($body), '10.1.2.3'));
    }

    private function abandon(string $ref, ?string $key = null, bool $csrf = true): Response
    {
        return $this->call('POST', 'abandon', ['combatRef' => $ref], $key, [], $csrf);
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
    private function start(): array
    {
        return self::data($this->call('POST', 'start', ['spawnKey' => self::SPAWN], null, ['x-arcantis-test-seed' => self::SEED]), 201);
    }

    private function rows(string $table, string $where = '1 = 1'): int
    {
        return (int) self::connection()->scalar("SELECT COUNT(*) FROM {$table} WHERE {$where}");
    }

    /** @return array<string, mixed> */
    private function session(string $ref): array
    {
        $row = self::connection()->one('SELECT * FROM combat_sessions WHERE ref = ?', [$ref]);
        self::assertNotNull($row);
        return $row;
    }

    /** @return array<string, int> EP, Stufe, Gold und Zauber der Figur sowie die Belohnungstabellen */
    private function progress(): array
    {
        $db = self::connection();
        return [
            'xp' => (int) $db->scalar('SELECT xp FROM characters WHERE id = ?', [$this->charId]),
            'level' => (int) $db->scalar('SELECT level FROM characters WHERE id = ?', [$this->charId]),
            'gold' => (int) $db->scalar('SELECT COALESCE(SUM(gold), 0) FROM character_wallets WHERE character_id = ?', [$this->charId]),
            'spells' => $this->rows('character_spells', 'character_id = ' . $this->charId),
            'combat_rewards' => $this->rows('combat_rewards'),
            'character_wallet_ledger' => $this->rows('character_wallet_ledger'),
            'character_milestones' => $this->rows('character_milestones'),
            'character_spawn_cooldowns' => $this->rows('character_spawn_cooldowns'),
        ];
    }

    private function corruptState(string $ref): void
    {
        self::connection()->run("UPDATE combat_sessions SET state = '{\"phase\":' WHERE ref = ?", [$ref]);
    }

    // ------------------------------------------------------------------ Tests

    /** Gesunder, ladbarer Kampf ohne engine_error → 409 not_abandonable mit aktuellem Zustand; nichts ändert sich. */
    public function testAbandonRejectsHealthyCombat(): void
    {
        $this->player();
        $view = $this->start();
        $ref = (string) $view['combatRef'];
        $tables = 'combat_sessions, combat_events, combat_actions, combat_participants, character_combat_state, character_positions, characters, anti_cheat_events, admin_audit_logs';
        $before = self::connection()->all('CHECKSUM TABLE ' . $tables);

        $err = self::data($this->abandon($ref), 409);
        self::assertSame('not_abandonable', $err['code']);
        self::assertSame($ref, $err['details']['state']['combatRef']);
        self::assertSame('active', $err['details']['state']['status']);
        self::assertSame($view['stateVersion'], $err['details']['state']['stateVersion']);
        self::assertSame($before, self::connection()->all('CHECKSUM TABLE ' . $tables));

        // Der Kampf läuft normal weiter.
        self::data($this->call('POST', 'flee', ['combatRef' => $ref, 'expectedVersion' => $view['stateVersion']]));
        self::assertSame('fled', $this->session($ref)['status']);
    }

    /**
     * Zustand-JSON beschädigt → 200 {inCombat: false, status: aborted, reason: combat_invalid}, Sitzung aborted,
     * Meldung combat_invalid (via abandon), Audit combat.abandon mit dem Konto als Akteur, EP/Gold/Zauber unverändert,
     * Figur frei an der Rückkehrposition.
     */
    public function testAbandonResolvesUnloadableState(): void
    {
        $this->player();
        $view = $this->start();
        $ref = (string) $view['combatRef'];
        $before = $this->progress();
        self::connection()->run('UPDATE character_positions SET x = 4.5, y = 4.5 WHERE character_id = ?', [$this->charId]);
        $this->corruptState($ref);

        $data = self::data($this->abandon($ref));
        self::assertSame(['inCombat' => false, 'combatRef' => $ref, 'status' => 'aborted', 'reason' => 'combat_invalid'], $data);

        $session = $this->session($ref);
        self::assertSame('aborted', $session['status']);
        self::assertSame(0, (int) $session['engine_error'], 'beschädigter Zustand ist kein Engine-Fehler');
        $last = self::connection()->one('SELECT type, payload FROM combat_events WHERE combat_id = ? ORDER BY seq DESC LIMIT 1', [$session['id']]);
        self::assertNotNull($last);
        self::assertSame(['result', ['result' => 'aborted', 'reason' => 'invalid']], [$last['type'], json_decode((string) $last['payload'], true)]);

        self::assertSame(1, $this->rows('anti_cheat_events', "kind = 'combat_invalid'"));
        $report = json_decode((string) self::connection()->scalar("SELECT details FROM anti_cheat_events WHERE kind = 'combat_invalid'"), true);
        self::assertSame([$ref, 'abandon'], [$report['combatRef'], $report['via']]);

        $audit = self::connection()->one("SELECT actor_account_id, target_type, target_id, reason, details FROM admin_audit_logs WHERE action = 'combat.abandon'");
        self::assertNotNull($audit);
        self::assertSame([$this->accountId, 'character', (string) $this->charId, null], [(int) $audit['actor_account_id'], $audit['target_type'], $audit['target_id'], $audit['reason']]);
        $details = json_decode((string) $audit['details'], true);
        self::assertSame($ref, $details['combatRef']);
        self::assertStringStartsWith('Arcantis\\Domain\\Combat\\Engine\\CorruptStateException: ', $details['cause']);

        self::assertSame($before, $this->progress(), 'keine Belohnung, kein Verlust, keine Abklingzeit');
        self::assertSame('idle', self::connection()->scalar('SELECT status FROM character_combat_state WHERE character_id = ?', [$this->charId]));
        self::assertSame(['arcantis.arena', 7.5, 6.5], array_values(array_map(
            static fn (mixed $v): mixed => is_numeric($v) && !is_int($v) ? (float) $v : $v,
            (array) self::connection()->one('SELECT map_key, x, y FROM character_positions WHERE character_id = ?', [$this->charId]),
        )));
        // Die Figur ist frei: ein neuer Kampf beginnt sofort.
        $this->start();
    }

    /** Gesunder Zustand, aber engine_error = 1 (vom Server markiert) → ebenfalls abbrechbar. */
    public function testAbandonResolvesEngineErrorFlag(): void
    {
        $this->player();
        $ref = (string) $this->start()['combatRef'];
        $before = $this->progress();
        self::connection()->run('UPDATE combat_sessions SET engine_error = 1 WHERE ref = ?', [$ref]);
        self::assertSame('combat_invalid', self::data($this->abandon($ref))['reason']);
        self::assertSame(['aborted', 1], [$this->session($ref)['status'], (int) $this->session($ref)['engine_error']]);
        self::assertSame(1, $this->rows('admin_audit_logs', "action = 'combat.abandon'"));
        self::assertSame($before, $this->progress());
    }

    /**
     * Gleicher Schlüssel → identische Antwort, genau ein Audit-Eintrag und eine Meldung; neuer Schlüssel → 409
     * not_in_combat; gleicher Schlüssel mit anderem Inhalt → 422 idempotency_conflict.
     */
    public function testAbandonIsIdempotent(): void
    {
        $this->player();
        $ref = (string) $this->start()['combatRef'];
        $this->corruptState($ref);
        $key = self::key();
        $first = $this->abandon($ref, $key);
        self::assertSame(200, $first->status, $first->body);
        $again = $this->abandon($ref, $key);
        self::assertSame([$first->status, $first->body], [$again->status, $again->body]);
        self::assertSame(1, $this->rows('admin_audit_logs', "action = 'combat.abandon'"));
        self::assertSame(1, $this->rows('anti_cheat_events', "kind = 'combat_invalid'"));
        self::assertSame(1, $this->rows('combat_events', "type = 'result'"));

        $ended = self::data($this->abandon($ref), 409);
        self::assertSame('not_in_combat', $ended['code']);
        self::assertSame('aborted', $ended['details']['state']['status']);

        $other = self::data($this->call('POST', 'abandon', ['combatRef' => '00000000-0000-4000-8000-000000000000'], $key), 422);
        self::assertSame('idempotency_conflict', $other['code']);
        self::assertSame(1, $this->rows('admin_audit_logs', "action = 'combat.abandon'"));
    }

    /** Fremder Kampf → 404 (nicht unterscheidbar von unbekannt); ohne Kampf → 404; Schlüssel, CSRF und Ratenklasse combat. */
    public function testAbandonOnlyOwnCombatWithKeyCsrfAndRateLimit(): void
    {
        $this->player('fremd@arcantis.test', 'Mira Sturmfeder');
        $foreign = (string) $this->start()['combatRef'];
        $this->corruptState($foreign);
        $this->player();
        self::assertSame('not_in_combat', self::data($this->abandon($foreign), 404)['code']);
        self::assertSame('active', $this->session($foreign)['status']);

        $ref = (string) $this->start()['combatRef'];
        $this->corruptState($ref);
        self::assertSame('invalid_idempotency_key', self::data($this->abandon($ref, ''), 400)['code']);
        self::assertSame(403, $this->abandon($ref, null, false)->status);
        self::assertSame('validation', self::data($this->call('POST', 'abandon', ['combatRef' => 'kaputt']), 400)['code']);

        $this->clock->alignToWindow(60);
        $window = intdiv($this->clock->timestamp(), 60) * 60;
        self::connection()->run('INSERT INTO rate_limits (bucket_key, window_start, hits) VALUES (?, ?, 180)', [hash('sha256', 'combat:' . $this->accountId), $window]);
        self::assertSame('rate_limited', self::data($this->abandon($ref), 429)['code']);
        self::assertSame('active', $this->session($ref)['status']);
        self::assertSame(0, $this->rows('admin_audit_logs', "action = 'combat.abandon'"));
    }
}
