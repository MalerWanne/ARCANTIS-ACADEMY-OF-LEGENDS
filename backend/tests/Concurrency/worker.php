<?php

declare(strict_types=1);

/**
 * Arbeitsprozess für ConcurrencyTest (M3-A, Task 4): EIN eigener PHP-Prozess mit EIGENER Datenbankverbindung
 * (gleiche Testkonfiguration ARCANTIS_TEST_DB_* wie DbTestCase), der bis zum gemeinsamen Startzeitpunkt wartet,
 * genau eine Aktion ausführt und das Ergebnis als eine JSON-Zeile auf STDOUT schreibt.
 *
 * Aufruf: php worker.php <szenario> <accountId> <startAtMicrotime> [<json-parameter>]
 *   szenario   begin | start | portal | sync | discover | state | finish | tutorial_action | tutorial_skip | tutorial_grant
 *   parameter  {"key": Idempotenzschlüssel, "spawn": Spawn-Schlüssel, "counter": Zählerdatei der Sitzungsattrappe,
 *               "content": Inhaltsverzeichnis, "path": Wegpunkte, "map": Karte, "portal": Portalname,
 *               "discovery": Entdeckungsschlüssel, "character": Charakter-ID, "ref": Kampfreferenz,
 *               "combat": Sitzungs-ID, "round"/"version"/"card": Aktion im Tutorial (M3-B Task 8)}
 * Ausgabe:    {"ok": bool, "status": int, "code": string|null, "body": mixed, "lateMs": float}
 *
 * `begin` nutzt CombatGate::begin mit einer Sitzungsfabrik-Attrappe (keine combat_sessions-Zeile); `start` ist der echte
 * Kampfbeginn CombatService::start (echte Sitzung, Testseed 1) – nötig, sobald im selben Rennen eine schreibende
 * Weltanfrage läuft: die Welt ruft wie in App den Recovery-Haken (M3-B Task 12), und der würde einen Attrappen-Kampf
 * ohne Sitzung zu Recht als verwaist freigeben.
 *
 * Nur Testcode: Die Sitzungsfabrik ist eine Attrappe, die jeden Aufruf in einer Datei zählt (prozessübergreifend
 * sichtbar und unabhängig von Rollbacks – ein doppelter Aufruf nach einer Deadlock-Wiederholung fiele also auf).
 */

use Arcantis\Domain\Combat\CombatGate;
use Arcantis\Domain\Combat\CombatRecovery;
use Arcantis\Domain\Combat\CombatService;
use Arcantis\Domain\Combat\Content\CombatContent;
use Arcantis\Domain\Combat\RewardService;
use Arcantis\Domain\Combat\CombatState;
use Arcantis\Domain\World\ContentRepository;
use Arcantis\Domain\World\WorldService;
use Arcantis\Infra\Clock;
use Arcantis\Infra\Crypto;
use Arcantis\Infra\Database;
use Arcantis\Kernel\HttpException;

require dirname(__DIR__, 2) . '/bootstrap.php';

