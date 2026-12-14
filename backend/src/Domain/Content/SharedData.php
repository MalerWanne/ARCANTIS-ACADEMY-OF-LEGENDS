<?php

declare(strict_types=1);

namespace Arcantis\Domain\Content;

/**
 * Lädt die gemeinsamen Definitionen aus shared/data (eine Quelle für Client und Server).
 */
final class SharedData
{
    /** @var array<string, array<string, mixed>> */
    private static array $cache = [];

    /** @return array<string, mixed> */
    public static function load(string $name): array
    {
        if (!isset(self::$cache[$name])) {
            $file = ARCANTIS_ROOT . '/shared/data/' . basename($name) . '.json';
            $data = json_decode((string) file_get_contents($file), true, 32, JSON_THROW_ON_ERROR);
            self::$cache[$name] = is_array($data) ? $data : [];
        }
        return self::$cache[$name];
    }

    /** @return list<array<string, mixed>> */
    public static function ranks(): array
    {
        return self::load('ranks')['ranks'];
    }

    /** @return list<string> */
    public static function schoolKeys(): array
    {
        return array_column(self::load('schools')['schools'], 'key');
    }

    /** @return list<array{key: string, description: string, critical: bool, roles: list<string>}> */
    public static function permissions(): array
    {
        return self::load('permissions')['permissions'];
    }
}
