<?php

declare(strict_types=1);

namespace Arcantis\Tests\Support;

use Arcantis\Infra\Config;
use Arcantis\Infra\Database;
use Arcantis\Kernel\App;
use Arcantis\Kernel\Request;
use Arcantis\Kernel\Response;
use PHPUnit\Framework\Assert;

/**
 * Ganze Kämpfe über die echte HTTP-API (M3-B Task 10): legt ein Testkonto mit einer Figur beliebiger Schule und Stufe an,
 * setzt deren Freischaltungen und spielt über den Router mit Sitzung, CSRF, Idempotency-Key und Testseed-Kopf.
 *
 * Für Gegner, die in den echten Karten noch nicht stehen (Platzierung folgt in M3-D), wird content/ einmal je Prozess in
 * ein temporäres Verzeichnis kopiert und die Arena dort um je einen Punkt `enemy_spawn` „test_<gegner>“ ergänzt
 * (an der Stelle von dummy_nw, Zone arena.training, ohne Abklingzeit). Die App liest dieses Verzeichnis über die
 * Konfiguration `paths.content`; das Repository-Verzeichnis content/ bleibt unberührt.
 *
 * Alle Ereignisse der Antworten werden in Reihenfolge gesammelt (events()), der letzte Kampfzustand steht in view().
 */
final class CombatFixture
{
    public const ARENA = 'arcantis.arena';
    private const APPEARANCE = ['body' => 'average', 'skin' => 's3', 'face' => 'soft', 'eyes' => 'bright', 'eyeColor' => 'green',
        'hair' => 'tousled', 'hairColor' => 'copper', 'outfit' => 'novice', 'robeColor' => 'arcane'];
    private const MAX_ROUNDS = 40;

    private static ?string $tmpContent = null;

    public readonly App $app;
    private string $sid = '';
    private int $charId = 0;
    /** @var array<string, mixed> */
    private array $view = [];
    /** @var list<array{seq: int, round: int, type: string, payload: array<string, mixed>}> */
    private array $events = [];

    public function __construct(private readonly Database $db, private readonly FakeClock $clock)
    {
        $this->app = new App(new Config([
            'app' => ['env' => 'testing', 'key' => base64_encode(str_repeat('k', 32)), 'allowed_origins' => ['http://arcantis.test']],
            'session' => ['secure' => false],
            'paths' => ['content' => self::contentRoot()],
        ]), $db, $clock);
    }

    /**
     * Temporäre Kopie von content/ mit zusätzlichen Spawns „test_<gegner>“ für alle Gegner außer Beschwörungen
     * (einmal je Prozess, beim Beenden gelöscht).
     */
    public static function contentRoot(): string
    {
        if (self::$tmpContent !== null) {
            return self::$tmpContent . '/content';
        }
        $tmp = sys_get_temp_dir() . '/arcantis-combat-fixture-' . bin2hex(random_bytes(4));
        mkdir($tmp, 0700, true);
        exec('cp -r ' . escapeshellarg(ARCANTIS_ROOT . '/content') . ' ' . escapeshellarg($tmp . '/content'), $out, $code);
        Assert::assertSame(0, $code, 'content/ ließ sich nicht kopieren');
        register_shutdown_function(static function () use ($tmp): void {
            exec('rm -rf ' . escapeshellarg($tmp));
        });

        $enemies = json_decode((string) file_get_contents($tmp . '/content/enemies.json'), true, 64, JSON_THROW_ON_ERROR);
        $file = $tmp . '/content/maps/' . self::ARENA . '.json';
        $map = json_decode((string) file_get_contents($file), true, 512, JSON_THROW_ON_ERROR);
        $nextId = (int) ($map['nextobjectid'] ?? 1000);
        $done = false;
        foreach ($map['layers'] as &$layer) {
            if (($layer['type'] ?? '') !== 'objectgroup') {
                continue;
            }
            $anchor = null;
            foreach ($layer['objects'] as $obj) {
                if (($obj['type'] ?? '') === 'enemy_spawn' && $obj['name'] === 'dummy_nw') {
                    $anchor = $obj;
                }
            }
            if ($anchor === null) {
                continue;
            }
            foreach ($enemies['enemies'] as $e) {
                if ($e['kind'] === 'summon') {
                    continue;
                }
                $layer['objects'][] = [
                    'id' => $nextId++, 'name' => 'test_' . $e['key'], 'type' => 'enemy_spawn',
                    'x' => $anchor['x'], 'y' => $anchor['y'], 'width' => 0, 'height' => 0, 'rotation' => 0, 'visible' => true,
                    'properties' => [
                        ['name' => 'enemyKey', 'type' => 'string', 'value' => $e['key']],
                        ['name' => 'zoneKey', 'type' => 'string', 'value' => 'arena.training'],
                        ['name' => 'cooldownSeconds', 'type' => 'int', 'value' => 0],
                    ],
                    'point' => true,
                ];
            }
            $done = true;
        }
        unset($layer);
        Assert::assertTrue($done, 'Spawn dummy_nw nicht gefunden');
        $map['nextobjectid'] = $nextId;
        file_put_contents($file, json_encode($map, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE));
        self::$tmpContent = $tmp;
        return $tmp . '/content';
    }

