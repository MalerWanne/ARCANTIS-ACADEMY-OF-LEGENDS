<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\Content\CombatContent;
use Arcantis\Domain\Combat\Engine\DeckBuilder;
use PHPUnit\Framework\TestCase;

final class DeckBuilderTest extends TestCase
{
    private const PARTNER = ['inferno' => 'nature', 'nature' => 'inferno', 'frost' => 'tempest', 'tempest' => 'frost',
        'umbra' => 'celestial', 'celestial' => 'umbra', 'astral' => 'chronos', 'chronos' => 'astral'];

    private static CombatContent $content;

    public static function setUpBeforeClass(): void
    {
        $root = dirname(__DIR__, 4);
        self::$content = CombatContent::load($root . '/content', $root . '/shared/data');
    }

    /** @return array<string, string> tier-Schlüssel der Schule */
    private function keys(string $school): array
    {
        $out = [];
        foreach (self::$content->spells() as $key => $s) {
            if ($s['school'] === $school) {
                $out[$s['unlock']] = $key;
            }
        }
        return $out;
    }

    public function testDeckPerSchoolAndUnlockStage(): void
    {
        foreach (self::PARTNER as $school => $partner) {
            $own = $this->keys($school);
            $part = $this->keys($partner);
            $sig = $own['level3'];
            $stages = [
                'level1' => [$own['level1']],
                'tutorial' => [$own['level1'], 'frost.kristallschild', 'nature.lebensfunke', $part['level1']],
                'level2' => [$own['level1'], $own['level2'], 'frost.kristallschild', 'nature.lebensfunke', $part['level1']],
                'level3' => [$own['level1'], $own['level2'], $sig, 'frost.kristallschild', 'nature.lebensfunke', $part['level1']],
            ];
            foreach ($stages as $stage => $unlocked) {
                foreach ([false, true] as $bossWin) {
                    $deck = DeckBuilder::build($school, 3, $unlocked, $bossWin, self::$content);
                    self::assertCount(12, $deck, "$school $stage");
                    $counts = array_count_values($deck);
                    $expectedSig = in_array($sig, $unlocked, true) ? ($bossWin ? 2 : 1) : 0;
                    self::assertSame($expectedSig, $counts[$sig] ?? 0, "$school $stage sig");
                    $sorted = $deck;
                    sort($sorted);
                    self::assertSame($sorted, $deck, 'stabil sortiert');
                    $rest = array_diff_key($counts, [$sig => 1]);
                    self::assertLessThanOrEqual(1, max($rest) - min($rest), "$school $stage gleichmäßig");
                    foreach (array_keys($rest) as $k) {
                        self::assertContains($k, $unlocked);
                    }
                    self::assertSame($deck, DeckBuilder::build($school, 3, array_reverse($unlocked), $bossWin, self::$content));
                }
            }
        }
    }

    public function testRemainderGoesToFirstSortedKeys(): void
    {
        // 11 Plätze auf 3 Schlüssel: 4/4/3 in sortierter Reihenfolge
        $deck = DeckBuilder::build('frost', 3, ['frost.eissplitter', 'frost.kristallschild', 'nature.lebensfunke', 'frost.zorn_des_frosttitans'], false, self::$content);
        $c = array_count_values($deck);
        self::assertSame(1, $c['frost.zorn_des_frosttitans']);
        self::assertSame(4, $c['frost.eissplitter']);
        self::assertSame(4, $c['frost.kristallschild']);
        self::assertSame(3, $c['nature.lebensfunke']);
    }

    public function testSignatureOnlyWhenUnlocked(): void
    {
        $deck = DeckBuilder::build('frost', 1, ['frost.eissplitter'], true, self::$content);
        self::assertSame(array_fill(0, 12, 'frost.eissplitter'), $deck);
    }

    public function testNoUsableKeyThrows(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        DeckBuilder::build('frost', 3, ['frost.zorn_des_frosttitans', 'unbekannt.zauber'], false, self::$content);
    }

    public function testTutorialDeckHasTeachingCards(): void
    {
        foreach (array_keys(self::PARTNER) as $school) {
            $own = $this->keys($school);
            $deck = DeckBuilder::tutorialDeck($school, self::$content);
            self::assertCount(12, $deck, $school);
            $expected = array_values(array_unique([$own['level1'], 'frost.kristallschild', 'nature.lebensfunke', $own['level3']]));
            $distinct = array_keys(array_count_values($deck));
            sort($expected);
            sort($distinct);
            self::assertSame($expected, $distinct, $school);
            self::assertSame(1, array_count_values($deck)[$own['level3']]);
            // Feste Lehrreihenfolge (Ruling 25): Starthand = Grundzauber 2×, Kristallschild, Lebensfunke, Signatur.
            $head = $school === 'nature'
                ? ['nature.lebensfunke', 'nature.lebensfunke', 'frost.kristallschild', 'nature.lebensfunke', $own['level3']]
                : [$own['level1'], $own['level1'], 'frost.kristallschild', 'nature.lebensfunke', $own['level3']];
            self::assertSame($head, array_slice($deck, 0, 5), $school);
            self::assertSame($deck, DeckBuilder::tutorialDeck($school, self::$content), 'deterministisch');
        }
        self::assertCount(3, array_unique(DeckBuilder::tutorialDeck('nature', self::$content)) , 'Nature: Grundzauber = Lebensfunke');
        self::assertCount(4, array_unique(DeckBuilder::tutorialDeck('frost', self::$content)));
        self::assertCount(4, array_unique(DeckBuilder::tutorialDeck('inferno', self::$content)));
    }

    public function testDefaultContentLoads(): void
    {
        self::assertCount(12, DeckBuilder::tutorialDeck('umbra'));
    }
}
