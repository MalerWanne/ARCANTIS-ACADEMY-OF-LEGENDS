<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Content;

/**
 * Kampfinhalte: Zauber (content/spells/*.json), Statuseffekte (content/statuses.json),
 * Elementarreaktionen (content/reactions.json) und Kampfkonstanten (shared/data/combat.json).
 * Wird vollständig geprüft geladen; jeder Schemafehler ist ein Inhaltsfehler (\UnexpectedValueException).
 *
 * @phpstan-type Spell array{key: string, school: string, name: string, tier: int, unlock: string, rarity: string,
 *     cost: array{essence: int, mana: int}, accuracy: int, speed: string, target: string,
 *     effects: list<array<string, mixed>>, tags: list<string>, purpose: string, art: string, vfx: string, sfx: string,
 *     budgetNote?: string}
 * @phpstan-type Status array{key: string, name: string, category: string, side: string, school: string|null,
 *     stacking: string, priority: int, trigger: string, instant: bool, rule: array<string, mixed>,
 *     description: string, icon: string, tickSchool?: string|null}
 * @phpstan-type Reaction array{key: string, name: string, pair: array{0: string, 1: string},
 *     statusSchools: array<string, list<string>>, values: array<string, mixed>, description: string}
 */
final class CombatContent
{
    public const STATUS_CATEGORIES = ['damage', 'heal', 'protection', 'control', 'modifier'];
    public const STATUS_TRIGGERS = ['round_start', 'on_hit', 'on_cast', 'round_end', 'on_expire'];

    /**
     * @param array<string, Spell> $spells
     * @param array<string, Status> $statuses
     * @param list<Reaction> $reactions
     * @param array<string, mixed> $config
     */
    private function __construct(
        private readonly array $spells,
        private readonly array $statuses,
        private readonly array $reactions,
        private readonly array $config,
        private readonly string $hash,
    ) {
    }

    /**
     * @param string $contentRoot Verzeichnis content/ (mit spells/, statuses.json, reactions.json)
     * @param string $sharedRoot  Verzeichnis shared/data/ (mit combat.json)
     */
    public static function load(string $contentRoot, string $sharedRoot): self
    {
        $errors = [];
        $statuses = self::loadStatuses(self::json($contentRoot . '/statuses.json'), $errors);

        $spells = [];
        $files = glob($contentRoot . '/spells/*.json') ?: [];
        sort($files);
        foreach ($files as $file) {
            $data = self::json($file);
            $fileSchool = basename($file, '.json');
            if (($data['school'] ?? null) !== $fileSchool || !is_array($data['spells'] ?? null)) {
                $errors[] = $file . ': Feld school muss dem Dateinamen entsprechen, spells eine Liste sein';
                continue;
            }
            foreach ($data['spells'] as $i => $spell) {
                $key = is_array($spell) && is_string($spell['key'] ?? null) ? $spell['key'] : $fileSchool . '[' . $i . ']';
                if (!is_array($spell)) {
                    $errors[] = $key . ': kein Objekt';
                    continue;
                }
                $spellErrors = SpellValidator::validate($spell, $statuses);
                if (($spell['school'] ?? null) !== $fileSchool) {
                    $spellErrors[] = 'Schule passt nicht zur Datei';
                }
                if (isset($spells[$key])) {
                    $spellErrors[] = 'doppelter Schlüssel';
                }
                foreach ($spellErrors as $e) {
                    $errors[] = $key . ': ' . $e;
                }
                if ($spellErrors === []) {
                    /** @var Spell $spell */
                    $spells[$key] = $spell;
                }
            }
        }
        $reactions = self::loadReactions(self::json($contentRoot . '/reactions.json'), $statuses, $errors);
        $config = self::json($sharedRoot . '/combat.json');
        foreach (['essence', 'handSize', 'deckSize', 'decisionSeconds', 'resonancePct', 'caps', 'circle', 'cooldowns'] as $field) {
            if (!array_key_exists($field, $config)) {
                $errors[] = 'combat.json: Feld fehlt: ' . $field;
            }
        }
        if ($errors !== []) {
            throw new \UnexpectedValueException("Ungültige Kampfinhalte:\n" . implode("\n", $errors));
        }
        ksort($spells);
        $hash = hash('sha256', json_encode(
            ['spells' => $spells, 'statuses' => $statuses, 'reactions' => $reactions, 'config' => $config],
            JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE,
        ));
        return new self(self::ordered($spells), $statuses, $reactions, $config, $hash);
    }

    /**
     * Stufe-1-Grundzauber je Schule (erster Zauber mit `unlock = level1` in content/spells/<schule>.json), ohne die
     * vollständige Inhaltsprüfung – für die Charaktererstellung. Ergebnis je Verzeichnis im Prozess zwischengespeichert.
     * Die Rückfüllung in Migration 0007 trägt dieselbe Zuordnung fest ein (MigrationTest prüft die Gleichheit).
     * @return array<string, string> Schule → Zauberschlüssel
     */
    public static function basicSpellKeys(string $contentRoot): array
    {
        static $cache = [];
        if (isset($cache[$contentRoot])) {
            return $cache[$contentRoot];
        }
        $out = [];
        $files = glob($contentRoot . '/spells/*.json') ?: [];
        sort($files);
        foreach ($files as $file) {
            $data = self::json($file);
            $school = basename($file, '.json');
            foreach (is_array($data['spells'] ?? null) ? $data['spells'] : [] as $spell) {
                if (is_array($spell) && ($spell['unlock'] ?? null) === 'level1' && is_string($spell['key'] ?? null)) {
                    $out[$school] = $spell['key'];
                    break;
                }
            }
            if (!isset($out[$school])) {
                throw new \UnexpectedValueException('Kein Grundzauber (unlock level1) für Schule ' . $school);
            }
        }
        return $cache[$contentRoot] = $out;
    }

