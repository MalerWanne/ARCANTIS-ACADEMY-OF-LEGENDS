<?php

declare(strict_types=1);

namespace Arcantis\Infra;

/**
 * Führt database/migrations/NNNN_name.up.sql in Reihenfolge aus und merkt sich den Stand
 * in schema_migrations. Down-Dateien ermöglichen Rollback des letzten Schritts.
 * Hinweis: MariaDB/MySQL committen DDL implizit – Migrationen sind daher klein zu halten.
 */
final class Migrator
{
    public function __construct(private readonly Database $db, private readonly string $dir)
    {
    }

    private function ensureTable(): void
    {
        $this->db->pdo->exec('CREATE TABLE IF NOT EXISTS schema_migrations (
            version VARCHAR(128) NOT NULL PRIMARY KEY,
            applied_at DATETIME(3) NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
    }

    /** @return list<string> */
    public function available(): array
    {
        $files = glob($this->dir . '/*.up.sql') ?: [];
        sort($files, SORT_STRING);
        return array_map(static fn (string $f): string => basename($f, '.up.sql'), $files);
    }

    /** @return list<string> */
    public function applied(): array
    {
        $this->ensureTable();
        return array_map('strval', array_column($this->db->all('SELECT version FROM schema_migrations ORDER BY version'), 'version'));
    }

    /** @return list<string> neu angewendete Versionen */
    public function migrate(): array
    {
        $done = $this->applied();
        $applied = [];
        foreach ($this->available() as $version) {
            if (in_array($version, $done, true)) {
                continue;
            }
            $this->runFile($this->dir . '/' . $version . '.up.sql');
            $this->db->run('INSERT INTO schema_migrations (version, applied_at) VALUES (?, UTC_TIMESTAMP(3))', [$version]);
            $applied[] = $version;
        }
        return $applied;
    }

    public function rollback(): ?string
    {
        $done = $this->applied();
        $last = end($done);
        if ($last === false) {
            return null;
        }
        $down = $this->dir . '/' . $last . '.down.sql';
        if (!is_file($down)) {
            throw new \RuntimeException("Keine Down-Migration für {$last}.");
        }
        $this->runFile($down);
        $this->db->run('DELETE FROM schema_migrations WHERE version = ?', [$last]);
        return $last;
    }

    private function runFile(string $file): void
    {
        $sql = (string) file_get_contents($file);
        $sql = preg_replace('/^\s*--.*$/m', '', $sql) ?? $sql;
        foreach (preg_split('/;\s*$/m', $sql) ?: [] as $statement) {
            $statement = trim($statement);
            if ($statement !== '') {
                $this->db->pdo->exec($statement);
            }
        }
    }
}
