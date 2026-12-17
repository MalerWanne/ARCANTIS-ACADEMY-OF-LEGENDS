<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat;

use Arcantis\Infra\Database;
use Arcantis\Kernel\HttpException;

/**
 * Idempotenz für Kampfendpunkte (M3-A): ein Eintrag je (Charakter, Schlüssel), gebunden an Endpunkt und
 * SHA-256 des kanonischen Inhalts, gültig 24 Stunden.
 *
 * - gleicher Schlüssel + gleicher Endpunkt + gleicher Inhalt → gespeicherte Antwort, Wirkung läuft nicht erneut;
 * - gleicher Schlüssel, anderer Inhalt oder Endpunkt → 422 idempotency_conflict;
 * - der Eintrag entsteht in derselben Transaktion wie die Wirkung; wirft die Wirkung, wird nichts gespeichert.
 *
 * Gleichzeitige Anfragen mit demselben Schlüssel serialisiert der Aufrufer über CombatLock::acquire (gleiche
 * Charakter-Kampfzeile) vor dem Aufruf von once().
 */
final class IdempotencyStore
{
    private const UUID_V4 = '/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/';

    public function __construct(private readonly Database $db)
    {
    }

    /**
     * @param array<string, mixed> $payload Inhalt der Anfrage (ohne Schlüssel selbst)
     * @param callable(): array{status: int, body: array<string, mixed>} $effect
     * @return array{status: int, body: array<string, mixed>, replayed: bool}
     */
    public function once(int $characterId, string $endpoint, string $key, array $payload, callable $effect): array
    {
        if (!$this->db->pdo->inTransaction()) {
            throw new \LogicException('IdempotencyStore::once braucht eine laufende Transaktion.');
        }
        if (preg_match(self::UUID_V4, $key) !== 1) {
            throw HttpException::badRequest('invalid_idempotency_key', 'Der Idempotenz-Schlüssel muss eine UUID (v4) sein.');
        }
        $hash = self::canonicalHash($payload);

        $row = $this->db->one(
            'SELECT endpoint, request_hash, response_status, response_body, created_at < (UTC_TIMESTAMP(3) - INTERVAL 1 DAY) AS expired
             FROM combat_idempotency WHERE character_id = ? AND idem_key = ? FOR UPDATE',
            [$characterId, $key],
        );
        if ($row !== null && (int) $row['expired'] === 1) {
            // Abgelaufen, aber noch nicht vom Cron entfernt: wie ein neuer Schlüssel behandeln.
            $this->db->run('DELETE FROM combat_idempotency WHERE character_id = ? AND idem_key = ?', [$characterId, $key]);
            $row = null;
        }
        if ($row !== null) {
            if ($row['endpoint'] !== $endpoint || $row['request_hash'] !== $hash) {
                throw new HttpException(422, 'idempotency_conflict', 'Dieser Idempotenz-Schlüssel wurde bereits für eine andere Anfrage verwendet.');
            }
            /** @var array<string, mixed> $body */
            $body = json_decode((string) $row['response_body'], true, 512, JSON_THROW_ON_ERROR);
            return ['status' => (int) $row['response_status'], 'body' => $body, 'replayed' => true];
        }

        $result = $effect();
        $this->db->run(
            'INSERT INTO combat_idempotency (character_id, idem_key, endpoint, request_hash, response_status, response_body, created_at)
             VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3))',
            [$characterId, $key, $endpoint, $hash, $result['status'], json_encode($result['body'], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)],
        );
        return ['status' => $result['status'], 'body' => $result['body'], 'replayed' => false];
    }

    /** SHA-256 über das JSON des rekursiv nach Schlüsseln sortierten Inhalts (Listen behalten ihre Reihenfolge). */
    /** @param array<string, mixed> $payload */
    public static function canonicalHash(array $payload): string
    {
        return hash('sha256', json_encode(self::sortKeys($payload), JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    }

    /** Löscht Einträge älter als 24 Stunden (Cron). @return int Anzahl gelöschter Zeilen */
    public static function purgeExpired(Database $db): int
    {
        return $db->run('DELETE FROM combat_idempotency WHERE created_at < (UTC_TIMESTAMP(3) - INTERVAL 1 DAY)')->rowCount();
    }

    private static function sortKeys(mixed $value): mixed
    {
        if (!is_array($value)) {
            return $value;
        }
        $sorted = array_map(self::sortKeys(...), $value);
        if (!array_is_list($sorted)) {
            ksort($sorted, SORT_STRING);
        }
        return $sorted;
    }
}