    /** @return Spell */
    public function spell(string $key): array
    {
        return $this->spells[$key] ?? throw new \UnexpectedValueException('Unbekannter Zauber: ' . $key);
    }

    /** @return array<string, Spell> Zauber nach Schulreihenfolge (schools.json) und Stufe */
    public function spells(): array
    {
        return $this->spells;
    }

    /** @return Status */
    public function status(string $key): array
    {
        return $this->statuses[$key] ?? throw new \UnexpectedValueException('Unbekannter Status: ' . $key);
    }

    /** @return array<string, Status> */
    public function statuses(): array
    {
        return $this->statuses;
    }

    /** @return list<Reaction> */
    public function reactions(): array
    {
        return $this->reactions;
    }

    /** @return array<string, mixed> */
    public function config(): array
    {
        return $this->config;
    }

    /** SHA-256 über Zauber, Status, Reaktionen und Kampfkonstanten (für `combat_sessions.content_hash`). */
    public function hash(): string
    {
        return $this->hash;
    }

    /**
     * @param array<string, Spell> $spells
     * @return array<string, Spell>
     */
    private static function ordered(array $spells): array
    {
        $rank = array_flip(SpellValidator::SCHOOLS);
        uasort($spells, static fn (array $a, array $b): int => [$rank[$a['school']] ?? 99, $a['tier']] <=> [$rank[$b['school']] ?? 99, $b['tier']]);
        return $spells;
    }

    /**
     * @param array<mixed> $data
     * @param list<string> $errors
     * @return array<string, Status>
     */
    private static function loadStatuses(array $data, array &$errors): array
    {
        $statuses = [];
        foreach (is_array($data['statuses'] ?? null) ? $data['statuses'] : [] as $i => $s) {
            $key = is_array($s) && is_string($s['key'] ?? null) ? $s['key'] : 'statuses[' . $i . ']';
            $ok = is_array($s)
                && is_string($s['name'] ?? null) && $s['name'] !== ''
                && in_array($s['category'] ?? null, self::STATUS_CATEGORIES, true)
                && in_array($s['side'] ?? null, ['buff', 'debuff'], true)
                && array_key_exists('school', $s) && ($s['school'] === null || in_array($s['school'], SpellValidator::SCHOOLS, true))
                && is_string($s['stacking'] ?? null) && preg_match('/^(refresh|max|ignore|stack:[1-9])$/', $s['stacking']) === 1
                && is_int($s['priority'] ?? null)
                && in_array($s['trigger'] ?? null, self::STATUS_TRIGGERS, true)
                && is_bool($s['instant'] ?? null)
                && is_array($s['rule'] ?? null) && is_string($s['rule']['kind'] ?? null)
                && is_string($s['description'] ?? null) && is_string($s['icon'] ?? null)
                && (($s['category'] ?? null) !== 'damage' || array_key_exists('tickSchool', $s));
            if (!$ok || isset($statuses[$key])) {
                $errors[] = 'Status ' . $key . ': Schema verletzt';
                continue;
            }
            /** @var Status $s */
            $statuses[$key] = $s;
        }
        if ($statuses === []) {
            $errors[] = 'statuses.json: keine Status';
        }
        return $statuses;
    }

    /**
     * @param array<mixed> $data
     * @param array<string, Status> $statuses
     * @param list<string> $errors
     * @return list<Reaction>
     */
    private static function loadReactions(array $data, array $statuses, array &$errors): array
    {
        $reactions = [];
        $seen = [];
        foreach (is_array($data['reactions'] ?? null) ? $data['reactions'] : [] as $i => $r) {
            $key = is_array($r) && is_string($r['key'] ?? null) ? $r['key'] : 'reactions[' . $i . ']';
            $pair = is_array($r) ? ($r['pair'] ?? null) : null;
            $ok = is_array($r) && is_string($r['name'] ?? null) && is_array($r['values'] ?? null) && is_string($r['description'] ?? null)
                && is_array($pair) && array_is_list($pair) && count($pair) === 2 && $pair[0] !== $pair[1]
                && in_array($pair[0], SpellValidator::SCHOOLS, true) && in_array($pair[1], SpellValidator::SCHOOLS, true)
                && is_array($r['statusSchools'] ?? null) && $r['statusSchools'] !== [];
            if ($ok) {
                foreach ($r['statusSchools'] as $school => $keys) {
                    if (!in_array($school, $pair, true) || !is_array($keys) || $keys === []) {
                        $ok = false;
                        continue;
                    }
                    foreach ($keys as $k) {
                        if (!is_string($k) || ($statuses[$k]['school'] ?? null) !== $school) {
                            $ok = false;
                        }
                    }
                }
                foreach ($pair as $school) {
                    if (isset($seen[$school])) {
                        $ok = false; // jede Schule gehört zu genau einem Paar
                    }
                    $seen[$school] = true;
                }
            }
            if (!$ok) {
                $errors[] = 'Reaktion ' . $key . ': Schema verletzt';
                continue;
            }
            /** @var Reaction $r */
            $reactions[] = $r;
        }
        return $reactions;
    }

    /** @return array<mixed> */
    private static function json(string $file): array
    {
        if (!is_file($file)) {
            throw new \UnexpectedValueException('Kampfinhalt fehlt: ' . $file);
        }
        try {
            $data = json_decode((string) file_get_contents($file), true, 64, JSON_THROW_ON_ERROR);
        } catch (\JsonException $e) {
            throw new \UnexpectedValueException('Kampfinhalt ist kein gültiges JSON: ' . $file, 0, $e);
        }
        return is_array($data) ? $data : [];
    }
}
