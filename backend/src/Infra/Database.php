<?php

declare(strict_types=1);

namespace Arcantis\Infra;

use PDO;
use PDOStatement;

/**
 * Dünner PDO-Wrapper. Ausschließlich Prepared Statements, echte Server-Prepares,
 * UTC-Session, Transaktionen mit Deadlock-Wiederholung.
 */
final class Database
{
    private int $depth = 0;
    /** Zählt jede über transaction() begonnene Transaktion (auch Wiederholungen nach Deadlock). */
    private int $generation = 0;

    public function __construct(public readonly PDO $pdo)
    {
    }

    /** @param array{host: string, port?: int, name: string, user: string, password: string} $c */
    public static function connect(array $c): self
    {
        $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $c['host'], $c['port'] ?? 3306, $c['name']);
        $pdo = new PDO($dsn, $c['user'], $c['password'], [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
            PDO::ATTR_STRINGIFY_FETCHES => false,
        ]);
        $pdo->exec("SET time_zone = '+00:00', sql_mode = 'STRICT_ALL_TABLES,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION,ERROR_FOR_DIVISION_BY_ZERO'");
        return new self($pdo);
    }

    /** @param array<string|int, mixed> $params */
    public function run(string $sql, array $params = []): PDOStatement
    {
        $stmt = $this->pdo->prepare($sql);
        foreach ($params as $key => $value) {
            $name = is_int($key) ? $key + 1 : ':' . ltrim($key, ':');
            $type = match (true) {
                is_int($value) => PDO::PARAM_INT,
                is_bool($value) => PDO::PARAM_BOOL,
                $value === null => PDO::PARAM_NULL,
                default => PDO::PARAM_STR,
            };
            $stmt->bindValue($name, $value, $type);
        }
        $stmt->execute();
        return $stmt;
    }

    /**
     * @param array<string|int, mixed> $params
     * @return array<string, mixed>|null
     */
    public function one(string $sql, array $params = []): ?array
    {
        $row = $this->run($sql, $params)->fetch();
        return $row === false ? null : $row;
    }

    /**
     * @param array<string|int, mixed> $params
     * @return list<array<string, mixed>>
     */
    public function all(string $sql, array $params = []): array
    {
        /** @var list<array<string, mixed>> $rows */
        $rows = $this->run($sql, $params)->fetchAll();
        return $rows;
    }

    /** @param array<string|int, mixed> $params */
    public function scalar(string $sql, array $params = []): mixed
    {
        $v = $this->run($sql, $params)->fetchColumn();
        return $v === false ? null : $v;
    }

    public function lastId(): int
    {
        return (int) $this->pdo->lastInsertId();
    }

    /**
     * Kennung der laufenden, über transaction() geöffneten Transaktion; null außerhalb (oder bei einer direkt über
     * PDO geöffneten Transaktion). Jede neue Transaktion – auch die Wiederholung nach einem Deadlock – bekommt eine
     * neue Kennung; so kann nichts, was an eine Transaktion gebunden ist (CombatLock), über Commit/Rollback hinaus gelten.
     */
    public function transactionGeneration(): ?int
    {
        return $this->depth > 0 && $this->pdo->inTransaction() ? $this->generation : null;
    }

    /**
     * Führt $fn atomar aus. Verschachtelte Aufrufe laufen in der äußeren Transaktion.
     * Bei Deadlock/Lock-Timeout (1213/1205) wird bis zu 3-mal wiederholt (insgesamt 3 Versuche).
     *
     * Wichtig für $fn: eine \PDOException (insbesondere 1213/1205) NIE innerhalb von $fn auffangen und weiterarbeiten.
     * InnoDB hat die Transaktion bei einem Deadlock bereits zurückgerollt; nur wenn die Ausnahme diese Methode erreicht,
     * wird sauber wiederholt. Auffang-Regeln für „alles andere“ (CombatService::run, CombatRecovery::sweepSession)
     * nehmen \PDOException deshalb ausdrücklich aus (CombatRecovery::mustPropagate).
     *
     * @template T
     * @param callable(self): T $fn
     * @return T
     */
    public function transaction(callable $fn): mixed
    {
        if ($this->depth > 0) {
            return $fn($this);
        }
        $attempt = 0;
        while (true) {
            $attempt++;
            $this->pdo->beginTransaction();
            $this->generation++;
            $this->depth = 1;
            try {
                $result = $fn($this);
                $this->pdo->commit();
                $this->depth = 0;
                return $result;
            } catch (\Throwable $e) {
                if ($this->pdo->inTransaction()) {
                    $this->pdo->rollBack();
                }
                $this->depth = 0;
                $code = $e instanceof \PDOException ? (int) ($e->errorInfo[1] ?? 0) : 0;
                if (in_array($code, [1213, 1205], true) && $attempt < 3) {
                    usleep(20000 * $attempt);
                    continue;
                }
                throw $e;
            }
        }
    }
}
