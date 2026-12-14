<?php

declare(strict_types=1);

namespace Arcantis\Domain\Character;

use Arcantis\Domain\Content\SharedData;

/**
 * Abgeleitete Charakterwerte aus Level, XP und Schule (Daten: shared/data/stats.json).
 * Außerhalb von Kämpfen sind HP und Mana voll. Reine Berechnung, keine Datenbank.
 */
final class CharacterStats
{
    public const MAX_LEVEL = 20;

    /** @return array{hp: int, hpMax: int, mana: int, manaMax: int, xp: int, xpLevelStart: int, xpNext: int} */
    public static function for(int $level, int $xp, string $school): array
    {
        $data = SharedData::load('stats');
        /** @var array<string, array{hpBase: int, hpPerLevel: int, manaBase: int, manaPerLevel: int}> $schools */
        $schools = $data['schools'];
        /** @var list<int> $curve */
        $curve = $data['xpCurve'];
        $def = $schools[$school] ?? throw new \InvalidArgumentException('Unbekannte Schule: ' . $school);
        $level = max(1, min(self::MAX_LEVEL, $level));
        $hpMax = $def['hpBase'] + ($level - 1) * $def['hpPerLevel'];
        $manaMax = $def['manaBase'] + ($level - 1) * $def['manaPerLevel'];
        $start = $curve[$level - 1];
        return [
            'hp' => $hpMax,
            'hpMax' => $hpMax,
            'mana' => $manaMax,
            'manaMax' => $manaMax,
            'xp' => max(0, $xp),
            'xpLevelStart' => $start,
            'xpNext' => $curve[$level] ?? $start,
        ];
    }
}
