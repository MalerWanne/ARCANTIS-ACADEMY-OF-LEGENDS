<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Domain\Combat\CombatService;
use Arcantis\Domain\Combat\Content\CombatContent;
use Arcantis\Domain\World\ContentRepository;
use Arcantis\Kernel\HttpException;
use Arcantis\Tests\Support\EngineFixture;
use Arcantis\Tests\Support\FakeClock;

/**
 * Kampfdienst (M3-B Task 7) gegen die echte Datenbank: Start, Speicherung, Aktionen, Nachholen, Pause, Flucht,
 * Niederlage, Sieg mit Belohnung genau einmal, beschädigter Zustand, eingefrorene Inhalte.
 */
final class CombatServiceTest extends DbTestCase
{
    private const APPEARANCE = ['body' => 'average', 'skin' => 's3', 'face' => 'soft', 'eyes' => 'bright', 'eyeColor' => 'green',
        'hair' => 'tousled', 'hairColor' => 'copper', 'outfit' => 'novice', 'robeColor' => 'arcane'];
    private const SPAWN = 'arcantis.arena:dummy_nw';
    private const SEED = '5eed0001';

    private FakeClock $clock;
    private string $sid = '';
    private int $accountId = 0;
    private int $charId = 0;
    private ?string $tmpRoot = null;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = new FakeClock();
        $this->app = $this->makeApp($this->clock);
    }

    protected function tearDown(): void
    {
        if ($this->tmpRoot !== null) {
            exec('rm -rf ' . escapeshellarg($this->tmpRoot));
        }
        parent::tearDown();
    }

    // ------------------------------------------------------------------ Hilfen

    private function player(string $email = 'kampf@arcantis.test', string $name = 'Talin Eisglut'): void
    {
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

    private function service(?CombatContent $content = null, bool $allowTestSeed = true): CombatService
    {
        return new CombatService(self::connection(), $this->clock, $this->app->crypto, new ContentRepository(), $this->app->world,
            $content ?? EngineFixture::content(), $allowTestSeed);
    }

    private static function key(): string
    {
        $b = random_bytes(16);
        $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
        $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
    }

    /** @return array<string, mixed> */
    private function start(?CombatService $svc = null, string $seed = self::SEED): array
    {
        $res = ($svc ?? $this->service())->start($this->accountId, self::SPAWN, self::key(), $seed);
        self::assertSame(201, $res['status'], json_encode($res['body'], JSON_THROW_ON_ERROR));
        return $res['body'];
    }

    /**
     * Erste bezahlbare Schadenskarte auf den Gegner (Slot 1), sonst Aussetzen.
     * @param array<string, mixed> $view
     * @return array{status: int, body: array<string, mixed>}
     */
    private function castOrPass(array $view, ?CombatService $svc = null): array
    {
        $you = $view['you'];
        $card = null;
        foreach ($you['hand'] as $c) {
            if ($c['spell'] === 'frost.eissplitter' && $you['essence'] >= 1) {
                $card = $c['id'];
                break;
            }
        }
        $action = $card === null ? ['action' => 'pass'] : ['action' => 'cast', 'cardInstance' => $card, 'targetSlot' => 1];
        return ($svc ?? $this->service())->action($this->accountId, (string) $view['combatRef'], (int) $view['round'], (int) $view['stateVersion'], $action, self::key());
    }

    /** @return array<string, mixed> */
    private function session(): array
    {
        $row = self::connection()->one('SELECT * FROM combat_sessions ORDER BY id DESC LIMIT 1');
        self::assertNotNull($row);
        return $row;
    }

    /** @return array<string, mixed> */
    private function combatRow(): array
    {
        return (array) self::connection()->one('SELECT status, combat_ref, combat_id, state_version FROM character_combat_state WHERE character_id = ?', [$this->charId]);
    }

    /** @return array{map: string, x: float, y: float} */
    private function position(): array
    {
        $row = (array) self::connection()->one('SELECT map_key, x, y FROM character_positions WHERE character_id = ?', [$this->charId]);
        return ['map' => (string) $row['map_key'], 'x' => (float) $row['x'], 'y' => (float) $row['y']];
    }

    private function rows(string $table, string $where = '1 = 1'): int
    {
        return (int) self::connection()->scalar("SELECT COUNT(*) FROM {$table} WHERE {$where}");
    }

    /** @param array<string, mixed> $state Zustand im Sessionsatz direkt ändern (Testaufbau). */
    private function patchState(callable $fn): void
    {
        $row = $this->session();
        $state = json_decode((string) $row['state'], true);
        $state = $fn($state);
        self::connection()->run('UPDATE combat_sessions SET state = ? WHERE id = ?', [json_encode($state), $row['id']]);
    }

    /** @param list<array<string, mixed>> $events @return list<string> */
    private static function types(array $events): array
    {
        return array_map(static fn (array $e): string => (string) $e['type'], $events);
    }

    /** @param array<string, mixed> $view */
    private static function enemyHp(array $view): int
    {
        foreach ($view['participants'] as $p) {
            if ($p['slot'] === 1) {
                return (int) $p['hp'];
            }
        }
        self::fail('Gegner fehlt');
    }

    // ------------------------------------------------------------------ Tests

    public function testStartCreatesSessionParticipantsEventsAndEntersCombat(): void
    {
        $this->player();
        $view = $this->start();
        $row = $this->session();
        self::assertSame(['pve', 'active', 'SELECT_ACTION', 1, 1], [$row['kind'], $row['status'], $row['phase'], (int) $row['round'], (int) $row['state_version']]);
        self::assertSame(self::SPAWN, $row['spawn_key']);
        self::assertSame(EngineFixture::content()->hash(), $row['content_hash']);
        self::assertNotNull($row['deadline_at']);
        // Seed nur verschlüsselt, nie im Zustand oder in der Antwort.
        self::assertSame(self::SEED, $this->app->crypto->decrypt((string) $row['seed_enc']));
        self::assertStringNotContainsString(self::SEED, (string) $row['state']);
        self::assertSame(
            [['slot' => 0, 'team' => 'players', 'kind' => 'character', 'character_id' => $this->charId, 'enemy_key' => null],
             ['slot' => 1, 'team' => 'enemies', 'kind' => 'enemy', 'character_id' => null, 'enemy_key' => 'training_dummy']],
            array_map(static fn (array $r): array => ['slot' => (int) $r['slot'], 'team' => $r['team'], 'kind' => $r['kind'],
                'character_id' => $r['character_id'] === null ? null : (int) $r['character_id'], 'enemy_key' => $r['enemy_key']],
                self::connection()->all('SELECT * FROM combat_participants ORDER BY slot')),
        );
        $events = self::connection()->all('SELECT seq FROM combat_events ORDER BY seq');
        self::assertNotEmpty($events);
        self::assertSame(range(1, count($events)), array_map(static fn (array $e): int => (int) $e['seq'], $events));
        self::assertSame(count($events), $view['lastSeq']);
        $combat = $this->combatRow();
        self::assertSame(['in_combat', $row['ref'], (int) $row['id']], [$combat['status'], $combat['combat_ref'], (int) $combat['combat_id']]);

        // Ansicht: eigene Hand, keine geheimen Daten.
        self::assertSame($row['ref'], $view['combatRef']);
        self::assertTrue($view['inCombat']);
        self::assertSame([1, 1, 3, 5], [$view['round'], $view['stateVersion'], $view['you']['essence'], count($view['you']['hand'])]);
        self::assertSame(7, $view['you']['deckCount']);
        self::assertSame(1, $view['you']['exchangesLeft']);
        self::assertFalse($view['deadlinePassed']);
        $json = (string) json_encode($view);
        foreach (['"snapshot"', '"ai"', '"deck"', '"discard"', '"seed', '"rngCursor"', self::SEED] as $secret) {
            self::assertStringNotContainsString($secret, $json, $secret);
        }
        // Karten des Gegners (IDs nach den 12 Spielerkarten) erscheinen nirgends.
        for ($i = 12; $i < 24; $i++) {
            self::assertStringNotContainsString('"c-' . $i . '"', $json);
        }
        self::assertArrayNotHasKey('hand', $view['participants'][1]);
        self::assertSame('training_dummy', $view['participants'][1]['enemyKey']);
    }

    public function testStartReplaySameKeyOneSession(): void
    {
        $this->player();
        $key = self::key();
        $first = $this->service()->start($this->accountId, self::SPAWN, $key, self::SEED);
        $second = $this->service()->start($this->accountId, self::SPAWN, $key, self::SEED);
        self::assertSame(201, $first['status']);
        self::assertSame($first, $second);
        self::assertSame(1, $this->rows('combat_sessions'));
        // Anderer Schlüssel während des Kampfes → 409 in_combat, keine zweite Sitzung.
        try {
            $this->service()->start($this->accountId, self::SPAWN, self::key(), self::SEED);
            self::fail('409 erwartet');
        } catch (HttpException $e) {
            self::assertSame([409, 'in_combat'], [$e->status, $e->errorCode]);
        }
        self::assertSame(1, $this->rows('combat_sessions'));
    }

    public function testCastDamagesAndAdvancesRound(): void
    {
        $this->player();
        $view = $this->start();
        $hpBefore = self::enemyHp($view);
        $res = $this->castOrPass($view);
        self::assertSame(200, $res['status'], json_encode($res['body'], JSON_THROW_ON_ERROR));
        $after = $res['body'];
        self::assertSame([2, 2], [$after['round'], $after['stateVersion']]);
        self::assertContains('cast', self::types($after['events']));
        self::assertContains('damage', self::types($after['events']));
        self::assertLessThan($hpBefore, self::enemyHp($after));
        self::assertSame(3, $after['you']['essence']); // 3 − 1 + 1
        $row = $this->session();
        self::assertSame([2, 2], [(int) $row['round'], (int) $row['state_version']]);
        self::assertSame($after['lastSeq'], (int) self::connection()->scalar('SELECT MAX(seq) FROM combat_events'));
        $action = self::connection()->one('SELECT * FROM combat_actions');
        self::assertNotNull($action);
        self::assertSame([1, 0, 'cast', 1, 'player'], [(int) $action['round'], (int) $action['slot'], $action['action'], (int) $action['target_slot'], $action['source']]);
    }

    public function testVictoryWritesRewardOnceAndReturnsToWorld(): void
    {
        $this->player();
        $view = $this->start();
        $key = null;
        $last = null;
        for ($i = 0; $i < 40 && ($view['inCombat'] ?? false); $i++) {
            $key = self::key();
            $last = [(string) $view['combatRef'], (int) $view['round'], (int) $view['stateVersion']];
            $res = $this->service()->action($this->accountId, $last[0], $last[1], $last[2], $this->nextAction($view), $key);
            self::assertSame(200, $res['status']);
            $view = $res['body'];
        }
        self::assertSame('victory', $view['result'] ?? null);
        self::assertSame('victory', $this->session()['status']);
        self::assertNotNull($this->session()['ended_at']);
        self::assertSame(['xp' => 2, 'gold' => 0, 'levelUp' => null, 'unlocks' => [], 'milestones' => [], 'progress' => ['before' => ['level' => 1, 'xp' => 0, 'xpLevelStart' => 0, 'xpNext' => 100], 'after' => ['level' => 1, 'xp' => 2, 'xpLevelStart' => 0, 'xpNext' => 100]], 'unlockedCards' => []], $view['rewards']);
        self::assertSame(1, $this->rows('combat_rewards'));
        self::assertSame(2, (int) self::connection()->scalar('SELECT xp FROM characters WHERE id = ?', [$this->charId]));
        // Task 25: Kampfstatistik aus allen gespeicherten Ereignissen (Siegbildschirm).
        $summary = $view['summary'] ?? null;
        self::assertIsArray($summary);
        self::assertSame(['rounds', 'damageDealt', 'damageTaken', 'healing', 'crits', 'reactions'], array_keys($summary));
        self::assertSame($view['round'], $summary['rounds']);
        $foe = array_values(array_filter($view['participants'], static fn (array $p): bool => $p['team'] === 'enemy'))[0];
        self::assertGreaterThanOrEqual($foe['hpMax'], $summary['damageDealt'], 'die Puppe fiel durch eigenen Schaden');
        self::assertSame(0, $this->rows('character_wallet_ledger'));
        self::assertSame('idle', $this->combatRow()['status']);
        self::assertNull($this->combatRow()['combat_id']);
        self::assertSame(['map' => 'arcantis.arena', 'x' => 7.5, 'y' => 6.5], $this->position());
        self::assertSame(0, $this->rows('character_spawn_cooldowns')); // Trainingspuppe: 0 s

        // Wiederholung derselben Anfrage: gespeicherte Antwort, keine zweite Belohnung.
        self::assertNotNull($key);
        self::assertNotNull($last);
        $replay = $this->service()->action($this->accountId, $last[0], $last[1], $last[2], $this->lastAction, $key);
        self::assertSame($view, $replay['body']);
        self::assertSame(1, $this->rows('combat_rewards'));
        // Neue Anfrage auf den beendeten Kampf: 409 not_in_combat, nichts geschrieben.
        $res = $this->service()->action($this->accountId, $last[0], $last[1], $last[2] + 1, ['action' => 'pass'], self::key());
        self::assertSame([409, 'not_in_combat'], [$res['status'], $res['body']['error']['code']]);
        self::assertSame(2, (int) self::connection()->scalar('SELECT xp FROM characters WHERE id = ?', [$this->charId]));
    }

    /** @var array<string, mixed> */
    private array $lastAction = [];

    /**
     * @param array<string, mixed> $view
     * @return array<string, mixed>
     */
    private function nextAction(array $view): array
    {
        $this->lastAction = ['action' => 'pass'];
        foreach ($view['you']['hand'] as $c) {
            if ($c['spell'] === 'frost.eissplitter' && $view['you']['essence'] >= 1) {
                $this->lastAction = ['action' => 'cast', 'cardInstance' => $c['id'], 'targetSlot' => 1];
                break;
            }
        }
        return $this->lastAction;
    }

    public function testDefeatNoLossFullHpReturnsToSafeSpawnNoCooldown(): void
    {
        $this->player();
        $view = $this->start();
        $xp = self::connection()->one('SELECT level, xp FROM characters WHERE id = ?', [$this->charId]);
        // Testaufbau: Spieler mit 1 LP, Gegner greift an.
        $this->patchState(static function (array $s): array {
            $s['participants'][0]['hp'] = 1;
            return $s;
        });
        for ($i = 0; $i < 30 && ($view['inCombat'] ?? false); $i++) {
            $res = $this->service()->action($this->accountId, (string) $view['combatRef'], (int) $view['round'], (int) $view['stateVersion'], ['action' => 'pass'], self::key());
            self::assertSame(200, $res['status'], json_encode($res['body'], JSON_THROW_ON_ERROR));
            $view = $res['body'];
        }
        self::assertSame('defeat', $view['result'] ?? null);
        self::assertArrayNotHasKey('rewards', $view);
        self::assertSame('defeat', $this->session()['status']);
        self::assertSame(0, $this->rows('combat_rewards'));
        self::assertEquals($xp, self::connection()->one('SELECT level, xp FROM characters WHERE id = ?', [$this->charId]));
        self::assertSame('idle', $this->combatRow()['status']);
        // Rückkehr zum Spawn `safe`, sonst Standard-Spawn der Karte (Arena: from_plaza).
        $spawn = (new ContentRepository())->map('arcantis.arena')?->spawns['from_plaza'];
        self::assertNotNull($spawn);
        self::assertSame(['map' => 'arcantis.arena', 'x' => $spawn['x'], 'y' => $spawn['y']], $this->position());
        self::assertSame(0, $this->rows('character_spawn_cooldowns'));
        // Volle LP im nächsten Kampf (LP werden nicht getragen), sofort wieder möglich.
        self::connection()->run('UPDATE character_positions SET x = 7.5, y = 6.5 WHERE character_id = ?', [$this->charId]);
        $next = $this->start();
        self::assertSame($next['you']['hpMax'], $next['you']['hp']);
    }

    public function testFleeReturnsToStartPositionNoReward(): void
    {
        $this->player();
        $view = $this->start();
        $res = $this->service()->flee($this->accountId, (string) $view['combatRef'], (int) $view['stateVersion'], self::key());
        self::assertSame(200, $res['status']);
        self::assertSame('fled', $res['body']['result']);
        self::assertFalse($res['body']['inCombat']);
        self::assertSame(['flee', 'result'], self::types($res['body']['events']));
        self::assertSame('fled', $this->session()['status']);
        self::assertSame('idle', $this->combatRow()['status']);
        self::assertSame(['map' => 'arcantis.arena', 'x' => 7.5, 'y' => 6.5], $this->position());
        self::assertSame(0, $this->rows('combat_rewards'));
        self::assertSame(0, (int) self::connection()->scalar('SELECT xp FROM characters WHERE id = ?', [$this->charId]));
        self::assertSame(1, $this->rows('combat_actions', "action = 'flee'"));
    }

    public function testStaleVersionReturns409WithCurrentState(): void
    {
        $this->player();
        $view = $this->start();
        // Tab A wirkt.
        $a = $this->castOrPass($view);
        self::assertSame(200, $a['status']);
        // Tab B schickt dieselbe (veraltete) Runde/Version.
        $b = $this->castOrPass($view);
        self::assertSame([409, 'stale_state'], [$b['status'], $b['body']['error']['code']]);
        self::assertSame($a['body']['stateVersion'], $b['body']['state']['stateVersion']);
        self::assertSame($a['body']['round'], $b['body']['state']['round']);
        self::assertSame(1, $this->rows('combat_actions'));
        self::assertSame(2, (int) $this->session()['state_version']);
        self::assertSame(0, $this->rows('anti_cheat_events'));
    }

    public function testActionAfterMissedDeadlineIsRoundMismatch(): void
    {
        $this->player();
        $view = $this->start();
        $this->clock->advance(43); // genau eine Frist verpasst (30 s + Abspielzugabe ≤ 12 s)
        $res = $this->castOrPass($view);
        self::assertSame([409, 'round_mismatch'], [$res['status'], $res['body']['error']['code']]);
        $state = $res['body']['state'];
        self::assertSame(2, $state['round']);
        self::assertSame('active', $state['status']);
        self::assertContains('timeout', self::types($state['events']));
        // Runde 1 bleibt „Aussetzen“ (gespeichert), kein Wirken.
        $actions = self::connection()->all('SELECT round, action, source FROM combat_actions');
        self::assertSame([['round' => 1, 'action' => 'pass', 'source' => 'timeout']], array_map(static fn (array $r): array => ['round' => (int) $r['round'], 'action' => $r['action'], 'source' => $r['source']], $actions));
        foreach ($state['events'] as $e) {
            self::assertFalse($e['type'] === 'cast' && $e['payload']['actor'] === 0, 'Spieler hat nicht gewirkt');
        }
        self::assertSame(2, (int) $this->session()['round']);
        // Mit der aktuellen Runde geht es weiter.
        self::assertSame(200, $this->castOrPass($state)['status']);
    }

    public function testCatchUpAtMostTwoRoundsThenPaused(): void
    {
        $this->player();
        $view = $this->start();
        $this->clock->advance(3600);
        $res = $this->castOrPass($view);
        self::assertSame([409, 'combat_paused'], [$res['status'], $res['body']['error']['code']]);
        $state = $res['body']['state'];
        self::assertSame([3, 'paused', true], [$state['round'], $state['status'], $state['paused']]);
        self::assertSame(2, count(array_filter(self::types($state['events']), static fn (string $t): bool => $t === 'timeout')));
        self::assertContains('pause', self::types($state['events']));
        $row = $this->session();
        self::assertSame(['paused', 3], [$row['status'], (int) $row['round']]);
        self::assertNotNull($row['paused_at']);
        self::assertNull($row['deadline_at']);
        self::assertSame(2, $this->rows('combat_actions', "source = 'timeout'"));
        // Weitere Anfragen holen nichts mehr nach.
        $this->clock->advance(3600);
        $again = $this->service()->action($this->accountId, (string) $view['combatRef'], 3, (int) $state['stateVersion'], ['action' => 'pass'], self::key());
        self::assertSame([409, 'combat_paused'], [$again['status'], $again['body']['error']['code']]);
        self::assertSame(3, (int) $this->session()['round']);
        self::assertSame($state['stateVersion'], (int) $this->session()['state_version']);
    }

    public function testPausedActionIs409CombatPaused(): void
    {
        $this->player();
        $view = $this->start();
        $this->clock->advance(3600);
        $paused = $this->service()->resume($this->accountId, (string) $view['combatRef'], self::key());
        // resume holt zuerst nach (→ pausiert) und setzt dann fort; für die Pausenprüfung erneut pausieren lassen.
        self::assertSame(200, $paused['status']);
        $this->clock->advance(3600);
        $s = $paused['body'];
        $res = $this->service()->action($this->accountId, (string) $s['combatRef'], (int) $s['round'], (int) $s['stateVersion'], ['action' => 'pass'], self::key());
        self::assertSame([409, 'combat_paused'], [$res['status'], $res['body']['error']['code']]);
        $s = $res['body']['state'];
        $ex = $this->service()->exchange($this->accountId, (string) $s['combatRef'], (int) $s['round'], (int) $s['stateVersion'], (string) $s['you']['hand'][0]['id'], self::key());
        self::assertSame([409, 'combat_paused'], [$ex['status'], $ex['body']['error']['code']]);
        // Flucht bleibt pausiert erlaubt.
        $flee = $this->service()->flee($this->accountId, (string) $s['combatRef'], (int) $s['stateVersion'], self::key());
        self::assertSame(200, $flee['status']);
        self::assertSame('fled', $flee['body']['result']);
    }

    public function testResumeSetsNewDeadline(): void
    {
        $this->player();
        $view = $this->start();
        // Ohne Pause: Wiederverbindung ändert nichts.
        $noop = $this->service()->resume($this->accountId, (string) $view['combatRef'], self::key());
        self::assertSame(200, $noop['status']);
        self::assertSame([1, 1, []], [$noop['body']['stateVersion'], $noop['body']['round'], $noop['body']['events']]);
        $this->clock->advance(3600);
        $res = $this->service()->resume($this->accountId, (string) $view['combatRef'], self::key());
        self::assertSame(200, $res['status']);
        $s = $res['body'];
        self::assertSame(['active', false, 3], [$s['status'], $s['paused'], $s['round']]);
        self::assertSame(['timeout', 'timeout', 'pause', 'resume'], array_values(array_filter(self::types($s['events']),
            static fn (string $t): bool => in_array($t, ['timeout', 'pause', 'resume'], true))));
        $now = (int) round($this->clock->micro() * 1000);
        self::assertSame($now + 30000, $s['deadlineAt']);
        self::assertFalse($s['deadlinePassed']);
        self::assertSame('active', $this->session()['status']);
        self::assertNull($this->session()['paused_at']);
        self::assertSame(200, $this->castOrPass($s)['status']);
    }

    public function testStateGetWritesNothing(): void
    {
        $this->player();
        $view = $this->start();
        $this->clock->advance(3600);
        $tables = 'combat_sessions, combat_events, combat_actions, combat_participants, combat_rewards, character_combat_state, character_positions, combat_idempotency, anti_cheat_events';
        $before = self::connection()->all('CHECKSUM TABLE ' . $tables);
        $state = $this->service()->state($this->accountId, 0);
        self::assertSame(self::connection()->all('CHECKSUM TABLE ' . $tables), $before);
        self::assertTrue($state['inCombat']);
        self::assertTrue($state['deadlinePassed']);
        self::assertSame([1, 1], [$state['round'], $state['stateVersion']]);
        self::assertSame($view['lastSeq'], count($state['events']));
    }

    public function testForeignCombatRefIs404(): void
    {
        $this->player('fremd@arcantis.test', 'Mira Sturmwind');
        $foreign = $this->start();
        $this->player();
        $this->start();
        foreach ([(string) $foreign['combatRef'], '9f0e8d7c-6b5a-4c3d-8e2f-1a0b9c8d7e6f'] as $ref) {
            foreach ([
                fn () => $this->service()->action($this->accountId, $ref, 1, 1, ['action' => 'pass'], self::key()),
                fn () => $this->service()->flee($this->accountId, $ref, 1, self::key()),
                fn () => $this->service()->resume($this->accountId, $ref, self::key()),
                fn () => $this->service()->exchange($this->accountId, $ref, 1, 1, 'c-0', self::key()),
            ] as $call) {
                try {
                    $call();
                    self::fail('404 erwartet');
                } catch (HttpException $e) {
                    self::assertSame([404, 'not_in_combat'], [$e->status, $e->errorCode]);
                }
            }
        }
        self::assertSame(1, (int) self::connection()->scalar('SELECT state_version FROM combat_sessions WHERE ref = ?', [$foreign['combatRef']]));
        self::assertSame(0, $this->rows('combat_actions'));
    }

    public function testCorruptStateAbortsWithAntiCheatAndFreesCharacter(): void
    {
        $this->player();
        $view = $this->start();
        $this->patchState(static function (array $s): array {
            $s['participants'][0]['hand'][0]['spell'] = 'frost.erfunden'; // Karte, die es im Snapshot nicht gibt
            return $s;
        });
        $res = $this->castOrPass($view);
        self::assertSame([409, 'not_in_combat'], [$res['status'], $res['body']['error']['code']]);
        self::assertSame(['inCombat' => false, 'combatRef' => $view['combatRef'], 'status' => 'aborted', 'result' => 'aborted'], $res['body']['state']);
        $row = $this->session();
        self::assertSame(['aborted', 'ABORTED'], [$row['status'], $row['phase']]);
        self::assertNotNull($row['ended_at']);
        $last = self::connection()->one('SELECT type, payload FROM combat_events ORDER BY seq DESC LIMIT 1');
        self::assertSame('result', $last['type'] ?? null);
        self::assertSame(['result' => 'aborted', 'reason' => 'invalid'], json_decode((string) $last['payload'], true));
        $report = self::connection()->one('SELECT kind, details FROM anti_cheat_events WHERE character_id = ?', [$this->charId]);
        self::assertSame('combat_invalid', $report['kind'] ?? null);
        $details = json_decode((string) $report['details'], true);
        self::assertSame($view['combatRef'], $details['combatRef']);
        self::assertArrayNotHasKey('engineError', $details);
        self::assertSame('idle', $this->combatRow()['status']);
        self::assertSame(0, $this->rows('combat_rewards'));
        self::assertSame(['inCombat' => false], $this->service()->state($this->accountId, 0));

        // Unlesbarer Seed / kaputtes JSON werden genauso behandelt; der Charakter kann danach neu beginnen.
        $view = $this->start();
        self::connection()->run("UPDATE combat_sessions SET state = '{\"phase\":' WHERE ref = ?", [$view['combatRef']]);
        $res = $this->service()->resume($this->accountId, (string) $view['combatRef'], self::key());
        self::assertSame([409, 'not_in_combat'], [$res['status'], $res['body']['error']['code']]);
        self::assertSame(2, $this->rows('anti_cheat_events', "kind = 'combat_invalid'"));
        self::assertSame('idle', $this->combatRow()['status']);
    }

    /**
     * I-1: Die Auffang-Regel in CombatService::run verschluckt keine \PDOException. Ein Trigger simuliert beim Melden
     * combat_card_not_in_hand (innerhalb des abgesicherten Engine-Schritts) einen Deadlock 1213, solange @arc_fail > 0.
     * Einmal: Database::transaction wiederholt, die zweite Runde gelingt → normale 400 invalid_card, KEIN Abbruch.
     * Dauerhaft: die PDOException verlässt den Dienst nach 3 Versuchen, die Sitzung bleibt unverändert aktiv.
     */
    public function testPdoExceptionIsNotSwallowedAndDeadlockReachesRetry(): void
    {
        $this->player();
        $view = $this->start();
        $db = self::connection();
        $db->pdo->exec('DROP TRIGGER IF EXISTS trg_test_simulated_deadlock');
        $db->pdo->exec("CREATE TRIGGER trg_test_simulated_deadlock BEFORE INSERT ON anti_cheat_events FOR EACH ROW
            BEGIN
              IF NEW.kind = 'combat_card_not_in_hand' AND COALESCE(@arc_fail, 0) > 0 THEN
                SET @arc_fail = @arc_fail - 1;
                SIGNAL SQLSTATE '40001' SET MYSQL_ERRNO = 1213, MESSAGE_TEXT = 'simulated deadlock';
              END IF;
            END");
        try {
            $bogus = ['action' => 'cast', 'cardInstance' => 'c999', 'targetSlot' => 1];
            $db->pdo->exec('SET @arc_fail = 1');
            $res = $this->service()->action($this->accountId, (string) $view['combatRef'], (int) $view['round'], (int) $view['stateVersion'], $bogus, self::key());
            self::assertSame([400, 'invalid_card'], [$res['status'], $res['body']['error']['code']]);
            self::assertSame(0, (int) $db->scalar('SELECT @arc_fail'));
            self::assertSame(1, $this->rows('anti_cheat_events', "kind = 'combat_card_not_in_hand'"));

            $db->pdo->exec('SET @arc_fail = 10');
            try {
                $this->service()->action($this->accountId, (string) $view['combatRef'], (int) $view['round'], (int) $view['stateVersion'], $bogus, self::key());
                self::fail('PDOException erwartet');
            } catch (\PDOException $e) {
                self::assertSame(1213, (int) ($e->errorInfo[1] ?? 0));
            }
            self::assertSame(7, (int) $db->scalar('SELECT @arc_fail')); // genau 3 Versuche
            self::assertSame(0, $this->rows('anti_cheat_events', "kind = 'combat_invalid'"));
            self::assertSame(['active', 'in_combat'], [$this->session()['status'], $this->combatRow()['status']]);
        } finally {
            $db->pdo->exec('DROP TRIGGER IF EXISTS trg_test_simulated_deadlock');
            $db->pdo->exec('SET @arc_fail = NULL');
        }
    }

    public function testContentChangeMidFightUsesSnapshot(): void
    {
        $this->player();
        $changed = $this->changedContent(); // Eissplitter-Grundschaden 24 → 240
        self::assertNotSame(EngineFixture::content()->hash(), $changed->hash());

        // Kampf 1: Start mit alten Inhalten, Aktion nach dem „Deployment“ mit neuen Inhalten.
        $view = $this->start($this->service(), self::SEED);
        $mid = $this->castOrPass($view, $this->service($changed));
        self::assertSame(200, $mid['status']);
        self::assertSame(EngineFixture::content()->hash(), $this->session()['content_hash']);
        $this->service()->flee($this->accountId, (string) $mid['body']['combatRef'], (int) $mid['body']['stateVersion'], self::key());

        // Kampf 2: derselbe Seed vollständig mit alten Inhalten → identische Ereignisse.
        $view = $this->start($this->service(), self::SEED);
        $old = $this->castOrPass($view, $this->service());
        self::assertSame(self::damage($old['body']['events']), self::damage($mid['body']['events']));
        $this->service()->flee($this->accountId, (string) $old['body']['combatRef'], (int) $old['body']['stateVersion'], self::key());

        // Gegenprobe: mit den neuen Inhalten gestartet trifft Eissplitter härter.
        $view = $this->start($this->service($changed), self::SEED);
        $new = $this->castOrPass($view, $this->service($changed));
        self::assertNotEmpty(self::damage($old['body']['events']));
        self::assertGreaterThan(array_sum(self::damage($old['body']['events'])), array_sum(self::damage($new['body']['events'])));
        self::assertSame($changed->hash(), $this->session()['content_hash']);
    }

    /**
     * Schaden des Spielers (Akteur Slot 0) an Slot 1.
     * @param list<array<string, mixed>> $events
     * @return list<int>
     */
    private static function damage(array $events): array
    {
        $out = [];
        foreach ($events as $e) {
            if ($e['type'] === 'damage' && ($e['payload']['target'] ?? null) === 1) {
                $out[] = (int) $e['payload']['amount'];
            }
        }
        return $out;
    }

    private function changedContent(): CombatContent
    {
        $this->tmpRoot = sys_get_temp_dir() . '/arcantis-content-' . bin2hex(random_bytes(4));
        mkdir($this->tmpRoot . '/shared', 0700, true);
        exec('cp -r ' . escapeshellarg(ARCANTIS_ROOT . '/content') . ' ' . escapeshellarg($this->tmpRoot . '/content'));
        exec('cp -r ' . escapeshellarg(ARCANTIS_ROOT . '/shared/data') . ' ' . escapeshellarg($this->tmpRoot . '/shared/data'));
        $file = $this->tmpRoot . '/content/spells/frost.json';
        $data = json_decode((string) file_get_contents($file), true);
        foreach ($data['spells'] as &$spell) {
            if ($spell['key'] === 'frost.eissplitter') {
                $spell['effects'][0]['base'] = 240;
            }
        }
        unset($spell);
        file_put_contents($file, json_encode($data, JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION));
        return CombatContent::load($this->tmpRoot . '/content', $this->tmpRoot . '/shared/data');
    }

    public function testEventsSinceSeq(): void
    {
        $this->player();
        self::assertSame(['inCombat' => false], $this->service()->state($this->accountId, 0));
        $view = $this->start();
        $after = $this->castOrPass($view)['body'];
        $all = $this->service()->state($this->accountId, 0);
        self::assertSame($after['lastSeq'], count($all['events']));
        $since = $this->service()->state($this->accountId, (int) $view['lastSeq']);
        self::assertSame($after['events'], $since['events']);
        self::assertSame([], $this->service()->state($this->accountId, 100000)['events']);
        try {
            $this->service()->state($this->accountId, -1);
            self::fail('400 erwartet');
        } catch (HttpException $e) {
            self::assertSame([400, 'validation'], [$e->status, $e->errorCode]);
        }
    }

    public function testTestSeedIgnoredWithoutTestMode(): void
    {
        $this->player();
        $this->start($this->service(null, false), self::SEED);
        self::assertNotSame(self::SEED, $this->app->crypto->decrypt((string) $this->session()['seed_enc']));
    }

    public function testBossRequiresLevelAndTutorialMilestone(): void
    {
        // Boss-Spawn über ein temporäres Inhaltsverzeichnis mit zusätzlichem enemy_spawn in der Arena.
        $this->player();
        $root = $this->contentWithBossSpawn();
        $svc = new CombatService(self::connection(), $this->clock, $this->app->crypto, new ContentRepository($root), $this->app->world,
            EngineFixture::content(), true);
        $spawn = 'arcantis.arena:guardian';
        $expect = function (int $status, string $code) use ($svc, $spawn): void {
            try {
                $svc->start($this->accountId, $spawn, self::key(), self::SEED);
                self::fail("{$status} {$code} erwartet");
            } catch (HttpException $e) {
                self::assertSame([$status, $code], [$e->status, $e->errorCode]);
            }
        };
        $expect(403, 'level_too_low');
        self::connection()->run('UPDATE characters SET level = 3, xp = 250 WHERE id = ?', [$this->charId]);
        $expect(403, 'locked');
        self::connection()->run("INSERT INTO character_milestones (character_id, milestone_key, source, created_at) VALUES (?, 'tutorial.combat', 'test', UTC_TIMESTAMP(3))", [$this->charId]);
        $res = $svc->start($this->accountId, $spawn, self::key(), self::SEED);
        self::assertSame(201, $res['status']);
        self::assertSame('boss', $res['body']['kind']);
        self::assertSame(1, $res['body']['boss']['phase']);
        self::assertSame('boss', $this->session()['kind']);
        self::assertSame(0, $this->rows('combat_sessions', "kind = 'boss' AND status <> 'active'"));
    }

    private function contentWithBossSpawn(): string
    {
        $this->tmpRoot = sys_get_temp_dir() . '/arcantis-content-' . bin2hex(random_bytes(4));
        mkdir($this->tmpRoot, 0700, true);
        exec('cp -r ' . escapeshellarg(ARCANTIS_ROOT . '/content') . ' ' . escapeshellarg($this->tmpRoot . '/content'));
        $file = $this->tmpRoot . '/content/maps/arcantis.arena.json';
        $map = json_decode((string) file_get_contents($file), true);
        foreach ($map['layers'] as &$layer) {
            if (($layer['type'] ?? '') === 'objectgroup') {
                // Neben dem Spieler (7,5|6,5) innerhalb der Arena-Zone.
                $layer['objects'][] = ['id' => 9001, 'name' => 'guardian', 'type' => 'enemy_spawn', 'x' => 8.5 * 32, 'y' => 7.5 * 32,
                    'properties' => [['name' => 'enemyKey', 'type' => 'string', 'value' => 'forgotten_guardian'],
                        ['name' => 'zoneKey', 'type' => 'string', 'value' => 'arena.training']]];
                break;
            }
        }
        unset($layer);
        file_put_contents($file, json_encode($map));
        return $this->tmpRoot . '/content';
    }
}