/** @param array<string, mixed> $result */
function emit(array $result): never
{
    fwrite(STDOUT, json_encode($result, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n");
    exit(0);
}

$scenario = (string) ($argv[1] ?? '');
$accountId = (int) ($argv[2] ?? 0);
$startAt = (float) ($argv[3] ?? 0);
/** @var array<string, mixed> $p */
$p = isset($argv[4]) ? (array) json_decode($argv[4], true, 16, JSON_THROW_ON_ERROR) : [];

// Verbindung und Dienste VOR dem Startzeitpunkt aufbauen, damit die Aktionen möglichst gleichzeitig beginnen.
$db = Database::connect([
    'host' => (string) getenv('ARCANTIS_TEST_DB_HOST'),
    'name' => (string) getenv('ARCANTIS_TEST_DB_NAME'),
    'user' => (string) getenv('ARCANTIS_TEST_DB_USER'),
    'password' => (string) getenv('ARCANTIS_TEST_DB_PASSWORD'),
]);
$clock = new Clock();
$content = new ContentRepository((string) ($p['content'] ?? ARCANTIS_ROOT . '/content'));
$content->map('arcantis.arena'); // Karte vorab laden (Dateizugriff nicht im Rennen)
$crypto = Crypto::fromBase64(base64_encode(str_repeat('k', 32)));
// Kampf-Recovery-Haken wie in App (M3-B Task 11/12): schreibende Weltanfragen einer Figur im Kampf rufen
// CombatRecovery::checkCharacter in der Welttransaktion; die Recovery wird wie in App erst bei Bedarf gebaut.
$recovery = null;
$world = new WorldService($db, $clock, $content, new CombatState($db), null,
    static function (int $characterId) use (&$recovery, $db, $clock, $crypto, $content): void {
        $recovery ??= new CombatRecovery($db, $clock, $crypto, $content);
        $recovery->checkCharacter($characterId);
    });
$gate = new CombatGate($db, $clock, $content, $world);
$counter = (string) ($p['counter'] ?? '');
// Kampfdienst für die Tutorial-Szenarien (Schlüssel wie DbTestCase::makeApp, Inhalte aus dem Repository).
$combatContent = CombatContent::load(ARCANTIS_ROOT . '/content', ARCANTIS_ROOT . '/shared/data');
$combat = new CombatService($db, $clock, $crypto, $content, $world, $combatContent, true);
$rewards = new RewardService($db, $clock, $combatContent);

$factory = static function (array $char, array $spawn, array $zone) use ($counter): array {
    $ref = 'race-' . getmypid() . '-' . bin2hex(random_bytes(4));
    if ($counter !== '') {
        file_put_contents($counter, $ref . "\n", FILE_APPEND | LOCK_EX);
    }
    return ['combatRef' => $ref, 'body' => ['enemy' => $spawn['enemyKey'], 'zone' => $zone['key'], 'character' => $char['id']]];
};

// Grob schlafen, die letzten 2 ms aktiv warten (Busy-Wait auf microtime).
$late = microtime(true) - $startAt;
while (($left = $startAt - microtime(true)) > 0) {
    if ($left > 0.003) {
        usleep((int) (($left - 0.002) * 1e6));
    }
}

try {
    $body = match ($scenario) {
        'begin' => $gate->begin($accountId, (string) $p['spawn'], (string) $p['key'], $factory),
        'start' => $combat->start($accountId, (string) $p['spawn'], (string) $p['key'], '1'),
        'portal' => $world->usePortal($accountId, (string) $p['portal'], (string) $p['map'], $p['path'] ?? null, 's'),
        'sync' => $world->sync($accountId, (string) $p['map'], $p['path'] ?? null, 'e'),
        'discover' => $world->discover($accountId, (string) $p['discovery'], (string) $p['map'], $p['path'] ?? null, 'n'),
        'state' => $world->state($accountId),
        'finish' => $gate->finish((int) $p['character'], (string) $p['ref'], 'victory', (string) $p['spawn'], 0),
        'tutorial_action' => $combat->action($accountId, (string) $p['ref'], (int) $p['round'], (int) $p['version'],
            ['action' => 'cast', 'cardInstance' => (string) $p['card'], 'targetSlot' => 1], (string) $p['key']),
        'tutorial_skip' => $combat->skipTutorial($accountId, (string) $p['key']),
        'tutorial_grant' => $db->transaction(static fn (): array => $rewards->grantTutorial((int) $p['character'], (int) $p['combat'], (string) $p['ref'],
            ['key' => RewardService::DUMMY_KEY] + $combatContent->enemy(RewardService::DUMMY_KEY))),
        default => throw new \InvalidArgumentException('Unbekanntes Szenario: ' . $scenario),
    };
    $status = in_array($scenario, ['begin', 'start', 'tutorial_action', 'tutorial_skip'], true) ? (int) $body['status'] : 200;
    if (in_array($scenario, ['begin', 'start', 'tutorial_action', 'tutorial_skip'], true)) {
        $body = $body['body'];
    } elseif ($scenario === 'state') {
        $body = ['position' => $body['position'] ?? null, 'combat' => $body['combat'] ?? null];
    }
    // Zurückgegebene Ablehnungen ({status ≥ 400, body: {error}}) wie geworfene abbilden.
    $rejected = $status >= 400;
    emit(['ok' => !$rejected, 'status' => $status, 'code' => $rejected ? (string) ($body['error']['code'] ?? 'error') : null, 'body' => $body, 'lateMs' => round(max(0.0, $late) * 1000, 2)]);
} catch (HttpException $e) {
    emit(['ok' => false, 'status' => $e->status, 'code' => $e->errorCode, 'body' => null, 'lateMs' => round(max(0.0, $late) * 1000, 2)]);
} catch (\Throwable $e) {
    emit(['ok' => false, 'status' => 500, 'code' => get_class($e) . ': ' . $e->getMessage(), 'body' => null, 'lateMs' => round(max(0.0, $late) * 1000, 2)]);
}
