<?php

declare(strict_types=1);

namespace Arcantis\Domain\Character;

use Arcantis\Domain\Combat\Content\CombatContent;
use Arcantis\Domain\Content\SharedData;
use Arcantis\Domain\System\Settings;
use Arcantis\Domain\World\WorldService;
use Arcantis\Infra\Database;
use Arcantis\Kernel\HttpException;

/**
 * Charaktere eines Accounts: anlegen, auflisten, auswählen, löschen.
 * Jede Operation prüft den Besitz über die Session-Account-ID (IDOR-Schutz).
 */
final class CharacterService
{
    public const APPEARANCE_FIELDS = ['body', 'skin', 'face', 'eyes', 'eyeColor', 'hair', 'hairColor', 'outfit', 'robeColor'];

    /** Reservierte Namensbestandteile (Team, Story, Ränge). */
    private const RESERVED = ['gamemaster', 'gm', 'admin', 'administrator', 'moderator', 'owner', 'developer', 'support',
        'helper', 'assistent', 'betatester', 'premium', 'arcantis', 'vaelorian', 'namenlose', 'system', 'server'];

    public function __construct(
        private readonly Database $db,
        private readonly Settings $settings,
    ) {
    }

    public function slotLimit(int $accountId): int
    {
        $slots = $this->settings->int('character.slots');
        $premium = $this->db->scalar('SELECT 1 FROM accounts WHERE id = ? AND (role_id = 5 OR premium_until > UTC_TIMESTAMP(3))', [$accountId]);
        if ($premium !== null) {
            $slots += $this->settings->int('character.slots.premium_bonus');
        }
        return max(1, min(20, $slots));
    }

    /** @return list<array<string, mixed>> */
    public function list(int $accountId): array
    {
        $rows = $this->db->all(
            'SELECT id, name, school, level, xp, appearance, map_key, created_at, last_played_at
               FROM characters WHERE account_id = ? AND deleted_at IS NULL ORDER BY COALESCE(last_played_at, created_at) DESC',
            [$accountId],
        );
        return array_values(array_map(self::present(...), $rows));
    }

    /**
     * @param array<string, mixed> $appearance
     * @return array<string, mixed>
     */
    public function create(int $accountId, string $name, string $school, array $appearance): array
    {
        $name = self::normalizeName($name);
        $errors = [];
        $nameError = self::nameError($name);
        if ($nameError !== null) {
            $errors['name'] = $nameError;
        }
        if (!in_array($school, SharedData::schoolKeys(), true)) {
            $errors['school'] = 'Bitte wähle eine der acht Magieschulen.';
        }
        $cleanAppearance = [];
        $options = SharedData::load('character-options');
        foreach (self::APPEARANCE_FIELDS as $field) {
            $value = $appearance[$field] ?? null;
            $allowed = array_column($options[$field], 'key');
            if (!is_string($value) || !in_array($value, $allowed, true)) {
                $errors['appearance.' . $field] = 'Ungültige Auswahl.';
                continue;
            }
            $cleanAppearance[$field] = $value;
        }
        if ($errors !== []) {
            throw HttpException::badRequest('validation', 'Bitte prüfe deine Auswahl.', $errors);
        }

        return $this->db->transaction(function (Database $db) use ($accountId, $name, $school, $cleanAppearance): array {
            // Sperrt die Accountzeile: parallele Erstellungen können das Slotlimit nicht überschreiten.
            $db->one('SELECT id FROM accounts WHERE id = ? FOR UPDATE', [$accountId]);
            $count = (int) $db->scalar('SELECT COUNT(*) FROM characters WHERE account_id = ? AND deleted_at IS NULL', [$accountId]);
            if ($count >= $this->slotLimit($accountId)) {
                throw HttpException::conflict('slots_full', 'Alle Charakterplätze sind belegt.');
            }
            try {
                $db->run(
                    'INSERT INTO characters (account_id, name, school, appearance, map_key, created_at) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(3))',
                    [$accountId, $name, $school, json_encode($cleanAppearance, JSON_THROW_ON_ERROR), WorldService::START_MAP],
                );
            } catch (\PDOException $e) {
                if ((int) ($e->errorInfo[1] ?? 0) === 1062) {
                    throw HttpException::badRequest('validation', 'Bitte prüfe deine Auswahl.', ['name' => 'Dieser Name ist bereits vergeben.']);
                }
                throw $e;
            }
            $id = $db->lastId();
            // Jede Figur hat ab Anlage eine Kampfzeile (idle, Version 0): CombatLock sperrt sie als erste Sperre.
            $db->run(
                "INSERT INTO character_combat_state (character_id, status, state_version, updated_at) VALUES (?, 'idle', 0, UTC_TIMESTAMP(3))",
                [$id],
            );
            // Stufe-1-Grundzauber der eigenen Schule (M3-B); weitere Zauber schaltet der Kampf frei.
            $basic = CombatContent::basicSpellKeys(ARCANTIS_ROOT . '/content')[$school]
                ?? throw new \UnexpectedValueException('Kein Grundzauber für Schule ' . $school);
            $db->run(
                "INSERT INTO character_spells (character_id, spell_key, source, unlocked_at) VALUES (?, ?, 'level1', UTC_TIMESTAMP(3))",
                [$id, $basic],
            );
            return self::present((array) $db->one('SELECT id, name, school, level, xp, appearance, map_key, created_at, last_played_at FROM characters WHERE id = ?', [$id]));
        });
    }

