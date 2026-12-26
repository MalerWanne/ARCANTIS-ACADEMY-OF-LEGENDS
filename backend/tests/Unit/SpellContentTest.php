<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit;

use Arcantis\Domain\Combat\Content\CombatContent;
use Arcantis\Domain\Combat\Content\SpellValidator;
use PHPUnit\Framework\TestCase;

/**
 * Zauberübersicht M3 (Spec §14.1): Inhalte in content/spells, content/statuses.json,
 * content/reactions.json und shared/data/combat.json sowie die Tabelle in docs/BALANCING.md.
 */
final class SpellContentTest extends TestCase
{
    /** Zaubernamen der Direktive je Schule in der Reihenfolge Grundzauber, zweiter Zauber, Signatur. */
    private const NAMES = [
        'inferno' => ['Glutfunke', 'Flammensturm', 'Ruf des Feuerwyrms'],
        'frost' => ['Eissplitter', 'Kristallschild', 'Zorn des Frosttitans'],
        'tempest' => ['Blitzschlag', 'Donnerkette', 'Auge des Sturms'],
        'nature' => ['Lebensfunke', 'Heilende Wurzeln', 'Wächter des Weltenbaums'],
        'umbra' => ['Schattenklinge', 'Seelenraub', 'Fluch der Finsternis'],
        'celestial' => ['Lichtstrahl', 'Himmlischer Segen', 'Ruf des Sonnenphönix'],
        'astral' => ['Sternenfunke', 'Kosmische Verzerrung', 'Sternenkatastrophe'],
        'chronos' => ['Zeitimpuls', 'Zeitgefängnis', 'Zerbrochene Ewigkeit'],
    ];

    private const PARTNERS = [
        ['inferno', 'nature'],
        ['frost', 'tempest'],
        ['umbra', 'celestial'],
        ['astral', 'chronos'],
    ];

    private const STATUS_KEYS = [
        'burn', 'poison', 'regeneration', 'shield', 'empower', 'damage_reduction', 'weaken', 'lifesteal',
        'stun', 'slow', 'curse', 'cleanse', 'crit_up', 'elemental_resist', 'elemental_vulnerability',
    ];

    private const REACTIVE_KEYS = ['chilled' => 'frost', 'umbral_veil' => 'umbra', 'time_runes' => 'chronos', 'burn' => 'inferno'];

    private const TABLE_HEADER = ['Zauber', 'Schaden', 'Heilung', 'Essenz', 'Mana', 'Trefferchance', 'Tempo', 'Effekte',
        'Effektdauer', 'Zieltyp', 'Freischaltstufe', 'Seltenheit', 'Taktischer Zweck'];
    private const BUDGET_HEADER = ['Zauber', 'Budget', 'Wert', 'Anteil', 'Begründung'];

    private const TARGETS = ['self' => 'selbst', 'ally' => 'Verbündeter', 'enemy' => 'Gegner',
        'all_enemies' => 'alle Gegner', 'all_allies' => 'alle Verbündeten', 'random_enemy' => 'zufälliger Gegner'];
    private const SPEEDS = ['fast' => 'schnell', 'normal' => 'normal', 'slow' => 'langsam'];
    private const RARITIES = ['common' => 'Gewöhnlich', 'rare' => 'Selten', 'legendary' => 'Legendär'];
    private const UNLOCKS = ['level1' => 'Stufe 1', 'level2' => 'Stufe 2', 'level3' => 'Stufe 3', 'tutorial' => 'nach dem Kampftutorial'];

    private static ?CombatContent $content = null;

    private static function content(): CombatContent
    {
        return self::$content ??= CombatContent::load(ARCANTIS_ROOT . '/content', ARCANTIS_ROOT . '/shared/data');
    }

    public function testExactly24SpellsThreePerSchool(): void
    {
        $spells = self::content()->spells();
        self::assertCount(24, $spells);
        $bySchool = [];
        foreach ($spells as $key => $spell) {
            self::assertSame($key, $spell['key']);
            $bySchool[$spell['school']][] = $spell['tier'];
        }
        self::assertSame(array_keys(self::NAMES), array_keys($bySchool));
        foreach ($bySchool as $school => $tiers) {
            sort($tiers);
            self::assertSame([1, 2, 3], $tiers, $school);
        }
        self::assertCount(8, glob(ARCANTIS_ROOT . '/content/spells/*.json') ?: []);
    }