    /**
     * Konto + Figur der Schule $school auf Stufe $level, in der Arena neben den Spawns; Freischaltungen genau $spells
     * (ersetzt den Grundzauber aus der Charaktererstellung), Meilensteine $milestones.
     * @param list<string> $spells
     * @param list<string> $milestones
     */
    public function player(string $school, int $level, array $spells, array $milestones = []): int
    {
        $this->db->run('DELETE FROM rate_limits'); // Registrierung: 5 je Stunde und IP
        $res = $this->http('POST', '/api/v1/auth/register', ['email' => $school . '.' . bin2hex(random_bytes(3)) . '@arcantis.test',
            'password' => 'sternenstaub42', 'acceptTerms' => true], null, false);
        Assert::assertSame(200, $res->status, $res->body);
        $this->sid = self::sessionCookie($res);
        $res = $this->http('POST', '/api/v1/characters', ['name' => self::uniqueName(), 'school' => $school, 'appearance' => self::APPEARANCE], null, false);
        Assert::assertSame(201, $res->status, $res->body);
        $this->charId = (int) self::decode($res)['data']['character']['id'];
        Assert::assertSame(200, $this->http('POST', '/api/v1/characters/' . $this->charId . '/select', [], null, false)->status);
        Assert::assertSame(200, $this->http('POST', '/api/v1/world/arrival-complete', [], null, false)->status);
        Assert::assertSame(200, $this->http('GET', '/api/v1/world/state', null, null, false)->status);
        $this->db->run('UPDATE character_positions SET map_key = ?, x = 7.5, y = 6.5 WHERE character_id = ?', [self::ARENA, $this->charId]);
        $this->db->run('UPDATE characters SET map_key = ?, level = ? WHERE id = ?', [self::ARENA, $level, $this->charId]);
        $this->db->run('DELETE FROM character_spells WHERE character_id = ?', [$this->charId]);
        foreach ($spells as $spell) {
            $this->db->run("INSERT INTO character_spells (character_id, spell_key, source, unlocked_at) VALUES (?, ?, 'test', UTC_TIMESTAMP(3))", [$this->charId, $spell]);
        }
        foreach ($milestones as $m) {
            $this->db->run("INSERT INTO character_milestones (character_id, milestone_key, source, created_at) VALUES (?, ?, 'test', UTC_TIMESTAMP(3))", [$this->charId, $m]);
        }
        return $this->charId;
    }

    /**
     * Kampf am Spawn „test_<enemyKey>“ (bzw. am echten Spawn $spawnName) mit festem Testseed.
     * @return array<string, mixed> CombatView
     */
    public function startFight(string $enemyKey, string $seed, ?string $spawnName = null): array
    {
        $this->events = [];
        $res = $this->http('POST', '/api/v1/combat/start', ['spawnKey' => self::ARENA . ':' . ($spawnName ?? 'test_' . $enemyKey)], ['x-arcantis-test-seed' => $seed]);
        return $this->take($res, 201);
    }

