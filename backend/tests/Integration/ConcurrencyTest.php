<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Domain\Combat\CombatGate;
use Arcantis\Domain\World\ContentRepository;
use Arcantis\Infra\Clock;

/**
 * Echte Parallelitätstests (M3-A, Task 4): Je Szenario starten 2–8 eigene PHP-Prozesse (tests/Concurrency/worker.php)
 * mit eigener Datenbankverbindung, warten auf einen gemeinsamen Startzeitpunkt und führen gleichzeitig Kampfbeginn,
 * Portal, Sync, Entdecken, Weltzustand oder Kampfende aus (seit der Fix-Welle auch 8 verschiedene Charaktere parallel). Danach prüft der Test die Datenbank auf die Invarianten:
 * höchstens ein Kampf, Rückkehrposition = Position vor jeder parallelen Bewegung (die Position ändert sich nach dem
 * Kampfbeginn nicht mehr), Sitzungszähler der Attrappe = Zahl der erfolgreichen Kampfbeginne. 20 Wiederholungen je
 * Szenario.
 *
 * Seit M3-B Task 12 bauen die Worker die Welt wie App MIT dem Kampf-Recovery-Haken. Die Szenarien, in denen eine
 * schreibende Weltanfrage (Portal, Sync, Entdecken) gegen einen Kampfbeginn läuft, nutzen deshalb den echten
 * Kampfbeginn (`start`, CombatService::start mit echter Sitzung) statt der Attrappe – eine Attrappe ohne Sitzung gäbe die
 * Recovery zu Recht als verwaist frei. Die übrigen Szenarien bleiben bei der zählenden Attrappe (`begin`).
 *
 * Testinhalte: Auf der echten Arena liegt kein Gegner in Reichweite (2,2) eines Portals (1,0) oder einer Entdeckung,
 * ein gleichzeitiger Kampfbeginn und Portalsprung aus DERSELBEN Position wäre also nie möglich. Der Test kopiert
 * content/ deshalb in ein Temp-Verzeichnis und ergänzt dort zwei Übungspuppen: race_gate (12/4, 1,5 Kacheln vor dem
 * Arenator) und race_center (12/11, unter der Konstellationskuppel). Die Worker nutzen diese Kopie.
 */
final class ConcurrencyTest extends DbTestCase
{
    private const REPETITIONS = 20;
    private const ARENA = 'arcantis.arena';
    private const APPEARANCE = ['body' => 'average', 'skin' => 's3', 'face' => 'soft', 'eyes' => 'bright', 'eyeColor' => 'green',
        'hair' => 'tousled', 'hairColor' => 'copper', 'outfit' => 'novice', 'robeColor' => 'arcane'];
    /** Vorlauf bis zum gemeinsamen Start (Prozessstart + Verbindungsaufbau). */
    private const LEAD_SECONDS = 0.15;

    private static string $tmp = '';
    /** @var array<string, array<string, int>> Ausgangsverteilung je Szenario (nur für den Bericht) */
    private static array $stats = [];

    private int $accountId = 0;
    private int $charId = 0;
    private string $counter = '';

    public static function setUpBeforeClass(): void
    {
        parent::setUpBeforeClass();
        self::$tmp = sys_get_temp_dir() . '/arcantis-race-' . getmypid() . '-' . bin2hex(random_bytes(3));
        self::copyTree(ARCANTIS_ROOT . '/content', self::$tmp . '/content');
        $file = self::$tmp . '/content/maps/' . self::ARENA . '.json';
        $map = json_decode((string) file_get_contents($file), true, 512, JSON_THROW_ON_ERROR);
        foreach ($map['layers'] as &$layer) {
            if (($layer['type'] ?? '') === 'objectgroup' && $layer['name'] === 'objects') {
                foreach (['race_gate' => [384, 128], 'race_center' => [384, 352]] as $name => [$x, $y]) {
                    $layer['objects'][] = ['id' => 9000 + count($layer['objects']), 'name' => $name, 'type' => 'enemy_spawn', 'x' => $x, 'y' => $y,
                        'width' => 0, 'height' => 0, 'rotation' => 0, 'visible' => true, 'point' => true, 'properties' => [
                            ['name' => 'enemyKey', 'type' => 'string', 'value' => 'training_dummy'],
                            ['name' => 'zoneKey', 'type' => 'string', 'value' => 'arena.training'],
                            ['name' => 'cooldownSeconds', 'type' => 'int', 'value' => 0],
                        ]];
                }
            }
        }
        unset($layer);
        file_put_contents($file, json_encode($map, JSON_THROW_ON_ERROR));
    }

