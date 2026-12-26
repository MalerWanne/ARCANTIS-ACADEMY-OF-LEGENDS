<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Tests\Support\EngineFixture as F;
use PHPUnit\Framework\TestCase;

/**
 * Gegnerwerte nach dem Balancing (Task 13, Fix-Runde 1):
 * - die Gegnertabelle in docs/BALANCING.md §9.4 entspricht genau content/enemies.json (wie SpellContentTest für
 *   die Zaubertabellen);
 * - Trefferuntergrenzen (Ruling 43, Spec 14.7 Spielgefühl): jeder schadende Angriff eines Standardgegners trifft mit
 *   mindestens 60 %, das angekündigte „Urteil der Ewigkeit“ des Bosses mit mindestens 75 %; seit M3-C Task 5 gilt die
 *   60-%-Untergrenze auch für die Normalangriffe des Bosses und seiner Beschwörungen (BALANCING.md §10).
 */
final class EnemyBalanceTest extends TestCase
{
    public const STANDARD_ATTACK_MIN_ACCURACY = 60;
    public const JUDGEMENT_MIN_ACCURACY = 75;
    private const TABLE_HEADER = '| Gegner | LP | Initiative | Schule | Fähigkeiten (Kosten: Wirkung @ Trefferchance) |';

    public function testBalancingEnemyTableMatchesJson(): void
    {
        $md = (string) file_get_contents(ARCANTIS_ROOT . '/docs/BALANCING.md');
        $start = strpos($md, self::TABLE_HEADER);
        self::assertNotFalse($start, 'Gegnertabelle in BALANCING.md §9.4 fehlt');
        $rows = [];
        foreach (array_slice(explode("\n", substr($md, $start)), 2) as $line) {
            if (!str_starts_with($line, '|')) {
                break;
            }
            $rows[] = $line;
        }
        $expected = array_map(static fn (array $e): string => self::row($e), array_values(F::content()->enemies()));
        self::assertSame($expected, $rows);
    }

    public function testStandardEnemyAttacksAndJudgementMeetAccuracyFloors(): void
    {
        $enemies = F::content()->enemies();
        $checked = 0;
        foreach ($enemies as $key => $enemy) {
            if (($enemy['kind'] ?? null) !== 'pve') {
                continue;
            }
            foreach ($enemy['abilities'] as $a) {
                if (self::damages($a)) {
                    self::assertGreaterThanOrEqual(self::STANDARD_ATTACK_MIN_ACCURACY, $a['accuracy'], $a['key']);
                    $checked++;
                }
            }
        }
        self::assertGreaterThanOrEqual(16, $checked);
        $boss = $enemies['forgotten_guardian'];
        $judgement = $boss['boss']['judgement']['ability'];
        $found = false;
        foreach ($boss['abilities'] as $a) {
            if ($a['key'] === $judgement) {
                self::assertGreaterThanOrEqual(self::JUDGEMENT_MIN_ACCURACY, $a['accuracy']);
                self::assertTrue(self::damages($a));
                $found = true;
            }
        }
        self::assertTrue($found);
    }

    /**
     * M3-C Task 5 (BALANCING.md §10, ersetzt Ruling 47): auch der Boss fordert durch Taktik statt Fehlschläge – jeder
     * schadende Angriff des Bosses und seiner Beschwörungen trifft mit mindestens 60 %, das Urteil mit mindestens 75 %.
     */
    public function testBossAttacksMeetHitFloor(): void
    {
        $enemies = F::content()->enemies();
        $checked = 0;
        foreach ($enemies as $enemy) {
            if (!in_array($enemy['kind'] ?? null, ['boss', 'summon'], true)) {
                continue;
            }
            $judgement = $enemy['boss']['judgement']['ability'] ?? null;
            foreach ($enemy['abilities'] as $a) {
                if (!self::damages($a)) {
                    continue;
                }
                $floor = $a['key'] === $judgement ? self::JUDGEMENT_MIN_ACCURACY : self::STANDARD_ATTACK_MIN_ACCURACY;
                self::assertGreaterThanOrEqual($floor, $a['accuracy'], $a['key']);
                $checked++;
            }
        }
        self::assertGreaterThanOrEqual(6, $checked, 'Boss (4 Angriffe + Urteil) und Kristallpuls');
    }

    /**
     * Tabellenzeile eines Gegners: Name (`key`) | LP | Initiative | Schule | Fähigkeiten. Fähigkeit:
     * „Name (Essenz E[, Schule, wenn abweichend]): Wirkung + Wirkung @ Treffer %“.
     * @param array<string, mixed> $e
     */
    public static function row(array $e): string
    {
        $abilities = [];
        foreach ($e['abilities'] as $a) {
            $school = $a['school'] !== $e['school'] ? ', ' . $a['school'] : '';
            $effects = implode(' + ', array_map(static fn (array $x): string => self::effect($x), $a['effects']));
            $abilities[] = sprintf('%s (%d E%s): %s @ %d %%', $a['name'], $a['cost']['essence'], $school, $effects, $a['accuracy']);
        }
        return sprintf('| %s (`%s`) | %d | %d | %s | %s |', $e['name'], $e['key'], $e['hp'], $e['initiative'], $e['school'], implode('; ', $abilities));
    }

    /** @param array<string, mixed> $x */
    private static function effect(array $x): string
    {
        $base = is_int($x['base'] ?? null) ? $x['base'] : 0;
        return match ($x['type']) {
            'damage' => 'Schaden ' . $base,
            'drain' => 'Entzug ' . $base,
            'heal' => 'Heilung ' . $base,
            'shield' => 'Schild ' . $base,
            'status' => sprintf('`%s` %d × %d R', $x['status'], $x['value'] ?? 0, $x['duration'] ?? 1),
            'essence' => sprintf('Essenz %+d', $x['delta'] ?? 0),
            default => (string) $x['type'],
        };
    }

    /** @param array<string, mixed> $a */
    private static function damages(array $a): bool
    {
        foreach ($a['effects'] as $x) {
            if (in_array($x['type'], ['damage', 'drain'], true) && $x['target'] === 'enemy') {
                return true;
            }
        }
        return false;
    }
}