    /**
     * Wirkt die erste Handkarte mit Zauber $spellKey auf $targetSlot (null = ohne Zielangabe).
     * @return array<string, mixed>
     */
    public function cast(string $spellKey, ?int $targetSlot = 1): array
    {
        $card = $this->cardFor($spellKey);
        Assert::assertNotNull($card, $spellKey . ' liegt nicht auf der Hand');
        return $this->action(['action' => 'cast', 'cardInstance' => $card] + ($targetSlot === null ? [] : ['targetSlot' => $targetSlot]));
    }

    /** @return array<string, mixed> */
    public function passRound(): array
    {
        return $this->action(['action' => 'pass']);
    }

    /**
     * Tauscht die Handkarte $cardInstance (Karte unter den Stapel, oberste ziehen).
     * @return array<string, mixed>
     */
    public function exchange(string $cardInstance): array
    {
        $this->clock->advance(0.5);
        $res = $this->http('POST', '/api/v1/combat/exchange', ['combatRef' => $this->view['combatRef'], 'round' => $this->view['round'],
            'expectedVersion' => $this->view['stateVersion'], 'cardInstance' => $cardInstance]);
        return $this->take($res, 200);
    }

    /**
     * Flucht (sofort, ohne Belohnung und Strafe).
     * @return array<string, mixed>
     */
    public function flee(): array
    {
        $this->clock->advance(0.5);
        $res = $this->http('POST', '/api/v1/combat/flee', ['combatRef' => $this->view['combatRef'], 'expectedVersion' => $this->view['stateVersion']]);
        return $this->take($res, 200);
    }

    /**
     * Spielt bis zum Kampfende: je Runde liefert $choose den Zauberschlüssel (oder null = Aussetzen).
     * @param callable(array<string, mixed>): ?string $choose
     * @return array<string, mixed> letzter Zustand
     */
    public function playOut(callable $choose): array
    {
        for ($i = 0; $i < self::MAX_ROUNDS && $this->inCombat(); $i++) {
            $spell = $choose($this->view);
            $spell === null ? $this->passRound() : $this->cast($spell);
        }
        return $this->view;
    }

    public function inCombat(): bool
    {
        return ($this->view['inCombat'] ?? false) === true;
    }

    /** Handkarte mit Zauber $spellKey, falls vorhanden. */
    public function cardFor(string $spellKey): ?string
    {
        foreach ($this->view['you']['hand'] ?? [] as $c) {
            if ($c['spell'] === $spellKey) {
                return (string) $c['id'];
            }
        }
        return null;
    }

    /** Liegt $spellKey bezahlbar (Essenz und Mana laut Inhalten) auf der Hand? */
    public function canCast(string $spellKey): bool
    {
        $spell = self::spellCost($spellKey);
        return $this->cardFor($spellKey) !== null
            && $this->view['you']['essence'] >= $spell['essence'] && $this->view['you']['mana'] >= $spell['mana'];
    }

    /** Status-Schlüssel des Teilnehmers in Slot $slot (laut aktuellem Zustand). @return list<string> */
    public function statusesOf(int $slot): array
    {
        foreach ($this->view['participants'] as $p) {
            if ($p['slot'] === $slot) {
                return array_map(static fn (array $s): string => (string) $s['key'], $p['statuses']);
            }
        }
        return [];
    }

    /** Sitzungscookie (arc_sid) des Testkontos – z. B. für Anfragen über einen echten HTTP-Server (HttpRaceTest). */
    public function sessionId(): string
    {
        return $this->sid;
    }

    /** @return array<string, mixed> */
    public function view(): array
    {
        return $this->view;
    }

    /** @return list<array{seq: int, round: int, type: string, payload: array<string, mixed>}> */
    public function events(): array
    {
        return $this->events;
    }