    public function testNamesMatchDirective(): void
    {
        foreach (self::NAMES as $school => $names) {
            foreach ($names as $i => $name) {
                $key = $school . '.' . self::slug($name);
                $spell = self::content()->spell($key);
                self::assertSame($name, $spell['name'], $key);
                self::assertSame($school, $spell['school'], $key);
                self::assertSame($i + 1, $spell['tier'], $key);
            }
        }
        self::assertSame('frost.eissplitter', 'frost.' . self::slug('Eissplitter'));
        self::assertSame('nature.waechter_des_weltenbaums', 'nature.' . self::slug('Wächter des Weltenbaums'));
    }

    public function testRarityByTier(): void
    {
        $rarity = [1 => 'common', 2 => 'rare', 3 => 'legendary'];
        $unlock = [1 => 'level1', 2 => 'level2', 3 => 'level3'];
        foreach (self::content()->spells() as $key => $spell) {
            self::assertSame($rarity[$spell['tier']], $spell['rarity'], $key);
            self::assertSame($unlock[$spell['tier']], $spell['unlock'], $key);
        }
        // Akademie-Lehrkarten (Spec §7.5): genau Kristallschild und Lebensfunke.
        $academy = array_keys(array_filter(self::content()->spells(), static fn (array $s): bool => in_array('academy', $s['tags'], true)));
        self::assertSame(['frost.kristallschild', 'nature.lebensfunke'], $academy);
    }

    public function testSignatureCosts6To8EssenceAndHasMana(): void
    {
        foreach (self::content()->spells() as $key => $spell) {
            if ($spell['tier'] === 3) {
                self::assertGreaterThanOrEqual(6, $spell['cost']['essence'], $key);
                self::assertLessThanOrEqual(8, $spell['cost']['essence'], $key);
                self::assertGreaterThan(0, $spell['cost']['mana'], $key);
            } elseif ($spell['cost']['mana'] > 0) {
                // Mana außerhalb der Signatur nur für starke Heilungen (Global Constraints).
                $strongHeal = array_filter($spell['effects'], static fn (array $e): bool => $e['type'] === 'heal' && $e['base'] >= 40);
                self::assertNotEmpty($strongHeal, $key . ' kostet Mana ohne starke Heilung');
            }
            if ($spell['tier'] < 3) {
                self::assertLessThan(6, $spell['cost']['essence'], $key . ': nur Signaturzauber kosten 6+ Essenz');
            }
        }
    }

    public function testCostsWithinBounds(): void
    {
        foreach (self::content()->spells() as $key => $spell) {
            self::assertGreaterThanOrEqual(0, $spell['cost']['essence'], $key);
            self::assertLessThanOrEqual(8, $spell['cost']['essence'], $key);
            self::assertGreaterThanOrEqual(0, $spell['cost']['mana'], $key);
            self::assertGreaterThanOrEqual(5, $spell['accuracy'], $key);
            self::assertLessThanOrEqual(100, $spell['accuracy'], $key);
            self::assertSame([], SpellValidator::validate($spell, self::content()->statuses()), $key);
        }
    }

    public function testEveryStatusReferenceExists(): void
    {
        $statuses = self::content()->statuses();
        $expected = array_merge(self::STATUS_KEYS, ['chilled', 'umbral_veil', 'time_runes']);
        self::assertEqualsCanonicalizing($expected, array_keys($statuses));
        self::assertTrue($statuses['cleanse']['instant']);
        foreach ($statuses as $key => $status) {
            self::assertSame($key, $status['key']);
            self::assertSame($key === 'cleanse', $status['instant'], $key);
        }
        foreach (self::REACTIVE_KEYS as $key => $school) {
            self::assertSame($school, $statuses[$key]['school'], $key);
        }
        // Statusschaden ohne Schule (Spec §14.6): Verbrennung, Gift, Fluch.
        foreach (['burn', 'poison', 'curse'] as $dot) {
            self::assertArrayHasKey('tickSchool', $statuses[$dot]);
            self::assertNull($statuses[$dot]['tickSchool'], $dot);
        }
        foreach (self::content()->spells() as $key => $spell) {
            foreach ($spell['effects'] as $effect) {
                if ($effect['type'] === 'status') {
                    self::assertArrayHasKey($effect['status'], $statuses, $key);
                }
                if (isset($effect['condition']['target_has_status'])) {
                    self::assertArrayHasKey($effect['condition']['target_has_status'], $statuses, $key);
                }
            }
        }
        foreach (self::content()->reactions() as $reaction) {
            foreach ($reaction['statusSchools'] as $school => $keys) {
                foreach ($keys as $k) {
                    self::assertSame($school, $statuses[$k]['school'] ?? null, $reaction['key'] . ': ' . $k);
                }
            }
        }
    }

