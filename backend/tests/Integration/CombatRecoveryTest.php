<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Cli\Console;
use Arcantis\Domain\Combat\CombatRecovery;
use Arcantis\Domain\Combat\CombatService;
use Arcantis\Domain\Combat\RewardService;
use Arcantis\Domain\World\ContentRepository;
use Arcantis\Tests\Support\EngineFixture;
use Arcantis\Tests\Support\FakeClock;

/**
 * Kampf-Recovery (M3-B Task 11, Spec 14.5): cron:run holt abgelaufene Runden nach (höchstens 2 je Kampf, dann Pause),
 * bricht nach 24 h Pause ab, behandelt beschädigte Zustände und gelöschte Figuren, gibt verwaiste Kampfzeilen frei und
 * schreibt nie Belohnungen. combat:release bricht die Sitzung als Betreiber ab.
 */
final class CombatRecoveryTest extends DbTestCase
{
    private const APPEARANCE = ['body' => 'average', 'skin' => 's3', 'face' => 'soft', 'eyes' => 'bright', 'eyeColor' => 'green',
        'hair' => 'tousled', 'hairColor' => 'copper', 'outfit' => 'novice', 'robeColor' => 'arcane'];
    private const SPAWN = 'arcantis.arena:dummy_nw';
    private const SEED = '5eed0001';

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

    // ------------------------------------------------------------------ Hilfen

