<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat;

use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\CombatEngine;
use Arcantis\Domain\World\ContentRepository;
use Arcantis\Domain\World\MapGrid;
use Arcantis\Domain\World\WorldService;
use Arcantis\Infra\Clock;
use Arcantis\Infra\Database;
use Arcantis\Kernel\HttpException;

/**
 * Kampfbeginn-Tor (M3-A): idempotenter, serverseitig geprüfter Übergang Welt → Kampf → Welt.
 *
 * enter() ist das gemeinsame Gerüst jedes Kampfeintritts (M3-B) und läuft in EINER Transaktion in fester Sperrreihenfolge:
 *   Charakter wählen → CombatLock::acquire (Kampfzeile) → IdempotencyStore::once($endpoint, …) mit der Wirkung
 *   [idle prüfen (409 in_combat) → Position sperren → $guardAndCreate → enterLocked].
 * begin() (Spawn-Kampf, Endpunkt combat.start) setzt darauf ChallengeRules::check → $createSession; das Tutorial
 * (Task 8) nutzt dasselbe Gerüst mit eigener Prüfung.
 * Eine parallele Anfrage mit demselben Schlüssel wartet auf die Kampfsperre und bekommt danach die gespeicherte
 * Antwort; wirft die Fabrik oder eine Prüfung, wird nichts gespeichert und die Figur bleibt idle.
 *
 * finish() beendet genau den Kampf $combatRef, schreibt die Rückkehrposition nach character_positions (bei einer
 * Niederlage stattdessen den Spawn `safe` der Rückkehrkarte, sonst deren Standard-Spawn) und setzt bei einem Sieg die
 * Abklingzeit des Spawns. Es vergibt KEINE Belohnungen – die schreibt in M3-B der Aufrufer in derselben
 * Transaktion (finish() läuft bei offener Transaktion in ihr mit).
 *
 * Die Sitzungsfabrik ist in den M3-A-Tests eine Attrappe, in M3-B die Engine (CombatService).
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
     * Kampfbeginn an einem Gegner-Spawn (M3-A), aufgebaut auf enter(): Zonenprüfung (ChallengeRules) → $createSession.
     * @param callable(array<string, mixed>, array<string, mixed>, array<string, mixed>): array{combatRef: string, body: array<string, mixed>, combatId?: int} $createSession
     *        Fabrik der Kampfsitzung: (Charakter, Spawn, Zone) → Kampfreferenz und Antwortkörper.
     * @return array{status: int, body: array<string, mixed>}
     */
    public function begin(int $accountId, string $spawnKey, string $idemKey, callable $createSession): array
    {
        return $this->enter(
            $accountId,
            self::ENDPOINT_START,
            $idemKey,
            ['spawnKey' => $spawnKey],
            fn (array $char, array $pos): array => $this->challenge($char, $pos, $spawnKey, $createSession),
        );
    }

    /**
     * Gemeinsames Gerüst jedes Kampfeintritts (Spawn-Kampf, Tutorial): Charakter wählen → CombatLock::acquire →
     * IdempotencyStore::once($endpoint, …) mit der Wirkung [idle prüfen (409 in_combat) → Position sperren →
     * $guardAndCreate($char, $pos) → enterLocked]. Wirft $guardAndCreate, wird nichts gespeichert und die Figur bleibt idle.
     * @param array<string, mixed> $payload Inhalt der Anfrage für die Idempotenzprüfung
     * @param callable(array{id: int, name: string, school: string, level: int, xp: int, appearance: mixed, map_key: string}, array{map: string, x: float, y: float, dir: string, clock: float}): array{combatRef: string, body: array<string, mixed>, combatId?: int} $guardAndCreate
     * @return array{status: int, body: array<string, mixed>}
     */
    public function enter(int $accountId, string $endpoint, string $idemKey, array $payload, callable $guardAndCreate): array
    {
        $char = $this->world->selectedCharacter($accountId);
        return $this->db->transaction(function () use ($char, $endpoint, $idemKey, $payload, $guardAndCreate): array {
            // Sperre VOR once(): eine parallele Anfrage mit demselben Schlüssel wartet hier und erhält danach die Wiederholung.
            $current = $this->lock->acquire($char['id']);
            $result = $this->idempotency->once(
                $char['id'],
                $endpoint,
                $idemKey,
                $payload,
                function () use ($char, $current, $guardAndCreate): array {
                    if ($current['status'] === 'in_combat') {
                        throw HttpException::conflict('in_combat', 'Du befindest dich bereits in einem Kampf.');
                    }
                    $pos = $this->world->lockPosition($char);
                    $session = $guardAndCreate($char, $pos);
                    $this->state->enterLocked(
                        $char['id'],
                        $session['combatRef'],
                        ['map' => $pos['map'], 'x' => $pos['x'], 'y' => $pos['y']],
                        $current['stateVersion'],
                        $session['combatId'] ?? null,
                    );
                    return ['status' => 201, 'body' => ['combatRef' => $session['combatRef']] + $session['body']];
                },
            );
            return ['status' => $result['status'], 'body' => $result['body']];
        });
    }

    /**
     * Zonenprüfung von begin() (unter Kampf- und Positionssperre, innerhalb von IdempotencyStore::once).
     * @param array{id: int, name: string, school: string, level: int, xp: int, appearance: mixed, map_key: string} $char
     * @param array{map: string, x: float, y: float, dir: string, clock: float} $pos
     * @param callable(array<string, mixed>, array<string, mixed>, array<string, mixed>): array{combatRef: string, body: array<string, mixed>, combatId?: int} $createSession
     * @return array{combatRef: string, body: array<string, mixed>, combatId?: int}
     */
    private function challenge(array $char, array $pos, string $spawnKey, callable $createSession): array
    {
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
        return $createSession($char, $checked['spawn'], $checked['zone']);
    }

    /**
     * Beendet den Kampf $combatRef: Rückkehrposition zurückschreiben (Niederlage: Spawn `safe` der Rückkehrkarte, sonst
     * deren Standard-Spawn), bei Sieg Abklingzeit des Spawns setzen. Liefert die geschriebene Position.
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
            if ($outcome === 'defeat') {
                $back = $this->safeSpawn($back);
            }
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

    /**
     * Kampfende nach einem Engine-Aufruf (M3-B): ist der Kampf entschieden, kehrt die Figur über finish() in die Welt
     * zurück (Sieg: Abklingzeit nach combat.json im Snapshot). Vergibt KEINE Belohnungen – die schreibt nur eine eigene
     * Anfrage des Spielers (CombatService: im POST, der den Sieg entscheidet, oder später als ausstehende Belohnung,
     * Entscheidung E1); die Recovery (Task 11) ruft nur dies. Gibt das Ergebnis zurück.
     * @param array<string, mixed> $row Sitzungszeile (ref, spawn_key)
     */
    public function conclude(int $characterId, array $row, BattleState $state): ?string
    {
        $result = CombatEngine::result($state);
        if ($result === null) {
            return null;
        }
        $cooldown = $result === 'victory' ? self::cooldownSeconds($state, self::primaryEnemy($state)) : 0;
        $spawnKey = $row['spawn_key'] === null ? null : (string) $row['spawn_key'];
        $this->finish($characterId, (string) $row['ref'], $result, $spawnKey, $cooldown);
        return $result;
    }

    /** @return array<string, mixed> Gegnerdefinition (Snapshot) des ersten regulären Gegners */
    public static function primaryEnemy(BattleState $s): array
    {
        foreach ($s->participants as $p) {
            if ($p->enemyKey !== null && $p->kind === 'enemy') {
                $def = $s->snapshot['enemies'][$p->enemyKey] ?? null;
                return ['key' => $p->enemyKey] + (is_array($def) ? $def : []);
            }
        }
        return [];
    }

    /**
     * Abklingzeit nach Sieg aus combat.json cooldowns (Snapshot): Boss, Gegnerschlüssel (Trainingspuppe 0), sonst default.
     * @param array<string, mixed> $enemy
     */
    private static function cooldownSeconds(BattleState $s, array $enemy): int
    {
        $cd = is_array($s->snapshot['combat']['cooldowns'] ?? null) ? $s->snapshot['combat']['cooldowns'] : [];
        $value = $s->kind === 'boss' ? ($cd['boss'] ?? null) : ($cd[(string) ($enemy['key'] ?? '')] ?? $cd['default'] ?? null);
        return is_int($value) && $value >= 0 ? $value : 60;
    }

    /**
     * Rückkehrort nach einer Niederlage: Spawn `safe` der Karte, sonst Standard-Spawn (wie WorldService: `arrival`, sonst
     * der erste); unbekannte Karte → unverändert.
     * @param array{map: string, x: float, y: float} $back
     * @return array{map: string, x: float, y: float}
     */
    private function safeSpawn(array $back): array
    {
        $map = $this->content->map($back['map']);
        $spawn = $map === null ? null : ($map->spawns['safe'] ?? $map->spawns[WorldService::START_SPAWN] ?? array_values($map->spawns)[0] ?? null);
        return $spawn === null ? $back : ['map' => $back['map'], 'x' => $spawn['x'], 'y' => $spawn['y']];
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
