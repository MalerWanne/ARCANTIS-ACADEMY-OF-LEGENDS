<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Content;

/**
 * Schema- und Budgetprüfung der Zauber (content/spells/*.json).
 *
 * Das Budget folgt BALANCING.md §4: budget = 20 + 22 × Essenz + 3 × Mana + Seltenheitsbonus.
 * Der Wert einer Karte ist die Summe ihrer Bausteinwerte × Trefferchance / 100 (abgerundet).
 * Bausteinwerte stehen in BALANCING.md §8.5: Sätze aus §4 unverändert, alles Weitere als „Erweiterung von §4“
 * (EXTENSION_PRICE).
 */
final class SpellValidator
{
    public const SCHOOLS = ['inferno', 'frost', 'tempest', 'nature', 'umbra', 'celestial', 'astral', 'chronos'];
    public const SPELL_TARGETS = ['enemy', 'self', 'all_enemies', 'ally'];
    public const EFFECT_TARGETS = ['self', 'ally', 'enemy', 'all_enemies', 'all_allies', 'random_enemy'];
    public const SPEEDS = ['fast', 'normal', 'slow'];
    public const UNLOCKS = ['level1', 'tutorial', 'level2', 'level3'];
    public const RARITY_BONUS = ['common' => 0, 'rare' => 10, 'legendary' => 24];
    public const EFFECT_TYPES = ['damage', 'heal', 'shield', 'status', 'cleanse', 'drain', 'essence', 'draw', 'modify_duration'];
    public const CONDITIONS = ['target_has_status', 'resonance_at_least', 'hp_below_pct'];

    /** Flächenfaktor (§4: Flächenschaden × 1,8, Gruppenheilung × 1,8) für alle Bausteine mit Gruppenziel. */
    private const AREA_FACTOR = 1.8;
    /** Bedingte Bausteine zählen zur Hälfte (Beispiel „Glutpfeil“ in §4). */
    private const CONDITION_FACTOR = 0.5;

    /**
     * Statuspreise, die BALANCING.md §4 unverändert vorgibt: [Modell, Faktor].
     * value_round: Wert × Runden × Faktor.
     */
    public const SECTION4_STATUS_PRICE = [
        'burn' => ['value_round', 0.8],             // §4 dot
        'poison' => ['value_round', 0.8],           // §4 dot
        'regeneration' => ['value_round', 0.8],     // §4 hot
        'elemental_resist' => ['value_round', 1.5], // §4 ward (Bannkreis = Elementarresistenz, Spec §7.5)
        'weaken' => ['value_round', 2.0],           // §4 curse (Schwächung, COMBAT_SYSTEM.md §7)
    ];

    /**
     * Erweiterung von §4 (BALANCING.md §8.5, Tabelle „Erweiterung von §4“; ein Test hält beide gleich).
     * Modelle: value_round (Wert × Runden × Faktor), escalating (Wert × (1 + … + Runden) × Faktor),
     * value_once (Wert × Faktor), round (Runden × Faktor), chance_pct (× Chance / 100 × Faktor),
     * multiplier (× Faktor).
     */
    public const EXTENSION_PRICE = [
        'curse' => ['escalating', 0.8],
        'damage_reduction' => ['value_round', 1.5],
        'umbral_veil' => ['value_round', 1.5],
        'empower' => ['value_round', 1.0],
        'elemental_vulnerability' => ['value_round', 1.0],
        'crit_up' => ['value_round', 1.0],
        'lifesteal' => ['value_round', 0.25],
        'slow' => ['value_round', 3.0],
        'chilled' => ['value_round', 3.0],
        'stun' => ['round', 40.0],
        'time_runes' => ['value_once', 0.9],
        'chance' => ['chance_pct', 1.0],
        'single_school' => ['multiplier', 0.5],
        'elemental_only' => ['multiplier', 0.5],
    ];

    /**
     * Schulwähler von Elementarresistenz/-verwundbarkeit außer einer einzelnen Schule: `all` (jede Schadensschule
     * einschließlich `neutral`) und `elemental` (nur die acht Schulen, nicht `neutral`; Ruling 9, M3-C Task 6).
     */
    public const SCHOOL_SELECTORS = ['all', 'elemental'];

    /** Schule von Gegnern und Gegnerfähigkeiten ohne Schulbindung (kein Kreis-Modifikator, keine Reaktion). */
    public const NEUTRAL = 'neutral';
    /** Freischaltung einer Gegnerfähigkeit (keine Spielerkarte). */
    public const ENEMY_UNLOCK = 'enemy';

