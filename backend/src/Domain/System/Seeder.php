<?php

declare(strict_types=1);

namespace Arcantis\Domain\System;

use Arcantis\Domain\Content\SharedData;
use Arcantis\Infra\Database;

/**
 * Idempotente Stammdaten: exakt sechs öffentliche Ränge, Berechtigungskatalog,
 * Standard-Rollenrechte, Standard-Systemeinstellungen. Löscht nie Daten.
 */
final class Seeder
{
    public const DEFAULT_SETTINGS = [
        'registration.open' => true,
        'beta.only' => false,
        'maintenance.enabled' => false,
        'maintenance.message' => 'ARCANTIS wird gerade gewartet. Bitte versuche es in Kürze erneut.',
        'character.slots' => 3,
        'character.slots.premium_bonus' => 2,
        'level.max' => 20,
        'game.version' => ARCANTIS_VERSION,
    ];

    public function __construct(private readonly Database $db)
    {
    }

    public function run(): void
    {
        $this->db->transaction(function (Database $db): void {
            foreach (SharedData::ranks() as $r) {
                $db->run(
                    'INSERT INTO roles (id, role_key, name, color_primary, color_secondary, symbol, is_staff, sort_order)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                     ON DUPLICATE KEY UPDATE role_key = VALUES(role_key), name = VALUES(name), color_primary = VALUES(color_primary),
                       color_secondary = VALUES(color_secondary), symbol = VALUES(symbol), is_staff = VALUES(is_staff), sort_order = VALUES(sort_order)',
                    [(int) $r['id'], $r['key'], $r['name'], $r['primary'], $r['secondary'], $r['symbol'], $r['staff'] ? 1 : 0, (int) $r['sort']],
                );
            }
            $roleIds = [];
            foreach ($db->all('SELECT id, role_key FROM roles') as $row) {
                $roleIds[(string) $row['role_key']] = (int) $row['id'];
            }
            // Rollen-Standardrechte stammen ausschließlich aus shared/data/permissions.json: vollständig abgleichen,
            // damit entfernte Zuordnungen nicht in der Datenbank weiterleben. Account-Ausnahmen liegen getrennt.
            $db->run('DELETE FROM role_permissions');
            foreach (SharedData::permissions() as $p) {
                $db->run(
                    'INSERT INTO permissions (perm_key, description, is_critical) VALUES (?, ?, ?)
                     ON DUPLICATE KEY UPDATE description = VALUES(description), is_critical = VALUES(is_critical)',
                    [$p['key'], $p['description'], $p['critical'] ? 1 : 0],
                );
                $permId = (int) $db->scalar('SELECT id FROM permissions WHERE perm_key = ?', [$p['key']]);
                foreach ($p['roles'] as $roleKey) {
                    if ($p['critical']) {
                        continue; // kritische Rechte nie über Rollen
                    }
                    $db->run('INSERT IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)', [$roleIds[$roleKey], $permId]);
                }
            }
            foreach (self::DEFAULT_SETTINGS as $key => $value) {
                $db->run(
                    'INSERT IGNORE INTO system_settings (setting_key, setting_value, updated_at) VALUES (?, ?, UTC_TIMESTAMP(3))',
                    [$key, json_encode($value, JSON_UNESCAPED_UNICODE)],
                );
            }
            // Die Spielversion gehört zum Code, nicht zur Betreiberkonfiguration: `seed` zieht sie bei jedem Update nach.
            $db->run(
                "UPDATE system_settings SET setting_value = ?, updated_at = UTC_TIMESTAMP(3) WHERE setting_key = 'game.version'",
                [json_encode(ARCANTIS_VERSION)],
            );
        });
    }
}
