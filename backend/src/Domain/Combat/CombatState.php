<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat;

use Arcantis\Infra\Database;
use Arcantis\Kernel\HttpException;

/**
 * Kampfzustand eines Charakters (Tabelle character_combat_state, Vorbereitung für M3).
 *
 * - Eine fehlende Zeile gilt als idle; die Zeile entsteht erst beim ersten enter() (keine Schreibzugriffe beim Lesen).
 * - Im Kampf lehnt WorldService Bewegung und Weltaktionen mit 409 in_combat ab.
 * - In M2 ruft KEIN HTTP-Endpunkt enter()/leave() auf: Nichts, was ein Client schickt, kann einen Kampf beginnen.
 * - Keine Belohnungen: Diese Klasse vergibt weder Gold noch XP noch Gegenstände.
 *
 * leave() liefert die gespeicherte Rückkehrposition und setzt die Zeile auf idle zurück, schreibt die Position aber
 * NICHT nach character_positions – das entscheidet der Aufrufer (M3-Kampfende), z. B. in derselben Transaktion.
 */
final class CombatState
{
    private const REF_PATTERN = '/^[a-z0-9_.:-]{1,64}$/';
    private const MAP_PATTERN = '/^[a-z0-9_.]{1,48}$/';
    /** DECIMAL(7,3): höchstens 9999,999. */
    private const MAX_COORD = 9999.999;

    public function __construct(private readonly Database $db)
    {
    }

    public function isInCombat(int $characterId): bool
    {
        return $this->db->scalar(
            "SELECT 1 FROM character_combat_state WHERE character_id = ? AND status = 'in_combat'",
            [$characterId],
        ) !== null;
    }

    /**
     * Beginnt einen Kampf. Wirft HttpException 409 in_combat, wenn schon einer läuft (der laufende bleibt unverändert),
     * und \InvalidArgumentException bei ungültiger Kampfreferenz oder Rückkehrposition.
     * @param array{map: string, x: float, y: float} $returnPos
     */
    public function enter(int $characterId, string $combatRef, array $returnPos): void
    {
        if (preg_match(self::REF_PATTERN, $combatRef) !== 1) {
            throw new \InvalidArgumentException('Ungültige Kampfreferenz.');
        }
        $map = $returnPos['map'] ?? null;
        $x = $returnPos['x'] ?? null;
        $y = $returnPos['y'] ?? null;
        if (!is_string($map) || preg_match(self::MAP_PATTERN, $map) !== 1 || !self::validCoord($x) || !self::validCoord($y)) {
            throw new \InvalidArgumentException('Ungültige Rückkehrposition.');
        }
        $this->db->transaction(function () use ($characterId, $combatRef, $map, $x, $y): void {
            $status = $this->db->scalar('SELECT status FROM character_combat_state WHERE character_id = ? FOR UPDATE', [$characterId]);
            if ($status === 'in_combat') {
                throw HttpException::conflict('in_combat', 'Du befindest dich bereits in einem Kampf.');
            }
            $this->db->run(
                "INSERT INTO character_combat_state (character_id, status, combat_ref, return_map, return_x, return_y, updated_at)
                 VALUES (?, 'in_combat', ?, ?, ?, ?, UTC_TIMESTAMP(3))
                 ON DUPLICATE KEY UPDATE status = VALUES(status), combat_ref = VALUES(combat_ref), return_map = VALUES(return_map),
                                         return_x = VALUES(return_x), return_y = VALUES(return_y), updated_at = VALUES(updated_at)",
                [$characterId, $combatRef, $map, round((float) $x, 3), round((float) $y, 3)],
            );
        });
    }

    /**
     * Beendet den Kampf: liefert die gespeicherte Rückkehrposition und setzt die Zeile auf idle (Felder NULL).
     * Ohne laufenden Kampf (keine Zeile oder idle): HttpException 409 not_in_combat.
     * @return array{map: string, x: float, y: float}
     */
    public function leave(int $characterId): array
    {
        return $this->db->transaction(function () use ($characterId): array {
            $row = $this->db->one(
                'SELECT status, return_map, return_x, return_y FROM character_combat_state WHERE character_id = ? FOR UPDATE',
                [$characterId],
            );
            if ($row === null || $row['status'] !== 'in_combat') {
                throw HttpException::conflict('not_in_combat', 'Du befindest dich in keinem Kampf.');
            }
            $this->db->run(
                "UPDATE character_combat_state SET status = 'idle', combat_ref = NULL, return_map = NULL, return_x = NULL, return_y = NULL,
                        updated_at = UTC_TIMESTAMP(3) WHERE character_id = ?",
                [$characterId],
            );
            return ['map' => (string) $row['return_map'], 'x' => (float) $row['return_x'], 'y' => (float) $row['return_y']];
        });
    }

    private static function validCoord(mixed $v): bool
    {
        return (is_float($v) || is_int($v)) && is_finite((float) $v) && $v >= 0 && $v <= self::MAX_COORD;
    }
}
