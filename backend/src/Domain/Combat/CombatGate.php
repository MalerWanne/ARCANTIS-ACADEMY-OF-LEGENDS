<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat;

use Arcantis\Domain\World\ContentRepository;
use Arcantis\Domain\World\MapGrid;
use Arcantis\Domain\World\WorldService;
use Arcantis\Infra\Clock;
use Arcantis\Infra\Database;
use Arcantis\Kernel\HttpException;

/**
 * Kampfbeginn-Tor (M3-A): idempotenter, serverseitig geprüfter Übergang Welt → Kampf → Welt.
 *
 * begin() läuft in EINER Transaktion in fester Sperrreihenfolge:
 *   Charakter wählen → CombatLock::acquire (Kampfzeile) → IdempotencyStore::once('combat.start', …) mit der Wirkung
 *   [idle prüfen (409 in_combat) → Position sperren → ChallengeRules::check → $createSession → enterLocked].
 * Eine parallele Anfrage mit demselben Schlüssel wartet auf die Kampfsperre und bekommt danach die gespeicherte
 * Antwort; wirft die Fabrik oder eine Prüfung, wird nichts gespeichert und die Figur bleibt idle.
 *
 * finish() beendet genau den Kampf $combatRef, schreibt die Rückkehrposition nach character_positions und setzt bei
 * einem Sieg die Abklingzeit des Spawns. Es vergibt KEINE Belohnungen – die schreibt in M3-B der Aufrufer in derselben
 * Transaktion (finish() läuft bei offener Transaktion in ihr mit).
 *
 * Es gibt in M3-A keinen HTTP-Endpunkt; die Sitzungsfabrik ist in Tests eine Attrappe, in M3-B die Engine.
 * Spawn-Schlüssel sind global: „<Kartenschlüssel>:<Objektname>“ (MapGrid::parseSpawnKey).
 */
final class CombatGate
{
    public const ENDPOINT_START = 'combat.start';
    public const OUTCOMES = ['victory', 'defeat', 'fled', 'aborted'];

    private readonly CombatLock $lock;
    private readonly CombatState $state;
    private readonly IdempotencyStore $idempotency;

    public function __construct(
        private readonly Database $db,
        private readonly Clock $clock,
        private readonly ContentRepository $content,
        private readonly WorldService $world,
    ) {
        $this->lock = new CombatLock($db);
        $this->state = new CombatState($db);
        $this->idempotency = new IdempotencyStore($db);
    }

    /**
     * @param callable(array<string, mixed>, array<string, mixed>, array<string, mixed>): array{combatRef: string, body: array<string, mixed>} $createSession
     *        Fabrik der Kampfsitzung: (Charakter, Spawn, Zone) → Kampfreferenz und Antwortkörper.
     * @return array{status: int, body: array<string, mixed>}
     */
    public function begin(int $accountId, string $spawnKey, string $idemKey, callable $createSession): array
    {
        $char = $this->world->selectedCharacter($accountId);
        return $this->db->transaction(function () use ($char, $spawnKey, $idemKey, $createSession): array {
            // Sperre VOR once(): eine parallele Anfrage mit demselben Schlüssel wartet hier und erhält danach die Wiederholung.
            $current = $this->lock->acquire($char['id']);
            $result = $this->idempotency->once(
                $char['id'],
                self::ENDPOINT_START,
                $idemKey,
                ['spawnKey' => $spawnKey],
                fn (): array => $this->start($char, $current, $spawnKey, $createSession),
            );
            return ['status' => $result['status'], 'body' => $result['body']];
        });
    }

