<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat;

use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\CombatEngine;
use Arcantis\Domain\Combat\Engine\CorruptStateException;
use Arcantis\Domain\Combat\Engine\Phase;
use Arcantis\Infra\Clock;
use Arcantis\Infra\Crypto;
use Arcantis\Infra\Database;
use Arcantis\Kernel\HttpException;

/**
 * Speicherung der Kampfsitzungen (Migration 0007): combat_sessions, combat_participants, combat_actions, combat_events.
 *
 * - Sperrreihenfolge: lockSession() ruft zuerst CombatLock::assertHeld (Kampfzeile in dieser Transaktion gesperrt),
 *   danach erst `SELECT … FOR UPDATE` auf combat_sessions; Teilnehmer/Aktionen/Ereignisse folgen.
 * - Der Seed liegt nur verschlüsselt in seed_enc (Crypto) und nie im Zustands-JSON; loadState() setzt ihn transient.
 * - Engine-Teilnehmerart `player` heißt in der Datenbank `character` (Ruling 21), Teams `player`/`enemy` → `players`/`enemies`.
 *
 * @phpstan-import-type Event from CombatEngine
 * @phpstan-type Action array{round: int, slot: int, action: string, card?: string|null, target?: int|null, source: string}
 */
final class CombatRepository
{
    public const ACTIVE = ['active', 'paused'];

    public function __construct(
        private readonly Database $db,
        private readonly Crypto $crypto,
        private readonly Clock $clock,
    ) {
    }