    /**
     * Prüft einen Zauber gegen das Schema; leere Liste = gültig.
     *
     * Mit $enemyKey wird eine Gegnerfähigkeit aus content/enemies.json geprüft (gleiches Schema wie Zauber):
     * Schlüssel `enemy.<gegner>.<slug(name)>`, Schule auch `neutral`, Freischaltung genau `enemy`.
     *
     * @param array<mixed> $spell
     * @param array<string, array<string, mixed>> $statuses
     * @return list<string>
     */
    public static function validate(array $spell, array $statuses, ?string $enemyKey = null): array
    {
        $errors = [];
        foreach (['key', 'school', 'name', 'tier', 'unlock', 'rarity', 'cost', 'accuracy', 'speed', 'target', 'effects', 'tags', 'purpose', 'art', 'vfx', 'sfx'] as $field) {
            if (!array_key_exists($field, $spell)) {
                $errors[] = 'Feld fehlt: ' . $field;
            }
        }
        if ($errors !== []) {
            return $errors;
        }
        $school = $spell['school'];
        $schools = $enemyKey === null ? self::SCHOOLS : [...self::SCHOOLS, self::NEUTRAL];
        if (!is_string($school) || !in_array($school, $schools, true)) {
            $errors[] = 'unbekannte Schule';
        }
        $prefix = $enemyKey === null ? (is_string($school) ? $school : '') : 'enemy.' . $enemyKey;
        if (!is_string($spell['name']) || $spell['name'] === '') {
            $errors[] = 'Name fehlt';
        } elseif ($spell['key'] !== $prefix . '.' . self::slug($spell['name'])) {
            $errors[] = $enemyKey === null ? 'Schlüssel passt nicht zu Schule und Name' : 'Schlüssel muss enemy.<gegner>.<name> sein';
        }
        if (!in_array($spell['tier'], [1, 2, 3], true)) {
            $errors[] = 'tier muss 1, 2 oder 3 sein';
        }
        if ($enemyKey === null ? !in_array($spell['unlock'], self::UNLOCKS, true) : $spell['unlock'] !== self::ENEMY_UNLOCK) {
            $errors[] = 'unbekannte Freischaltung';
        }
        if (!is_string($spell['rarity']) || !array_key_exists($spell['rarity'], self::RARITY_BONUS)) {
            $errors[] = 'unbekannte Seltenheit';
        }
        $cost = $spell['cost'];
        if (!is_array($cost) || !self::intIn($cost['essence'] ?? null, 0, 8) || !self::intIn($cost['mana'] ?? null, 0, 999)) {
            $errors[] = 'Kosten ungültig (Essenz 0–8, Mana ≥ 0)';
        }
        if (!self::intIn($spell['accuracy'], 5, 100)) {
            $errors[] = 'Trefferchance muss 5–100 sein';
        }
        if (!in_array($spell['speed'], self::SPEEDS, true)) {
            $errors[] = 'unbekanntes Tempo';
        }
        if (!in_array($spell['target'], self::SPELL_TARGETS, true)) {
            $errors[] = 'unbekannter Zieltyp';
        }
        if (!is_array($spell['tags']) || !array_is_list($spell['tags']) || array_filter($spell['tags'], 'is_string') !== $spell['tags']) {
            $errors[] = 'tags muss eine Liste von Texten sein';
        }
        foreach (['purpose', 'art', 'vfx', 'sfx'] as $field) {
            if (!is_string($spell[$field]) || $spell[$field] === '') {
                $errors[] = $field . ' fehlt';
            }
        }
        if (array_key_exists('budgetNote', $spell) && (!is_string($spell['budgetNote']) || trim($spell['budgetNote']) === '')) {
            $errors[] = 'budgetNote muss ein nicht leerer Text sein';
        }
        $effects = $spell['effects'];
        if (!is_array($effects) || $effects === [] || !array_is_list($effects)) {
            $errors[] = 'effects muss eine nicht leere Liste sein';
            return $errors;
        }
        foreach ($effects as $i => $effect) {
            foreach (self::validateEffect($effect, $statuses) as $error) {
                $errors[] = 'effects[' . $i . ']: ' . $error;
            }
            // Ein Baustein mit Ziel `enemy` braucht ein vom Spieler gewähltes Gegnerziel.
            if (is_array($effect) && ($effect['target'] ?? null) === 'enemy' && $spell['target'] !== 'enemy') {
                $errors[] = 'effects[' . $i . ']: Ziel enemy nur bei Zauberziel enemy (sonst all_enemies oder random_enemy)';
            }
        }
        return $errors;
    }