    public function select(int $accountId, int $characterId): void
    {
        $this->owned($accountId, $characterId);
        $this->db->transaction(function (Database $db) use ($accountId, $characterId): void {
            $db->run('UPDATE characters SET last_played_at = UTC_TIMESTAMP(3) WHERE id = ?', [$characterId]);
            $db->run('UPDATE accounts SET last_character_id = ? WHERE id = ?', [$characterId, $accountId]);
        });
    }

    /** Weiche Löschung nach Namensbestätigung. Der Name wird frei, Daten bleiben für Support-Wiederherstellung erhalten. */
    public function delete(int $accountId, int $characterId, string $confirmName): void
    {
        $row = $this->owned($accountId, $characterId);
        if (mb_strtolower(trim($confirmName)) !== mb_strtolower((string) $row['name'])) {
            throw HttpException::badRequest('confirm_mismatch', 'Der eingegebene Name stimmt nicht überein.');
        }
        $this->db->transaction(function (Database $db) use ($accountId, $characterId): void {
            $db->run(
                'UPDATE characters SET deleted_name = name, name = NULL, deleted_at = UTC_TIMESTAMP(3) WHERE id = ? AND account_id = ? AND deleted_at IS NULL',
                [$characterId, $accountId],
            );
            $db->run('UPDATE accounts SET last_character_id = NULL WHERE id = ? AND last_character_id = ?', [$accountId, $characterId]);
        });
    }

    /** @return array<string, mixed> */
    private function owned(int $accountId, int $characterId): array
    {
        $row = $this->db->one('SELECT id, name FROM characters WHERE id = ? AND account_id = ? AND deleted_at IS NULL', [$characterId, $accountId]);
        if ($row === null) {
            throw HttpException::notFound('Charakter nicht gefunden.');
        }
        return $row;
    }

    public static function normalizeName(string $name): string
    {
        $name = trim(preg_replace('/\s+/u', ' ', $name) ?? '');
        return \Normalizer::normalize($name, \Normalizer::FORM_C) ?: $name;
    }

    public static function nameError(string $name): ?string
    {
        $len = mb_strlen($name);
        if ($len < 3 || $len > 16) {
            return 'Der Name muss zwischen 3 und 16 Zeichen lang sein.';
        }
        if (preg_match("/^\\p{Lu}?[\\p{L}][\\p{L}'\\- ]*[\\p{L}]$/u", $name) !== 1 || preg_match('/[^A-Za-zÀ-ÖØ-öø-ÿ\' \-]/u', $name) === 1) {
            return 'Erlaubt sind Buchstaben, ein Leerzeichen, Bindestrich oder Apostroph.';
        }
        if (preg_match("/['\\- ]{2,}/u", $name) === 1 || substr_count($name, ' ') > 1) {
            return 'Bitte keine doppelten Leer- oder Sonderzeichen.';
        }
        $compact = mb_strtolower(preg_replace("/['\\- ]/u", '', $name) ?? '');
        foreach (self::RESERVED as $word) {
            if ($compact === $word || (mb_strlen($word) >= 5 && str_contains($compact, $word))) {
                return 'Dieser Name ist reserviert.';
            }
        }
        return null;
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private static function present(array $row): array
    {
        return [
            'id' => (int) $row['id'],
            'name' => (string) $row['name'],
            'school' => (string) $row['school'],
            'level' => (int) $row['level'],
            'xp' => (int) $row['xp'],
            'appearance' => json_decode((string) $row['appearance'], true),
            'mapKey' => (string) $row['map_key'],
            'createdAt' => (string) $row['created_at'],
            'lastPlayedAt' => $row['last_played_at'] !== null ? (string) $row['last_played_at'] : null,
        ];
    }
}