    /**
     * Legt Sitzung, Teilnehmer und Startereignisse an.
     * @param array{ref: string, kind: string, arena: string, spawn_key: ?string, seed: string, rules_version: int} $row
     * @param list<Event> $events
     * @return int combat_sessions.id
     */
    public function create(array $row, BattleState $state, array $events): int
    {
        $now = $this->clock->sql();
        $this->db->run(
            'INSERT INTO combat_sessions (ref, kind, arena, spawn_key, status, phase, round, state_version, deadline_at, paused_at,
                                          seed_enc, rules_version, content_hash, state, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)',
            [
                $row['ref'], $row['kind'], $row['arena'], $row['spawn_key'], self::status($state), $state->phase->value,
                $state->round, $state->version, $this->deadlineSql($state), $this->crypto->encrypt($row['seed']),
                $row['rules_version'], self::contentHash($state), self::encode($state), $now, $now,
            ],
        );
        $id = $this->db->lastId();
        $this->syncParticipants($id, $state);
        $this->appendEvents($id, $events);
        return $id;
    }

    /**
     * Sperrt die Sitzung $ref des Charakters. Nur Sitzungen, an denen der Charakter teilnimmt; fremde und unbekannte
     * Referenzen sind nicht unterscheidbar (404 not_in_combat).
     * @return array<string, mixed> Sitzungszeile plus `viewer_slot`
     */
    public function lockSession(int $characterId, string $ref): array
    {
        CombatLock::assertHeld($this->db, $characterId);
        $found = $this->db->one(
            "SELECT s.id, p.slot FROM combat_sessions s
               JOIN combat_participants p ON p.combat_id = s.id AND p.character_id = ? AND p.kind = 'character'
              WHERE s.ref = ?",
            [$characterId, $ref],
        );
        $row = $found === null ? null : $this->db->one('SELECT * FROM combat_sessions WHERE id = ? FOR UPDATE', [(int) $found['id']]);
        if ($found === null || $row === null) {
            throw new HttpException(404, 'not_in_combat', 'Diesen Kampf gibt es nicht.');
        }
        $row['viewer_slot'] = (int) $found['slot'];
        return $row;
    }

    /**
     * Ungesperrtes Lesen der laufenden Sitzung eines Charakters (GET combat/state). Null ohne Kampf.
     * @return array<string, mixed>|null
     */
    public function currentSession(int $characterId): ?array
    {
        $row = $this->db->one(
            "SELECT s.*, p.slot AS viewer_slot FROM character_combat_state c
               JOIN combat_sessions s ON s.id = c.combat_id
               JOIN combat_participants p ON p.combat_id = s.id AND p.character_id = c.character_id AND p.kind = 'character'
              WHERE c.character_id = ? AND c.status = 'in_combat'",
            [$characterId],
        );
        if ($row === null) {
            return null;
        }
        $row['viewer_slot'] = (int) $row['viewer_slot'];
        return $row;
    }

    /**
     * Lädt den Zustand einer Sitzungszeile und setzt den entschlüsselten Seed.
     * @param array<string, mixed> $row
     * @throws CorruptStateException bei unlesbarem JSON, ungültigem Zustand, fehlendem Seed oder Widerspruch zur Zeile
     */
    public function loadState(array $row): BattleState
    {
        try {
            $data = json_decode((string) $row['state'], true, 512, JSON_THROW_ON_ERROR);
        } catch (\JsonException $e) {
            throw new CorruptStateException('Zustand ist kein JSON', 0, $e);
        }
        if (!is_array($data)) {
            throw new CorruptStateException('Zustand ist kein Objekt');
        }
        $state = BattleState::fromArray($data);
        $state->validateAgainstSnapshot();
        if ($state->kind !== $row['kind'] || $state->version !== (int) $row['state_version'] || $state->round !== (int) $row['round']
            || self::contentHash($state) !== $row['content_hash']) {
            throw new CorruptStateException('Zustand widerspricht der Sitzungszeile');
        }
        $seed = $this->crypto->decrypt((string) $row['seed_enc']);
        if ($seed === null || $seed === '' || !ctype_xdigit($seed)) {
            throw new CorruptStateException('Kampf-Seed unlesbar');
        }
        $state->seedHex = $seed;
        return $state;
    }

    /**
     * Speichert den Zustand nach einem Engine-Aufruf: state_version = Engine-Version (steigt je Aufruf), Ereignisse mit
     * fortlaufendem seq, verbindliche Aktionen (PRIMARY KEY je Runde und Slot), neue Teilnehmer (Beschwörungen).
     * @param list<Event> $newEvents
     * @param string|null $status null = aus dem Zustand ableiten
     * @param list<Action> $actions
     */
    public function save(int $id, BattleState $state, array $newEvents, ?string $status = null, array $actions = []): void
    {
        $status ??= self::status($state);
        $this->db->run(
            "UPDATE combat_sessions SET status = ?, phase = ?, round = ?, state_version = ?, deadline_at = ?,
                    paused_at = IF(? = 'paused', COALESCE(paused_at, ?), NULL), state = ?, updated_at = ?,
                    ended_at = IF(? IN ('active', 'paused'), NULL, COALESCE(ended_at, ?))
              WHERE id = ?",
            [
                $status, $state->phase->value, $state->round, $state->version, $this->deadlineSql($state),
                $status, $this->clock->sql(), self::encode($state), $this->clock->sql(), $status, $this->clock->sql(), $id,
            ],
        );
        $this->syncParticipants($id, $state);
        foreach ($actions as $a) {
            $this->db->run(
                'INSERT INTO combat_actions (combat_id, round, slot, action, card_instance, target_slot, source, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                [$id, $a['round'], $a['slot'], $a['action'], $a['card'] ?? null, $a['target'] ?? null, $a['source'], $this->clock->sql()],
            );
        }
        $this->appendEvents($id, $newEvents);
    }

    /**
     * Bricht eine Sitzung ab, ohne den (möglicherweise beschädigten) Zustand zu lesen: Status aborted, Ereignis
     * `result` {result: aborted, reason} mit der nächsten freien Folgenummer. $engineError setzt die Markierung
     * combat_sessions.engine_error (Migration 0008; eine schon gesetzte Markierung bleibt immer erhalten).
     */
    public function abort(int $id, string $reason, bool $engineError = false): void
    {
        $seq = (int) $this->db->scalar('SELECT COALESCE(MAX(seq), 0) FROM combat_events WHERE combat_id = ?', [$id]);
        $round = (int) $this->db->scalar('SELECT round FROM combat_sessions WHERE id = ?', [$id]);
        $this->db->run(
            "UPDATE combat_sessions SET status = 'aborted', phase = ?, deadline_at = NULL, paused_at = NULL, updated_at = ?, ended_at = ?,
                    engine_error = IF(?, 1, engine_error)
              WHERE id = ?",
            [Phase::ABORTED->value, $this->clock->sql(), $this->clock->sql(), $engineError, $id],
        );
        $this->appendEvents($id, [['seq' => $seq + 1, 'round' => $round, 'type' => 'result', 'payload' => ['result' => 'aborted', 'reason' => $reason]]]);
    }

    /**
     * Entscheidung E1 (M3-C Task 3): Sieg ohne ausgezahlte Belohnung markieren (combat_sessions.reward_pending = 1,
     * Migration 0008) – nach einem Sieg beim Cron-Nachholen oder wenn der Belohnungsschritt im Kampf-POST an einem
     * Programmfehler scheitert. Nur Sitzungen mit Status victory; schreibt selbst keine Belohnung.
     */
    public function markRewardPending(int $id): void
    {
        $this->db->run("UPDATE combat_sessions SET reward_pending = 1 WHERE id = ? AND status = 'victory'", [$id]);
    }

    /** Markierung reward_pending nach der Vergabe (oder wenn nichts mehr zu vergeben ist) entfernen. */
    public function clearRewardPending(int $id): void
    {
        $this->db->run('UPDATE combat_sessions SET reward_pending = 0 WHERE id = ?', [$id]);
    }

    /**
     * Ungesperrt: Sitzungen der Figur mit ausstehender Belohnung (älteste zuerst). Statisch und ohne Krypto, damit der
     * Haken in WorldService::lockWorld ohne den Kampfdienst (Inhalte laden) prüfen kann, ob es etwas zu tun gibt.
     * Läuft bei jeder schreibenden Anfrage: STRAIGHT_JOIN erzwingt, dass die Abfrage über den Index
     * ix_combat_sessions_reward_pending (Migration 0009) von den ausstehenden Sitzungen ausgeht und die Figur erst danach
     * über den Primärschlüssel von combat_participants prüft – die Kosten wachsen nicht mit der Kampfhistorie der Figur.
     * @return list<int> combat_sessions.id
     */
    public static function pendingRewardIds(Database $db, int $characterId): array
    {
        return array_map(static fn (array $r): int => (int) $r['id'], $db->all(
            "SELECT s.id FROM combat_sessions s STRAIGHT_JOIN combat_participants p ON p.combat_id = s.id
              WHERE s.reward_pending = 1 AND p.character_id = ? AND p.kind = 'character'
              ORDER BY s.id",
            [$characterId],
        ));
    }

    /**
     * Ereignisse mit seq > $sinceSeq in Reihenfolge.
     * @return list<Event>
     */
    public function events(int $id, int $sinceSeq): array
    {
        $out = [];
        foreach ($this->db->all('SELECT seq, round, type, payload FROM combat_events WHERE combat_id = ? AND seq > ? ORDER BY seq', [$id, $sinceSeq]) as $r) {
            $payload = json_decode((string) $r['payload'], true);
            $out[] = ['seq' => (int) $r['seq'], 'round' => (int) $r['round'], 'type' => (string) $r['type'], 'payload' => is_array($payload) ? $payload : []];
        }
        return $out;
    }

    /**
     * Gespeicherte Belohnung eines Kampfes (für Wiederholungen und Anzeige).
     * @return array{xp: int, gold: int, unlocks: list<string>}|null
     */
    public function reward(int $id, int $characterId): ?array
    {
        $row = $this->db->one('SELECT xp, gold, unlocks FROM combat_rewards WHERE combat_id = ? AND character_id = ?', [$id, $characterId]);
        if ($row === null) {
            return null;
        }
        $unlocks = json_decode((string) $row['unlocks'], true);
        return ['xp' => (int) $row['xp'], 'gold' => (int) $row['gold'], 'unlocks' => is_array($unlocks) ? array_values(array_map(strval(...), $unlocks)) : []];
    }

    /**
     * Meldung an die Spielleitung (anti_cheat_events), nie eine automatische Sperre.
     * @param array<string, mixed> $details
     */
    public function report(int $characterId, string $kind, array $details): void
    {
        $this->db->run(
            'INSERT INTO anti_cheat_events (character_id, account_id, kind, details, created_at)
             SELECT id, account_id, ?, ?, ? FROM characters WHERE id = ?',
            [$kind, json_encode($details, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE), $this->clock->sql(), $characterId],
        );
    }

    /** Sitzungsstatus aus der Engine-Phase. */
    public static function status(BattleState $state): string
    {
        return match ($state->phase) {
            Phase::PAUSED => 'paused',
            Phase::VICTORY => 'victory',
            Phase::DEFEAT => 'defeat',
            Phase::FLED => 'fled',
            Phase::ABORTED => 'aborted',
            default => 'active',
        };
    }

    /** Frist der laufenden Runde als DATETIME(3) (nur in SELECT_ACTION, sonst NULL). */
    private function deadlineSql(BattleState $state): ?string
    {
        if ($state->phase !== Phase::SELECT_ACTION) {
            return null;
        }
        $ms = CombatEngine::deadlineMs($state);
        return gmdate('Y-m-d H:i:s', intdiv($ms, 1000)) . sprintf('.%03d', $ms % 1000);
    }

    private static function contentHash(BattleState $state): string
    {
        $hash = $state->snapshot['contentHash'] ?? null;
        return is_string($hash) ? $hash : '';
    }

    private static function encode(BattleState $state): string
    {
        return json_encode($state->toArray(), JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION);
    }

    /**
     * Legt fehlende Teilnehmerzeilen an (Start, Beschwörungen); vorhandene bleiben unverändert (ODKU statt INSERT IGNORE:
     * Fremdschlüssel-/CHECK-Fehler einer NEUEN Zeile werfen, statt still verworfen zu werden – I-4).
     */
    private function syncParticipants(int $id, BattleState $state): void
    {
        foreach ($state->participants as $p) {
            $this->db->run(
                'INSERT INTO combat_participants (combat_id, slot, team, kind, character_id, enemy_key) VALUES (?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE combat_id = combat_id',
                [
                    $id, $p->slot, $p->team === 'player' ? 'players' : 'enemies',
                    match ($p->kind) { 'player' => 'character', 'summon' => 'summon', default => 'enemy' },
                    $p->characterId, $p->enemyKey,
                ],
            );
        }
    }

    /** @param list<Event> $events */
    private function appendEvents(int $id, array $events): void
    {
        foreach ($events as $e) {
            $this->db->run(
                'INSERT INTO combat_events (combat_id, seq, round, type, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)',
                [$id, $e['seq'], $e['round'], $e['type'], json_encode((object) $e['payload'], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE), $this->clock->sql()],
            );
        }
    }
}