    /**
     * @param array<mixed> $spell gültiger Zauber (validate() liefert [])
     * @return array{budget: int, value: int, pct: int}
     */
    public static function budget(array $spell): array
    {
        $cost = is_array($spell['cost'] ?? null) ? $spell['cost'] : [];
        $rarity = is_string($spell['rarity'] ?? null) ? $spell['rarity'] : 'common';
        $budget = 20 + 22 * self::int($cost['essence'] ?? 0) + 3 * self::int($cost['mana'] ?? 0) + (self::RARITY_BONUS[$rarity] ?? 0);
        $raw = 0.0;
        foreach (is_array($spell['effects'] ?? null) ? $spell['effects'] : [] as $effect) {
            if (is_array($effect)) {
                $raw += self::effectValue($effect);
            }
        }
        $value = (int) floor($raw * self::int($spell['accuracy'] ?? 100) / 100 + 1e-9);
        return ['budget' => $budget, 'value' => $value, 'pct' => intdiv($value * 100, max(1, $budget))];
    }

    /** Schlüsselregel: Schule + "." + Name klein, ä→ae, ö→oe, ü→ue, ß→ss, Leerzeichen → "_". */
    public static function slug(string $name): string
    {
        return str_replace([' ', 'ä', 'ö', 'ü', 'ß'], ['_', 'ae', 'oe', 'ue', 'ss'], mb_strtolower($name));
    }

    /**
     * Bausteinwert nach BALANCING.md §8.5 (ohne Trefferchance); auch Grundlage der Gegner-KI-Bewertung.
     * @param array<mixed> $effect
     */
    public static function effectValue(array $effect): float
    {
        $area = in_array($effect['target'] ?? '', ['all_enemies', 'all_allies'], true) ? self::AREA_FACTOR : 1.0;
        $cond = isset($effect['condition']) ? self::CONDITION_FACTOR : 1.0;
        $base = self::int($effect['base'] ?? 0);
        $value = match ($effect['type'] ?? '') {
            'damage' => $base,
            'heal' => $base * 1.1,
            'shield' => $base * 0.9,
            'drain' => $base + $base * self::int($effect['healPct'] ?? 0) / 100 * 0.6,
            'cleanse' => 15 * self::int($effect['count'] ?? 0),
            'essence' => 25 * abs(self::int($effect['delta'] ?? 0)),
            'draw' => 18 * self::int($effect['count'] ?? 0),
            'modify_duration' => 12 * abs(self::int($effect['delta'] ?? 0)),
            'status' => self::statusValue($effect),
            default => 0,
        };
        return $value * $area * $cond;
    }

    /**
     * @param array<mixed> $effect
     */
    private static function statusValue(array $effect): float
    {
        $key = is_string($effect['status'] ?? null) ? $effect['status'] : '';
        $price = self::statusPrice($key);
        if ($price === null) {
            return 0.0;
        }
        [$model, $factor] = $price;
        $v = self::int($effect['value'] ?? 0);
        $d = self::int($effect['duration'] ?? 0);
        $price = match ($model) {
            'value_round' => $v * $d * $factor,
            'escalating' => $v * intdiv($d * ($d + 1), 2) * $factor,
            'value_once' => $v * $factor,
            default => $d * $factor,
        };
        $price *= max(1, self::int($effect['stacks'] ?? 1));
        $price *= self::int($effect['chance'] ?? 100) / 100 * self::EXTENSION_PRICE['chance'][1];
        $school = $effect['school'] ?? null;
        if ($school === 'elemental') {
            $price *= self::EXTENSION_PRICE['elemental_only'][1];
        } elseif ($school !== null && $school !== 'all') {
            $price *= self::EXTENSION_PRICE['single_school'][1];
        }
        return $price;
    }

    /**
     * @param mixed $effect
     * @param array<string, array<string, mixed>> $statuses
     * @return list<string>
     */
    private static function validateEffect(mixed $effect, array $statuses): array
    {
        if (!is_array($effect)) {
            return ['Baustein ist kein Objekt'];
        }
        $type = $effect['type'] ?? null;
        if (!in_array($type, self::EFFECT_TYPES, true)) {
            return ['unbekannter Baustein'];
        }
        $errors = [];
        if (!in_array($effect['target'] ?? null, self::EFFECT_TARGETS, true)) {
            $errors[] = 'unbekanntes Ziel';
        }
        $positive = static fn (string $f, int $max = 999): bool => self::intIn($effect[$f] ?? null, 1, $max);
        switch ($type) {
            case 'damage':
            case 'heal':
                if (!$positive('base')) {
                    $errors[] = 'base muss > 0 sein';
                }
                if (isset($effect['school']) && !in_array($effect['school'], self::SCHOOLS, true)) {
                    $errors[] = 'unbekannte Schule';
                }
                break;
            case 'shield':
                if (!$positive('base') || !$positive('duration', 9)) {
                    $errors[] = 'shield braucht base und duration';
                }
                break;
            case 'drain':
                if (!$positive('base') || !$positive('healPct', 100)) {
                    $errors[] = 'drain braucht base und healPct 1–100';
                }
                break;
            case 'cleanse':
            case 'draw':
                if (!$positive('count', 3)) {
                    $errors[] = 'count muss 1–3 sein';
                }
                break;
            case 'essence':
                if (!self::intIn($effect['delta'] ?? null, -3, 3) || $effect['delta'] === 0) {
                    $errors[] = 'delta muss −3…3 und ≠ 0 sein';
                }
                break;
            case 'modify_duration':
                if (!self::intIn($effect['delta'] ?? null, -3, 3) || $effect['delta'] === 0 || !in_array($effect['side'] ?? null, ['buffs', 'debuffs'], true)) {
                    $errors[] = 'modify_duration braucht delta −3…3 (≠ 0) und side buffs|debuffs';
                }
                break;
            case 'status':
                $errors = array_merge($errors, self::validateStatusEffect($effect, $statuses));
                break;
        }
        if (array_key_exists('condition', $effect)) {
            $errors = array_merge($errors, self::validateCondition($effect['condition'], $statuses));
        }
        return $errors;
    }