    public function testValidatorRejectsBrokenSpells(): void
    {
        $statuses = self::content()->statuses();
        $good = self::content()->spell('inferno.glutfunke');
        self::assertSame([], SpellValidator::validate($good, $statuses));

        $cases = [
            'cost' => ['cost' => ['essence' => 9, 'mana' => 0]],
            'negMana' => ['cost' => ['essence' => 1, 'mana' => -1]],
            'accuracy' => ['accuracy' => 101],
            'speed' => ['speed' => 'instant'],
            'target' => ['target' => 'everyone'],
            'rarity' => ['rarity' => 'mythic'],
            'key' => ['key' => 'inferno.glutpfeil'],
            'effects' => ['effects' => [['type' => 'status', 'target' => 'enemy', 'status' => 'frozen', 'duration' => 2]]],
            'effectType' => ['effects' => [['type' => 'explode', 'target' => 'enemy', 'base' => 10]]],
            'condition' => ['effects' => [['type' => 'damage', 'target' => 'enemy', 'base' => 10, 'condition' => ['target_has_status' => 'nope']]]],
            'empty' => ['effects' => []],
            'enemyEffectWithoutEnemyTarget' => ['target' => 'self'],
        ];
        foreach ($cases as $name => $patch) {
            self::assertNotSame([], SpellValidator::validate(array_replace($good, $patch), $statuses), $name);
        }
        $missing = $good;
        unset($missing['sfx']);
        self::assertNotSame([], SpellValidator::validate($missing, $statuses));
    }

    public function testLoadRejectsSchemaErrors(): void
    {
        $dir = sys_get_temp_dir() . '/arcantis-spells-' . bin2hex(random_bytes(4));
        mkdir($dir . '/spells', 0777, true);
        foreach (['statuses.json', 'reactions.json'] as $f) {
            copy(ARCANTIS_ROOT . '/content/' . $f, $dir . '/' . $f);
        }
        foreach (glob(ARCANTIS_ROOT . '/content/spells/*.json') ?: [] as $f) {
            copy($f, $dir . '/spells/' . basename($f));
        }
        $file = $dir . '/spells/inferno.json';
        $data = json_decode((string) file_get_contents($file), true);
        $data['spells'][0]['cost']['essence'] = 12;
        file_put_contents($file, json_encode($data));
        try {
            CombatContent::load($dir, ARCANTIS_ROOT . '/shared/data');
            self::fail('Schemafehler wurde nicht erkannt');
        } catch (\UnexpectedValueException $e) {
            self::assertStringContainsString('inferno.glutfunke', $e->getMessage());
        } finally {
            array_map('unlink', glob($dir . '/spells/*') ?: []);
            array_map('unlink', glob($dir . '/*.json') ?: []);
            rmdir($dir . '/spells');
            rmdir($dir);
        }
    }

    public function testHashCoversAllCombatContent(): void
    {
        $hash = self::content()->hash();
        self::assertMatchesRegularExpression('/^[0-9a-f]{64}$/', $hash);
        self::assertSame($hash, CombatContent::load(ARCANTIS_ROOT . '/content', ARCANTIS_ROOT . '/shared/data')->hash());
        $this->expectException(\UnexpectedValueException::class);
        self::content()->spell('inferno.unbekannt');
    }

