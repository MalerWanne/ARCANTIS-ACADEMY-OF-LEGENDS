<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\CombatView;
use Arcantis\Tests\Support\EngineFixture as F;
use PHPUnit\Framework\TestCase;

final class CombatViewTest extends TestCase
{
    public function testSpellNamesCoverOnlySpellsInDeliveredEventsAndOpenAnnouncements(): void
    {
        $s = F::combat('pve', 'training_dummy');
        $events = [
            ['seq' => 7, 'round' => 1, 'type' => 'cast', 'payload' => ['actor' => 1, 'spell' => 'enemy.training_dummy.schutzpolster', 'school' => 'neutral', 'target' => 1, 'resonance' => 0, 'essence' => 1]],
            ['seq' => 8, 'round' => 1, 'type' => 'announce', 'payload' => ['actor' => 1, 'mechanic' => 'nicht.im.snapshot']],
            ['seq' => 9, 'round' => 1, 'type' => 'damage', 'payload' => ['spell' => 'frost.eissplitter']],
        ];
        $s->ai[1] = ['spell' => 'enemy.training_dummy.wuchtschlag', 'round' => $s->round];
        $view = CombatView::for($s, 0, ['ref' => 'r', 'kind' => 'pve', 'status' => 'active'], $events);
        self::assertSame([
            'enemy.training_dummy.schutzpolster' => 'Schutzpolster',
            'enemy.training_dummy.wuchtschlag' => 'Wuchtschlag',
        ], $view['spellNames']);
        // Kein Gegnerdeck: Zauber, die in keinem Ereignis stehen, fehlen (auch nicht der Polsterstoß der Puppe).
        self::assertArrayNotHasKey('enemy.training_dummy.polsterstoss', $view['spellNames']);
    }

    public function testSpellNamesAreAlsoInDeltas(): void
    {
        $s = F::combat('pve', 'training_dummy');
        $events = [['seq' => 3, 'round' => 1, 'type' => 'announce_cancel', 'payload' => ['source' => 1, 'spell' => 'enemy.training_dummy.wuchtschlag', 'reason' => 'stunned']]];
        $view = CombatView::for($s, 0, ['ref' => 'r', 'kind' => 'pve', 'status' => 'active'], $events, null, null, false);
        self::assertArrayNotHasKey('cards', $view);
        self::assertSame(['enemy.training_dummy.wuchtschlag' => 'Wuchtschlag'], $view['spellNames']);
    }
}
