<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Cli\Console;
use Arcantis\Domain\Combat\CombatRecovery;
use Arcantis\Domain\Combat\CombatService;
use Arcantis\Domain\Combat\RewardService;
use Arcantis\Domain\World\ContentRepository;
use Arcantis\Infra\Logger;
use Arcantis\Kernel\HttpException;
use Arcantis\Tests\Support\CombatFixture;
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
    /** Logverzeichnis des cron-ähnlichen Laufs je Test (M3-B Abschlussreview, Kleinpunkt c); tearDown löscht es. */
    private ?string $logDir = null;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = new FakeClock();
        $this->app = $this->makeApp($this->clock);
    }

    protected function tearDown(): void
    {
        if ($this->logDir !== null && is_dir($this->logDir)) {
            foreach (glob($this->logDir . '/*') ?: [] as $file) {
                unlink($file);
            }
            rmdir($this->logDir);
        }
        $this->logDir = null;
        parent::tearDown();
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

    private function service(?string $contentRoot = null): CombatService
    {
        return new CombatService(self::connection(), $this->clock, $this->app->crypto, new ContentRepository($contentRoot ?? ARCANTIS_ROOT . '/content'),
            $this->app->world, EngineFixture::content(), true);
    }

    /** Ohne Logger wirft isolated() weiter (sichtbar in Tests); mit $cronLike = true verhält sich der Lauf wie cron:run. */
    private function recovery(?string $contentRoot = null, bool $cronLike = false): CombatRecovery
    {
        $logger = $cronLike ? new Logger($this->logDir ??= sys_get_temp_dir() . '/arcantis-recovery-test-' . bin2hex(random_bytes(6))) : null;
        return new CombatRecovery(self::connection(), $this->clock, $this->app->crypto, new ContentRepository($contentRoot ?? ARCANTIS_ROOT . '/content'), $logger);
    }

    private static function key(): string
    {
        $b = random_bytes(16);
        $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
        $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
    }

    /** @return array<string, mixed> */
    private function start(?int $accountId = null, string $spawn = self::SPAWN, ?string $contentRoot = null): array
    {
        $res = $this->service($contentRoot)->start($accountId ?? $this->accountId, $spawn, self::key(), self::SEED);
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
            'gold' => (int) self::connection()->scalar('SELECT COALESCE(SUM(gold), 0) FROM character_wallets'),
            'character_spells' => $this->rows('character_spells'),
            'character_flags' => $this->rows('character_flags'),
            'xp' => (int) self::connection()->scalar('SELECT COALESCE(SUM(xp), 0) FROM characters'),
            'level' => (int) self::connection()->scalar('SELECT COALESCE(SUM(level), 0) FROM characters'),
        ];
    }

    /** E1: Der Cron-Sieg trägt reward_pending = 1; Markierung für eine nachfolgende Gegenprobe entfernen (nur Testaufbau). */
    private function dropPending(string $ref): void
    {
        self::assertSame(1, (int) $this->session($ref)['reward_pending']);
        self::connection()->run('UPDATE combat_sessions SET reward_pending = 0 WHERE ref = ?', [$ref]);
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

    /**
     * I-1/I-2: Fehlerpolitik. Nur Datenbank-, HTTP- und Sperrfolgefehler verlassen die Transaktion; jede andere
     * Throwable wird zum Abbruch combat_invalid.
     */
    public function testMustPropagatePolicy(): void
    {
        self::assertTrue(CombatRecovery::mustPropagate(new \PDOException('deadlock')));
        self::assertTrue(CombatRecovery::mustPropagate(HttpException::conflict('x', 'y')));
        self::assertTrue(CombatRecovery::mustPropagate(new \LogicException('lock_order')));
        self::assertFalse(CombatRecovery::mustPropagate(new \LogicException('Sicherung des Kampfzustands unlesbar')));
        self::assertFalse(CombatRecovery::mustPropagate(new \RuntimeException('kaputt')));
        self::assertFalse(CombatRecovery::mustPropagate(new \TypeError('kaputt')));
        self::assertFalse(CombatRecovery::mustPropagate(new \DivisionByZeroError('kaputt')));
        self::assertFalse(CombatRecovery::mustPropagate(new \JsonException('kaputt')));
    }

    /**
     * M3-C Task 1: mustPropagate prüft die gesamte getPrevious()-Kette. Eine verpackte \PDOException (Deadlock in
     * einer RuntimeException, auch mehrfach verschachtelt), eine verpackte HttpException oder ein verpackter
     * Sperrfolge-Wächter verlassen die Transaktion; Ketten ohne solche Ursache werden weiterhin zum Abbruch.
     */
    public function testWrappedPdoExceptionPropagates(): void
    {
        $deadlock = new \PDOException('deadlock');
        self::assertTrue(CombatRecovery::mustPropagate(new \RuntimeException('verpackt', 0, $deadlock)));
        self::assertTrue(CombatRecovery::mustPropagate(new \LogicException('außen', 0, new \RuntimeException('mitte', 0, $deadlock))));
        self::assertTrue(CombatRecovery::mustPropagate(new \JsonException('kodieren', 0, $deadlock)));
        self::assertTrue(CombatRecovery::mustPropagate(new \RuntimeException('x', 0, HttpException::conflict('a', 'b'))));
        self::assertTrue(CombatRecovery::mustPropagate(new \RuntimeException('x', 0, new \LogicException('lock_order'))));
        self::assertFalse(CombatRecovery::mustPropagate(new \RuntimeException('x', 0, new \JsonException('kodieren'))));
        self::assertFalse(CombatRecovery::mustPropagate(new \Arcantis\Domain\Combat\Engine\CorruptStateException('x', 0, new \TypeError('t'))));
    }

    /**
     * I-2: Mehr „vergiftete“ Kämpfe als das Laufbudget (Grenze im Test auf 3 gesenkt) halten den Sweep nicht an.
     * Gift = roundOpenedAtMs am Maximum → roher TypeError in catchUp (außerhalb von CombatEngine::atomic). Vorher wurde
     * er isoliert und geloggt, der Kampf blieb vorn stehen und der gesunde Kampf dahinter wurde nie nachgeholt.
     */
    public function testPoisonedFightsDoNotStallSweep(): void
    {
        $this->player();
        $poisoned = [(string) $this->start()['combatRef']];
        for ($i = 1; $i <= 4; $i++) {
            $poisoned[] = (string) $this->start($this->cloneAccount($i))['combatRef'];
        }
        foreach ($poisoned as $ref) {
            $this->patchState($ref, static function (array $s): array {
                $s['roundOpenedAtMs'] = PHP_INT_MAX;
                return $s;
            });
        }
        $healthy = (string) $this->start($this->cloneAccount(99))['combatRef'];
        $this->clock->advance(3600);

        self::assertSame(['caughtUp' => 0, 'paused' => 0, 'aborted' => 3, 'released' => 3], $this->recovery(null, true)->sweep(3));
        self::assertSame(['caughtUp' => 1, 'paused' => 1, 'aborted' => 2, 'released' => 2], $this->recovery(null, true)->sweep(3));
        self::assertSame('paused', $this->session($healthy)['status']);
        self::assertSame(5, $this->rows('combat_sessions', "status = 'aborted'"));
        self::assertSame(5, $this->rows('anti_cheat_events', "kind = 'combat_invalid'"));
        foreach (self::connection()->all("SELECT details FROM anti_cheat_events WHERE kind = 'combat_invalid'") as $r) {
            self::assertStringStartsWith('TypeError: ', json_decode((string) $r['details'], true)['engineError']);
        }
        self::assertSame(5, $this->rows('character_combat_state', "status = 'idle'"));
    }

    /**
     * I-2: Ein Kampf, der trotz der Fehlerpolitik scheitert (hier ein Datenbankfehler beim Speichern, ausgelöst durch
     * einen Testtrigger), wird in einer eigenen Transaktion ans Ende der Reihenfolge gestellt (updated_at), statt in
     * jedem Lauf wieder vorn zu stehen. Der gesunde Kampf dahinter wird im zweiten Lauf nachgeholt.
     */
    public function testFailingFightRotatesBehindHealthyOne(): void
    {
        $this->player();
        $failing = [(string) $this->start()['combatRef']];
        for ($i = 1; $i <= 2; $i++) {
            $failing[] = (string) $this->start($this->cloneAccount($i))['combatRef'];
        }
        $healthy = (string) $this->start($this->cloneAccount(99))['combatRef'];
        $db = self::connection();
        $db->pdo->exec('DROP TRIGGER IF EXISTS trg_test_sweep_save_fails');
        $db->pdo->exec('SET @arc_poison_max_id = ' . (int) $this->session($failing[2])['id']);
        $db->pdo->exec("CREATE TRIGGER trg_test_sweep_save_fails BEFORE UPDATE ON combat_sessions FOR EACH ROW
            BEGIN
              IF OLD.id <= COALESCE(@arc_poison_max_id, 0) AND NEW.state_version <> OLD.state_version THEN
                SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'simulated save failure';
              END IF;
            END");
        try {
            $this->clock->advance(3600);
            $updatedBefore = (string) $this->session($failing[0])['updated_at'];
            self::assertSame(['caughtUp' => 0, 'paused' => 0, 'aborted' => 0, 'released' => 0], $this->recovery(null, true)->sweep(3));
            foreach ($failing as $ref) {
                self::assertSame('active', $this->session($ref)['status']);
                self::assertSame($this->clock->sql(), (string) $this->session($ref)['updated_at']);
            }
            self::assertNotSame($updatedBefore, (string) $this->session($failing[0])['updated_at']);
            self::assertSame('active', $this->session($healthy)['status']);
            // Zweiter Lauf: der gesunde Kampf steht jetzt vorn.
            $counts = $this->recovery(null, true)->sweep(3);
            self::assertSame(1, $counts['caughtUp']);
            self::assertSame('paused', $this->session($healthy)['status']);
            // Ohne Logger (Tests/direkte Aufrufe) bleibt der Fehler sichtbar – rotiert wird trotzdem.
            $this->clock->advance(60);
            try {
                $this->recovery()->sweep(1);
                self::fail('PDOException erwartet');
            } catch (\PDOException $e) {
                self::assertStringContainsString('simulated save failure', $e->getMessage());
            }
        } finally {
            $db->pdo->exec('DROP TRIGGER IF EXISTS trg_test_sweep_save_fails');
            $db->pdo->exec('SET @arc_poison_max_id = NULL');
        }
        self::assertSame(0, $this->rows('anti_cheat_events'));
    }

    /**
     * Ruling 36 / I-2: Der Cron wählt pausierte Kämpfe mit festem 24-h-Schnitt aus; ein Kampf mit eingefrorener
     * abortPausedHours > 24 ist dann ausgewählt, aber nicht fällig. Er rückt ans Ende (updated_at) und belegt das
     * Fenster nicht dauerhaft; abgebrochen wird er erst nach seiner eigenen Frist.
     */
    public function testPausedFightWithFrozenHoursAbove24DoesNotBlockWindow(): void
    {
        $this->player();
        $long = (string) $this->start()['combatRef'];
        $this->patchState($long, static function (array $s): array {
            $s['snapshot']['combat']['abortPausedHours'] = 48;
            return $s;
        });
        $this->clock->advance(3600);
        self::assertSame(['caughtUp' => 1, 'paused' => 1, 'aborted' => 0, 'released' => 0], $this->recovery()->sweep(1));
        $healthy = (string) $this->start($this->cloneAccount(1))['combatRef'];
        $this->clock->advance(25 * 3600);

        self::assertSame(['caughtUp' => 0, 'paused' => 0, 'aborted' => 0, 'released' => 0], $this->recovery()->sweep(1));
        self::assertSame('paused', $this->session($long)['status']);
        self::assertSame(['caughtUp' => 1, 'paused' => 1, 'aborted' => 0, 'released' => 0], $this->recovery()->sweep(1));
        self::assertSame('paused', $this->session($healthy)['status']);
        // Nach 48 h Pause bricht der Cron ihn ab.
        $this->clock->advance(23 * 3600);
        $counts = $this->recovery()->sweep();
        self::assertSame(1, $counts['aborted']);
        self::assertSame('aborted', $this->session($long)['status']);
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

    /**
     * Entscheidung E2: combat:release bleibt Betreiberwerkzeug und schreibt einen Audit-Eintrag combat.release.
     * Konvention für CLI-Aktionen (wie system.maintenance, system.ratelimit_clear): Akteur NULL (kein Konto), Grund
     * „CLI“. Auch die Freigabe einer verwaisten Kampfzeile (Sitzung schon beendet) wird protokolliert; ohne Kampf
     * entsteht kein Eintrag.
     */
    public function testReleaseCliWritesAudit(): void
    {
        $this->player();
        self::assertSame(1, $this->console()->run(['combat:release', (string) $this->charId]));
        self::assertSame(0, $this->rows('admin_audit_logs', "action = 'combat.release'"));

        $ref = (string) $this->start()['combatRef'];
        self::connection()->run("UPDATE combat_sessions SET status = 'victory' WHERE ref = ?", [$ref]); // verwaiste Kampfzeile
        self::assertSame(0, $this->console()->run(['combat:release', (string) $this->charId]));
        $audit = self::connection()->one("SELECT actor_account_id, action, target_type, target_id, reason, details FROM admin_audit_logs WHERE action = 'combat.release'");
        self::assertNotNull($audit);
        self::assertSame([null, 'character', (string) $this->charId, 'CLI'], [$audit['actor_account_id'], $audit['target_type'], $audit['target_id'], $audit['reason']]);
        $details = json_decode((string) $audit['details'], true);
        self::assertSame([$ref, false], [$details['combatRef'], $details['sessionAborted']]);
        self::assertSame(['map', 'x', 'y'], array_keys($details['return']));
        self::assertSame('victory', $this->session($ref)['status']);
        self::assertSame('idle', $this->combatRow()['status']);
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

        // Spec 14.5 mit Gegenprobe: ein Gegner, der Gold, EP, Meilenstein und Flag VERGÄBE (Boss-Erstsieg, 60 Gold).
        // Sieg beim Nachholen durch cron → victory, aber Journal, Geldbörse, Meilensteine, Flags, Zauber, EP unverändert.
        self::connection()->run('UPDATE characters SET level = 3, xp = 250 WHERE id = ?', [$this->charId]);
        self::connection()->run("INSERT INTO character_milestones (character_id, milestone_key, source, created_at) VALUES (?, 'tutorial.combat', 'test', UTC_TIMESTAMP(3))", [$this->charId]);
        $root = CombatFixture::contentRoot();
        $bossSpawn = 'arcantis.arena:test_' . CombatService::BOSS_KEY;
        $lethalBoss = static function (array $s): array {
            // Phase 3 (keine Schwelle mehr, die Schaden kappt), 1 LP, Gift tötet beim nächsten Rundenbeginn.
            $s['boss']['phase'] = 3;
            $s['boss']['transitioned'] = [2, 3];
            $s['boss']['shieldSchool'] = null;
            $s['participants'][1]['hp'] = 1;
            $s['participants'][1]['statuses'][] = ['key' => 'poison', 'turns' => 3, 'stacks' => 1, 'sourceSlot' => 0, 'order' => 900,
                'value' => 50, 'school' => null, 'ticks' => 0];
            return $s;
        };
        $before = $this->rewardSnapshot();
        $boss = $this->start(null, $bossSpawn, $root);
        self::assertSame('boss', $boss['kind']);
        $this->patchState((string) $boss['combatRef'], $lethalBoss);
        $this->clock->advance(3600);
        self::assertSame(['caughtUp' => 1, 'paused' => 0, 'aborted' => 0, 'released' => 1], $this->recovery($root)->sweep());
        self::assertSame('victory', $this->session((string) $boss['combatRef'])['status']);
        self::assertSame($before, $this->rewardSnapshot());
        self::assertSame(0, $this->rows('character_wallet_ledger'));
        self::assertSame(0, $this->rows('character_milestones', "milestone_key = '" . RewardService::BOSS_MILESTONE . "'"));
        self::assertSame(0, $this->rows('character_flags', "flag_key = '" . RewardService::BOSS_FLAG . "'"));
        // E1 (M3-C Task 3): statt Verlust nur die Markierung; die Auszahlung durch die nächste eigene Anfrage prüfen
        // testNextPlayerRequestGrantsPendingReward und testPendingRewardGrantedOnceByCombatStart. Hier wird die Markierung
        // entfernt, damit die Gegenprobe unten (Erstsieg im eigenen POST) unverändert den Bossmeilenstein misst.
        $this->dropPending((string) $boss['combatRef']);

        // Gegenprobe: derselbe Aufbau, aber der Sieg entsteht im eigenen POST des Spielers → es WIRD belohnt.
        $this->clock->advance(601); // Boss-Abklingzeit 600 s (auch nach einem Sieg ohne Belohnung)
        $boss = $this->start(null, $bossSpawn, $root);
        $this->patchState((string) $boss['combatRef'], $lethalBoss);
        $res = $this->service($root)->action($this->accountId, (string) $boss['combatRef'], (int) $boss['round'], (int) $boss['stateVersion'],
            ['action' => 'pass'], self::key());
        self::assertSame([200, 'victory'], [$res['status'], $this->session((string) $boss['combatRef'])['status']], json_encode($res['body'], JSON_THROW_ON_ERROR));
        self::assertGreaterThan(0, $res['body']['rewards']['gold']);
        self::assertSame([RewardService::BOSS_MILESTONE], $res['body']['rewards']['milestones']);
        self::assertSame(1, $this->rows('character_wallet_ledger'));
        self::assertSame(1, $this->rows('character_flags', "flag_key = '" . RewardService::BOSS_FLAG . "'"));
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
        $this->dropPending($ref); // E1: siehe oben – die folgenden Kampfbeginne sollen nur die Recovery-Pfade messen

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

    // ------------------------------------------------------------------ M3-C Task 3: ausstehende Belohnung (E1)

    /**
     * Kampf gegen den Verzauberten Besen (30 EP, 6 Gold), dessen Gegner beim nächsten Rundenbeginn am Gift stirbt; die
     * Frist läuft ab und cron:run (sweep) entscheidet den Kampf als Sieg – ohne eine Anfrage des Spielers.
     * @return string Kampfreferenz
     */
    private function cronVictory(): string
    {
        $root = CombatFixture::contentRoot();
        $view = $this->start(null, 'arcantis.arena:test_enchanted_broom', $root);
        $ref = (string) $view['combatRef'];
        $this->patchState($ref, static function (array $s): array {
            $s['participants'][1]['hp'] = 1;
            $s['participants'][1]['statuses'][] = ['key' => 'poison', 'turns' => 3, 'stacks' => 1, 'sourceSlot' => 0, 'order' => 900,
                'value' => 50, 'school' => null, 'ticks' => 0];
            return $s;
        });
        $this->clock->advance(3600);
        self::assertSame(['caughtUp' => 1, 'paused' => 0, 'aborted' => 0, 'released' => 1], $this->recovery($root)->sweep());
        self::assertSame('victory', $this->session($ref)['status']);
        self::assertSame('idle', $this->combatRow()['status']);
        return $ref;
    }

    /** @return array{status: int, data: array<string, mixed>} schreibende Weltanfrage über den echten Router (Bewegung ohne Wegpunkte) */
    /** @return array<string, mixed> */
    private function worldState(): array
    {
        $body = self::body($this->request('GET', '/api/v1/world/state', null, ['arc_sid' => $this->sid]));
        return (array) ($body['data'] ?? []);
    }

    private function worldSync(): array
    {
        $this->clock->advance(1.0);
        $res = $this->request('POST', '/api/v1/world/sync', ['map' => 'arcantis.arena', 'path' => [], 'dir' => 's'], ['arc_sid' => $this->sid]);
        $body = self::body($res);
        return ['status' => $res->status, 'data' => (array) ($body['data'] ?? $body['error'] ?? [])];
    }

    /** @return array{rewards: int, ledger: int, pending: int} */
    private function grantRows(string $ref): array
    {
        $id = (int) $this->session($ref)['id'];
        return [
            'rewards' => $this->rows('combat_rewards', 'combat_id = ' . $id),
            'ledger' => (int) self::connection()->scalar('SELECT COUNT(*) FROM character_wallet_ledger WHERE ref = ?', ['combat:' . $ref]),
            'pending' => (int) $this->session($ref)['reward_pending'],
        ];
    }

    public function testCronVictoryLeavesRewardPending(): void
    {
        $this->player();
        $before = $this->rewardSnapshot();
        $ref = $this->cronVictory();
        // Recovery schreibt nie Belohnungen: Journal, Geldbörse, Meilensteine, Flags, Zauber, EP unverändert …
        self::assertSame($before, $this->rewardSnapshot());
        // … aber der Sieg ist als ausstehend markiert (kein engine_error, kein Abbruch).
        $session = $this->session($ref);
        self::assertSame([1, 0], [(int) $session['reward_pending'], (int) $session['engine_error']]);
        self::assertSame(['rewards' => 0, 'ledger' => 0, 'pending' => 1], $this->grantRows($ref));
        // Ein zweiter Lauf ändert daran nichts.
        $this->recovery(CombatFixture::contentRoot())->sweep();
        self::assertSame($before, $this->rewardSnapshot());
        self::assertSame(1, (int) $this->session($ref)['reward_pending']);
    }

    public function testNextPlayerRequestGrantsPendingReward(): void
    {
        $this->player();
        $ref = $this->cronVictory();
        $xpBefore = (int) self::connection()->scalar('SELECT xp FROM characters WHERE id = ?', [$this->charId]);

        // Task 25: GET world/state (nur lesend) meldet die ausstehende Belohnung, vergibt sie aber nicht.
        self::assertTrue($this->worldState()['rewardPending']);
        self::assertSame(['rewards' => 0, 'ledger' => 0, 'pending' => 1], $this->grantRows($ref));

        // Nächste eigene Anfrage (schreibende Weltanfrage): vergibt genau einmal, die Antwort trägt rewardsGranted.
        $first = $this->worldSync();
        self::assertSame(200, $first['status'], json_encode($first, JSON_THROW_ON_ERROR));
        self::assertSame(['combatRefs' => [$ref], 'xp' => 30, 'gold' => 6, 'unlocked' => [], 'levelUp' => false, 'milestones' => [], 'unlockedCards' => [],
            'progress' => ['before' => ['level' => 1, 'xp' => $xpBefore, 'xpLevelStart' => 0, 'xpNext' => 100], 'after' => ['level' => 1, 'xp' => $xpBefore + 30, 'xpLevelStart' => 0, 'xpNext' => 100]]],
            $first['data']['rewardsGranted']);
        self::assertSame(['rewards' => 1, 'ledger' => 1, 'pending' => 0], $this->grantRows($ref));
        self::assertFalse($this->worldState()['rewardPending']);
        self::assertSame($xpBefore + 30, (int) self::connection()->scalar('SELECT xp FROM characters WHERE id = ?', [$this->charId]));
        self::assertSame(6, (int) self::connection()->scalar('SELECT gold FROM character_wallets WHERE character_id = ?', [$this->charId]));
        $after = $this->rewardSnapshot();

        // Jede weitere Anfrage: nichts mehr, kein rewardsGranted.
        $second = $this->worldSync();
        self::assertSame(200, $second['status']);
        self::assertArrayNotHasKey('rewardsGranted', $second['data']);
        $this->clock->advance(61);
        $fight = $this->start();
        self::assertArrayNotHasKey('rewardsGranted', $fight);
        self::assertSame($after, $this->rewardSnapshot());
        self::assertSame(['rewards' => 1, 'ledger' => 1, 'pending' => 0], $this->grantRows($ref));
    }

    /**
     * Auch ein Kampf-POST vergibt: hier eine veraltete Aktion auf den inzwischen vom Cron gewonnenen Kampf (typisch nach
     * einem Netzabbruch) – 409 not_in_combat, der Zustand des beendeten Kampfes trägt rewardsGranted; danach vergibt der
     * nächste Kampfbeginn nichts mehr.
     */
    public function testPendingRewardGrantedOnceByCombatPost(): void
    {
        $this->player();
        $root = CombatFixture::contentRoot();
        $view = $this->start(null, 'arcantis.arena:test_enchanted_broom', $root);
        $ref = (string) $view['combatRef'];
        $this->patchState($ref, static function (array $s): array {
            $s['participants'][1]['hp'] = 1;
            $s['participants'][1]['statuses'][] = ['key' => 'poison', 'turns' => 3, 'stacks' => 1, 'sourceSlot' => 0, 'order' => 900,
                'value' => 50, 'school' => null, 'ticks' => 0];
            return $s;
        });
        $this->clock->advance(3600);
        $this->recovery($root)->sweep();
        self::assertSame(1, (int) $this->session($ref)['reward_pending']);

        $stale = $this->service($root)->action($this->accountId, $ref, (int) $view['round'], (int) $view['stateVersion'], ['action' => 'pass'], self::key());
        self::assertSame(409, $stale['status']);
        self::assertSame('not_in_combat', $stale['body']['error']['code']);
        self::assertSame('victory', $stale['body']['state']['status']);
        self::assertSame([$ref], $stale['body']['state']['rewardsGranted']['combatRefs']);
        self::assertSame([30, 6], [$stale['body']['state']['rewardsGranted']['xp'], $stale['body']['state']['rewardsGranted']['gold']]);
        self::assertSame(['rewards' => 1, 'ledger' => 1, 'pending' => 0], $this->grantRows($ref));

        $this->clock->advance(61);
        $next = $this->start(null, 'arcantis.arena:test_enchanted_broom', $root);
        self::assertArrayNotHasKey('rewardsGranted', $next);
        self::assertSame(['rewards' => 1, 'ledger' => 1, 'pending' => 0], $this->grantRows($ref));
        self::assertSame(1, $this->rows('character_wallet_ledger'));
    }

    /** Abgebrochene Kämpfe (Pause 24 h, beschädigt, checkCharacter, Betreiber) tragen nie reward_pending und zahlen nie aus. */
    public function testAbortedNeverPending(): void
    {
        $this->player();
        $before = $this->rewardSnapshot();
        // Pause → 24 h → Abbruch durch den Sweep.
        $this->start();
        $this->clock->advance(3600);
        $this->recovery()->sweep();
        $this->clock->advance(25 * 3600);
        $this->recovery()->sweep();
        // Beschädigt (Sweep).
        $view = $this->start();
        self::connection()->run("UPDATE combat_sessions SET state = '{}' WHERE ref = ?", [$view['combatRef']]);
        $this->clock->advance(3600);
        $this->recovery()->sweep();
        // Beschädigt (checkCharacter vor dem nächsten Kampf-POST).
        $view = $this->start();
        self::connection()->run("UPDATE combat_sessions SET state = '{}' WHERE ref = ?", [$view['combatRef']]);
        $this->recovery()->checkCharacter($this->charId);
        // Betreiber-Freigabe.
        $this->start();
        self::assertSame(0, $this->console()->run(['combat:release', (string) $this->charId]));

        self::assertSame(4, $this->rows('combat_sessions', "status = 'aborted'"));
        self::assertSame(0, $this->rows('combat_sessions', 'reward_pending = 1'));
        $sync = $this->worldSync();
        self::assertSame(200, $sync['status']);
        self::assertArrayNotHasKey('rewardsGranted', $sync['data']);
        self::assertSame($before, $this->rewardSnapshot());
    }
}
