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
 * Charakter-Kampfzeile) vor dem Aufruf von once(). Sperrreihenfolge: character_combat_state → combat_idempotency
 * (Zeile desselben Charakters) → character_positions → …
 *
 * Erst einfügen, dann lesen (Fix-Welle M3-A, I1): Ein sperrendes Lesen (`SELECT … FOR UPDATE`) eines FEHLENDEN
 * Schlüssels nähme unter REPEATABLE READ eine Lückensperre; zwei VERSCHIEDENE Charaktere, deren neue Schlüssel in
 * dieselbe Indexlücke fallen (leere Tabelle, Supremum), blockierten dann gegenseitig ihr INSERT → Deadlock 1213.
 * Deshalb legt once() zuerst einen Platzhalter an (`INSERT … ON DUPLICATE KEY UPDATE`): ein neuer Schlüssel nimmt nur
 * eine Einfügeabsichtssperre (verträglich mit anderen Einfügungen) und die Datensatzsperre der eigenen neuen Zeile;
 * ein vorhandener Schlüssel wird exklusiv als Datensatz gesperrt (Primärschlüssel, keine Lücke) und dann gelesen.
 * Nach der Wirkung wird der Platzhalter mit Status und Antwort überschrieben. Wirft die Wirkung, rollt die Transaktion
 * den Platzhalter mit zurück – er ist nie für eine andere Transaktion sichtbar.
 *
 * Abgewiesene Anfragen, die trotzdem etwas festhalten sollen (z. B. ein Anti-Cheat-Ereignis in M3-B), müssen den
 * 4xx-Status als Ergebnis {status, body} ZURÜCKGEBEN statt zu werfen; dann bleiben Ereignis und gespeicherte
 * Ablehnung erhalten (und die Ablehnung wird bei Wiederholung ausgeliefert). Eine geworfene Ausnahme rollt alles zurück.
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
        if (!self::isValidKey($key)) {
            throw HttpException::badRequest('invalid_idempotency_key', 'Der Idempotenz-Schlüssel muss eine UUID (v4) sein.');
        }
        $hash = self::canonicalHash($payload);

        // Platzhalter anlegen; bei vorhandenem Schlüssel ändert ODKU nichts (rowCount 0), sperrt die Zeile aber exklusiv.
        $inserted = $this->db->run(
            "INSERT INTO combat_idempotency (character_id, idem_key, endpoint, request_hash, response_status, response_body, created_at)
             VALUES (?, ?, ?, ?, 0, '{}', UTC_TIMESTAMP(3))
             ON DUPLICATE KEY UPDATE character_id = character_id",
            [$characterId, $key, $endpoint, $hash],
        )->rowCount() === 1;
        if (!$inserted) {
            $row = $this->db->one(
                'SELECT endpoint, request_hash, response_status, response_body, created_at < (UTC_TIMESTAMP(3) - INTERVAL 1 DAY) AS expired
                 FROM combat_idempotency WHERE character_id = ? AND idem_key = ? FOR UPDATE',
                [$characterId, $key],
            );
            if ($row === null) {
                throw new \UnexpectedValueException('Idempotenz-Eintrag verschwunden: ' . $characterId);
            }
            if ((int) $row['expired'] === 1) {
                // Abgelaufen, aber noch nicht vom Cron entfernt: wie ein neuer Schlüssel behandeln (Zeile übernehmen).
                $this->db->run(
                    "UPDATE combat_idempotency SET endpoint = ?, request_hash = ?, response_status = 0, response_body = '{}', created_at = UTC_TIMESTAMP(3)
                     WHERE character_id = ? AND idem_key = ?",
                    [$endpoint, $hash, $characterId, $key],
                );
            } else {
                if ($row['endpoint'] !== $endpoint || $row['request_hash'] !== $hash) {
                    throw new HttpException(422, 'idempotency_conflict', 'Dieser Idempotenz-Schlüssel wurde bereits für eine andere Anfrage verwendet.');
                }
                /** @var array<string, mixed> $body */
                $body = json_decode((string) $row['response_body'], true, 512, JSON_THROW_ON_ERROR);
                return ['status' => (int) $row['response_status'], 'body' => $body, 'replayed' => true];
            }
        }

        $result = $effect();
        $this->db->run(
            'UPDATE combat_idempotency SET response_status = ?, response_body = ? WHERE character_id = ? AND idem_key = ?',
            [$result['status'], json_encode($result['body'], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE), $characterId, $key],
        );
        return ['status' => $result['status'], 'body' => $result['body'], 'replayed' => false];
    }

    /** Gültiger Idempotenz-Schlüssel: UUID v4 in Kleinbuchstaben (auch der Controller prüft damit vor jeder Wirkung). */
    public static function isValidKey(string $key): bool
    {
        return preg_match(self::UUID_V4, $key) === 1;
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
