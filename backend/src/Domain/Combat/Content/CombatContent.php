<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Content;

/**
 * Kampfinhalte: Zauber (content/spells/*.json), Statuseffekte (content/statuses.json),
 * Elementarreaktionen (content/reactions.json), Gegner (content/enemies.json) und Kampfkonstanten (shared/data/combat.json).
 * Gegnerfähigkeiten haben das Zauberschema (Schlüssel `enemy.<gegner>.<slug>`), sind aber keine Spielerkarten:
 * spells() liefert nur die 24 Zauber, abilities() die Gegnerfähigkeiten.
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
 * @phpstan-type StartStatus array{status: string, duration: int, value: int, stacks?: int, permanent: bool}
 * @phpstan-type Enemy array{key: string, name: string, school: string, level: int, hp: int, mana: int, initiative: int,
 *     profile: list<string>, abilities: list<array<string, mixed>>, deck: list<string>, tutorialDeck?: list<string>,
 *     startStatuses: list<StartStatus>, reward: array{xp: int, gold: int}, tutorialReward?: array{xp: int, gold: int},
 *     cooldownSeconds: int, kind: string,
 *     description?: string, boss?: array<string, mixed>}
 */
final class CombatContent
{
    public const STATUS_CATEGORIES = ['damage', 'heal', 'protection', 'control', 'modifier'];
    public const STATUS_TRIGGERS = ['round_start', 'on_hit', 'on_cast', 'round_end', 'on_expire'];
    public const ENEMY_PROFILES = ['aggressive', 'defensive', 'healer', 'controller', 'charger', 'phased', 'announcer'];
    public const ENEMY_KINDS = ['pve', 'boss', 'summon'];