    public function testBudgetFormulaFollowsBalancing(): void
    {
        // BALANCING.md §4: budget = 20 + 22 × Essenz + 3 × Mana + Seltenheitsbonus.
        $spell = self::content()->spell('inferno.glutfunke');
        $plain = array_replace($spell, ['cost' => ['essence' => 2, 'mana' => 0], 'rarity' => 'common', 'accuracy' => 100,
            'effects' => [['type' => 'damage', 'target' => 'enemy', 'base' => 58]]]);
        self::assertSame(['budget' => 64, 'value' => 58, 'pct' => 90], SpellValidator::budget($plain));
        $legendary = array_replace($plain, ['cost' => ['essence' => 7, 'mana' => 20], 'rarity' => 'legendary', 'accuracy' => 50,
            'effects' => [['type' => 'damage', 'target' => 'all_enemies', 'base' => 100]]]);
        // 20 + 154 + 60 + 24 = 258; 100 × 1,8 × 50 % = 90
        self::assertSame(['budget' => 258, 'value' => 90, 'pct' => 34], SpellValidator::budget($legendary));
    }

    public function testBudgetWithin90To105Percent(): void
    {
        foreach (self::content()->spells() as $key => $spell) {
            $b = SpellValidator::budget($spell);
            if (isset($spell['budgetNote'])) {
                self::assertNotSame('', trim($spell['budgetNote']), $key);
                continue;
            }
            self::assertGreaterThanOrEqual(90, $b['pct'], $key . ' ' . json_encode($b));
            self::assertLessThanOrEqual(105, $b['pct'], $key . ' ' . json_encode($b));
        }
    }

    public function testBalancingTableMatchesJson(): void
    {
        $tables = self::balancingTables();
        self::assertGreaterThanOrEqual(2, count($tables), 'Abschnitt „Zauberübersicht M3“ mit Tabellen fehlt');
        [$main, $budget] = $tables;
        self::assertSame(self::TABLE_HEADER, $main['header']);
        self::assertSame(self::BUDGET_HEADER, $budget['header']);

        $statuses = self::content()->statuses();
        $expectedMain = [];
        $expectedBudget = [];
        foreach (self::content()->spells() as $spell) {
            $expectedMain[] = self::row($spell, $statuses);
            $b = SpellValidator::budget($spell);
            $expectedBudget[] = [self::nameCell($spell), (string) $b['budget'], (string) $b['value'], $b['pct'] . ' %', $spell['budgetNote'] ?? '–'];
        }
        self::assertSame(self::lines($expectedMain), self::lines($main['rows']));
        self::assertSame(self::lines($expectedBudget), self::lines($budget['rows']));

        // Status- und Reaktionstabellen: Schlüssel und Namen identisch mit dem Inhalt.
        $statusRows = array_map(static fn (array $r): string => $r[0] . ' ' . $r[1], $tables[2]['rows'] ?? []);
        $expectedStatus = array_map(static fn (array $s): string => '`' . $s['key'] . '` ' . $s['name'], array_values($statuses));
        self::assertSame($expectedStatus, $statusRows);
        $reactionRows = array_map(static fn (array $r): string => $r[0] . ' ' . $r[1], $tables[3]['rows'] ?? []);
        $expectedReactions = array_map(static fn (array $r): string => $r['name'] . ' ' . self::schoolName($r['pair'][0]) . ' + ' . self::schoolName($r['pair'][1]), self::content()->reactions());
        self::assertSame($expectedReactions, $reactionRows);
    }

    public function testEachReactionPairReachableSolo(): void
    {
        $reactions = self::content()->reactions();
        self::assertCount(4, $reactions);
        $pairs = array_map(static fn (array $r): array => $r['pair'], $reactions);
        self::assertSame(self::PARTNERS, $pairs);
        self::assertSame(['Wildfeuer', 'Kristallentladung', 'Arkane Finsternis', 'Raumzeitbruch'], array_column($reactions, 'name'));

        $basic = [];
        foreach (self::content()->spells() as $spell) {
            if ($spell['tier'] === 1) {
                $basic[$spell['school']] = $spell;
            }
        }
        foreach ($reactions as $reaction) {
            [$a, $b] = $reaction['pair'];
            $reachable = false;
            foreach ([[$a, $b], [$b, $a]] as [$layer, $trigger]) {
                $laid = self::statusesLaidOnEnemy($basic[$layer]);
                $consumable = array_intersect($laid, $reaction['statusSchools'][$layer] ?? []);
                if ($consumable !== [] && self::hitsEnemy($basic[$trigger], $trigger)) {
                    $reachable = true;
                }
            }
            self::assertTrue($reachable, $reaction['key'] . ' ist mit den Grundzaubern ' . $a . '/' . $b . ' nicht solo auslösbar');
        }
    }