    /**
     * @param array<mixed> $effect
     * @param array<string, array<string, mixed>> $statuses
     * @return list<string>
     */
    private static function validateStatusEffect(array $effect, array $statuses): array
    {
        $key = $effect['status'] ?? null;
        if (!is_string($key) || !isset($statuses[$key])) {
            return ['unbekannter Status'];
        }
        $status = $statuses[$key];
        if (($status['instant'] ?? false) === true) {
            return ['sofortige Effekte über eigenen Baustein (' . $key . ')'];
        }
        if ($key === 'shield') {
            return ['Schild über den Baustein shield'];
        }
        $errors = [];
        if (!self::intIn($effect['duration'] ?? null, 1, 9)) {
            $errors[] = 'duration muss 1–9 sein';
        }
        $rule = is_array($status['rule'] ?? null) ? $status['rule'] : [];
        if (isset($rule['unit'])) {
            if (!self::intIn($effect['value'] ?? null, 1, 999)) {
                $errors[] = 'value fehlt für ' . $key;
            }
        } elseif (array_key_exists('value', $effect)) {
            $errors[] = $key . ' hat keinen Wert';
        }
        if (array_key_exists('stacks', $effect) && !self::intIn($effect['stacks'], 1, 9)) {
            $errors[] = 'stacks muss 1–9 sein';
        }
        if (array_key_exists('chance', $effect) && !self::intIn($effect['chance'], 1, 100)) {
            $errors[] = 'chance muss 1–100 sein';
        }
        $needsSchool = in_array($key, ['elemental_resist', 'elemental_vulnerability'], true);
        $school = $effect['school'] ?? null;
        if ($needsSchool && !in_array($school, [...self::SCHOOL_SELECTORS, ...self::SCHOOLS], true)) {
            $errors[] = $key . ' braucht school (Schule, "all" oder "elemental")';
        }
        if (!$needsSchool && $school !== null) {
            $errors[] = 'school nur für Elementarresistenz/-verwundbarkeit';
        }
        if (self::statusPrice($key) === null) {
            $errors[] = 'kein Budgetpreis für ' . $key;
        }
        return $errors;
    }

    /**
     * @param array<string, array<string, mixed>> $statuses
     * @return list<string>
     */
    private static function validateCondition(mixed $condition, array $statuses): array
    {
        if (!is_array($condition) || count($condition) !== 1 || !in_array(array_key_first($condition), self::CONDITIONS, true)) {
            return ['Bedingung muss genau eine von ' . implode(', ', self::CONDITIONS) . ' sein'];
        }
        $value = reset($condition);
        return match (array_key_first($condition)) {
            'target_has_status' => is_string($value) && isset($statuses[$value]) ? [] : ['Bedingung: unbekannter Status'],
            'resonance_at_least' => self::intIn($value, 1, 3) ? [] : ['Bedingung: Resonanz 1–3'],
            default => self::intIn($value, 1, 99) ? [] : ['Bedingung: LP-Prozent 1–99'],
        };
    }

    /** @return array{0: string, 1: float}|null */
    private static function statusPrice(string $key): ?array
    {
        if (in_array($key, ['chance', 'single_school', 'elemental_only'], true)) {
            return null;
        }
        return self::SECTION4_STATUS_PRICE[$key] ?? self::EXTENSION_PRICE[$key] ?? null;
    }

    private static function intIn(mixed $v, int $min, int $max): bool
    {
        return is_int($v) && $v >= $min && $v <= $max;
    }

    private static function int(mixed $v): int
    {
        return is_int($v) ? $v : 0;
    }
}
