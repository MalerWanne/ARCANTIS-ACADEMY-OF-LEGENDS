<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat;

use Arcantis\Infra\Database;

/**
 * Erste Sperre jeder schreibenden Welt- und Kampfanfrage (M3-A).
 *
 * Verbindliche Sperrreihenfolge: character_combat_state → combat_idempotency (nur Zeile desselben Charakters) →
 * character_positions → combat_sessions → combat_participants/Belohnungstabellen. Wer die Kampfzeile hält, kann sicher prüfen, ob die Figur im Kampf ist,
 * und danach die Position sperren – ein gleichzeitiger Kampfbeginn und eine Bewegung schließen sich so gegenseitig aus.
 *
 * acquire() muss innerhalb einer laufenden Transaktion gerufen werden (sonst würde die Sperre sofort wieder
 * freigegeben). Eine fehlende Zeile (Bestandsfiguren vor 0006) wird als idle angelegt; Lesepfade (GET) rufen
 * acquire() deshalb NICHT auf.
 */
final class CombatLock
{
    public function __construct(private readonly Database $db)
    {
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