    /**
     * Ereignisse je eigenem Zauber: Liste von [Zauberschlüssel, Ereignisse vom `cast` bis vor das nächste `cast`/`round_start`].
     * @return list<array{0: string, 1: list<array{seq: int, round: int, type: string, payload: array<string, mixed>}>}>
     */
    public function castsBy(int $actorSlot = 0): array
    {
        $out = [];
        $current = null;
        foreach ($this->events as $e) {
            if ($e['type'] === 'cast' || $e['type'] === 'round_start' || $e['type'] === 'result') {
                if ($current !== null) {
                    $out[] = $current;
                    $current = null;
                }
                if ($e['type'] === 'cast' && $e['payload']['actor'] === $actorSlot) {
                    $current = [(string) $e['payload']['spell'], []];
                }
            }
            if ($current !== null) {
                $current[1][] = $e;
            }
        }
        if ($current !== null) {
            $out[] = $current;
        }
        return $out;
    }

    /** @return array{essence: int, mana: int} */
    public static function spellCost(string $spellKey): array
    {
        static $costs = null;
        if ($costs === null) {
            $costs = [];
            foreach (glob(ARCANTIS_ROOT . '/content/spells/*.json') ?: [] as $file) {
                foreach (json_decode((string) file_get_contents($file), true, 64, JSON_THROW_ON_ERROR)['spells'] as $s) {
                    $costs[$s['key']] = ['essence' => (int) $s['cost']['essence'], 'mana' => (int) $s['cost']['mana']];
                }
            }
        }
        return $costs[$spellKey] ?? throw new \InvalidArgumentException('Unbekannter Zauber ' . $spellKey);
    }

    // ---------------------------------------------------------------------------------------------

    /**
     * @param array<string, mixed> $action
     * @return array<string, mixed>
     */
    private function action(array $action): array
    {
        $this->clock->advance(1.0);
        $res = $this->http('POST', '/api/v1/combat/action', ['combatRef' => $this->view['combatRef'], 'round' => $this->view['round'],
            'expectedVersion' => $this->view['stateVersion']] + $action);
        return $this->take($res, 200);
    }

    /** @return array<string, mixed> */
    private function take(Response $res, int $status): array
    {
        Assert::assertSame($status, $res->status, $res->body);
        $body = self::decode($res);
        Assert::assertTrue($body['ok'], $res->body);
        $this->view = (array) $body['data'];
        foreach ($this->view['events'] ?? [] as $e) {
            $this->events[] = $e;
        }
        return $this->view;
    }

    /**
     * Anfrage über den echten Router mit Sitzung und CSRF; POST unter /combat/ mit frischem Idempotency-Key.
     * @param array<string, mixed>|null $body
     * @param array<string, string>|null $headers
     */
    private function http(string $method, string $path, ?array $body, ?array $headers = null, bool $combat = true): Response
    {
        $h = ['content-type' => 'application/json', 'user-agent' => 'phpunit', 'origin' => 'http://arcantis.test'] + ($headers ?? []);
        $cookies = $this->sid !== '' ? ['arc_sid' => $this->sid] : [];
        $cookies['arc_csrf'] = str_repeat('c', 43);
        $h['x-csrf-token'] = $cookies['arc_csrf'];
        if ($combat && $method === 'POST') {
            $h['idempotency-key'] = self::uuid();
        }
        return $this->app->handle(new Request($method, $path, $h, $cookies, [], $body === null ? '' : (string) json_encode($body), '10.1.2.3'));
    }

    /** Eindeutiger Figurenname (nur Buchstaben, Namen sind global eindeutig). */
    private static function uniqueName(): string
    {
        $name = 'Kampf ';
        for ($i = 0; $i < 8; $i++) {
            $name .= chr(ord('a') + random_int(0, 25));
        }
        return $name;
    }

    private static function uuid(): string
    {
        $b = random_bytes(16);
        $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
        $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
    }

    /** @return array<string, mixed> */
    private static function decode(Response $res): array
    {
        return (array) json_decode($res->body, true, 512, JSON_THROW_ON_ERROR);
    }

    private static function sessionCookie(Response $res): string
    {
        foreach ($res->cookies() as $cookie) {
            if (str_starts_with($cookie, 'arc_sid=')) {
                return rawurldecode(explode(';', substr($cookie, 8))[0]);
            }
        }
        Assert::fail('Kein Sitzungscookie');
    }
}