    public function testReachabilityNeedsEnemyDirectedEffectOfTriggerSchool(): void
    {
        $lebensfunke = self::content()->spell('nature.lebensfunke');
        self::assertTrue(self::hitsEnemy($lebensfunke, 'nature'));
        $selfOnly = array_replace($lebensfunke, ['effects' => array_values(array_filter(
            $lebensfunke['effects'],
            static fn (array $e): bool => !in_array($e['target'], ['enemy', 'all_enemies', 'random_enemy'], true),
        ))]);
        self::assertFalse(self::hitsEnemy($selfOnly, 'nature'), 'ohne gegnergerichteten Naturbaustein kein Wildfeuer');
        $foreignSchool = $lebensfunke;
        foreach ($foreignSchool['effects'] as $i => $e) {
            if ($e['type'] === 'damage') {
                $foreignSchool['effects'][$i]['school'] = 'frost';
            }
        }
        self::assertFalse(self::hitsEnemy($foreignSchool, 'nature'));
        $conditional = $lebensfunke;
        foreach ($conditional['effects'] as $i => $e) {
            if ($e['type'] === 'damage') {
                $conditional['effects'][$i]['condition'] = ['resonance_at_least' => 1];
            }
        }
        self::assertFalse(self::hitsEnemy($conditional, 'nature'));
    }

    public function testLebensfunkeIsSelfTargetedHealCard(): void
    {
        $spell = self::content()->spell('nature.lebensfunke');
        self::assertSame('self', $spell['target']);
        self::assertContains('academy', $spell['tags']);
        $heals = array_filter($spell['effects'], static fn (array $e): bool => $e['type'] === 'heal' && $e['target'] === 'self');
        self::assertNotEmpty($heals, 'Lebensfunke muss den Wirker heilen');
        $healing = array_sum(array_column($heals, 'base'));
        $damage = array_sum(array_column(array_filter($spell['effects'], static fn (array $e): bool => $e['type'] === 'damage'), 'base'));
        self::assertGreaterThan($damage, $healing, 'Heilung muss den Schaden überwiegen');
        // Kristallschild ist die Schutz-Lehrkarte und zielt ebenfalls auf den Wirker.
        self::assertSame('self', self::content()->spell('frost.kristallschild')['target']);
    }

    public function testBudgetExtensionTableMatchesValidator(): void
    {
        $extension = null;
        foreach (self::balancingTables() as $table) {
            if ($table['header'] === ['Baustein', 'Modell', 'Faktor', 'Begründung']) {
                $extension = $table;
            }
        }
        self::assertNotNull($extension, 'Tabelle „Erweiterung von §4“ fehlt in BALANCING.md §8.5');
        $documented = [];
        foreach ($extension['rows'] as $row) {
            self::assertSame(1, preg_match('/^`([a-z_]+)`$/', $row[0], $k), $row[0]);
            self::assertSame(1, preg_match('/^`([a-z_]+)`$/', $row[1], $m), $row[1]);
            self::assertNotSame('', $row[3], $k[1] . ': Begründung fehlt');
            $documented[$k[1]] = [$m[1], (float) str_replace(',', '.', $row[2])];
        }
        self::assertSame(SpellValidator::EXTENSION_PRICE, $documented);
        // Jeder Status, den ein Zauber legen kann, hat genau einen Preis: §4 oder Erweiterung.
        foreach (self::content()->statuses() as $key => $status) {
            if ($status['instant'] || $key === 'shield') {
                continue;
            }
            self::assertTrue(isset(SpellValidator::SECTION4_STATUS_PRICE[$key]) xor isset(SpellValidator::EXTENSION_PRICE[$key]), $key);
        }
    }

