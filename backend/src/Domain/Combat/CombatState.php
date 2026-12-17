<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat;

use Arcantis\Infra\Database;
use Arcantis\Kernel\HttpException;

/**
 * Kampfzustand eines Charakters (Tabelle character_combat_state).
 *
 * - Seit 0006 hat jede Figur eine Zeile (Anlage mit dem Charakter, Rückfüllung in der Migration); eine dennoch fehlende
 *   Zeile gilt als idle. Lesen (isInCombat, GET /world/state) schreibt nie.
 * - Sperrreihenfolge: CombatLock::acquire (Kampfzeile) → combat_idempotency (eigene Zeile) → Position → combat_sessions →
 *   Teilnehmer/Belohnungen.
 *   enterLocked()/leaveLocked() setzen voraus, dass acquire() in DERSELBEN Transaktion lief; enter()/leave() sind
 *   Hüllen mit eigener Transaktion.
 * - state_version steigt bei jedem Wechsel; enterLocked() mit veralteter erwarteter Version → 409 stale_state.
 * - Kein HTTP-Endpunkt ruft enter()/leave() auf (der Kampfbeginn kommt mit der Engine in M3-B).
 * - Keine Belohnungen: Diese Klasse vergibt weder Gold noch XP noch Gegenstände.
 *
 * leave()/leaveLocked() liefern die gespeicherte Rückkehrposition und setzen die Zeile auf idle zurück, schreiben die
 * Position aber NICHT nach character_positions – das entscheidet der Aufrufer (Kampfende), in derselben Transaktion.
 */
final class CombatState
{
    private const REF_PATTERN = '/^[a-z0-9_.:-]{1,64}$/';
    private const MAP_PATTERN = '/^[a-z0-9_.]{1,48}$/';
    /** DECIMAL(7,3): höchstens 9999,999. */
    private const MAX_COORD = 9999.999;

    private readonly CombatLock $lock;

    public function __construct(private readonly Database $db)
    {
        $this->lock = new CombatLock($db);
    }

    public function isInCombat(int $characterId): bool
    {
        return $this->db->scalar(
            "SELECT 1 FROM character_combat_state WHERE character_id = ? AND status = 'in_combat'",
            [$characterId],
        ) !== null;
    }

    /**
     * Beginnt einen Kampf in eigener Transaktion (Hülle um acquire + enterLocked). Wirft HttpException 409 in_combat,
     * wenn schon einer läuft (der laufende bleibt unverändert), und \InvalidArgumentException bei ungültiger Eingabe.
     * @param array{map: string, x: float, y: float} $returnPos
     * @return int neue Zustandsversion
     */
    public function enter(int $characterId, string $combatRef, array $returnPos): int
    {
        self::validate($combatRef, $returnPos);
        return $this->db->transaction(function () use ($characterId, $combatRef, $returnPos): int {
            $state = $this->lock->acquire($characterId);
            return $this->enterLocked($characterId, $combatRef, $returnPos, $state['stateVersion']);
        });
    }

    /**
     * Beginnt einen Kampf; CombatLock::acquire muss in derselben Transaktion gelaufen sein (sonst \LogicException).
     * 409 in_combat, wenn schon ein Kampf läuft; 409 stale_state, wenn $expectedVersion nicht mehr aktuell ist.
     * @param array{map: string, x: float, y: float} $returnPos
     * @param int|null $combatId combat_sessions.id (M3-B), sonst NULL
     * @return int neue Zustandsversion
     */
    public function enterLocked(int $characterId, string $combatRef, array $returnPos, int $expectedVersion, ?int $combatId = null): int
    {
        self::validate($combatRef, $returnPos);
        $row = $this->lockedRow($characterId);
        if ($row['status'] === 'in_combat') {
            throw HttpException::conflict('in_combat', 'Du befindest dich bereits in einem Kampf.');
        }
        if ((int) $row['state_version'] !== $expectedVersion) {
            throw HttpException::conflict('stale_state', 'Dein Spielstand hat sich inzwischen geändert. Bitte versuche es erneut.');
        }
        $this->db->run(
            "UPDATE character_combat_state SET status = 'in_combat', combat_ref = ?, combat_id = ?, return_map = ?, return_x = ?, return_y = ?,
                    state_version = state_version + 1, updated_at = UTC_TIMESTAMP(3)
              WHERE character_id = ?",
            [$combatRef, $combatId, $returnPos['map'], round((float) $returnPos['x'], 3), round((float) $returnPos['y'], 3), $characterId],
        );
        return $expectedVersion + 1;
    }

    /**
     * Beendet den Kampf in eigener Transaktion: liefert die gespeicherte Rückkehrposition und setzt die Zeile auf idle.
     * Ohne laufenden Kampf (keine Zeile oder idle): HttpException 409 not_in_combat.
     * @return array{map: string, x: float, y: float}
     */
    public function leave(int $characterId): array
    {
        return $this->db->transaction(function () use ($characterId): array {
            $state = $this->lock->acquire($characterId);
            if ($state['status'] !== 'in_combat' || $state['combatRef'] === null) {
                throw HttpException::conflict('not_in_combat', 'Du befindest dich in keinem Kampf.');
            }
            return $this->leaveLocked($characterId, $state['combatRef']);
        });
    }

    /**
     * Beendet genau den Kampf $combatRef; CombatLock::acquire muss in derselben Transaktion gelaufen sein.
     * 409 not_in_combat ohne laufenden Kampf, 409 combat_mismatch bei fremder Kampfreferenz (nichts wird geändert).
     * @return array{map: string, x: float, y: float}
     */
    public function leaveLocked(int $characterId, string $combatRef): array
    {
        $row = $this->lockedRow($characterId);
        if ($row['status'] !== 'in_combat') {
            throw HttpException::conflict('not_in_combat', 'Du befindest dich in keinem Kampf.');
        }
        if ($row['combat_ref'] !== $combatRef) {
            throw HttpException::conflict('combat_mismatch', 'Dieser Kampf ist nicht mehr aktuell.');
        }
        $this->db->run(
            "UPDATE character_combat_state SET status = 'idle', combat_ref = NULL, combat_id = NULL, return_map = NULL, return_x = NULL, return_y = NULL,
                    state_version = state_version + 1, updated_at = UTC_TIMESTAMP(3)
              WHERE character_id = ?",
            [$characterId],
        );
        return ['map' => (string) $row['return_map'], 'x' => (float) $row['return_x'], 'y' => (float) $row['return_y']];
    }

    /**
     * Liest die (bereits durch acquire gesperrte) Zeile erneut unter Sperre. Fehlt die Transaktion oder die Zeile,
     * wurde acquire() nicht gerufen – ein Programmierfehler, kein Spielerfehler.
     * @return array<string, mixed>
     */
    private function lockedRow(int $characterId): array
    {
        if (!$this->db->pdo->inTransaction()) {
            throw new \LogicException('Kampfzustand nur innerhalb einer Transaktion nach CombatLock::acquire ändern.');
        }
        return $this->db->one(
            'SELECT status, combat_ref, return_map, return_x, return_y, state_version FROM character_combat_state WHERE character_id = ? FOR UPDATE',
            [$characterId],
        ) ?? throw new \LogicException('CombatLock::acquire fehlt: keine Kampfzeile für Charakter ' . $characterId . '.');
    }

    /** @param array{map: string, x: float, y: float} $returnPos */
    private static function validate(string $combatRef, array $returnPos): void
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
    }

    private static function validCoord(mixed $v): bool
    {
        return (is_float($v) || is_int($v)) && is_finite((float) $v) && $v >= 0 && $v <= self::MAX_COORD;
    }
}
