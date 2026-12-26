<?php

declare(strict_types=1);

namespace Arcantis\Tests\Concurrency;

use Arcantis\Domain\Combat\CombatRecovery;
use Arcantis\Domain\World\ContentRepository;
use Arcantis\Tests\Integration\DbTestCase;
use Arcantis\Tests\Support\CombatFixture;
use Arcantis\Tests\Support\FakeClock;

/**
 * HTTP-Wettlauftests mit mehreren PHP-Arbeitsprozessen (M3-B Task 12, Spec §6.1, §14.4).
 *
 * Aufbau: setUpBeforeClass startet über tests/Concurrency/http-server.sh einen eingebauten PHP-Server mit
 * PHP_CLI_SERVER_WORKERS=4 (vier Arbeitsprozesse, je Anfrage eine eigene App mit eigener Datenbankverbindung, also
 * der echte Produktionspfad: Router → CSRF → Sitzung → CombatController/WorldController → Dienste, inklusive des
 * Kampf-Recovery-Hakens in WorldService::lockWorld). Konfiguration in einem Temp-Verzeichnis außerhalb des Repositorys
 * (app.env testing → X-Arcantis-Test-Seed gilt), Testdatenbank wie DbTestCase. Der Server läuft in eigener
 * Prozessgruppe (setsid) und wird in tearDownAfterClass sowie zusätzlich per register_shutdown_function beendet
 * (auch bei Fehlern im Aufbau).
 *
 * Rennen (sendBarrier, Fix-Runde 1): je Anfrage eine eigene TCP-Verbindung, Anfrage bis auf das letzte Byte gesendet;
 * Verbindungen, die ein schon belegter Arbeitsprozess angenommen hat (pid laut Server-Log), werden unvollständig verworfen
 * und neu aufgebaut, bis jede Anfrage einen eigenen Prozess hat; dann gehen die letzten Bytes zugleich hinaus. Jedes
 * Szenario prüft am Ende (assertOverlap): alle 20 Rennen liefen in verschiedenen Prozessen gleichzeitig, und – wenn der
 * Zähler verfügbar ist – Innodb_row_lock_waits > 0 über die 20 Rennen (die Transaktionen überlappten auch in der
 * Datenbank). Start + Portal/Sync geben die Weltanfrage reihum 0–4,5 ms später frei, weil der Kampfbeginn vor seiner
 * ersten Sperre länger braucht (sonst gewinnt die Weltanfrage immer, ohne Sperrüberlappung).
 * Jedes Szenario läuft 20-mal. Nach jedem Rennen prüft der Test die Datenbank: höchstens ein aktiver Kampf je Charakter,
 * Kampfzeile ↔ Sitzung widerspruchsfrei, Position = erwartete Position, combat_rewards/Journal/Meilenstein höchstens
 * einmal, und jede Antwort hat einen Status aus der für das Szenario erlaubten Menge (nie 500 – ein nicht wiederholter
 * Deadlock 1213 würde als 500 auffallen; Database::transaction wiederholt 1213/1205 bis zu 3-mal). Zähler portabel über
 * `SHOW GLOBAL STATUS` (MariaDB und MySQL 8; Innodb_deadlocks gibt es unter MySQL 8 nicht → im Bericht null).
 * Bericht der Verteilungen und Zähler mit ARCANTIS_RACE_REPORT=1.
 *
 * Testaufbau ohne HTTP (dokumentiert, nur Testvorbereitung): Konten/Figuren legt CombatFixture::player() in diesem
 * Prozess an (Registrierung, Figur, Stufe/Zauber/Meilensteine per SQL). Zurücksetzen von Position und
 * Bewegungsguthaben zwischen zwei Wiederholungen erfolgt per SQL (wie ConcurrencyTest), ebenso das Leeren von
 * rate_limits vor jeder Wiederholung (statt eigener Konten je Wiederholung). In den Standard-Siegszenarien werden vier
 * Figuren wiederverwendet und vor jeder Vierergruppe per SQL auf Stufe/EP/Zauber/Meilensteine des Szenarios
 * zurückgesetzt, Abklingzeiten gelöscht (resetProgress); die Boss-Szenarien nehmen je Wiederholung eine FRISCHE Figur
 * (echter Erstsieg). Kämpfe selbst werden ausschließlich über HTTP geführt, kein Schreiben in den Kampfzustand.
 *
 * „Nächste Aktion gewinnt“: Ein Probelauf über HTTP spielt einen Kampf mit festem Testseed und einer festen, einfachen
 * Strategie bis zum Sieg und merkt sich Zahl n der Aktionen und den Verlauf der Lebenspunkte. Für jede Wiederholung
 * spielt eine Figur mit gleichem Stand und demselben Seed die ersten n−1 Aktionen nach (die Engine ist bei gleichem
 * Seed, Deck und gleichen Aktionen deterministisch; der Test prüft Runde, Status und Lebenspunkte nach jeder Aktion
 * gegen den Probelauf) – die n-te Aktion ist dann garantiert die Siegaktion und wird parallel gesendet. Vier Figuren
 * werden dabei im Gleichschritt vorbereitet (je Schritt vier Anfragen verschiedener Figuren gleichzeitig), dann folgen
 * ihre vier Rennen nacheinander – so bleibt jede Vorbereitung weit innerhalb der 30-s-Frist.
 *
 * Testinhalte: Kopie von CombatFixture::contentRoot() (Spawns test_<gegner> ohne Abklingzeit an dummy_nw) plus Puppe
 * race_gate (12/4, 1,5 Kacheln vor dem Arenator – wie ConcurrencyTest), damit Kampfbeginn und Portal aus derselben
 * Position möglich sind. Der Boss läuft mit den echten Inhalten: Seit dem Balancing (Task 13, BALANCING.md §9) ist
 * er auf Stufe 3 gewinnbar, die Probeläufe finden einen Sieg-Seed; die frühere Schadensteilung der Testkopie (Ruling 38)
 * ist entfallen. Die Wettlaufeigenschaften (Sperren, Idempotenz, Belohnung genau einmal) hängen nicht von den
 * Schadenswerten ab.
 */
final class HttpRaceTest extends DbTestCase
{
    private const REPETITIONS = 20;
    private const ARENA = 'arcantis.arena';
    private const ORIGIN = 'http://arcantis.test';
    private const MAX_ROUNDS = 40;
    private const AT_SPAWNS = ['map' => self::ARENA, 'x' => 7.5, 'y' => 6.5];
    private const AT_GATE = ['map' => self::ARENA, 'x' => 12.0, 'y' => 2.5];
    /** Standardgegner mit Gold (Journalzeile) für die Sieg-Szenarien: Stufe-1-Inferno gegen den Verzauberten Besen. */
    private const PVE = ['school' => 'inferno', 'level' => 1, 'spells' => ['inferno.glutfunke'], 'milestones' => [], 'enemy' => 'enchanted_broom', 'seedHint' => '1'];
    /** Boss mit Stufe 3 (Voraussetzung Meilenstein tutorial.combat), Deck aus Schul-, Partner- und Tutorialzaubern. */
    private const BOSS = ['school' => 'inferno', 'level' => 3, 'spells' => ['inferno.glutfunke', 'inferno.flammensturm', 'inferno.ruf_des_feuerwyrms',
        'frost.kristallschild', 'nature.lebensfunke'], 'milestones' => ['tutorial.combat'], 'enemy' => 'forgotten_guardian', 'seedHint' => '2'];
    /** Figuren, die im Gleichschritt vorbereitet werden (= Arbeitsprozesse des Servers). */
    private const LANES = 4;
    /** Jedes der 20 Rennen je Szenario muss nachweislich in verschiedenen Arbeitsprozessen gleichzeitig laufen. */
    private const MIN_PARALLEL = self::REPETITIONS;
    /** Höchstzahl Verbindungsversuche je Anfrage, bis sie einen eigenen Arbeitsprozess hat (Annahme durch den Kernel zufällig). */
    private const MAX_PLACEMENT_TRIES = 1000;

    private static string $tmp = '';
    /** @var resource|null */
    private static $server = null;
    private static int $serverPid = 0;
    private static string $base = '';
    /** @var array<string, array<string, mixed>> Ausgangsverteilung und Zähler je Szenario (Bericht) */
    private static array $stats = [];
    /** @var array<string, array{seed: string, n: int, trail: list<string>}> Probeläufe je Gegner */
    private static array $brinks = [];
    /** @var array<string, array{races?: int, parallel?: int}> Rennen je Szenario und davon nachweislich parallele */
    private static array $overlap = [];
    /** @var array<string, array{target: string, essence: int, mana: int}>|null */
    private static ?array $spells = null;

    private FakeClock $clock;