    /**
     * @param array<string, Spell> $spells
     * @param array<string, Status> $statuses
     * @param list<Reaction> $reactions
     * @param array<string, mixed> $config
     * @param array<string, Enemy> $enemies
     * @param array<string, array<string, mixed>> $abilities
     */
    private function __construct(
        private readonly array $spells,
        private readonly array $statuses,
        private readonly array $reactions,
        private readonly array $config,
        private readonly string $hash,
        private readonly array $enemies,
        private readonly array $abilities,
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
        $enemyFile = $contentRoot . '/enemies.json';
        [$enemies, $abilities] = is_file($enemyFile)
            ? self::loadEnemies(self::json($enemyFile), $statuses, $errors)
            : [[], []];
        if (!is_file($enemyFile)) {
            $errors[] = 'Kampfinhalt fehlt: ' . $enemyFile;
        }
        $config = self::json($sharedRoot . '/combat.json');
        foreach (['essence', 'handSize', 'deckSize', 'decisionSeconds', 'initiative', 'resonancePct', 'caps', 'circle', 'cooldowns'] as $field) {
            if (!array_key_exists($field, $config)) {
                $errors[] = 'combat.json: Feld fehlt: ' . $field;
            }
        }
        if ($errors !== []) {
            throw new \UnexpectedValueException("Ungültige Kampfinhalte:\n" . implode("\n", $errors));
        }
        ksort($spells);
        $hash = hash('sha256', json_encode(
            ['spells' => $spells, 'statuses' => $statuses, 'reactions' => $reactions, 'config' => $config, 'enemies' => $enemies],
            JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE,
        ));
        return new self(self::ordered($spells), $statuses, $reactions, $config, $hash, $enemies, $abilities);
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

    /** @return Enemy */
    public function enemy(string $key): array
    {
        return $this->enemies[$key] ?? throw new \UnexpectedValueException('Unbekannter Gegner: ' . $key);
    }

    /** @return array<string, Enemy> Gegner in Dateireihenfolge */
    public function enemies(): array
    {
        return $this->enemies;
    }

    /** @return array<string, mixed> Gegnerfähigkeit (Zauberschema) */
    public function ability(string $key): array
    {
        return $this->abilities[$key] ?? throw new \UnexpectedValueException('Unbekannte Gegnerfähigkeit: ' . $key);
    }

    /** @return array<string, array<string, mixed>> alle Gegnerfähigkeiten nach Schlüssel `enemy.<gegner>.<slug>` */
    public function abilities(): array
    {
        return $this->abilities;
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

    /**
     * @param array<mixed> $data
     * @param array<string, Status> $statuses
     * @param list<string> $errors
     * @return array{0: array<string, Enemy>, 1: array<string, array<string, mixed>>}
     */
    private static function loadEnemies(array $data, array $statuses, array &$errors): array
    {
        $enemies = [];
        $abilities = [];
        $int = static fn (mixed $v, int $min, int $max = PHP_INT_MAX): bool => is_int($v) && $v >= $min && $v <= $max;
        $strList = static fn (mixed $v): bool => is_array($v) && $v !== [] && array_is_list($v) && array_filter($v, 'is_string') === $v;
        foreach (is_array($data['enemies'] ?? null) ? $data['enemies'] : [] as $i => $e) {
            $key = is_array($e) && is_string($e['key'] ?? null) ? $e['key'] : 'enemies[' . $i . ']';
            $fail = static function (string $msg) use (&$errors, $key): void {
                $errors[] = 'Gegner ' . $key . ': ' . $msg;
            };
            if (!is_array($e) || preg_match('/^[a-z][a-z_]*$/', $key) !== 1 || isset($enemies[$key])) {
                $fail('Schlüssel ungültig oder doppelt');
                continue;
            }
            $before = count($errors);
            if (!is_string($e['name'] ?? null) || $e['name'] === '') {
                $fail('Name fehlt');
            }
            if (!in_array($e['school'] ?? null, [...SpellValidator::SCHOOLS, SpellValidator::NEUTRAL], true)) {
                $fail('unbekannte Schule');
            }
            if (!$int($e['level'] ?? null, 1, 20) || !$int($e['hp'] ?? null, 1, 9999) || !$int($e['mana'] ?? null, 0, 999)
                || !$int($e['initiative'] ?? null, 0, 100) || !$int($e['cooldownSeconds'] ?? null, 0, 86400)) {
                $fail('level, hp, mana, initiative oder cooldownSeconds ungültig');
            }
            if (!$strList($e['profile'] ?? null) || array_diff($e['profile'], self::ENEMY_PROFILES) !== []) {
                $fail('profile muss eine Liste aus ' . implode(', ', self::ENEMY_PROFILES) . ' sein');
            }
            if (!in_array($e['kind'] ?? null, self::ENEMY_KINDS, true)) {
                $fail('kind muss pve, boss oder summon sein');
            }
            $reward = $e['reward'] ?? null;
            if (!is_array($reward) || !$int($reward['xp'] ?? null, 0) || !$int($reward['gold'] ?? null, 0)) {
                $fail('reward {xp, gold} ungültig');
            }
            // Erstsieg-Belohnung des Kampftutorials (nur Trainingspuppe, Task 8): optional, gleiches Schema wie reward.
            $tutorialReward = $e['tutorialReward'] ?? null;
            if (array_key_exists('tutorialReward', $e)
                && (!is_array($tutorialReward) || !$int($tutorialReward['xp'] ?? null, 0) || !$int($tutorialReward['gold'] ?? null, 0))) {
                $fail('tutorialReward {xp, gold} ungültig');
            }
            $own = [];
            foreach (is_array($e['abilities'] ?? null) && array_is_list($e['abilities']) ? $e['abilities'] : [] as $j => $a) {
                $aKey = is_array($a) && is_string($a['key'] ?? null) ? $a['key'] : $key . '.abilities[' . $j . ']';
                $aErrors = is_array($a) ? SpellValidator::validate($a, $statuses, $key) : ['kein Objekt'];
                if (isset($abilities[$aKey]) || isset($own[$aKey])) {
                    $aErrors[] = 'doppelter Schlüssel';
                }
                foreach ($aErrors as $err) {
                    $fail($aKey . ': ' . $err);
                }
                if ($aErrors === [] && is_array($a)) {
                    /** @var array<string, mixed> $a */
                    $own[$aKey] = $a;
                }
            }
            if ($own === []) {
                $fail('abilities fehlt');
            }
            foreach (['deck', 'tutorialDeck'] as $deckField) {
                if ($deckField === 'tutorialDeck' && !array_key_exists($deckField, $e)) {
                    continue;
                }
                $deck = $e[$deckField] ?? null;
                if (!$strList($deck) || count($deck) > 12 || array_diff($deck, array_keys($own)) !== []) {
                    $fail($deckField . ' muss 1–12 eigene Fähigkeiten enthalten');
                }
            }
            foreach (is_array($e['startStatuses'] ?? null) ? $e['startStatuses'] : [false] as $st) {
                $def = is_array($st) && is_string($st['status'] ?? null) ? ($statuses[$st['status']] ?? null) : null;
                if (!is_array($st) || $def === null || $def['instant'] || !$int($st['duration'] ?? null, 1, 9)
                    || !$int($st['value'] ?? null, 0, 999) || (array_key_exists('stacks', $st) && !$int($st['stacks'], 1, 9))
                    || !is_bool($st['permanent'] ?? null)) {
                    $fail('startStatuses ungültig');
                }
            }
            if (!is_array($e['startStatuses'] ?? null)) {
                $fail('startStatuses fehlt');
            }
            if (($e['kind'] ?? null) === 'boss' && !is_array($e['boss'] ?? null)) {
                $fail('Boss ohne boss-Daten');
            }
            if (count($errors) !== $before) {
                continue;
            }
            $abilities += $own;
            /** @var Enemy $e */
            $enemies[$key] = $e;
        }
        foreach ($enemies as $key => $e) {
            if (isset($e['boss'])) {
                self::checkBoss($key, $e['boss'], $enemies, $abilities, $errors);
            }
        }
        if ($enemies === []) {
            $errors[] = 'enemies.json: keine Gegner';
        }
        return [$enemies, $abilities];
    }

    /**
     * Bossdaten (Auswertung in BossRules, Task 6): Phasen mit LP-Grenzen und Fähigkeiten, Runenschild, Beschwörung, Urteil.
     * @param array<string, mixed> $boss
     * @param array<string, Enemy> $enemies
     * @param array<string, array<string, mixed>> $abilities
     * @param list<string> $errors
     */
    private static function checkBoss(string $key, array $boss, array $enemies, array $abilities, array &$errors): void
    {
        $ok = is_array($boss['phases'] ?? null) && $boss['phases'] !== [] && is_int($boss['transitionEssence'] ?? null);
        foreach ($ok ? $boss['phases'] : [] as $p) {
            $ok = $ok && is_array($p) && is_int($p['phase'] ?? null) && is_int($p['fromPct'] ?? null) && is_int($p['toPct'] ?? null)
                && is_array($p['abilities'] ?? null) && $p['abilities'] !== []
                && array_diff($p['abilities'], array_keys($abilities)) === [];
        }
        $shield = $boss['runeShield'] ?? null;
        $ok = $ok && is_array($shield) && is_int($shield['absorbPct'] ?? null) && is_array($shield['rotation'] ?? null)
            && array_diff($shield['rotation'], SpellValidator::SCHOOLS) === [];
        $summon = $boss['summon'] ?? null;
        $ok = $ok && is_array($summon) && is_string($summon['enemy'] ?? null)
            && ($enemies[$summon['enemy']]['kind'] ?? null) === 'summon' && is_int($summon['count'] ?? null);
        $judgement = $boss['judgement'] ?? null;
        $ok = $ok && is_array($judgement) && is_string($judgement['ability'] ?? null) && isset($abilities[$judgement['ability']])
            && is_int($judgement['everyRounds'] ?? null) && is_int($judgement['announceRoundsBefore'] ?? null);
        if (!$ok) {
            $errors[] = 'Gegner ' . $key . ': boss-Daten ungültig (phases, runeShield, summon, judgement)';
        }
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
