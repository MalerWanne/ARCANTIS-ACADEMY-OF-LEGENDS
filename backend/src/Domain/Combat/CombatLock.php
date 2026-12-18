<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat;

use Arcantis\Infra\Database;

/**
 * Erste Sperre jeder schreibenden Welt- und Kampfanfrage (M3-A).
 *
 * Verbindliche Sperrreihenfolge: character_combat_state → combat_idempotency (nur Zeile desselben Charakters) →
 * character_positions → combat_sessions → combat_participants/combat_actions/combat_events → characters (Zeile der
 * eigenen Figur: `UPDATE characters` in CombatGate::finish bzw. WorldService, danach addXp `FOR UPDATE` auf die schon
 * gehaltene Sperre) → character_spawn_cooldowns → Belohnungstabellen (combat_rewards, character_wallet_ledger,
 * character_wallets, character_spells, character_milestones, character_flags). anti_cheat_events wird per
 * `INSERT … SELECT … FROM characters` geschrieben (gemeinsame Sperre der Charakterzeile, nach der Sitzung); Rest-
 * Deadlocks mit Pfaden ohne Kampfzeile löst die 1213-Wiederholung in Database::transaction. `characters` wird
 * bewusst NICHT vor der Kampfzeile gesperrt (das kehrte die Reihenfolge aller Weltpfade um). Wer die Kampfzeile hält,
 * kann sicher prüfen, ob die Figur im Kampf ist,
 * und danach die Position sperren – ein gleichzeitiger Kampfbeginn und eine Bewegung schließen sich so gegenseitig aus.
 *
 * acquire() muss innerhalb einer laufenden Transaktion gerufen werden (sonst würde die Sperre sofort wieder
 * freigegeben). Eine fehlende Zeile (Bestandsfiguren vor 0006) wird als idle angelegt; Lesepfade (GET) rufen
 * acquire() deshalb NICHT auf.
 *
 * Erzwungene Reihenfolge (M3-B): acquire() merkt sich den Charakter für die laufende Transaktion. Spätere Sperren
 * (WorldService::lockPosition, CombatRepository::lockSession) rufen zuerst assertHeld() und werfen sonst
 * \LogicException('lock_order'). Die Registrierung hängt an der Database-Instanz (WeakMap, also je Verbindung, egal
 * welches CombatLock-Objekt sperrte) und an der Transaktionskennung Database::transactionGeneration(): nach Commit oder
 * Rollback – auch durch eine Ausnahme in Database::transaction oder eine Deadlock-Wiederholung – gilt eine neue
 * Kennung, die alte Registrierung zählt nicht mehr. Außerhalb einer Transaktion ist nichts gehalten.
 */
final class CombatLock
{
    /** @var \WeakMap<Database, array{generation: int, ids: array<int, true>}>|null */
    private static ?\WeakMap $held = null;

    public function __construct(private readonly Database $db)
    {
    }

    /** Hat acquire() die Kampfzeile dieses Charakters in der laufenden Transaktion dieser Verbindung gesperrt? */
    public function isHeld(int $characterId): bool
    {
        return self::heldIn($this->db, $characterId);
    }

    /** Wirft \LogicException('lock_order'), wenn die Kampfzeile in der laufenden Transaktion nicht über acquire() gesperrt wurde. */
    public static function assertHeld(Database $db, int $characterId): void
    {
        if (!self::heldIn($db, $characterId)) {
            throw new \LogicException('lock_order');
        }
    }

    private static function heldIn(Database $db, int $characterId): bool
    {
        $generation = $db->transactionGeneration();
        $entry = $generation === null ? null : self::$held[$db] ?? null;
        return $entry !== null && $entry['generation'] === $generation && isset($entry['ids'][$characterId]);
    }

    private function register(int $characterId): void
    {
        $generation = $this->db->transactionGeneration();
        if ($generation === null) {
            // Direkt über PDO geöffnete Transaktion: nicht verwaltet, also nie als gehalten registrieren (schlägt sicher fehl).
            return;
        }
        self::$held ??= new \WeakMap();
        $entry = self::$held[$this->db] ?? null;
        if ($entry === null || $entry['generation'] !== $generation) {
            $entry = ['generation' => $generation, 'ids' => []];
        }
        $entry['ids'][$characterId] = true;
        self::$held[$this->db] = $entry;
    }

    /**
     * @return array{status: 'idle'|'in_combat', combatRef: ?string, stateVersion: int}
     */
    public function acquire(int $characterId): array
    {
        if (!$this->db->pdo->inTransaction()) {
            throw new \LogicException('CombatLock::acquire braucht eine laufende Transaktion.');
        }
        // Erst direkt exklusiv sperren: INSERT IGNORE auf eine vorhandene Zeile nähme eine gemeinsame Sperre, deren
        // Aufwertung bei zwei gleichzeitigen Anfragen in einen Deadlock liefe. Der Normalfall (Zeile vorhanden) nimmt
        // so nur die exklusive Sperre.
        $row = $this->lockRow($characterId);
        if ($row === null) {
            $this->db->run(
                "INSERT IGNORE INTO character_combat_state (character_id, status, updated_at) VALUES (?, 'idle', UTC_TIMESTAMP(3))",
                [$characterId],
            );
            $row = $this->lockRow($characterId);
        }
        if ($row === null) {
            // INSERT IGNORE schlägt nur bei fehlendem Charakter (Fremdschlüssel) still fehl.
            throw new \UnexpectedValueException('Unbekannter Charakter: ' . $characterId);
        }
        $this->register($characterId);
        return [
            'status' => $row['status'] === 'in_combat' ? 'in_combat' : 'idle',
            'combatRef' => $row['combat_ref'] === null ? null : (string) $row['combat_ref'],
            'stateVersion' => (int) $row['state_version'],
        ];
    }

    /** @return array<string, mixed>|null */
    private function lockRow(int $characterId): ?array
    {
        return $this->db->one(
            'SELECT status, combat_ref, state_version FROM character_combat_state WHERE character_id = ? FOR UPDATE',
            [$characterId],
        );
    }
}
