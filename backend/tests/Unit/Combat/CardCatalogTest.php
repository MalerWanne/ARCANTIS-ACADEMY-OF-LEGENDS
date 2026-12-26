<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\CombatView;
use PHPUnit\Framework\TestCase;

/**
 * Die Entwickler-Übersicht aller Karten (client/cards.html) liest client/src/battle/dev/cardCatalog.json. Diese Datei
 * muss genau das enthalten, was der Server mit CombatView::cardDef ausliefern würde – sonst zeigt die Übersicht andere
 * Effektsymbole oder Detailtexte als der Kampf. Neu erzeugen: php tools/content/export-card-catalog.php
 */
final class CardCatalogTest extends TestCase
{
    public function testCommittedCatalogMatchesServerProjection(): void
    {
        $root = dirname(__DIR__, 4);
        $file = $root . '/client/src/battle/dev/cardCatalog.json';
        self::assertFileExists($file);
        self::assertSame(CombatView::cardCatalogJson($root), (string) file_get_contents($file),
            'cardCatalog.json veraltet: php tools/content/export-card-catalog.php');
    }

    public function testCatalogCoversAllTwentyFourSpells(): void
    {
        $root = dirname(__DIR__, 4);
        /** @var array{cards: list<array{key: string, school: string, rarity: string}>} $doc */
        $doc = json_decode(CombatView::cardCatalogJson($root), true, 512, JSON_THROW_ON_ERROR);
        self::assertCount(24, $doc['cards']);
        $perSchool = [];
        foreach ($doc['cards'] as $c) {
            $perSchool[$c['school']][] = $c['rarity'];
        }
        self::assertCount(8, $perSchool);
        foreach ($perSchool as $school => $rarities) {
            sort($rarities);
            self::assertSame(['common', 'rare', 'signature'], $rarities, $school);
        }
    }
}