    // ------------------------------------------------------------------ Server

    public static function setUpBeforeClass(): void
    {
        parent::setUpBeforeClass();
        self::$tmp = sys_get_temp_dir() . '/arcantis-http-race-' . getmypid() . '-' . bin2hex(random_bytes(3));
        mkdir(self::$tmp, 0700, true);
        register_shutdown_function(static function (): void {
            self::stopServer();
        });
        try {
            exec('cp -r ' . escapeshellarg(CombatFixture::contentRoot()) . ' ' . escapeshellarg(self::$tmp . '/content'), $out, $code);
            self::assertSame(0, $code, 'Inhalte nicht kopierbar');
            self::addRaceGate(self::$tmp . '/content/maps/' . self::ARENA . '.json');
            self::startServer();
        } catch (\Throwable $e) {
            self::stopServer();
            throw $e;
        }
    }

    public static function tearDownAfterClass(): void
    {
        self::stopServer();
        if (getenv('ARCANTIS_RACE_REPORT') === '1') {
            fwrite(STDERR, "\n" . json_encode(self::$stats, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . "\n");
        }
    }

    private static function startServer(): void
    {
        $env = ['PATH' => (string) getenv('PATH'), 'PHP_BINARY' => PHP_BINARY];
        foreach (['HOST', 'NAME', 'USER', 'PASSWORD'] as $k) {
            $env['ARCANTIS_TEST_DB_' . $k] = (string) getenv('ARCANTIS_TEST_DB_' . $k);
        }
        // setsid: eigene Prozessgruppe (Hauptprozess + 4 Arbeiter), die stopServer() als Ganzes beendet.
        $cmd = ['setsid', __DIR__ . '/http-server.sh', self::$tmp . '/content', self::$tmp];
        $proc = proc_open($cmd, [0 => ['file', '/dev/null', 'r'], 1 => ['pipe', 'w'], 2 => ['file', self::$tmp . '/server.log', 'a']], $pipes, null, $env);
        self::assertIsResource($proc, 'Server nicht startbar');
        self::$server = $proc;
        self::$serverPid = (int) proc_get_status($proc)['pid'];
        $line = (string) fgets($pipes[1]);
        fclose($pipes[1]);
        self::assertMatchesRegularExpression('/^port=\d+$/', trim($line), 'Keine Portangabe: ' . self::serverLog());
        self::$base = 'http://127.0.0.1:' . substr(trim($line), 5);
        $deadline = microtime(true) + 10;
        do {
            usleep(50000);
            $ch = curl_init(self::$base . '/api/v1/status');
            curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 2, CURLOPT_PROXY => '', CURLOPT_NOPROXY => '*']);
            $ok = curl_exec($ch) !== false && curl_getinfo($ch, CURLINFO_RESPONSE_CODE) === 200;
            curl_close($ch);
        } while (!$ok && microtime(true) < $deadline);
        self::assertTrue($ok, 'Server antwortet nicht: ' . self::serverLog());
    }

    private static function stopServer(): void
    {
        if (self::$serverPid > 0) {
            posix_kill(-self::$serverPid, SIGTERM);
            $until = microtime(true) + 3;
            while (posix_kill(-self::$serverPid, 0) && microtime(true) < $until) {
                usleep(20000);
            }
            if (posix_kill(-self::$serverPid, 0)) {
                posix_kill(-self::$serverPid, SIGKILL);
            }
            self::$serverPid = 0;
        }
        if (is_resource(self::$server)) {
            proc_close(self::$server);
            self::$server = null;
        }
        if (self::$tmp !== '' && is_dir(self::$tmp)) {
            exec('rm -rf ' . escapeshellarg(self::$tmp));
        }
    }

    private static function serverLog(): string
    {
        $file = self::$tmp . '/server.log';
        return is_file($file) ? substr((string) file_get_contents($file), -4000) : '';
    }

    private static function addRaceGate(string $file): void
    {
        $map = json_decode((string) file_get_contents($file), true, 512, JSON_THROW_ON_ERROR);
        foreach ($map['layers'] as &$layer) {
            if (($layer['type'] ?? '') === 'objectgroup' && $layer['name'] === 'objects') {
                $layer['objects'][] = ['id' => 9900, 'name' => 'race_gate', 'type' => 'enemy_spawn', 'x' => 384, 'y' => 128,
                    'width' => 0, 'height' => 0, 'rotation' => 0, 'visible' => true, 'point' => true, 'properties' => [
                        ['name' => 'enemyKey', 'type' => 'string', 'value' => 'training_dummy'],
                        ['name' => 'zoneKey', 'type' => 'string', 'value' => 'arena.training'],
                        ['name' => 'cooldownSeconds', 'type' => 'int', 'value' => 0],
                    ]];
            }
        }
        unset($layer);
        file_put_contents($file, json_encode($map, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE));
    }

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = new FakeClock();
    }

    // ------------------------------------------------------------------ Szenarien: Kampfbeginn

    /** Kampfbeginn (race_gate) gegen Portalsprung aus derselben Position: genau ein Ausgang. */
    public function testStartVsPortal(): void
    {
        $p = $this->player('frost', 1, ['frost.eissplitter']);
        for ($i = 0; $i < self::REPETITIONS; $i++) {
            $this->resetPosition($p['char'], self::AT_GATE);
            $deadlocks = $this->counters();
            [$start, $portal] = $this->race($p, [
                $this->startRequest('race_gate', (string) ($i + 1)),
                ['POST', '/api/v1/world/portal', ['portal' => 'to_plaza', 'map' => self::ARENA, 'dir' => 's'], []],
            ], [[201, 409], [200, 409]], [0, self::worldOffsetMs($i)]);
            $this->tallyCounters(__FUNCTION__, $deadlocks);
            self::assertTrue(($start['status'] === 201) xor ($portal['status'] === 200), self::dump([$start, $portal]));
            if ($start['status'] === 201) {
                self::assertSame('in_combat', $portal['code'], self::dump([$portal]));
                $this->assertConsistent($p['char'], self::AT_GATE, 1);
                $this->flee($p, $start['data']);
                $this->tally(__FUNCTION__, 'Kampf (Portal 409 in_combat)');
            } else {
                self::assertSame('wrong_map', $start['code'], self::dump([$start]));
                $this->assertConsistent($p['char'], null, 0);
                self::assertSame('arcantis.plaza', $this->position($p['char'])['map']);
                $this->tally(__FUNCTION__, 'Portal (Kampf 409 wrong_map)');
            }
            $this->assertConsistent($p['char'], null, 0);
        }
        $this->assertOverlap(__FUNCTION__, true);
    }

    /** Vier gleichzeitige Kampfbeginne mit verschiedenen Schlüsseln: genau einer 201, die anderen 409 in_combat. */
    public function testStartVsStart(): void
    {
        $p = $this->player('frost', 1, ['frost.eissplitter']);
        for ($i = 0; $i < self::REPETITIONS; $i++) {
            $this->resetPosition($p['char'], self::AT_SPAWNS);
            $before = $this->sessionsOf($p['char']);
            $deadlocks = $this->counters();
            $results = $this->race($p, array_fill(0, 4, $this->startRequest('dummy_nw', '1')), array_fill(0, 4, [201, 409]));
            $this->tallyCounters(__FUNCTION__, $deadlocks);
            $won = array_values(array_filter($results, static fn (array $r): bool => $r['status'] === 201));
            self::assertCount(1, $won, self::dump($results));
            foreach ($results as $r) {
                if ($r['status'] === 409) {
                    self::assertSame('in_combat', $r['code'], self::dump([$r]));
                }
            }
            $this->assertConsistent($p['char'], self::AT_SPAWNS, 1);
            self::assertSame($before + 1, $this->sessionsOf($p['char']), 'genau eine Sitzung angelegt');
            $this->flee($p, $won[0]['data']);
            $this->assertConsistent($p['char'], self::AT_SPAWNS, 0);
            $this->tally(__FUNCTION__, '1× 201, 3× 409 in_combat');
        }
        $this->assertOverlap(__FUNCTION__, true);
    }

    /** Kampfbeginn (dummy_nw) gegen Sync, der die Figur aus der Reichweite bewegt: genau ein Ausgang. */
    public function testStartVsSync(): void
    {
        $p = $this->player('frost', 1, ['frost.eissplitter']);
        $moved = ['map' => self::ARENA, 'x' => 10.5, 'y' => 6.5];
        for ($i = 0; $i < self::REPETITIONS; $i++) {
            $this->resetPosition($p['char'], self::AT_SPAWNS);
            $deadlocks = $this->counters();
            [$start, $sync] = $this->race($p, [
                $this->startRequest('dummy_nw', '1'),
                ['POST', '/api/v1/world/sync', ['map' => self::ARENA, 'path' => [[10.5, 6.5]], 'dir' => 'e'], []],
            ], [[201, 409], [200, 409]], [0, self::worldOffsetMs($i)]);
            $this->tallyCounters(__FUNCTION__, $deadlocks);
            self::assertTrue(($start['status'] === 201) xor ($sync['status'] === 200), self::dump([$start, $sync]));
            if ($start['status'] === 201) {
                self::assertSame('in_combat', $sync['code'], self::dump([$sync]));
                $this->assertConsistent($p['char'], self::AT_SPAWNS, 1);
                $this->flee($p, $start['data']);
                $this->assertConsistent($p['char'], self::AT_SPAWNS, 0);
                $this->tally(__FUNCTION__, 'Kampf (Sync 409 in_combat)');
            } else {
                self::assertSame('too_far', $start['code'], self::dump([$start]));
                $this->assertConsistent($p['char'], $moved, 0);
                $this->tally(__FUNCTION__, 'Bewegung (Kampf 409 too_far)');
            }
            // Eine im Kampf abgelehnte Bewegung ist kein Verstoß.
            self::assertSame(0, (int) $this->db()->scalar('SELECT COUNT(*) FROM anti_cheat_events WHERE character_id = ?', [$p['char']]));
        }
        $this->assertOverlap(__FUNCTION__, true);
    }

    // ------------------------------------------------------------------ Szenarien: Aktionen

    /** Zwei Aktionen derselben Runde mit verschiedenen Schlüsseln: genau eine gilt, die andere 409 stale_state mit Zustand. */
    public function testActionVsAction(): void
    {
        $p = $this->player('frost', 1, ['frost.eissplitter']);
        for ($i = 0; $i < self::REPETITIONS; $i++) {
            $this->resetPosition($p['char'], self::AT_SPAWNS);
            $view = $this->expect(201, $this->send($p, [$this->startRequest('test_training_dummy', (string) ($i + 1))])[0])['data'];
            $hand = array_column($view['you']['hand'], 'id');
            self::assertGreaterThanOrEqual(2, count($hand));
            $a = $this->actionRequest($view, ['action' => 'cast', 'cardInstance' => $hand[0], 'targetSlot' => 1]);
            $b = $this->actionRequest($view, ['action' => 'cast', 'cardInstance' => $hand[1], 'targetSlot' => 1]);
            $deadlocks = $this->counters();
            $results = $this->race($p, [$a, $b], [[200, 409], [200, 409]]);
            $this->tallyCounters(__FUNCTION__, $deadlocks);
            $ok = array_values(array_filter($results, static fn (array $r): bool => $r['status'] === 200));
            $stale = array_values(array_filter($results, static fn (array $r): bool => $r['status'] === 409));
            self::assertCount(1, $ok, self::dump($results));
            self::assertCount(1, $stale, self::dump($results));
            self::assertSame('stale_state', $stale[0]['code'], self::dump($results));
            // Die 409 trägt den aktuellen Zustand (nach der geltenden Aktion).
            self::assertSame($ok[0]['data']['stateVersion'], $stale[0]['details']['state']['stateVersion'] ?? null, self::dump($results));
            $combatId = $this->combatId($view['combatRef']);
            self::assertSame(1, (int) $this->db()->scalar("SELECT COUNT(*) FROM combat_actions WHERE combat_id = ? AND round = ? AND slot = 0 AND source = 'player'",
                [$combatId, $view['round']]), 'genau eine Spieleraktion in Runde ' . $view['round']);
            $played = (string) $this->db()->scalar('SELECT card_instance FROM combat_actions WHERE combat_id = ? AND round = ? AND slot = 0', [$combatId, $view['round']]);
            $handAfter = array_column($ok[0]['data']['you']['hand'], 'id');
            self::assertNotContains($played, $handAfter, 'gespielte Karte liegt noch auf der Hand');
            $other = $played === $hand[0] ? $hand[1] : $hand[0];
            self::assertContains($other, $handAfter, 'die abgelehnte Karte wurde nicht gespielt');
            $this->assertConsistent($p['char'], self::AT_SPAWNS, 1);
            $this->tally(__FUNCTION__, ($played === $hand[0] ? 'Karte A' : 'Karte B') . ' gilt, andere 409 stale_state');
            $this->flee($p, $ok[0]['data']);
            $this->assertConsistent($p['char'], self::AT_SPAWNS, 0);
        }
        $this->assertOverlap(__FUNCTION__, true);
    }

    /** Siegaktion gegen Flucht (verschiedene Schlüssel): genau eines gilt; Belohnung nur beim Sieg und dann genau einmal. */
    public function testVictoryVsFlee(): void
    {
        $lanes = $this->pvePlayers();
        for ($g = 0; $g < self::REPETITIONS; $g += self::LANES) {
            foreach ($this->brinks(self::PVE, $lanes) as [$p, $view, $winning]) {
                $deadlocks = $this->counters();
                [$win, $flee] = $this->race($p, [
                    $this->actionRequest($view, $winning),
                    ['POST', '/api/v1/combat/flee', ['combatRef' => $view['combatRef'], 'expectedVersion' => $view['stateVersion']], []],
                ], [[200, 409], [200, 409]]);
                $this->tallyCounters(__FUNCTION__, $deadlocks);
                self::assertTrue(($win['status'] === 200) xor ($flee['status'] === 200), self::dump([$win, $flee]));
                $status = (string) $this->db()->scalar('SELECT status FROM combat_sessions WHERE ref = ?', [$view['combatRef']]);
                if ($win['status'] === 200) {
                    self::assertSame('victory', $win['data']['status'], self::dump([$win]));
                    self::assertSame('not_in_combat', $flee['code'], self::dump([$flee]));
                    self::assertSame('victory', $status);
                    $this->assertRewards($p['char'], $view['combatRef'], 1);
                    $this->tally(__FUNCTION__, 'Sieg (Flucht 409 not_in_combat)');
                } else {
                    self::assertSame('fled', $flee['data']['status'] ?? null, self::dump([$flee]));
                    self::assertSame('not_in_combat', $win['code'], self::dump([$win]));
                    self::assertSame('fled', $status);
                    $this->assertRewards($p['char'], $view['combatRef'], 0);
                    $this->tally(__FUNCTION__, 'Flucht (Siegaktion 409 not_in_combat)');
                }
                $this->assertConsistent($p['char'], self::AT_SPAWNS, 0);
            }
        }
        $this->assertOverlap(__FUNCTION__, true);
    }

    /** Zwei gleichzeitige Siegaktionen mit DEMSELBEN Schlüssel: eine Wirkung, die zweite Antwort ist die gespeicherte. */
    public function testVictorySameKeyTwice(): void
    {
        $lanes = $this->pvePlayers();
        for ($g = 0; $g < self::REPETITIONS; $g += self::LANES) {
            foreach ($this->brinks(self::PVE, $lanes) as [$p, $view, $winning]) {
                $req = $this->actionRequest($view, $winning);
                $req[3]['Idempotency-Key'] = self::uuid();
                $deadlocks = $this->counters();
                $results = $this->race($p, [$req, $req], [[200], [200]]);
                $this->tallyCounters(__FUNCTION__, $deadlocks);
                self::assertSame('victory', $results[0]['data']['status'], self::dump($results));
                self::assertEquals($results[0]['data'], $results[1]['data'], 'Wiederholung liefert dieselbe Antwort');
                $this->assertRewards($p['char'], $view['combatRef'], 1);
                self::assertSame(1, (int) $this->db()->scalar('SELECT COUNT(*) FROM combat_idempotency WHERE character_id = ? AND idem_key = ?', [$p['char'], $req[3]['Idempotency-Key']]));
                $this->assertConsistent($p['char'], self::AT_SPAWNS, 0);
                $this->tally(__FUNCTION__, '2× 200, identische Antwort, 1 Belohnung');
            }
        }
        $this->assertOverlap(__FUNCTION__, true);
    }

    /**
     * Siegaktion gegen den Start eines ZWEITEN Kampfes derselben Figur (anderer Spawn): Entweder ist der erste Kampf noch
     * aktiv (Start 409 in_combat) oder schon gewonnen (Start 201, neuer Kampf). Nie zwei aktive Kämpfe, Belohnung genau einmal.
     */
    public function testVictoryVsSecondStart(): void
    {
        $lanes = $this->pvePlayers();
        for ($g = 0; $g < self::REPETITIONS; $g += self::LANES) {
            foreach ($this->brinks(self::PVE, $lanes) as [$p, $view, $winning]) {
                $deadlocks = $this->counters();
                [$win, $start] = $this->race($p, [$this->actionRequest($view, $winning), $this->startRequest('test_training_dummy', '7')], [[200], [201, 409]]);
                $this->tallyCounters(__FUNCTION__, $deadlocks);
                self::assertSame('victory', $win['data']['status'], self::dump([$win]));
                $this->assertRewards($p['char'], $view['combatRef'], 1);
                if ($start['status'] === 201) {
                    $this->assertConsistent($p['char'], self::AT_SPAWNS, 1);
                    $this->flee($p, $start['data']);
                    $this->tally(__FUNCTION__, 'Sieg, dann zweiter Kampf 201');
                } else {
                    self::assertSame('in_combat', $start['code'], self::dump([$start]));
                    $this->tally(__FUNCTION__, 'Sieg, zweiter Start 409 in_combat');
                }
                $this->assertConsistent($p['char'], self::AT_SPAWNS, 0);
            }
        }
        $this->assertOverlap(__FUNCTION__, true);
    }

    /**
     * Boss-Erstsieg (Ruling 37): In einem Bosskampf kurz vor dem Sieg gehen zwei Siegaktionen mit VERSCHIEDENEN Schlüsseln
     * parallel hinaus – genau eine gilt, die andere 409 not_in_combat (Kampf schon entschieden).
     * Je Wiederholung eine frische Figur (echter Erstsieg). Meilenstein boss.forgotten_guardian.first, combat_rewards und
     * Journalzeile genau einmal.
     */
    public function testBossFirstVictoryDifferentKeys(): void
    {
        for ($g = 0; $g < self::REPETITIONS; $g += self::LANES) {
            foreach ($this->brinks(self::BOSS, $this->bossPlayers()) as [$p, $view, $winning]) {
                $deadlocks = $this->counters();
                $results = $this->race($p, [$this->actionRequest($view, $winning), $this->actionRequest($view, $winning)], [[200, 409], [200, 409]]);
                $this->tallyCounters(__FUNCTION__, $deadlocks);
                $ok = array_values(array_filter($results, static fn (array $r): bool => $r['status'] === 200));
                $lost = array_values(array_filter($results, static fn (array $r): bool => $r['status'] === 409));
                self::assertCount(1, $ok, self::dump($results));
                self::assertSame('victory', $ok[0]['data']['status'], self::dump($results));
                self::assertContains('boss.forgotten_guardian.first', $ok[0]['data']['rewards']['milestones'] ?? [], self::dump($ok));
                self::assertSame('not_in_combat', $lost[0]['code'], self::dump($results));
                $this->assertBossOnce($p['char'], $view['combatRef']);
                $this->assertConsistent($p['char'], self::AT_SPAWNS, 0);
                $this->tally(__FUNCTION__, 'Sieg + 409 ' . $lost[0]['code']);
            }
        }
        $this->assertOverlap(__FUNCTION__, true);
    }

    /** Boss-Erstsieg mit DEMSELBEN Schlüssel zweimal parallel: eine Wirkung, die zweite Antwort ist die gespeicherte. */
    public function testBossFirstVictorySameKey(): void
    {
        for ($g = 0; $g < self::REPETITIONS; $g += self::LANES) {
            foreach ($this->brinks(self::BOSS, $this->bossPlayers()) as [$p, $view, $winning]) {
                $req = $this->actionRequest($view, $winning);
                $req[3]['Idempotency-Key'] = self::uuid();
                $deadlocks = $this->counters();
                $results = $this->race($p, [$req, $req], [[200], [200]]);
                $this->tallyCounters(__FUNCTION__, $deadlocks);
                self::assertSame('victory', $results[0]['data']['status'], self::dump($results));
                self::assertContains('boss.forgotten_guardian.first', $results[0]['data']['rewards']['milestones'] ?? [], self::dump($results));
                self::assertEquals($results[0]['data'], $results[1]['data'], 'Wiederholung liefert dieselbe Antwort');
                $this->assertBossOnce($p['char'], $view['combatRef']);
                $this->assertConsistent($p['char'], self::AT_SPAWNS, 0);
                $this->tally(__FUNCTION__, '2× 200, identische Antwort');
            }
        }
        $this->assertOverlap(__FUNCTION__, true);
    }

    // ------------------------------------------------------------------ Szenario: ausstehende Belohnung (M3-C Task 3, E1)

    /**
     * Ein vom Cron gewonnener Kampf (reward_pending = 1) und zwei gleichzeitige eigene Anfragen des Spielers – eine
     * schreibende Weltanfrage (Sync ohne Wegpunkte) und ein Kampfbeginn an der Puppe (ohne Abklingzeit): genau eine der
     * beiden zahlt aus und trägt `rewardsGranted`, combat_rewards und Journal genau einmal, die Markierung ist danach 0.
     * Startet der Kampf zuerst, antwortet die Welt 409 in_combat (und vergibt nichts); sonst vergibt die Welt und der
     * Kampfbeginn findet nichts mehr.
     *
     * Testaufbau ohne HTTP-Server (Ausnahme von der Regel „Kämpfe nur über HTTP“, nur Vorbereitung): Der Besenkampf
     * läuft über CombatFixture (echte App im Testprozess mit FakeClock), sein Gegner bekommt per SQL 1 LP und Gift, die
     * Uhr springt 1 h vor und CombatRecovery::sweep (der echte cron-Pfad) entscheidet den Sieg – genau der Zustand, den
     * cron:run in Produktion hinterlässt. Das Rennen selbst geht über den HTTP-Server.
     */
    public function testPendingRewardIsGrantedOnceUnderRace(): void
    {
        $fx = new CombatFixture(self::connection(), $this->clock);
        $char = $fx->player('inferno', 1, ['inferno.glutfunke']);
        $p = ['sid' => $fx->sessionId(), 'char' => $char];
        $recovery = new CombatRecovery(self::connection(), $this->clock, $fx->app->crypto, new ContentRepository(CombatFixture::contentRoot()));
        $granted = 0;
        for ($i = 0; $i < self::REPETITIONS; $i++) {
            $this->resetPosition($char, self::AT_SPAWNS);
            $this->clock->advance(61); // Abklingzeit des Besens nach dem Cron-Sieg der vorigen Wiederholung (60 s, Fixture-Uhr)
            $ref = (string) $fx->startFight('enchanted_broom', (string) ($i + 1))['combatRef'];
            $row = $this->db()->one('SELECT id, state FROM combat_sessions WHERE ref = ?', [$ref]);
            self::assertNotNull($row);
            $state = json_decode((string) $row['state'], true, 512, JSON_THROW_ON_ERROR);
            $state['participants'][1]['hp'] = 1;
            $state['participants'][1]['statuses'][] = ['key' => 'poison', 'turns' => 3, 'stacks' => 1, 'sourceSlot' => 0, 'order' => 900,
                'value' => 50, 'school' => null, 'ticks' => 0];
            $this->db()->run('UPDATE combat_sessions SET state = ? WHERE id = ?', [json_encode($state, JSON_THROW_ON_ERROR), $row['id']]);
            $this->clock->advance(3600);
            $recovery->sweep();
            self::assertSame(['victory', 1], [(string) $this->db()->scalar('SELECT status FROM combat_sessions WHERE ref = ?', [$ref]),
                (int) $this->db()->scalar('SELECT reward_pending FROM combat_sessions WHERE ref = ?', [$ref])]);
            $this->assertRewards($char, $ref, 0);
            $this->resetPosition($char, self::AT_SPAWNS);

            $deadlocks = $this->counters();
            [$sync, $start] = $this->race($p, [
                ['POST', '/api/v1/world/sync', ['map' => self::ARENA, 'path' => [], 'dir' => 's'], []],
                $this->startRequest('test_training_dummy', (string) ($i + 1)),
            ], [[200, 409], [201]], [self::worldOffsetMs($i), 0]);
            $this->tallyCounters(__FUNCTION__, $deadlocks);
            $carriers = array_values(array_filter([$sync, $start], static fn (array $r): bool => is_array($r['data']['rewardsGranted'] ?? null)));
            self::assertCount(1, $carriers, 'genau eine Antwort trägt rewardsGranted: ' . self::dump([$sync, $start]));
            self::assertSame([$ref], $carriers[0]['data']['rewardsGranted']['combatRefs'], self::dump($carriers));
            self::assertSame([30, 6], [$carriers[0]['data']['rewardsGranted']['xp'], $carriers[0]['data']['rewardsGranted']['gold']]);
            if ($sync['status'] === 409) {
                self::assertSame('in_combat', $sync['code'], self::dump([$sync]));
                self::assertSame($start, $carriers[0]);
                $this->tally(__FUNCTION__, 'Kampfbeginn vergibt (Welt 409 in_combat)');
            } else {
                $this->tally(__FUNCTION__, $carriers[0] === $sync ? 'Welt vergibt (Kampf 201)' : 'Kampfbeginn vergibt (Welt 200)');
            }
            $this->assertRewards($char, $ref, 1);
            self::assertSame(0, (int) $this->db()->scalar('SELECT reward_pending FROM combat_sessions WHERE ref = ?', [$ref]));
            $granted++;
            $this->flee($p, $start['data']);
            $this->assertConsistent($char, self::AT_SPAWNS, 0);
        }
        self::assertSame(self::REPETITIONS, (int) $this->db()->scalar('SELECT COUNT(*) FROM combat_rewards WHERE character_id = ?', [$char]));
        self::assertSame(self::REPETITIONS, $granted);
        $this->assertOverlap(__FUNCTION__, true);
    }

    // ------------------------------------------------------------------ „Nächste Aktion gewinnt“

    /**
     * Vier Figuren für die Standard-Siegszenarien, über alle Wiederholungen wiederverwendet (spart Registrierungen).
     * @return list<array{sid: string, char: int}>
     */
    private function pvePlayers(): array
    {
        $out = [];
        for ($i = 0; $i < self::LANES; $i++) {
            $out[] = $this->player(self::PVE['school'], self::PVE['level'], self::PVE['spells'], self::PVE['milestones']);
        }
        return $out;
    }

    /** @return list<array{sid: string, char: int}> je Aufruf frische Figuren (Boss-ERSTsieg) */
    private function bossPlayers(): array
    {
        $out = [];
        for ($i = 0; $i < self::LANES; $i++) {
            $out[] = $this->player(self::BOSS['school'], self::BOSS['level'], self::BOSS['spells'], self::BOSS['milestones']);
        }
        return $out;
    }

    /**
     * Bringt jede Figur aus $players in einen Kampf, in dem die nächste Aktion gewinnt: Start mit dem Seed des Probelaufs,
     * die ersten n−1 Aktionen nachgespielt – alle Figuren im Gleichschritt, je Schritt eine Anfrage je Figur gleichzeitig
     * (verschiedene Figuren, also kein Wettlauf um dieselben Zeilen; spart Laufzeit).
     * Vorher Fortschritt zurücksetzen (nur Testvorbereitung, SQL): Stufe/EP/Zauber/Meilensteine wie $cfg, keine
     * Abklingzeiten, Position an den Spawns, rate_limits leer. Wiederverwendete Figuren behalten Geldbörse und Journal;
     * die Belohnungsprüfung bezieht sich deshalb auf die jeweilige Kampfreferenz.
     * @param array{school: string, level: int, spells: list<string>, milestones: list<string>, enemy: string} $cfg
     * @param list<array{sid: string, char: int}> $players
     * @return list<array{0: array{sid: string, char: int}, 1: array<string, mixed>, 2: array<string, mixed>}> Figur, Zustand, Siegaktion
     */
    private function brinks(array $cfg, array $players): array
    {
        $brink = self::$brinks[$cfg['enemy']] ??= $this->probe($cfg);
        foreach ($players as $p) {
            $this->resetProgress($p['char'], $cfg);
        }
        $views = array_map(fn (array $r): array => $this->expect(201, $r)['data'],
            $this->sendMany(array_map(fn (array $p): array => [$p, $this->startRequest('test_' . $cfg['enemy'], $brink['seed'])], $players)));
        for ($k = 1; $k < $brink['n']; $k++) {
            $results = $this->sendMany(array_map(fn (array $p, array $v): array => [$p, $this->actionRequest($v, $this->choose($v))], $players, $views));
            foreach ($results as $i => $r) {
                $views[$i] = $this->expect(200, $r)['data'];
                self::assertSame($brink['trail'][$k - 1], self::fingerprint($views[$i]), 'Nachspielen weicht vom Probelauf ab (Aktion ' . $k . ')');
            }
        }
        $out = [];
        foreach ($players as $i => $p) {
            self::assertTrue($views[$i]['inCombat'], 'Kampf vor der Siegaktion schon beendet');
            $out[] = [$p, $views[$i], $this->choose($views[$i])];
        }
        return $out;
    }

    /**
     * Probelauf über HTTP: Seeds (zuerst der bekannte Hinweis, dann 1, 2, …) bis die Strategie gewinnt; Ergebnis Seed,
     * Zahl der Aktionen bis einschließlich Siegaktion und Fingerabdruck (Runde, Status, Lebenspunkte) nach jeder Aktion.
     * @param array{school: string, level: int, spells: list<string>, milestones: list<string>, enemy: string, seedHint: string} $cfg
     * @return array{seed: string, n: int, trail: list<string>}
     */
    private function probe(array $cfg): array
    {
        $p = $this->player($cfg['school'], $cfg['level'], $cfg['spells'], $cfg['milestones']);
        foreach (array_unique([$cfg['seedHint'], ...array_map(strval(...), range(1, 40))]) as $seed) {
            $this->resetProgress($p['char'], $cfg);
            $view = $this->expect(201, $this->send($p, [$this->startRequest('test_' . $cfg['enemy'], $seed)])[0])['data'];
            $trail = [];
            for ($k = 0; $k < self::MAX_ROUNDS && $view['inCombat']; $k++) {
                $view = $this->expect(200, $this->send($p, [$this->actionRequest($view, $this->choose($view))])[0])['data'];
                $trail[] = self::fingerprint($view);
            }
            if (($view['status'] ?? null) === 'victory' && count($trail) >= 2) {
                self::$stats['_probe'][$cfg['enemy']] = ['seed' => $seed, 'actions' => count($trail)];
                return ['seed' => $seed, 'n' => count($trail), 'trail' => $trail];
            }
            if ($view['inCombat']) {
                $this->flee($p, $view);
            }
        }
        self::fail('Kein Seed mit Sieg gefunden für ' . $cfg['enemy']);
    }

    /**
     * Feste, einfache Strategie: teuerste bezahlbare Schadenskarte auf den lebenden Gegner mit dem größten Slot (beim
     * Boss also zuerst die Arkanen Kristalle), sonst Aussetzen.
     * @param array<string, mixed> $view
     * @return array<string, mixed>
     */
    private function choose(array $view): array
    {
        $spells = self::spells();
        $target = null;
        $team = null;
        foreach ($view['participants'] as $q) {
            if ($q['slot'] === $view['you']['slot']) {
                $team = $q['team'];
            }
        }
        foreach ($view['participants'] as $q) {
            if ($q['team'] !== $team && !$q['defeated'] && ($target === null || $q['slot'] > $target)) {
                $target = (int) $q['slot'];
            }
        }
        $best = null;
        foreach ($view['you']['hand'] as $card) {
            $s = $spells[$card['spell']];
            if (!in_array($s['target'], ['enemy', 'all_enemies'], true) || $s['essence'] > $view['you']['essence'] || $s['mana'] > $view['you']['mana']) {
                continue;
            }
            if ($best === null || $s['essence'] > $best[1]) {
                $best = [(string) $card['id'], $s['essence']];
            }
        }
        return $best === null || $target === null ? ['action' => 'pass'] : ['action' => 'cast', 'cardInstance' => $best[0], 'targetSlot' => $target];
    }

    /** @param array<string, mixed> $view */
    private static function fingerprint(array $view): string
    {
        return $view['round'] . '|' . $view['status'] . '|' . implode(',', array_map(static fn (array $q): string => $q['slot'] . ':' . $q['hp'], $view['participants']));
    }

    /** @return array<string, array{target: string, essence: int, mana: int}> */
    private static function spells(): array
    {
        if (self::$spells === null) {
            self::$spells = [];
            foreach (glob(ARCANTIS_ROOT . '/content/spells/*.json') ?: [] as $file) {
                foreach (json_decode((string) file_get_contents($file), true, 64, JSON_THROW_ON_ERROR)['spells'] as $s) {
                    self::$spells[$s['key']] = ['target' => (string) $s['target'], 'essence' => (int) $s['cost']['essence'], 'mana' => (int) $s['cost']['mana']];
                }
            }
        }
        return self::$spells;
    }

    // ------------------------------------------------------------------ HTTP

    /**
     * @param list<string> $spells
     * @param list<string> $milestones
     * @return array{sid: string, char: int}
     */
    private function player(string $school, int $level, array $spells, array $milestones = []): array
    {
        $fx = new CombatFixture(self::connection(), $this->clock);
        $char = $fx->player($school, $level, $spells, $milestones);
        return ['sid' => $fx->sessionId(), 'char' => $char];
    }

    /** @return array{0: string, 1: string, 2: array<string, mixed>, 3: array<string, string>} */
    private function startRequest(string $spawn, string $seed): array
    {
        return ['POST', '/api/v1/combat/start', ['spawnKey' => self::ARENA . ':' . $spawn], ['X-Arcantis-Test-Seed' => $seed]];
    }

    /**
     * @param array<string, mixed> $view
     * @param array<string, mixed> $action
     * @return array{0: string, 1: string, 2: array<string, mixed>, 3: array<string, string>}
     */
    private function actionRequest(array $view, array $action): array
    {
        return ['POST', '/api/v1/combat/action', ['combatRef' => $view['combatRef'], 'round' => $view['round'], 'expectedVersion' => $view['stateVersion']] + $action, []];
    }

    /**
     * @param array{sid: string, char: int} $p
     * @param array<string, mixed> $view
     */
    private function flee(array $p, array $view): void
    {
        $r = $this->send($p, [['POST', '/api/v1/combat/flee', ['combatRef' => $view['combatRef'], 'expectedVersion' => $view['stateVersion']], []]])[0];
        $this->expect(200, $r);
        self::assertSame('fled', $r['data']['status'], self::dump([$r]));
    }

    /**
     * Rennen mit Startschranke (sendBarrier), dann Statusprüfung gegen die erlaubten Mengen. Kein 500.
     * Je Rennen wird festgehalten, ob die Anfragen nachweislich parallel liefen (mindestens zwei verschiedene
     * Arbeitsprozesse, siehe sendBarrier); assertOverlap() prüft das am Ende jedes Szenarios.
     * Wiederholungsschutz: rate_limits wird vorher geleert (nur Testvorbereitung).
     * @param array{sid: string, char: int} $p
     * @param list<array{0: string, 1: string, 2: array<string, mixed>, 3: array<string, string>}> $requests
     * @param list<list<int>> $allowed
     * @param list<float> $offsetsMs Versatz der Freigabe je Anfrage (Standard: alle zugleich)
     * @return list<array{status: int, ok: bool, code: ?string, data: mixed, details: mixed, raw: string}>
     */
    private function race(array $p, array $requests, array $allowed, array $offsetsMs = []): array
    {
        $this->db()->run('DELETE FROM rate_limits');
        [$results, $pids] = $this->sendBarrier($p, $requests, $offsetsMs);
        $test = $this->name();
        self::$overlap[$test]['races'] = (self::$overlap[$test]['races'] ?? 0) + 1;
        $distinct = count(array_unique(array_filter($pids, static fn (int $pid): bool => $pid > 0)));
        if ($distinct === count($requests)) {
            self::$overlap[$test]['parallel'] = (self::$overlap[$test]['parallel'] ?? 0) + 1;
        }
        foreach ($results as $i => $r) {
            self::assertContains($r['status'], $allowed[$i], 'Unerwarteter Status in Anfrage ' . $i . ': ' . self::dump($results) . "\nServer:\n" . self::serverLog());
        }
        return $results;
    }

    /**
     * Startschranke auf Client-Seite („last byte sync“) mit Verteilung auf verschiedene Arbeitsprozesse:
     * Für jede Anfrage eine eigene TCP-Verbindung (HTTP/1.0, Connection: close), Anfrage bis auf das letzte Byte senden
     * und im Server-Log nachsehen, welcher Arbeitsprozess die Verbindung angenommen hat („[pid] … 127.0.0.1:<port>
     * Accepted“, die Zeile entsteht beim Annehmen). Hat derselbe Prozess schon eine andere Verbindung dieses Rennens,
     * wird die neue unvollständig geschlossen (der Server verwirft sie ohne Bearbeitung) und neu aufgebaut – ein Prozess
     * bearbeitet seine Anfragen nacheinander, zwei Anfragen im selben Prozess wären kein Wettlauf. Sind alle Anfragen auf
     * verschiedene Prozesse verteilt, gehen die letzten Bytes unmittelbar nacheinander hinaus (optional je Anfrage um
     * $offsetsMs versetzt); erst dann ist eine Anfrage vollständig und ihr Prozess beginnt – alle zugleich.
     * Rückgabe: Antworten und je Anfrage die pid (0 = nach MAX_PLACEMENT_TRIES keine Verteilung gefunden; dann wird
     * trotzdem gesendet und das Rennen gilt nicht als parallel). Nur Testcode, keine Änderung am Server.
     * @param array{sid: string, char: int} $p
     * @param list<array{0: string, 1: string, 2: array<string, mixed>|null, 3: array<string, string>}> $requests
     * @param list<float> $offsetsMs
     * @return array{0: list<array{status: int, ok: bool, code: ?string, data: mixed, details: mixed, raw: string}>, 1: list<int>}
     */
    private function sendBarrier(array $p, array $requests, array $offsetsMs = []): array
    {
        $host = substr(self::$base, strlen('http://'));
        $socks = [];
        $lastBytes = [];
        $pids = [];
        $tries = 0;
        foreach ($requests as $n => [$method, $path, $body, $headers]) {
            if ($method === 'POST' && str_starts_with($path, '/api/v1/combat/') && !isset($headers['Idempotency-Key'])) {
                $headers['Idempotency-Key'] = self::uuid();
            }
            $content = $body === null ? '' : (string) json_encode($body);
            $lines = [$method . ' ' . $path . ' HTTP/1.0', 'Host: ' . $host, 'Connection: close',
                'Content-Type: application/json', 'Origin: ' . self::ORIGIN, 'X-CSRF-Token: ' . self::csrf(), 'User-Agent: phpunit-http-race',
                'Cookie: arc_sid=' . rawurlencode($p['sid']) . '; arc_csrf=' . self::csrf(), 'Content-Length: ' . strlen($content)];
            foreach ($headers as $k => $v) {
                $lines[] = $k . ': ' . $v;
            }
            $raw = implode("\r\n", $lines) . "\r\n\r\n" . $content;
            $slotTries = 0;
            while (true) {
                $tries++;
                $slotTries++;
                $sock = stream_socket_client('tcp://' . $host, $errno, $errstr, 5);
                self::assertIsResource($sock, 'Keine Verbindung zum Testserver: ' . $errstr);
                stream_set_timeout($sock, 30);
                self::assertSame(strlen($raw) - 1, fwrite($sock, substr($raw, 0, -1)));
                $name = (string) stream_socket_get_name($sock, false);
                $pid = self::acceptedBy((int) substr($name, (int) strrpos($name, ':') + 1));
                if ($pid > 0 && !in_array($pid, $pids, true)) {
                    break;
                }
                if ($slotTries >= self::MAX_PLACEMENT_TRIES) {
                    $pid = 0;
                    break;
                }
                fclose($sock); // unvollständige Anfrage: der Server verwirft die Verbindung
            }
            $socks[$n] = $sock;
            $lastBytes[$n] = substr($raw, -1);
            $pids[$n] = $pid;
        }
        // Freigabe: letzte Bytes in Reihenfolge der Versätze.
        $order = array_keys($socks);
        usort($order, static fn (int $a, int $b): int => ($offsetsMs[$a] ?? 0) <=> ($offsetsMs[$b] ?? 0));
        $t0 = microtime(true);
        foreach ($order as $n) {
            $wait = ($offsetsMs[$n] ?? 0) / 1000 - (microtime(true) - $t0);
            if ($wait > 0) {
                usleep((int) ($wait * 1e6));
            }
            fwrite($socks[$n], $lastBytes[$n]);
        }
        $out = [];
        foreach ($socks as $sock) {
            $raw = (string) stream_get_contents($sock);
            fclose($sock);
            $out[] = self::parseResponse($raw);
        }
        self::$stats['_placement_tries'][$this->name()] = (self::$stats['_placement_tries'][$this->name()] ?? 0) + $tries;
        return [$out, array_values($pids)];
    }

    /** Arbeitsprozess, der die Verbindung vom lokalen Port $port angenommen hat (Server-Log), 0 nach 1 s ohne Eintrag. */
    private static function acceptedBy(int $port): int
    {
        $file = self::$tmp . '/server.log';
        $needle = '127.0.0.1:' . $port . ' Accepted';
        $until = microtime(true) + 1.0;
        do {
            clearstatcache(true, $file);
            $size = (int) filesize($file);
            // Nur das Ende lesen (die Zeile ist ganz neu).
            $tail = (string) file_get_contents($file, false, null, max(0, $size - 8192));
            if (preg_match('/^\[(\d+)\] \[[^\]]*\] ' . preg_quote($needle, '/') . '$/m', $tail, $m) === 1) {
                return (int) $m[1];
            }
            usleep(500);
        } while (microtime(true) < $until);
        return 0;
    }

    /** @return array{status: int, ok: bool, code: ?string, data: mixed, details: mixed, raw: string} */
    private static function parseResponse(string $raw): array
    {
        $split = strpos($raw, "\r\n\r\n");
        self::assertNotFalse($split, 'Keine HTTP-Antwort: ' . substr($raw, 0, 300) . "\n" . self::serverLog());
        $head = substr($raw, 0, $split);
        $body = substr($raw, $split + 4);
        self::assertSame(1, preg_match('#^HTTP/1\.[01] (\d{3})#', $head, $sm), 'Statuszeile fehlt: ' . $head);
        if (preg_match('/^transfer-encoding:\s*chunked/mi', $head) === 1) {
            $decoded = '';
            while (($eol = strpos($body, "\r\n")) !== false) {
                $size = (int) hexdec(substr($body, 0, $eol));
                if ($size === 0) {
                    break;
                }
                $decoded .= substr($body, $eol + 2, $size);
                $body = substr($body, $eol + 2 + $size + 2);
            }
            $body = $decoded;
        }
        $json = json_decode($body, true);
        $json = is_array($json) ? $json : [];
        return ['status' => (int) $sm[1], 'ok' => ($json['ok'] ?? false) === true, 'code' => $json['error']['code'] ?? null,
            'data' => $json['data'] ?? null, 'details' => $json['error']['details'] ?? null, 'raw' => $body];
    }

    /**
     * Überlappung je Szenario (Review Fix-Runde 1): Mindestens MIN_PARALLEL der 20 Rennen liefen nachweislich in
     * verschiedenen Arbeitsprozessen gleichzeitig (Startschranke + pid aus dem Server-Log) – unabhängig von
     * Datenbankzählern. Zusätzlich, wenn $lockWaits und der Zähler Innodb_row_lock_waits verfügbar ist: mindestens eine
     * Sperrwartezeit über alle Rennen des Szenarios (die Transaktionen überlappten auch in der Datenbank). Ist der Zähler
     * nicht verfügbar, bleibt der pid-Nachweis (immer geprüft) die Überlappungsprüfung; das wird im Bericht vermerkt.
     */
    private function assertOverlap(string $test, bool $lockWaits): void
    {
        $o = self::$overlap[$test] ?? [];
        self::assertSame(self::REPETITIONS, $o['races'] ?? 0, 'Rennen gezählt');
        self::assertGreaterThanOrEqual(self::MIN_PARALLEL, $o['parallel'] ?? 0,
            'Zu wenige Rennen liefen in verschiedenen Arbeitsprozessen gleichzeitig: ' . json_encode($o));
        $waits = self::$stats['_row_lock_waits'][$test] ?? null;
        if ($lockWaits && is_int($waits)) {
            self::assertGreaterThan(0, $waits, 'Keine Sperrwartezeit – die Transaktionen überlappten nie');
        }
        self::$stats['_parallel_races'][$test] = ($o['parallel'] ?? 0) . '/' . ($o['races'] ?? 0);
    }

    /**
     * Sendet Anfragen gleichzeitig über curl_multi (POST mit frischem Idempotency-Key, falls keiner vorgegeben) – nur für
     * Vorbereitung und Einzelanfragen; Rennen laufen über sendBarrier().
     * @param array{sid: string, char: int} $p
     * @param list<array{0: string, 1: string, 2: array<string, mixed>|null, 3: array<string, string>}> $requests
     * @return list<array{status: int, ok: bool, code: ?string, data: mixed, details: mixed, raw: string}>
     */
    private function send(array $p, array $requests): array
    {
        return $this->sendMany(array_map(static fn (array $r): array => [$p, $r], $requests));
    }

    /**
     * Wie send(), aber jede Anfrage mit eigener Figur (Sitzung).
     * @param list<array{0: array{sid: string, char: int}, 1: array{0: string, 1: string, 2: array<string, mixed>|null, 3: array<string, string>}}> $requests
     * @return list<array{status: int, ok: bool, code: ?string, data: mixed, details: mixed, raw: string}>
     */
    private function sendMany(array $requests): array
    {
        $multi = curl_multi_init();
        $handles = [];
        foreach ($requests as [$p, [$method, $path, $body, $headers]]) {
            if ($method === 'POST' && str_starts_with($path, '/api/v1/combat/') && !isset($headers['Idempotency-Key'])) {
                $headers['Idempotency-Key'] = self::uuid();
            }
            $h = ['Content-Type: application/json', 'Origin: ' . self::ORIGIN, 'X-CSRF-Token: ' . self::csrf(), 'User-Agent: phpunit-http-race',
                'Cookie: arc_sid=' . rawurlencode($p['sid']) . '; arc_csrf=' . self::csrf()];
            foreach ($headers as $k => $v) {
                $h[] = $k . ': ' . $v;
            }
            $ch = curl_init(self::$base . $path);
            curl_setopt_array($ch, [
                CURLOPT_CUSTOMREQUEST => $method, CURLOPT_HTTPHEADER => $h, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30,
                CURLOPT_PROXY => '', CURLOPT_NOPROXY => '*', CURLOPT_FORBID_REUSE => true,
            ]);
            if ($body !== null) {
                curl_setopt($ch, CURLOPT_POSTFIELDS, (string) json_encode($body));
            }
            curl_multi_add_handle($multi, $ch);
            $handles[] = $ch;
        }
        do {
            $status = curl_multi_exec($multi, $running);
            if ($running > 0) {
                curl_multi_select($multi, 0.05);
            }
        } while ($running > 0 && $status === CURLM_OK);
        $out = [];
        foreach ($handles as $ch) {
            $raw = (string) curl_multi_getcontent($ch);
            $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
            self::assertNotSame(0, $code, 'Keine HTTP-Antwort: ' . curl_error($ch) . "\n" . self::serverLog());
            curl_multi_remove_handle($multi, $ch);
            curl_close($ch);
            $json = json_decode($raw, true);
            $json = is_array($json) ? $json : [];
            $out[] = ['status' => $code, 'ok' => ($json['ok'] ?? false) === true, 'code' => $json['error']['code'] ?? null,
                'data' => $json['data'] ?? null, 'details' => $json['error']['details'] ?? null, 'raw' => $raw];
        }
        curl_multi_close($multi);
        return $out;
    }

    /**
     * @param array{status: int, ok: bool, code: ?string, data: mixed, details: mixed, raw: string} $r
     * @return array{status: int, ok: bool, code: ?string, data: mixed, details: mixed, raw: string}
     */
    private function expect(int $status, array $r): array
    {
        self::assertSame($status, $r['status'], self::dump([$r]) . "\nServer:\n" . self::serverLog());
        return $r;
    }

    /** @param list<array<string, mixed>> $results */
    private static function dump(array $results): string
    {
        return implode("\n", array_map(static fn (array $r): string => $r['status'] . ' ' . substr((string) $r['raw'], 0, 600), $results));
    }

    // ------------------------------------------------------------------ Datenbankprüfungen

    /**
     * Invarianten: höchstens ein aktiver Kampf; Kampfzeile ↔ aktive Sitzung widerspruchsfrei ($active 0/1);
     * im Kampf Position = Rückkehrposition; Position = $at (falls angegeben).
     * @param array{map: string, x: float, y: float}|null $at
     */
    private function assertConsistent(int $char, ?array $at, int $active): void
    {
        $db = $this->db();
        $sessions = $db->all(
            "SELECT s.id, s.ref FROM combat_sessions s JOIN combat_participants p ON p.combat_id = s.id AND p.character_id = ? AND p.kind = 'character'
              WHERE s.status IN ('active', 'paused')",
            [$char],
        );
        self::assertCount($active, $sessions, 'aktive Kämpfe');
        $row = $db->one('SELECT status, combat_ref, combat_id, return_map, return_x, return_y FROM character_combat_state WHERE character_id = ?', [$char]);
        self::assertNotNull($row);
        $pos = $this->position($char);
        if ($active === 1) {
            self::assertSame('in_combat', $row['status']);
            self::assertSame((string) $sessions[0]['ref'], (string) $row['combat_ref']);
            self::assertSame((int) $sessions[0]['id'], (int) $row['combat_id']);
            self::assertEquals($pos, ['map' => (string) $row['return_map'], 'x' => (float) $row['return_x'], 'y' => (float) $row['return_y']], 'Position ≠ Rückkehrposition');
        } else {
            self::assertSame('idle', $row['status']);
            self::assertNull($row['combat_ref']);
            self::assertNull($row['return_map']);
        }
        if ($at !== null) {
            self::assertEquals($at, $pos, 'Position');
        }
    }

    /**
     * Belohnung des Kampfes $ref: genau $expected Zeile(n) combat_rewards und Journalzeile(n) `combat:<ref>`; insgesamt
     * Summe Gold in combat_rewards = Summe Journal = Geldbörse (keine Buchung ohne Journal, keine doppelte).
     */
    private function assertRewards(int $char, string $ref, int $expected): void
    {
        $db = $this->db();
        self::assertSame($expected, (int) $db->scalar('SELECT COUNT(*) FROM combat_rewards WHERE combat_id = ?', [$this->combatId($ref)]), 'combat_rewards');
        self::assertSame($expected, (int) $db->scalar('SELECT COUNT(*) FROM character_wallet_ledger WHERE ref = ?', ['combat:' . $ref]), 'Journal');
        $gold = (int) $db->scalar('SELECT COALESCE(SUM(gold), 0) FROM combat_rewards WHERE character_id = ?', [$char]);
        self::assertSame($gold, (int) $db->scalar('SELECT COALESCE(SUM(delta), 0) FROM character_wallet_ledger WHERE character_id = ?', [$char]), 'Gold ≠ Journal');
        self::assertSame($gold, (int) ($db->scalar('SELECT gold FROM character_wallets WHERE character_id = ?', [$char]) ?? 0), 'Geldbörse ≠ Journal');
    }

    /** Frische Figur nach dem Bosssieg: genau eine Belohnung, ein Journaleintrag, ein Meilenstein, ein gewonnener Bosskampf. */
    private function assertBossOnce(int $char, string $ref): void
    {
        $db = $this->db();
        $this->assertRewards($char, $ref, 1);
        self::assertSame(1, (int) $db->scalar('SELECT COUNT(*) FROM combat_rewards WHERE character_id = ?', [$char]));
        self::assertSame(1, (int) $db->scalar('SELECT COUNT(*) FROM character_wallet_ledger WHERE character_id = ?', [$char]));
        self::assertSame(1, (int) $db->scalar("SELECT COUNT(*) FROM character_milestones WHERE character_id = ? AND milestone_key = 'boss.forgotten_guardian.first'", [$char]));
        self::assertSame(1, (int) $db->scalar("SELECT COUNT(*) FROM combat_sessions s JOIN combat_participants p ON p.combat_id = s.id AND p.character_id = ?
            WHERE s.kind = 'boss' AND s.status = 'victory'", [$char]));
    }

    /**
     * Nur Testvorbereitung (SQL): Fortschritt einer wiederverwendeten Figur auf $cfg zurücksetzen – Stufe, EP, Zauber,
     * Meilensteine, keine Abklingzeiten, Position an den Spawns, rate_limits leer. Die Figur ist dabei nie im Kampf.
     * @param array{level: int, spells: list<string>, milestones: list<string>} $cfg
     */
    private function resetProgress(int $char, array $cfg): void
    {
        $db = $this->db();
        $this->resetPosition($char, self::AT_SPAWNS);
        $db->run('UPDATE characters SET level = ?, xp = 0 WHERE id = ?', [$cfg['level'], $char]);
        $db->run('DELETE FROM character_spells WHERE character_id = ?', [$char]);
        foreach ($cfg['spells'] as $spell) {
            $db->run("INSERT INTO character_spells (character_id, spell_key, source, unlocked_at) VALUES (?, ?, 'test', UTC_TIMESTAMP(3))", [$char, $spell]);
        }
        $db->run('DELETE FROM character_milestones WHERE character_id = ?', [$char]);
        foreach ($cfg['milestones'] as $m) {
            $db->run("INSERT INTO character_milestones (character_id, milestone_key, source, created_at) VALUES (?, ?, 'test', UTC_TIMESTAMP(3))", [$char, $m]);
        }
        $db->run('DELETE FROM character_spawn_cooldowns WHERE character_id = ?', [$char]);
    }

    /** @param array{map: string, x: float, y: float} $pos */
    private function resetPosition(int $char, array $pos): void
    {
        $db = $this->db();
        // Nur Testvorbereitung: Position und volles Bewegungsguthaben setzen (Figur ist hier nie im Kampf).
        self::assertSame('idle', $db->scalar('SELECT status FROM character_combat_state WHERE character_id = ?', [$char]));
        $db->run('UPDATE character_positions SET map_key = ?, x = ?, y = ?, move_clock = ? WHERE character_id = ?', [$pos['map'], $pos['x'], $pos['y'], round(microtime(true) - 10, 3), $char]);
        $db->run('UPDATE characters SET map_key = ? WHERE id = ?', [$pos['map'], $char]);
        $db->run('DELETE FROM rate_limits');
    }

    /** @return array{map: string, x: float, y: float} */
    private function position(int $char): array
    {
        $row = $this->db()->one('SELECT map_key, x, y FROM character_positions WHERE character_id = ?', [$char]);
        self::assertNotNull($row);
        return ['map' => (string) $row['map_key'], 'x' => (float) $row['x'], 'y' => (float) $row['y']];
    }

    private function sessionsOf(int $char): int
    {
        return (int) $this->db()->scalar("SELECT COUNT(*) FROM combat_participants WHERE character_id = ? AND kind = 'character'", [$char]);
    }

    private function combatId(string $ref): int
    {
        return (int) $this->db()->scalar('SELECT id FROM combat_sessions WHERE ref = ?', [$ref]);
    }

    private function db(): \Arcantis\Infra\Database
    {
        return self::connection();
    }

    // ------------------------------------------------------------------ Bericht

    /** @return array{0: ?int, 1: ?int} Innodb_deadlocks, Innodb_row_lock_waits (null = auf diesem Server nicht verfügbar) */
    private function counters(): array
    {
        return [self::globalStatus('Innodb_deadlocks'), self::globalStatus('Innodb_row_lock_waits')];
    }

    /**
     * Summiert die Zähler je Szenario; ist ein Zähler nicht verfügbar, steht im Bericht „n/a“ (Wert null).
     * @param array{0: ?int, 1: ?int} $before
     */
    private function tallyCounters(string $test, array $before): void
    {
        [$deadlocks, $waits] = $this->counters();
        foreach (['_deadlocks' => [$before[0], $deadlocks], '_row_lock_waits' => [$before[1], $waits]] as $key => [$from, $to]) {
            $prev = self::$stats[$key][$test] ?? 0;
            self::$stats[$key][$test] = $from === null || $to === null || $prev === null ? null : $prev + $to - $from;
        }
    }

    /**
     * Globaler Statuszähler, portabel für MariaDB und MySQL 8 (`SHOW GLOBAL STATUS LIKE …`; MySQL 8 kennt z. B.
     * Innodb_deadlocks nicht als Statusvariable). Null, wenn der Server den Zähler nicht führt.
     */
    private static function globalStatus(string $name): ?int
    {
        // Platzhalter sind in SHOW … LIKE nicht vorbereitbar; daher feste Anweisungen je (im Code festgelegtem) Zähler.
        $sql = match ($name) {
            'Innodb_deadlocks' => "SHOW GLOBAL STATUS LIKE 'Innodb_deadlocks'",
            'Innodb_row_lock_waits' => "SHOW GLOBAL STATUS LIKE 'Innodb_row_lock_waits'",
            default => throw new \InvalidArgumentException('Unbekannter Zähler ' . $name),
        };
        $row = self::connection()->one($sql);
        $value = $row === null ? null : ($row['Value'] ?? $row['VALUE'] ?? null);
        return is_numeric($value) ? (int) $value : null;
    }

    private function tally(string $test, string $outcome): void
    {
        self::$stats[$test][$outcome] = (self::$stats[$test][$outcome] ?? 0) + 1;
    }

    /**
     * Versatz der Weltanfrage gegenüber dem Kampfbeginn in Wiederholung $i: reihum 0–4,5 ms in Schritten von 0,5 ms (gemessen: ab etwa 1–4 ms Versatz gewinnt der Kampfbeginn). Der Kampfbeginn hat einen
     * längeren Vorlauf vor seiner ersten Sperre (Kampfinhalte laden, Recovery-Prüfung in eigener Transaktion); bei
     * gleichzeitiger Freigabe gewinnt die schnelle Weltanfrage praktisch immer. Der Versatz verschiebt den Zeitpunkt über
     * das Sperrfenster des Kampfbeginns, damit beide Reihenfolgen und überlappende Transaktionen vorkommen.
     */
    private static function worldOffsetMs(int $i): float
    {
        return ($i % 10) * 0.5;
    }

    /** CSRF-Doppelsendung (Cookie arc_csrf = Kopf X-CSRF-Token, mindestens 32 Zeichen) wie DbTestCase. */
    private static function csrf(): string
    {
        return str_repeat('c', 43);
    }

    private static function uuid(): string
    {
        $b = random_bytes(16);
        $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
        $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
    }
}