    public function testCombatConfigValues(): void
    {
        $c = self::content()->config();
        self::assertSame(['start' => 2, 'perRound' => 1, 'max' => 10], $c['essence']);
        self::assertSame(5, $c['handSize']);
        self::assertSame(12, $c['deckSize']);
        self::assertSame(30, $c['decisionSeconds']);
        self::assertSame(['player' => 10, 'speed' => ['fast' => 5, 'normal' => 0, 'slow' => -5]], $c['initiative']);
        self::assertSame(12000, $c['animationGraceMsMax']);
        self::assertSame(['perRound' => 1, 'perCombat' => 3], $c['exchange']);
        self::assertSame(2, $c['pauseAfterTimeouts']);
        self::assertSame(24, $c['abortPausedHours']);
        self::assertSame(2, $c['catchUpRoundsMax']);
        self::assertSame(50, $c['sweepBatch']);
        self::assertSame(32, $c['maxEventsPerAction']);
        self::assertSame(2, $c['maxEffectDepth']);
        self::assertSame([8, 16, 24], $c['resonancePct']);
        self::assertSame(['resistance' => 60, 'crit' => 50, 'additiveBonus' => 150], $c['caps']);
        self::assertSame(['ring' => ['inferno', 'frost', 'tempest', 'nature', 'umbra', 'astral', 'chronos', 'celestial'], 'bonus' => 15], $c['circle']);
        self::assertSame(['default' => 60, 'training_dummy' => 0, 'boss' => 600], $c['cooldowns']);
        self::assertSame(['fastActionMs' => 150, 'fastActionRounds' => 3], $c['antiCheat']);
    }

    // ---- Hilfsfunktionen -------------------------------------------------------------------

    private static function slug(string $name): string
    {
        return str_replace([' ', 'ä', 'ö', 'ü', 'ß'], ['_', 'ae', 'oe', 'ue', 'ss'], mb_strtolower($name));
    }

    private static function schoolName(string $key): string
    {
        return ucfirst($key);
    }

    /** @return list<string> */
    private static function statusesLaidOnEnemy(array $spell): array
    {
        $keys = [];
        foreach ($spell['effects'] as $e) {
            if ($e['type'] === 'status' && in_array($e['target'], ['enemy', 'all_enemies', 'random_enemy'], true) && !isset($e['condition']) && ($e['chance'] ?? 100) === 100) {
                $keys[] = $e['status'];
            }
        }
        return $keys;
    }

    /**
     * Trifft der Zauber ohne Bedingung einen Gegner mit einem Baustein seiner Schule? Maßgeblich ist das Ziel
     * des Bausteins (ein Heilzauber mit Zauberziel `self` kann über `all_enemies` Gegner treffen).
     */
    private static function hitsEnemy(array $spell, string $school): bool
    {
        foreach ($spell['effects'] as $e) {
            if (in_array($e['type'], ['damage', 'drain', 'status'], true)
                && in_array($e['target'], ['enemy', 'all_enemies', 'random_enemy'], true)
                && !isset($e['condition']) && ($e['chance'] ?? 100) === 100
                && ($e['school'] ?? $spell['school']) === $school) {
                return true;
            }
        }
        return false;
    }

    private static function nameCell(array $spell): string
    {
        return $spell['name'] . ' (`' . $spell['key'] . '`)';
    }

