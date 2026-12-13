<?php

declare(strict_types=1);

namespace Arcantis\Domain\System;

use Arcantis\Infra\Database;

/** Serverseitig konfigurierbare Spielwerte (system_settings), pro Request gecacht. */
final class Settings
{
    /** @var array<string, mixed>|null */
    private ?array $cache = null;

    public function __construct(private readonly Database $db)
    {
    }

    public function get(string $key): mixed
    {
        if ($this->cache === null) {
            $this->cache = [];
            foreach ($this->db->all('SELECT setting_key, setting_value FROM system_settings') as $row) {
                $this->cache[(string) $row['setting_key']] = json_decode((string) $row['setting_value'], true);
            }
        }
        return $this->cache[$key] ?? (Seeder::DEFAULT_SETTINGS[$key] ?? null);
    }

    public function int(string $key): int
    {
        $v = $this->get($key);
        return is_numeric($v) ? (int) $v : 0;
    }

    public function bool(string $key): bool
    {
        return (bool) $this->get($key);
    }

    public function set(string $key, mixed $value, ?int $by = null): void
    {
        $this->db->run(
            'INSERT INTO system_settings (setting_key, setting_value, updated_at, updated_by) VALUES (?, ?, UTC_TIMESTAMP(3), ?)
             ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = VALUES(updated_at), updated_by = VALUES(updated_by)',
            [$key, json_encode($value, JSON_UNESCAPED_UNICODE), $by],
        );
        $this->cache = null;
    }
}