    private function player(): void
    {
        $res = $this->request('POST', '/api/v1/auth/register', ['email' => 'recovery@arcantis.test', 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        $this->sid = self::sessionCookie($res);
        $res = $this->request('POST', '/api/v1/characters', ['name' => 'Talin Eisglut', 'school' => 'frost', 'appearance' => self::APPEARANCE], ['arc_sid' => $this->sid]);
        $this->charId = (int) self::body($res)['data']['character']['id'];
        $this->accountId = (int) self::connection()->scalar('SELECT account_id FROM characters WHERE id = ?', [$this->charId]);
        self::assertSame(200, $this->request('POST', '/api/v1/characters/' . $this->charId . '/select', [], ['arc_sid' => $this->sid])->status);
        self::assertSame(200, $this->request('POST', '/api/v1/world/arrival-complete', [], ['arc_sid' => $this->sid])->status);
        self::assertSame(200, $this->request('GET', '/api/v1/world/state', null, ['arc_sid' => $this->sid])->status);
        self::connection()->run('UPDATE character_positions SET map_key = ?, x = 7.5, y = 6.5 WHERE character_id = ?', ['arcantis.arena', $this->charId]);
        self::connection()->run('UPDATE characters SET map_key = ? WHERE id = ?', ['arcantis.arena', $this->charId]);
    }

    /**
     * Weitere Figur samt Konto direkt in der Datenbank als Kopie der Testfigur (schnell, für den Stapeltest).
     * @return int Konto-ID
     */
    private function cloneAccount(int $n): int
    {
        $db = self::connection();
        $db->run("INSERT INTO accounts (email, password_hash, role_id, created_at, updated_at)
                  SELECT CONCAT('klon', ?, '@arcantis.test'), password_hash, role_id, created_at, updated_at FROM accounts WHERE id = ?", [$n, $this->accountId]);
        $accountId = $db->lastId();
        $db->run("INSERT INTO characters (account_id, name, school, level, xp, appearance, map_key, created_at)
                  SELECT ?, CONCAT('Klon ', ?), school, level, xp, appearance, map_key, created_at FROM characters WHERE id = ?", [$accountId, (string) $n, $this->charId]);
        $charId = $db->lastId();
        $db->run('UPDATE accounts SET last_character_id = ? WHERE id = ?', [$charId, $accountId]);
        $db->run("INSERT INTO character_combat_state (character_id, status, updated_at) VALUES (?, 'idle', UTC_TIMESTAMP(3))", [$charId]);
        $db->run('INSERT INTO character_positions (character_id, map_key, instance_id, x, y, dir, move_clock, updated_at)
                  SELECT ?, map_key, instance_id, x, y, dir, move_clock, updated_at FROM character_positions WHERE character_id = ?', [$charId, $this->charId]);
        $db->run('INSERT INTO character_spells (character_id, spell_key, source, unlocked_at)
                  SELECT ?, spell_key, source, unlocked_at FROM character_spells WHERE character_id = ?', [$charId, $this->charId]);
        return $accountId;
    }

    private function service(): CombatService
    {
        return new CombatService(self::connection(), $this->clock, $this->app->crypto, new ContentRepository(), $this->app->world,
            EngineFixture::content(), true);
    }

    private function recovery(): CombatRecovery
    {
        return new CombatRecovery(self::connection(), $this->clock, $this->app->crypto, new ContentRepository());
    }

    private static function key(): string
    {
        $b = random_bytes(16);
        $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
        $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
    }

    /** @return array<string, mixed> */
    private function start(?int $accountId = null): array
    {
        $res = $this->service()->start($accountId ?? $this->accountId, self::SPAWN, self::key(), self::SEED);
        self::assertSame(201, $res['status'], json_encode($res['body'], JSON_THROW_ON_ERROR));
        return $res['body'];
    }

    /** @return array<string, mixed> */
    private function session(?string $ref = null): array
    {
        $row = $ref === null
            ? self::connection()->one('SELECT * FROM combat_sessions ORDER BY id DESC LIMIT 1')
            : self::connection()->one('SELECT * FROM combat_sessions WHERE ref = ?', [$ref]);
        self::assertNotNull($row);
        return $row;
    }

    /** @return array<string, mixed> */
    private function combatRow(?int $charId = null): array
    {
        return (array) self::connection()->one('SELECT status, combat_ref, combat_id FROM character_combat_state WHERE character_id = ?', [$charId ?? $this->charId]);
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

    private function patchState(string $ref, callable $fn): void
    {
        $row = $this->session($ref);
        $state = $fn(json_decode((string) $row['state'], true));
        self::connection()->run('UPDATE combat_sessions SET state = ? WHERE id = ?', [json_encode($state), $row['id']]);
    }

    /** @return array{string, ?array<string, mixed>} letztes Ereignis (Typ, Inhalt) */
    private function lastEvent(string $ref): array
    {
        $row = self::connection()->one('SELECT e.type, e.payload FROM combat_events e JOIN combat_sessions s ON s.id = e.combat_id
                                         WHERE s.ref = ? ORDER BY e.seq DESC LIMIT 1', [$ref]);
        self::assertNotNull($row);
        return [(string) $row['type'], json_decode((string) $row['payload'], true)];
    }

    /** @return array<string, int> Zeilenzahlen der Belohnungstabellen und Fortschritt der Figur */
    private function rewardSnapshot(): array
    {
        return [
            'combat_rewards' => $this->rows('combat_rewards'),
            'character_wallet_ledger' => $this->rows('character_wallet_ledger'),
            'character_milestones' => $this->rows('character_milestones'),
            'character_wallets' => $this->rows('character_wallets'),
            'xp' => (int) self::connection()->scalar('SELECT COALESCE(SUM(xp), 0) FROM characters'),
        ];
    }

    private function console(): Console
    {
        $out = fopen('php://memory', 'w+');
        self::assertNotFalse($out);
        return new Console(self::connection(), $out, $this->app->crypto, $this->clock);
    }

    // ------------------------------------------------------------------ Tests

    public function testSweepCatchesUpAtMostTwoRoundsThenPauses(): void
    {
        $this->player();
        $view = $this->start();
        // Frist noch nicht abgelaufen: nichts zu tun.
        self::assertSame(['caughtUp' => 0, 'paused' => 0, 'aborted' => 0, 'released' => 0], $this->recovery()->sweep());
        self::assertSame(1, (int) $this->session()['state_version']);

        $this->clock->advance(3600);
        self::assertSame(['caughtUp' => 1, 'paused' => 1, 'aborted' => 0, 'released' => 0], $this->recovery()->sweep());
        $row = $this->session();
        self::assertSame(['paused', 3], [$row['status'], (int) $row['round']]);
        self::assertNotNull($row['paused_at']);
        self::assertSame(2, $this->rows('combat_actions', "source = 'timeout'"));
        self::assertSame(2, $this->rows('combat_events', "type = 'timeout'"));
        self::assertSame(1, $this->rows('combat_events', "type = 'pause'"));
        self::assertSame('in_combat', $this->combatRow()['status']);

        // Pausiert: weitere Läufe holen nichts nach (keine Niederlage durch Abwesenheit).
        $this->clock->advance(3600);
        self::assertSame(['caughtUp' => 0, 'paused' => 0, 'aborted' => 0, 'released' => 0], $this->recovery()->sweep());
        self::assertSame((int) $row['state_version'], (int) $this->session()['state_version']);

        // resume setzt mit neuer Frist fort; danach holt cron wieder höchstens 2 Runden nach.
        $res = $this->service()->resume($this->accountId, (string) $view['combatRef'], self::key());
        self::assertSame([200, 'active'], [$res['status'], $res['body']['status']]);
        $this->clock->advance(29);
        self::assertSame(['caughtUp' => 0, 'paused' => 0, 'aborted' => 0, 'released' => 0], $this->recovery()->sweep()); // Frist 30 s
        $this->clock->advance(2);
        self::assertSame(['caughtUp' => 1, 'paused' => 0, 'aborted' => 0, 'released' => 0], $this->recovery()->sweep());
        self::assertSame(['active', 4], [$this->session()['status'], (int) $this->session()['round']]);
        self::assertSame(0, $this->rows('anti_cheat_events'));
    }

    public function testSweepAbortsAfter24hPausedWithoutReward(): void
    {
        $this->player();
        $view = $this->start();
        $before = $this->rewardSnapshot();
        $this->clock->advance(3600);
        $this->recovery()->sweep();
        self::assertSame('paused', $this->session()['status']);

        $this->clock->advance(23 * 3600);
        self::assertSame(['caughtUp' => 0, 'paused' => 0, 'aborted' => 0, 'released' => 0], $this->recovery()->sweep());
        self::assertSame('paused', $this->session()['status']);

        $this->clock->advance(3600);
        self::assertSame(['caughtUp' => 0, 'paused' => 0, 'aborted' => 1, 'released' => 1], $this->recovery()->sweep());
        $row = $this->session();
        self::assertSame(['aborted', 'ABORTED'], [$row['status'], $row['phase']]);
        self::assertNotNull($row['ended_at']);
        self::assertSame(['result', ['result' => 'aborted', 'reason' => 'inactive']], $this->lastEvent((string) $view['combatRef']));
        self::assertSame('idle', $this->combatRow()['status']);
        self::assertNull($this->combatRow()['combat_id']);
        // Kein Verlust: Rückkehr an die Startposition, keine Abklingzeit, keine Belohnung, keine Meldung.
        self::assertSame(['map' => 'arcantis.arena', 'x' => 7.5, 'y' => 6.5], $this->position());
        self::assertSame(0, $this->rows('character_spawn_cooldowns'));
        self::assertSame($before, $this->rewardSnapshot());
        self::assertSame(0, $this->rows('anti_cheat_events'));
        // Die Figur kann sofort wieder kämpfen.
        $this->start();
    }

    public function testCheckCharacterAbortsExpiredPauseBeforeCombatPost(): void
    {
        $this->player();
        $view = $this->start();
        $this->clock->advance(3600);
        $this->recovery()->sweep();
        $this->clock->advance(25 * 3600);
        // Ohne Cron: der nächste schreibende Kampfaufruf prüft zuerst (Ruling 24) – ein neuer Kampf beginnt sofort.
        $next = $this->start();
        self::assertNotSame($view['combatRef'], $next['combatRef']);
        self::assertSame('aborted', $this->session((string) $view['combatRef'])['status']);
        self::assertSame(['result', ['result' => 'aborted', 'reason' => 'inactive']], $this->lastEvent((string) $view['combatRef']));
    }

    public function testSweepBatchLimit50(): void
    {
        $this->player();
        $this->start();
        for ($i = 1; $i < 60; $i++) {
            $this->start($this->cloneAccount($i));
        }
        self::assertSame(60, $this->rows('combat_sessions', "status = 'active'"));
        $this->clock->advance(3600);
        self::assertSame(['caughtUp' => 50, 'paused' => 50, 'aborted' => 0, 'released' => 0], $this->recovery()->sweep());
        self::assertSame(50, $this->rows('combat_sessions', "status = 'paused'"));
        self::assertSame(10, $this->rows('combat_sessions', "status = 'active'"));
        self::assertSame(['caughtUp' => 5, 'paused' => 5, 'aborted' => 0, 'released' => 0], $this->recovery()->sweep(5));
        // cron:run nutzt den Standard (50) und erledigt den Rest.
        $console = $this->console();
        self::assertSame(0, $console->run(['cron:run']));
        self::assertSame(60, $this->rows('combat_sessions', "status = 'paused'"));
    }

    public function testCorruptStateAbortedWithCombatInvalid(): void
    {
        $this->player();
        $view = $this->start();
        $ref = (string) $view['combatRef'];
        $this->patchState($ref, static function (array $s): array {
            $s['participants'][0]['hand'][0]['spell'] = 'frost.erfunden';
            return $s;
        });
        $this->clock->advance(3600);
        self::assertSame(['caughtUp' => 0, 'paused' => 0, 'aborted' => 1, 'released' => 1], $this->recovery()->sweep());
        self::assertSame('aborted', $this->session()['status']);
        self::assertSame(['result', ['result' => 'aborted', 'reason' => 'invalid']], $this->lastEvent($ref));
        $report = self::connection()->one('SELECT character_id, kind, details FROM anti_cheat_events');
        self::assertNotNull($report);
        self::assertSame([$this->charId, 'combat_invalid'], [(int) $report['character_id'], $report['kind']]);
        self::assertSame($ref, json_decode((string) $report['details'], true)['combatRef']);
        self::assertSame('idle', $this->combatRow()['status']);
        self::assertSame(0, $this->rows('combat_rewards'));

        // Beschädigter Zustand wird auch ohne abgelaufene Frist bei einer Weltanfrage erkannt und freigegeben.
        $view = $this->start();
        self::connection()->run("UPDATE combat_sessions SET state = '{\"phase\":' WHERE ref = ?", [$view['combatRef']]);
        $this->clock->advance(2.5);
        $sync = $this->request('POST', '/api/v1/world/sync', ['map' => 'arcantis.arena', 'path' => [[8.0, 6.5]], 'dir' => 'e'], ['arc_sid' => $this->sid]);
        self::assertSame(200, $sync->status, $sync->body);
        self::assertSame('aborted', $this->session((string) $view['combatRef'])['status']);
        self::assertSame(2, $this->rows('anti_cheat_events', "kind = 'combat_invalid'"));
    }

    public function testDeletedCharacterSessionAbortedCleanly(): void
    {
        $this->player();
        $view = $this->start();
        $ref = (string) $view['combatRef'];
        $sessionId = (int) $this->session()['id'];
        // Harte Löschung (Fremdschlüssel ON DELETE SET NULL auf combat_participants, CASCADE auf der Kampfzeile).
        self::connection()->run('DELETE FROM character_spells WHERE character_id = ?', [$this->charId]);
        self::connection()->run('DELETE FROM characters WHERE id = ?', [$this->charId]);
        self::assertNull(self::connection()->scalar("SELECT character_id FROM combat_participants WHERE combat_id = ? AND kind = 'character'", [$sessionId]));
        self::assertSame(0, $this->rows('character_combat_state'));

        // Ohne abgelaufene Frist: der Kampf wird trotzdem sofort abgebrochen.
        self::assertSame(['caughtUp' => 0, 'paused' => 0, 'aborted' => 1, 'released' => 0], $this->recovery()->sweep());
        self::assertSame('aborted', $this->session()['status']);
        self::assertSame(['result', ['result' => 'aborted', 'reason' => 'character_deleted']], $this->lastEvent($ref));
        self::assertSame(0, $this->rows('anti_cheat_events'));
        self::assertSame(0, $this->rows('combat_rewards'));
        self::assertSame(['caughtUp' => 0, 'paused' => 0, 'aborted' => 0, 'released' => 0], $this->recovery()->sweep());

        // Weiche Löschung (der übliche Weg über die API): ebenfalls sauber abgebrochen und freigegeben.
        $this->player2();
        $view = $this->start();
        $res = $this->request('POST', '/api/v1/characters/' . $this->charId . '/delete', ['confirmName' => 'Mira Sturmwind'], ['arc_sid' => $this->sid]);
        self::assertSame(200, $res->status, $res->body);
        self::assertNotNull(self::connection()->scalar('SELECT deleted_at FROM characters WHERE id = ?', [$this->charId]));
        self::assertSame(['caughtUp' => 0, 'paused' => 0, 'aborted' => 1, 'released' => 1], $this->recovery()->sweep());
        self::assertSame(['result', ['result' => 'aborted', 'reason' => 'character_deleted']], $this->lastEvent((string) $view['combatRef']));
        self::assertSame('idle', $this->combatRow()['status']);
        self::assertSame(0, $this->rows('anti_cheat_events'));
        self::assertSame(0, $this->rows('combat_sessions', "status IN ('active', 'paused')"));
    }

    /** Zweite Figur für die weiche Löschung (eigenes Konto). */
    private function player2(): void
    {
        $res = $this->request('POST', '/api/v1/auth/register', ['email' => 'zwei@arcantis.test', 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        $this->sid = self::sessionCookie($res);
        $res = $this->request('POST', '/api/v1/characters', ['name' => 'Mira Sturmwind', 'school' => 'frost', 'appearance' => self::APPEARANCE], ['arc_sid' => $this->sid]);
        $this->charId = (int) self::body($res)['data']['character']['id'];
        $this->accountId = (int) self::connection()->scalar('SELECT account_id FROM characters WHERE id = ?', [$this->charId]);
        self::assertSame(200, $this->request('POST', '/api/v1/characters/' . $this->charId . '/select', [], ['arc_sid' => $this->sid])->status);
        self::assertSame(200, $this->request('POST', '/api/v1/world/arrival-complete', [], ['arc_sid' => $this->sid])->status);
        self::assertSame(200, $this->request('GET', '/api/v1/world/state', null, ['arc_sid' => $this->sid])->status);
        self::connection()->run('UPDATE character_positions SET map_key = ?, x = 7.5, y = 6.5 WHERE character_id = ?', ['arcantis.arena', $this->charId]);
        self::connection()->run('UPDATE characters SET map_key = ? WHERE id = ?', ['arcantis.arena', $this->charId]);
    }

    public function testOrphanedInCombatRowReleasedOnWorldWrite(): void
    {
        $this->player();
        // Verwaiste Kampfzeile: in_combat ohne Sitzung (z. B. nach einem Absturz zwischen zwei Systemen).
        self::connection()->run("UPDATE character_combat_state SET status = 'in_combat', combat_ref = 'verwaist-1', return_map = 'arcantis.arena',
                                  return_x = 7.5, return_y = 6.5 WHERE character_id = ?", [$this->charId]);
        $this->clock->advance(2.5);
        $sync = $this->request('POST', '/api/v1/world/sync', ['map' => 'arcantis.arena', 'path' => [[8.0, 6.5]], 'dir' => 'e'], ['arc_sid' => $this->sid]);
        self::assertSame(200, $sync->status, $sync->body);
        self::assertSame('idle', $this->combatRow()['status']);
        self::assertSame(0, $this->rows('anti_cheat_events'));

        // Beendete Sitzung, Kampfzeile hängt noch: cron gibt frei.
        $view = $this->start();
        self::connection()->run("UPDATE combat_sessions SET status = 'fled', phase = 'FLED' WHERE ref = ?", [$view['combatRef']]);
        self::assertSame(['caughtUp' => 0, 'paused' => 0, 'aborted' => 0, 'released' => 1], $this->recovery()->sweep());
        self::assertSame('idle', $this->combatRow()['status']);
        self::assertSame('fled', $this->session()['status']);
        self::assertSame(['caughtUp' => 0, 'paused' => 0, 'aborted' => 0, 'released' => 0], $this->recovery()->sweep());
    }

    public function testActiveCombatStillBlocksWorld(): void
    {
        $this->player();
        $view = $this->start();
        $tables = 'combat_sessions, combat_events, combat_actions, character_combat_state, character_positions, anti_cheat_events';
        $before = self::connection()->all('CHECKSUM TABLE ' . $tables);
        $this->clock->advance(2.5);
        $sync = $this->request('POST', '/api/v1/world/sync', ['map' => 'arcantis.arena', 'path' => [[8.0, 6.5]], 'dir' => 'e'], ['arc_sid' => $this->sid]);
        self::assertSame(409, $sync->status);
        self::assertSame('in_combat', self::body($sync)['error']['code']);
        // Auch eine abgelaufene Frist oder eine kurze Pause gibt die Welt nicht frei.
        $this->clock->advance(3600);
        $this->recovery()->sweep();
        self::assertSame('paused', $this->session()['status']);
        $before = self::connection()->all('CHECKSUM TABLE ' . $tables);
        $this->recovery()->checkCharacter($this->charId);
        $portal = $this->request('POST', '/api/v1/world/portal', ['portal' => 'to_plaza', 'map' => 'arcantis.arena', 'path' => null, 'dir' => 'n'], ['arc_sid' => $this->sid]);
        self::assertSame(409, $portal->status);
        self::assertSame('in_combat', self::body($portal)['error']['code']);
        self::assertSame(self::connection()->all('CHECKSUM TABLE ' . $tables), $before);
        self::assertSame(['in_combat', $view['combatRef']], [$this->combatRow()['status'], $this->combatRow()['combat_ref']]);
    }

    public function testReleaseCliAbortsSession(): void
    {
        $this->player();
        $view = $this->start();
        $ref = (string) $view['combatRef'];
        $before = $this->rewardSnapshot();
        self::connection()->run('UPDATE character_positions SET x = 4.5, y = 4.5 WHERE character_id = ?', [$this->charId]);
        self::assertSame(0, $this->console()->run(['combat:release', (string) $this->charId]));
        self::assertSame('aborted', $this->session()['status']);
        self::assertSame(['result', ['result' => 'aborted', 'reason' => 'operator_release']], $this->lastEvent($ref));
        self::assertSame('idle', $this->combatRow()['status']);
        self::assertSame(['map' => 'arcantis.arena', 'x' => 7.5, 'y' => 6.5], $this->position());
        $audit = self::connection()->one("SELECT target_type, target_id, details FROM admin_audit_logs WHERE action = 'combat.release'");
        self::assertNotNull($audit);
        self::assertSame(['character', (string) $this->charId], [$audit['target_type'], $audit['target_id']]);
        self::assertSame($ref, json_decode((string) $audit['details'], true)['combatRef']);
        self::assertSame(0, $this->rows('anti_cheat_events'));
        self::assertSame($before, $this->rewardSnapshot());
        self::assertSame(1, $this->console()->run(['combat:release', (string) $this->charId]));
        self::assertSame(1, $this->rows('admin_audit_logs', "action = 'combat.release'"));
    }

    public function testRecoveryNeverWritesRewards(): void
    {
        // Rein strukturell: der Recovery-Pfad kennt den Belohnungsdienst nicht (Spec 14.5).
        $source = (string) file_get_contents(ARCANTIS_ROOT . '/backend/src/Domain/Combat/CombatRecovery.php');
        self::assertStringNotContainsString('RewardService', $source);
        foreach ((new \ReflectionClass(CombatRecovery::class))->getProperties() as $prop) {
            self::assertNotSame(RewardService::class, (string) $prop->getType());
        }

        $this->player();
        $before = $this->rewardSnapshot();

        // Sieg während des Nachholens (Gift tötet die Puppe beim Rundenbeginn trotz ihres Schutzpolsters): Ergebnis ja, Belohnung nein (Ruling 22).
        $view = $this->start();
        $ref = (string) $view['combatRef'];
        $this->patchState($ref, static function (array $s): array {
            $s['participants'][1]['hp'] = 1;
            $s['participants'][1]['statuses'][] = ['key' => 'poison', 'turns' => 3, 'stacks' => 1, 'sourceSlot' => 0, 'order' => 900,
                'value' => 50, 'school' => null, 'ticks' => 0];
            return $s;
        });
        $this->clock->advance(3600);
        $counts = $this->recovery()->sweep();
        self::assertSame(['caughtUp' => 1, 'paused' => 0, 'aborted' => 0, 'released' => 1], $counts);
        self::assertSame('victory', $this->session($ref)['status']);
        self::assertSame('idle', $this->combatRow()['status']);
        self::assertSame($before, $this->rewardSnapshot());

        // Pause → 24 h → Abbruch.
        $this->start();
        $this->clock->advance(3600);
        $this->recovery()->sweep();
        $this->clock->advance(25 * 3600);
        $this->recovery()->sweep();
        self::assertSame('aborted', $this->session()['status']);
        // Beschädigt.
        $view = $this->start();
        self::connection()->run("UPDATE combat_sessions SET state = '{}' WHERE ref = ?", [$view['combatRef']]);
        $this->clock->advance(3600);
        $this->recovery()->sweep();
        // Betreiber-Freigabe.
        $this->start();
        self::assertSame(0, $this->console()->run(['combat:release', (string) $this->charId]));
        // Verwaiste Zeile.
        self::connection()->run("UPDATE character_combat_state SET status = 'in_combat', combat_ref = 'verwaist-2', return_map = 'arcantis.arena',
                                  return_x = 7.5, return_y = 6.5 WHERE character_id = ?", [$this->charId]);
        $this->recovery()->checkCharacter($this->charId);
        self::assertSame('idle', $this->combatRow()['status']);

        self::assertSame($before, $this->rewardSnapshot());
        self::assertSame(0, $this->rows('combat_sessions', "status IN ('active', 'paused')"));
    }
}