    public static function tearDownAfterClass(): void
    {
        if (self::$tmp !== '' && is_dir(self::$tmp)) {
            self::removeTree(self::$tmp);
        }
        if (getenv('ARCANTIS_RACE_REPORT') === '1') {
            fwrite(STDERR, "\n" . json_encode(self::$stats, JSON_PRETTY_PRINT) . "\n");
        }
    }

    protected function setUp(): void
    {
        parent::setUp();
        $res = $this->request('POST', '/api/v1/auth/register', ['email' => 'rennen@arcantis.test', 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        $sid = self::sessionCookie($res);
        $res = $this->request('POST', '/api/v1/characters', ['name' => 'Mira Wettlauf', 'school' => 'frost', 'appearance' => self::APPEARANCE], ['arc_sid' => $sid]);
        $this->charId = (int) self::body($res)['data']['character']['id'];
        $this->accountId = (int) self::connection()->scalar('SELECT account_id FROM characters WHERE id = ?', [$this->charId]);
        self::assertSame(200, $this->request('POST', '/api/v1/characters/' . $this->charId . '/select', [], ['arc_sid' => $sid])->status);
        self::assertSame(200, $this->request('POST', '/api/v1/world/arrival-complete', [], ['arc_sid' => $sid])->status);
        self::assertSame(200, $this->request('GET', '/api/v1/world/state', null, ['arc_sid' => $sid])->status);
        $this->counter = self::$tmp . '/sessions-' . $this->charId . '.log';
    }

    // ------------------------------------------------------------------ Szenarien

    /** Kampfbeginn (race_gate) gegen Portalsprung aus derselben Position: genau ein Ausgang, nie beides. */
    public function testBeginVsPortal(): void
    {
        $start = ['map' => self::ARENA, 'x' => 12.0, 'y' => 2.5];
        for ($i = 0; $i < self::REPETITIONS; $i++) {
            $this->reset($start);
            [$begin, $portal] = $this->race([
                ['start', ['spawn' => self::ARENA . ':race_gate', 'key' => self::uuid()]],
                ['portal', ['portal' => 'to_plaza', 'map' => self::ARENA]],
            ]);
            $this->assertCommon([$begin]);
            self::assertTrue($begin['ok'] xor $portal['ok'], 'Genau ein Ausgang erwartet: ' . json_encode([$begin, $portal]));
            if ($begin['ok']) {
                self::assertSame([409, 'in_combat'], [$portal['status'], $portal['code']]);
                $this->assertInCombatAt($start);
                $this->tally(__FUNCTION__, 'Kampf (Portal 409 in_combat)');
            } else {
                self::assertSame([409, 'wrong_map'], [$begin['status'], $begin['code']]);
                $this->assertIdle();
                self::assertSame('arcantis.plaza', $this->position()['map']);
                $this->tally(__FUNCTION__, 'Portal (Kampf 409 wrong_map)');
            }
        }
    }

    /** Kampfbeginn (dummy_nw) gegen Sync, der die Figur aus der Reichweite bewegt: genau ein Ausgang. */
    public function testBeginVsSync(): void
    {
        $start = ['map' => self::ARENA, 'x' => 7.5, 'y' => 6.5];
        for ($i = 0; $i < self::REPETITIONS; $i++) {
            $this->reset($start);
            [$begin, $sync] = $this->race([
                ['start', ['spawn' => self::ARENA . ':dummy_nw', 'key' => self::uuid()]],
                ['sync', ['map' => self::ARENA, 'path' => [[10.5, 6.5]]]],
            ]);
            $this->assertCommon([$begin]);
            self::assertTrue($begin['ok'] xor $sync['ok'], 'Genau ein Ausgang erwartet: ' . json_encode([$begin, $sync]));
            if ($begin['ok']) {
                self::assertSame([409, 'in_combat'], [$sync['status'], $sync['code']]);
                $this->assertInCombatAt($start);
                $this->tally(__FUNCTION__, 'Kampf (Sync 409 in_combat)');
            } else {
                self::assertSame([409, 'too_far'], [$begin['status'], $begin['code']]);
                $this->assertIdle();
                self::assertEquals(['map' => self::ARENA, 'x' => 10.5, 'y' => 6.5], $this->position());
                $this->tally(__FUNCTION__, 'Bewegung (Kampf 409 too_far)');
            }
            // Eine im Kampf abgelehnte Bewegung ist kein Verstoß.
            self::assertSame(0, (int) self::connection()->scalar('SELECT COUNT(*) FROM anti_cheat_events WHERE character_id = ?', [$this->charId]));
        }
    }

    /** 8 gleichzeitige Kampfbeginne mit verschiedenen Schlüsseln: genau 1 Erfolg, 7× 409 in_combat. */
    public function testBeginVsBegin(): void
    {
        $start = ['map' => self::ARENA, 'x' => 7.5, 'y' => 6.5];
        for ($i = 0; $i < self::REPETITIONS; $i++) {
            $this->reset($start);
            $jobs = [];
            for ($w = 0; $w < 8; $w++) {
                $jobs[] = ['begin', ['spawn' => self::ARENA . ':dummy_nw', 'key' => self::uuid()]];
            }
            $results = $this->race($jobs);
            $this->assertCommon($results);
            $ok = array_values(array_filter($results, static fn (array $r): bool => $r['ok']));
            self::assertCount(1, $ok, json_encode($results) ?: '');
            foreach ($results as $r) {
                if (!$r['ok']) {
                    self::assertSame([409, 'in_combat'], [$r['status'], $r['code']]);
                }
            }
            $this->assertInCombatAt($start);
            self::assertSame(1, (int) self::connection()->scalar('SELECT COUNT(*) FROM combat_idempotency WHERE character_id = ?', [$this->charId]));
            $this->tally(__FUNCTION__, '1× 201, 7× 409 in_combat');
        }
    }

    /** 4 gleichzeitige Kampfbeginne mit GLEICHEM Schlüssel und Inhalt: eine Sitzung, alle bekommen dieselbe Antwort. */
    public function testBeginSameKeyParallel(): void
    {
        $start = ['map' => self::ARENA, 'x' => 7.5, 'y' => 6.5];
        for ($i = 0; $i < self::REPETITIONS; $i++) {
            $this->reset($start);
            $key = self::uuid();
            $results = $this->race(array_fill(0, 4, ['begin', ['spawn' => self::ARENA . ':dummy_nw', 'key' => $key]]));
            $this->assertCommon($results);
            foreach ($results as $r) {
                self::assertTrue($r['ok'], json_encode($r) ?: '');
                self::assertSame(201, $r['status']);
                self::assertSame($results[0]['body'], $r['body']);
            }
            $this->assertInCombatAt($start);
            self::assertSame($results[0]['body']['combatRef'] ?? null, $this->combatRow()['combat_ref'] ?? null);
            self::assertSame(1, (int) self::connection()->scalar('SELECT COUNT(*) FROM combat_idempotency WHERE character_id = ?', [$this->charId]));
            $this->tally(__FUNCTION__, '4× 201, gleicher Body, 1 Sitzung');
        }
    }

    /** Zweimal gleichzeitig dasselbe Kampfende: genau 1 Erfolg, 1× 409 not_in_combat, Rückkehrposition gesetzt. */
    public function testFinishVsFinish(): void
    {
        $start = ['map' => self::ARENA, 'x' => 7.5, 'y' => 6.5];
        $gate = new CombatGate(self::connection(), new Clock(), new ContentRepository(), $this->app->world);
        for ($i = 0; $i < self::REPETITIONS; $i++) {
            $this->reset($start);
            $ref = 'finish-' . $i;
            $res = $gate->begin($this->accountId, self::ARENA . ':dummy_nw', self::uuid(), static fn (): array => ['combatRef' => $ref, 'body' => []]);
            self::assertSame(201, $res['status']);
            // Simulierter Kampfort: die Figur steht während des Kampfes woanders.
            self::connection()->run('UPDATE character_positions SET x = 4.5, y = 4.5 WHERE character_id = ?', [$this->charId]);
            $params = ['character' => $this->charId, 'ref' => $ref, 'spawn' => self::ARENA . ':dummy_nw'];
            $results = $this->race([['finish', $params], ['finish', $params]]);
            $ok = array_values(array_filter($results, static fn (array $r): bool => $r['ok']));
            self::assertCount(1, $ok, json_encode($results) ?: '');
            self::assertSame($start, $ok[0]['body']);
            foreach ($results as $r) {
                if (!$r['ok']) {
                    self::assertSame([409, 'not_in_combat'], [$r['status'], $r['code']]);
                }
            }
            $this->assertIdle();
            self::assertEquals($start, $this->position());
            self::assertSame(0, (int) self::connection()->scalar('SELECT COUNT(*) FROM character_spawn_cooldowns WHERE character_id = ?', [$this->charId]));
            $this->tally(__FUNCTION__, '1× ok, 1× 409 not_in_combat');
        }
    }

    /**
     * Kampfbeginn (race_center) gegen Entdecken mit vorangestelltem Schritt (moveFirst = eigene Transaktion).
     * Zulässig: (a) Kampf zuerst → Entdecken 409, keine Bewegung, kein Flag; (b) Entdecken zuerst → Bewegung + Flag,
     * danach Kampf ab der neuen Position; (c) Schritt, dann Kampf, dann Entdecken 409 (Schritt lag VOR dem Kampf).
     * Immer: Position nach Kampfbeginn unverändert (Rückkehrposition = aktuelle Position), Flag genau bei Erfolg.
     */
    public function testBeginVsDiscover(): void
    {
        $start = ['map' => self::ARENA, 'x' => 12.0, 'y' => 10.2];
        $moved = ['map' => self::ARENA, 'x' => 12.0, 'y' => 9.5];
        for ($i = 0; $i < self::REPETITIONS; $i++) {
            $this->reset($start);
            [$begin, $discover] = $this->race([
                // Kampfbeginn reihum 0–9 ms später, damit auch „Entdecken zuerst“ vorkommt.
                ['start', ['spawn' => self::ARENA . ':race_center', 'key' => self::uuid(), 'offsetMs' => ($i % 4) * 3]],
                ['discover', ['discovery' => 'arena_constellations', 'map' => self::ARENA, 'path' => [[12.0, 9.5]]]],
            ]);
            $this->assertCommon([$begin]);
            self::assertTrue($begin['ok'], json_encode($begin) ?: '');
            $flag = (int) self::connection()->scalar(
                'SELECT COUNT(*) FROM character_flags WHERE character_id = ? AND flag_key = ?',
                [$this->charId, 'discovered:arena_constellations'],
            );
            $pos = $this->position();
            $this->assertInCombatAt($pos);
            if ($discover['ok']) {
                self::assertSame(1, $flag);
                self::assertEquals($moved, $pos);
                $this->tally(__FUNCTION__, 'Entdecken zuerst, dann Kampf');
            } else {
                self::assertSame([409, 'in_combat'], [$discover['status'], $discover['code']]);
                self::assertSame(0, $flag);
                self::assertContains($pos, [$start, $moved]);
                $this->tally(__FUNCTION__, $pos == $start ? 'Kampf zuerst (Entdecken 409, keine Bewegung)' : 'Schritt, Kampf, Entdecken 409');
            }
        }
    }

    /** Kampfbeginn gegen GET /world/state (sperrt nur die Position): kein Fehler, kein Deadlock, Position bleibt. */
    public function testBeginVsWorldState(): void
    {
        $start = ['map' => self::ARENA, 'x' => 7.5, 'y' => 6.5];
        for ($i = 0; $i < self::REPETITIONS; $i++) {
            $this->reset($start);
            [$begin, $state] = $this->race([
                ['begin', ['spawn' => self::ARENA . ':dummy_nw', 'key' => self::uuid()]],
                ['state', []],
            ]);
            $this->assertCommon([$begin]);
            self::assertTrue($begin['ok'], json_encode($begin) ?: '');
            self::assertTrue($state['ok'], json_encode($state) ?: '');
            self::assertSame([7.5, 6.5], [(float) $state['body']['position']['x'], (float) $state['body']['position']['y']]);
            $this->assertInCombatAt($start);
            $this->tally(__FUNCTION__, 'Zustand sieht ' . ($state['body']['combat']['status'] ?? '?'));
        }
    }

    /**
     * 8 VERSCHIEDENE Charaktere beginnen gleichzeitig je einen Kampf mit neuem Schlüssel (Fix-Welle I1).
     * Jeder hält nur seine eigene Kampfzeile; nichts ordnet die Charaktere gegeneinander. Erwartet: 8× 201, jede
     * Sitzungsfabrik genau einmal (eine Deadlock-Wiederholung riefe sie doppelt), kein InnoDB-Deadlock.
     * Gerade Runden: leere Tabelle (frisches Deployment / nach der 24-h-Bereinigung); ungerade Runden: die Einträge
     * der Vorrunde bleiben stehen, die neuen Schlüssel fallen in Lücken zwischen vorhandenen Einträgen und das Supremum.
     */
    public function testBeginManyCharactersParallel(): void
    {
        $start = ['map' => self::ARENA, 'x' => 7.5, 'y' => 6.5];
        $accounts = [$this->accountId => $this->charId];
        $names = ['Alva Rennen', 'Bero Rennen', 'Cira Rennen', 'Dano Rennen', 'Elin Rennen', 'Fenn Rennen', 'Gwen Rennen'];
        foreach ($names as $n => $name) {
            $acc = $this->createAccount('rennen' . $n . '@arcantis.test');
            $char = $this->app->characters->create($acc, $name, 'frost', self::APPEARANCE);
            $this->app->characters->select($acc, (int) $char['id']);
            $this->app->world->completeArrival($acc);
            $this->app->world->state($acc);
            $accounts[$acc] = (int) $char['id'];
        }
        $deadlocks = 0;
        for ($i = 0; $i < self::REPETITIONS; $i++) {
            foreach ($accounts as $charId) {
                $this->resetCharacter($charId, $start, $i % 2 === 0);
            }
            $jobs = [];
            foreach (array_keys($accounts) as $acc) {
                $jobs[] = ['begin', ['spawn' => self::ARENA . ':dummy_nw', 'key' => self::uuid(), 'account' => $acc]];
            }
            $before = self::innodbCounter('Innodb_deadlocks');
            $results = $this->race($jobs);
            $deadlocks += self::innodbCounter('Innodb_deadlocks') - $before;
            foreach ($results as $r) {
                self::assertTrue($r['ok'], json_encode($r) ?: '');
                self::assertSame(201, $r['status']);
            }
            $calls = is_file($this->counter) ? count(array_filter(explode("\n", (string) file_get_contents($this->counter)))) : 0;
            self::assertSame(count($accounts), $calls, 'Sitzungsfabrik nicht genau einmal je Charakter (Deadlock-Wiederholung?)');
            self::assertSame(count($accounts), (int) self::connection()->scalar("SELECT COUNT(*) FROM character_combat_state WHERE status = 'in_combat'"));
            $this->tally(__FUNCTION__, '8× 201');
        }
        self::$stats['_deadlocks_many_characters'] = $deadlocks;
        self::assertSame(0, $deadlocks, 'InnoDB-Deadlocks zwischen verschiedenen Charakteren');
    }

    // ------------------------------------------------------------------ Hilfen

    /**
     * Startet alle Worker gleichzeitig und sammelt ihre Ergebnisse (in Auftragsreihenfolge).
     * @param list<array{0: string, 1: array<string, mixed>}> $jobs
     * @return list<array{ok: bool, status: int, code: ?string, body: mixed, lateMs: float}>
     */
    private function race(array $jobs): array
    {
        $env = ['PATH' => (string) getenv('PATH')];
        foreach (['HOST', 'NAME', 'USER', 'PASSWORD'] as $k) {
            $env['ARCANTIS_TEST_DB_' . $k] = (string) getenv('ARCANTIS_TEST_DB_' . $k);
        }
        $deadlocksBefore = self::innodbCounter('Innodb_deadlocks');
        $waitsBefore = self::innodbCounter('Innodb_row_lock_waits');
        $base = microtime(true) + self::LEAD_SECONDS;
        $procs = [];
        foreach ($jobs as [$scenario, $params]) {
            // offsetMs: optionaler Versatz eines Workers gegenüber dem gemeinsamen Start (streut die Reihenfolge).
            $startAt = sprintf('%.6f', $base + (float) ($params['offsetMs'] ?? 0) / 1000);
            // account: optional anderer Account (Szenario mit mehreren Charakteren).
            $account = (int) ($params['account'] ?? $this->accountId);
            unset($params['offsetMs'], $params['account']);
            $params += ['content' => self::$tmp . '/content', 'counter' => $this->counter];
            $cmd = [PHP_BINARY, dirname(__DIR__) . '/Concurrency/worker.php', $scenario, (string) $account, $startAt, (string) json_encode($params)];
            $proc = proc_open($cmd, [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, null, $env);
            self::assertIsResource($proc);
            fclose($pipes[0]);
            $procs[] = [$proc, $pipes];
        }
        $results = [];
        foreach ($procs as [$proc, $pipes]) {
            $out = (string) stream_get_contents($pipes[1]);
            $err = (string) stream_get_contents($pipes[2]);
            fclose($pipes[1]);
            fclose($pipes[2]);
            proc_close($proc);
            $decoded = json_decode(trim($out), true);
            self::assertIsArray($decoded, "Worker ohne JSON-Ausgabe:\n{$out}\n{$err}");
            self::assertNotSame(500, $decoded['status'], 'Worker-Fehler: ' . $decoded['code']);
            $results[] = $decoded;
        }
        $late = count(array_filter($results, static fn (array $r): bool => $r['lateMs'] > 0));
        self::$stats['_late_workers'][(string) $this->name()] = (self::$stats['_late_workers'][(string) $this->name()] ?? 0) + $late;
        self::$stats['_deadlocks'][(string) $this->name()] = (self::$stats['_deadlocks'][(string) $this->name()] ?? 0) + self::innodbCounter('Innodb_deadlocks') - $deadlocksBefore;
        self::$stats['_row_lock_waits'][(string) $this->name()] = (self::$stats['_row_lock_waits'][(string) $this->name()] ?? 0) + self::innodbCounter('Innodb_row_lock_waits') - $waitsBefore;
        /** @var list<array{ok: bool, status: int, code: ?string, body: mixed, lateMs: float}> $results */
        return $results;
    }

    /**
     * Invarianten nach jedem Rennen: höchstens eine Zeile in_combat; Sitzungsattrappe genau so oft aufgerufen,
     * wie verschiedene Kampfbeginne erfolgreich waren.
     * @param list<array{ok: bool, status: int, code: ?string, body: mixed, lateMs: float}> $begins
     */
    private function assertCommon(array $begins): void
    {
        self::assertLessThanOrEqual(1, (int) self::connection()->scalar("SELECT COUNT(*) FROM character_combat_state WHERE status = 'in_combat'"));
        $refs = [];
        foreach ($begins as $r) {
            if ($r['ok'] && is_array($r['body'])) {
                $refs[(string) $r['body']['combatRef']] = true;
            }
        }
        $calls = is_file($this->counter) ? count(array_filter(explode("\n", (string) file_get_contents($this->counter)))) : 0;
        // Echte Kampfbeginne (Szenario `start`, M3-B Task 12) legen statt eines Attrappenaufrufs eine Sitzung an; reset()
        // beendet alte Sitzungen, aktive Sitzungen stammen also aus diesem Rennen.
        $calls += $this->activeSessions();
        self::assertSame(count($refs), $calls, 'Sitzungszähler ≠ erfolgreiche Kampfbeginne');
    }

    /** @param array{map: string, x: float, y: float} $at */
    private function assertInCombatAt(array $at): void
    {
        $row = $this->combatRow();
        self::assertSame('in_combat', $row['status'] ?? null);
        self::assertEquals($at, ['map' => (string) $row['return_map'], 'x' => (float) $row['return_x'], 'y' => (float) $row['return_y']], 'Rückkehrposition');
        // Nach dem Kampfbeginn hat sich die Position nicht mehr verändert.
        self::assertEquals($at, $this->position(), 'Position nach Kampfbeginn verändert');
    }

    private function assertIdle(): void
    {
        $row = $this->combatRow();
        self::assertSame('idle', $row['status'] ?? null);
        self::assertNull($row['return_map'] ?? null);
    }

    /** @param array{map: string, x: float, y: float} $pos */
    private function resetCharacter(int $charId, array $pos, bool $clearIdempotency): void
    {
        $db = self::connection();
        $db->run("UPDATE character_combat_state SET status = 'idle', combat_ref = NULL, return_map = NULL, return_x = NULL, return_y = NULL WHERE character_id = ?", [$charId]);
        if ($clearIdempotency) {
            $db->run('DELETE FROM combat_idempotency WHERE character_id = ?', [$charId]);
        }
        $db->run('UPDATE character_positions SET map_key = ?, x = ?, y = ?, move_clock = ? WHERE character_id = ?', [$pos['map'], $pos['x'], $pos['y'], round(microtime(true) - 10, 3), $charId]);
        $db->run('UPDATE characters SET map_key = ? WHERE id = ?', [$pos['map'], $charId]);
        if (is_file($this->counter)) {
            unlink($this->counter);
        }
    }

    /** @param array{map: string, x: float, y: float} $pos */
    private function reset(array $pos): void
    {
        $db = self::connection();
        // Echte Sitzungen der Vorrunde (Szenario `start`) beenden, sonst blieben sie als aktive Waisen stehen.
        $db->run("UPDATE combat_sessions SET status = 'aborted' WHERE status IN ('active', 'paused')
                    AND id IN (SELECT combat_id FROM combat_participants WHERE character_id = ? AND kind = 'character')", [$this->charId]);
        $db->run("UPDATE character_combat_state SET status = 'idle', combat_ref = NULL, combat_id = NULL, return_map = NULL, return_x = NULL, return_y = NULL WHERE character_id = ?", [$this->charId]);
        $db->run('DELETE FROM combat_idempotency WHERE character_id = ?', [$this->charId]);
        $db->run('DELETE FROM character_spawn_cooldowns WHERE character_id = ?', [$this->charId]);
        $db->run('DELETE FROM anti_cheat_events WHERE character_id = ?', [$this->charId]);
        $db->run('DELETE FROM character_flags WHERE character_id = ? AND flag_key IN (?, ?)', [$this->charId, 'visited:arcantis.plaza', 'discovered:arena_constellations']);
        // Volles Bewegungsguthaben (move_clock weit genug in der Vergangenheit).
        $db->run('UPDATE character_positions SET map_key = ?, x = ?, y = ?, move_clock = ? WHERE character_id = ?', [$pos['map'], $pos['x'], $pos['y'], round(microtime(true) - 10, 3), $this->charId]);
        $db->run('UPDATE characters SET map_key = ? WHERE id = ?', [$pos['map'], $this->charId]);
        if (is_file($this->counter)) {
            unlink($this->counter);
        }
    }

    /** Aktive echte Kampfsitzungen der Testfigur (Szenario `start`). */
    private function activeSessions(): int
    {
        return (int) self::connection()->scalar(
            "SELECT COUNT(*) FROM combat_sessions s JOIN combat_participants p ON p.combat_id = s.id AND p.character_id = ? AND p.kind = 'character'
              WHERE s.status IN ('active', 'paused')",
            [$this->charId],
        );
    }

    /** @return array<string, mixed>|null */
    private function combatRow(): ?array
    {
        return self::connection()->one('SELECT status, combat_ref, return_map, return_x, return_y FROM character_combat_state WHERE character_id = ?', [$this->charId]);
    }

    /** @return array{map: string, x: float, y: float} */
    private function position(): array
    {
        $row = self::connection()->one('SELECT map_key, x, y FROM character_positions WHERE character_id = ?', [$this->charId]);
        self::assertNotNull($row);
        return ['map' => (string) $row['map_key'], 'x' => (float) $row['x'], 'y' => (float) $row['y']];
    }

    private function tally(string $test, string $outcome): void
    {
        self::$stats[$test][$outcome] = (self::$stats[$test][$outcome] ?? 0) + 1;
    }

    /** Globaler InnoDB-Zähler (nur für den Bericht: Deadlocks, Sperrwartezeiten). */
    private static function innodbCounter(string $name): int
    {
        return (int) self::connection()->scalar('SELECT VARIABLE_VALUE FROM information_schema.GLOBAL_STATUS WHERE VARIABLE_NAME = ?', [strtoupper($name)]);
    }

    private static function uuid(): string
    {
        $b = random_bytes(16);
        $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
        $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
    }

    private static function copyTree(string $from, string $to): void
    {
        if (!is_dir($to)) {
            mkdir($to, 0777, true);
        }
        foreach (scandir($from) ?: [] as $entry) {
            if ($entry === '.' || $entry === '..') {
                continue;
            }
            is_dir("{$from}/{$entry}") ? self::copyTree("{$from}/{$entry}", "{$to}/{$entry}") : copy("{$from}/{$entry}", "{$to}/{$entry}");
        }
    }

    private static function removeTree(string $dir): void
    {
        foreach (scandir($dir) ?: [] as $entry) {
            if ($entry === '.' || $entry === '..') {
                continue;
            }
            is_dir("{$dir}/{$entry}") ? self::removeTree("{$dir}/{$entry}") : unlink("{$dir}/{$entry}");
        }
        rmdir($dir);
    }
}