    /** @return list<string> */
    private static function row(array $spell, array $statuses): array
    {
        $damage = [];
        $heal = [];
        $effects = [];
        $durations = [];
        foreach ($spell['effects'] as $e) {
            $cond = isset($e['condition']) ? ', ' . self::condition($e['condition'], $statuses) : '';
            $tgt = self::TARGETS[$e['target']];
            switch ($e['type']) {
                case 'damage':
                    $damage[] = $e['base'] . ' (' . $tgt . $cond . ')';
                    break;
                case 'drain':
                    $damage[] = $e['base'] . ' (' . $tgt . ', Entzug ' . $e['healPct'] . ' %' . $cond . ')';
                    break;
                case 'heal':
                    $heal[] = $e['base'] . ' (' . $tgt . $cond . ')';
                    break;
                case 'shield':
                    $effects[] = 'Schild ' . $e['base'] . ' (' . $tgt . $cond . ')';
                    $durations[] = 'Schild ' . $e['duration'] . ' Rd.';
                    break;
                case 'status':
                    $name = $statuses[$e['status']]['name'];
                    $parts = [];
                    if (isset($e['value'])) {
                        $parts[] = $e['value'] . ($statuses[$e['status']]['rule']['unit'] === 'pct' ? ' %' : '');
                    }
                    if (isset($e['school'])) {
                        $parts[] = match ($e['school']) { 'all' => 'alle Schulen', 'elemental' => 'nur Elementarschaden', default => self::schoolName($e['school']) };
                    }
                    if (($e['stacks'] ?? 1) > 1) {
                        $parts[] = $e['stacks'] . ' Stapel';
                    }
                    if (isset($e['chance'])) {
                        $parts[] = $e['chance'] . ' % Chance';
                    }
                    $effects[] = $name . ($parts === [] ? '' : ' ' . implode(', ', $parts)) . ' (' . $tgt . $cond . ')';
                    $durations[] = $name . ' ' . $e['duration'] . ' Rd.';
                    break;
                case 'cleanse':
                    $effects[] = 'Reinigung ' . $e['count'] . ' (' . $tgt . $cond . ')';
                    break;
                case 'essence':
                    $effects[] = 'Essenz ' . sprintf('%+d', $e['delta']) . ' (' . $tgt . $cond . ')';
                    break;
                case 'draw':
                    $effects[] = 'Karte ziehen ' . $e['count'] . ' (' . $tgt . $cond . ')';
                    break;
                case 'modify_duration':
                    $effects[] = 'Dauer ' . ($e['side'] === 'buffs' ? 'Stärkungen' : 'Schwächungen') . ' ' . sprintf('%+d', $e['delta']) . ' (' . $tgt . $cond . ')';
                    break;
            }
        }
        $unlock = self::UNLOCKS[$spell['unlock']];
        if (in_array('academy', $spell['tags'], true)) {
            $unlock .= '; Lehrkarte für alle nach dem Kampftutorial';
        }
        return [
            self::nameCell($spell),
            $damage === [] ? '–' : implode(' + ', $damage),
            $heal === [] ? '–' : implode(' + ', $heal),
            (string) $spell['cost']['essence'],
            (string) $spell['cost']['mana'],
            $spell['accuracy'] . ' %',
            self::SPEEDS[$spell['speed']],
            $effects === [] ? '–' : implode('; ', $effects),
            $durations === [] ? '–' : implode('; ', $durations),
            self::TARGETS[$spell['target']],
            $unlock,
            self::RARITIES[$spell['rarity']],
            $spell['purpose'],
        ];
    }

    private static function condition(array $condition, array $statuses): string
    {
        if (isset($condition['target_has_status'])) {
            return 'wenn Ziel ' . $statuses[$condition['target_has_status']]['name'] . ' trägt';
        }
        if (isset($condition['resonance_at_least'])) {
            return 'ab Resonanz ' . $condition['resonance_at_least'];
        }
        return 'wenn LP unter ' . $condition['hp_below_pct'] . ' %';
    }

    /**
     * @param list<list<string>> $rows
     * @return list<string>
     */
    private static function lines(array $rows): array
    {
        return array_map(static fn (array $r): string => '| ' . implode(' | ', $r) . ' |', $rows);
    }

    /** @return list<array{header: list<string>, rows: list<list<string>>}> */
    private static function balancingTables(): array
    {
        $md = (string) file_get_contents(ARCANTIS_ROOT . '/docs/BALANCING.md');
        $start = strpos($md, "\n## 8 · Zauberübersicht M3");
        if ($start === false) {
            return [];
        }
        $section = substr($md, $start + 1);
        $next = strpos($section, "\n## ", 3);
        if ($next !== false) {
            $section = substr($section, 0, $next);
        }
        $tables = [];
        $current = null;
        foreach (explode("\n", $section) as $line) {
            if (!str_starts_with($line, '|')) {
                if ($current !== null) {
                    $tables[] = $current;
                    $current = null;
                }
                continue;
            }
            $cells = array_map('trim', explode(' | ', trim(substr(trim($line), 1, -1))));
            if ($current === null) {
                $current = ['header' => $cells, 'rows' => []];
            } elseif (!preg_match('/^[-: |]+$/', $line)) {
                $current['rows'][] = $cells;
            }
        }
        if ($current !== null) {
            $tables[] = $current;
        }
        return $tables;
    }
}
