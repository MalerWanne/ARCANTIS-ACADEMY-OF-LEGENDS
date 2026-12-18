<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Engine;

/** Kampfformeln (COMBAT_SYSTEM.md §8): ganzzahlig, nach jedem Faktor abgerundet, gedeckelt, nie negativ. */
final class Formulas
{
    public const RESISTANCE_CAP = 60;
    public const CRIT_CAP = 50;
    public const BONUS_CAP = 150;
    public const HEAL_BONUS_CAP = 100;
    public const CRIT_PERCENT = 150;
    public const HIT_MIN = 5;
    public const HIT_MAX = 100;

    /**
     * @param int $bonusSum Summe der additiven Boni in % (Schulschaden, Resonanz, Siegel, Kreis …), wirksam höchstens +150, mindestens -100
     * @param int $resistance Resistenz des Ziels in %
     * @param int $penetration Durchdringung des Wirkers in %
     */
    public static function damage(int $base, int $bonusSum, int $resistance, int $penetration): int
    {
        if ($base <= 0) {
            return 0;
        }
        $bonus = max(-100, min(self::BONUS_CAP, $bonusSum));
        $effRes = min(self::RESISTANCE_CAP, max(0, $resistance - $penetration));
        $value = intdiv($base * (100 + $bonus), 100);
        return max(0, intdiv($value * (100 - $effRes), 100));
    }

    public static function heal(int $base, int $healBonus, int $resonance): int
    {
        if ($base <= 0) {
            return 0;
        }
        $bonus = max(0, min(self::HEAL_BONUS_CAP, $healBonus)) + max(0, $resonance);
        return intdiv($base * (100 + $bonus), 100);
    }

    /** Wurf 1–100 ≤ Genauigkeit (Karte + Stat), gekappt auf 5–100. Zieht immer genau einmal (Rng::chance: in aller Regel ein Wort, selten mehr). */
    public static function hitRoll(Rng $rng, int $accuracy, int $accuracyStat): bool
    {
        $eff = max(self::HIT_MIN, min(self::HIT_MAX, $accuracy + $accuracyStat));
        return $rng->chance($eff);
    }

    /** Wurf 1–100 ≤ min(50, Krit) − Block. Zieht immer genau einmal (Rng::chance: in aller Regel ein Wort, selten mehr). */
    public static function critRoll(Rng $rng, int $critChance, int $block): bool
    {
        $eff = max(0, min(self::CRIT_CAP, max(0, $critChance)) - max(0, $block));
        return $rng->chance($eff);
    }

    public static function crit(int $damage): int
    {
        return intdiv($damage * self::CRIT_PERCENT, 100);
    }

    /**
     * Kreis-Modifikator in Prozentpunkten: +bonus, wenn das Ziel die Folgeschule des Wirkers im Ring ist,
     * −bonus, wenn der Wirker die Folgeschule des Ziels ist, sonst 0 (auch für unbekannte/neutrale Schulen).
     * Gilt nur für Schaden; Heilung ruft diese Funktion nicht auf.
     *
     * @param array<string, mixed> $config shared/data/combat.json → "circle" {ring: list<string>, bonus: int}
     */
    public static function circle(string $attackerSchool, string $targetSchool, array $config): int
    {
        $ring = $config['ring'] ?? null;
        $bonus = $config['bonus'] ?? null;
        if (!is_array($ring) || !array_is_list($ring) || !is_int($bonus)) {
            throw new \InvalidArgumentException('circle-Konfiguration ungültig');
        }
        $a = array_search($attackerSchool, $ring, true);
        $t = array_search($targetSchool, $ring, true);
        if ($a === false || $t === false) {
            return 0;
        }
        $n = count($ring);
        if (($a + 1) % $n === $t) {
            return $bonus;
        }
        if (($t + 1) % $n === $a) {
            return -$bonus;
        }
        return 0;
    }
}