    /**
     * Wirkung von begin() (unter Kampfsperre, innerhalb von IdempotencyStore::once).
     * @param array{id: int, name: string, school: string, level: int, xp: int, appearance: mixed, map_key: string} $char
     * @param array{status: 'idle'|'in_combat', combatRef: ?string, stateVersion: int} $current Ergebnis von acquire() (Sperre gehalten)
     * @param callable(array<string, mixed>, array<string, mixed>, array<string, mixed>): array{combatRef: string, body: array<string, mixed>} $createSession
     * @return array{status: int, body: array<string, mixed>}
     */
    private function start(array $char, array $current, string $spawnKey, callable $createSession): array
    {
        if ($current['status'] === 'in_combat') {
            throw HttpException::conflict('in_combat', 'Du befindest dich bereits in einem Kampf.');
        }
        $pos = $this->world->lockPosition($char);
        $parsed = MapGrid::parseSpawnKey($spawnKey);
        // Unbekannte Karte im Schlüssel: gegen die eigene Karte prüfen, dort ist der Schlüssel dann unbekannt (404).
        $map = ($parsed !== null ? $this->content->map($parsed['map']) : null) ?? $this->content->map($pos['map']);
        if ($map === null) {
            throw new \UnexpectedValueException('Karte fehlt: ' . $pos['map']);
        }
        $checked = ChallengeRules::check(
            $char,
            $pos,
            $this->world->flags($char['id']),
            $map,
            $spawnKey,
            $this->cooldownUntil($char['id'], $spawnKey),
            $this->clock->now(),
        );
        $session = $createSession($char, $checked['spawn'], $checked['zone']);
        $this->state->enterLocked(
            $char['id'],
            $session['combatRef'],
            ['map' => $pos['map'], 'x' => $pos['x'], 'y' => $pos['y']],
            $current['stateVersion'],
        );
        return ['status' => 201, 'body' => ['combatRef' => $session['combatRef']] + $session['body']];
    }

    /**
     * Beendet den Kampf $combatRef: Rückkehrposition zurückschreiben, bei Sieg Abklingzeit des Spawns setzen.
     * 409 not_in_combat / combat_mismatch (aus CombatState). Schreibt keine Belohnungen.
     * @return array{map: string, x: float, y: float}
     */
    public function finish(int $characterId, string $combatRef, string $outcome, ?string $spawnKey, int $cooldownSeconds): array
    {
        if (!in_array($outcome, self::OUTCOMES, true)) {
            throw new \InvalidArgumentException('Unbekannter Kampfausgang: ' . $outcome);
        }
        if ($cooldownSeconds < 0 || ($spawnKey !== null && MapGrid::parseSpawnKey($spawnKey) === null)) {
            throw new \InvalidArgumentException('Ungültige Abklingzeit oder ungültiger Spawn-Schlüssel.');
        }
        return $this->db->transaction(function () use ($characterId, $combatRef, $outcome, $spawnKey, $cooldownSeconds): array {
            $this->lock->acquire($characterId);
            $back = $this->state->leaveLocked($characterId, $combatRef);
            // Position nach der Kampfzeile (Sperrreihenfolge, erzwungen wie in WorldService::lockPosition); Blickrichtung
            // bleibt, volles Bewegungsguthaben wie nach einem Portal.
            CombatLock::assertHeld($this->db, $characterId);
            $this->db->run(
                'INSERT INTO character_positions (character_id, map_key, instance_id, x, y, dir, move_clock, updated_at)
                 VALUES (?, ?, 1, ?, ?, ?, ?, UTC_TIMESTAMP(3))
                 ON DUPLICATE KEY UPDATE map_key = VALUES(map_key), x = VALUES(x), y = VALUES(y),
                                         move_clock = VALUES(move_clock), updated_at = VALUES(updated_at)',
                [$characterId, $back['map'], round($back['x'], 3), round($back['y'], 3), (int) array_search('s', MapGrid::DIRS, true),
                    round($this->clock->micro() - WorldService::BANK_SECONDS, 3)],
            );
            $this->db->run('UPDATE characters SET map_key = ? WHERE id = ?', [$back['map'], $characterId]);
            if ($outcome === 'victory' && $spawnKey !== null && $cooldownSeconds > 0) {
                $this->db->run(
                    'INSERT INTO character_spawn_cooldowns (character_id, spawn_key, available_at) VALUES (?, ?, ?)
                     ON DUPLICATE KEY UPDATE available_at = VALUES(available_at)',
                    [$characterId, $spawnKey, $this->clock->sql($cooldownSeconds)],
                );
            }
            return $back;
        });
    }

    private function cooldownUntil(int $characterId, string $spawnKey): ?\DateTimeImmutable
    {
        if (MapGrid::parseSpawnKey($spawnKey) === null) {
            return null;
        }
        $value = $this->db->scalar('SELECT available_at FROM character_spawn_cooldowns WHERE character_id = ? AND spawn_key = ?', [$characterId, $spawnKey]);
        if ($value === null) {
            return null;
        }
        $utc = new \DateTimeZone('UTC');
        $at = \DateTimeImmutable::createFromFormat('Y-m-d H:i:s.v', (string) $value, $utc)
            ?: \DateTimeImmutable::createFromFormat('Y-m-d H:i:s', (string) $value, $utc);
        return $at === false ? null : $at;
    }
}
