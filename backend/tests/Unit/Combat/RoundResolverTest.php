<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\Participant;
use Arcantis\Domain\Combat\Engine\Phase;
use Arcantis\Domain\Combat\Engine\RoundResolver;
use Arcantis\Domain\Combat\Engine\StatusEngine;
use Arcantis\Tests\Support\EngineFixture as F;
use PHPUnit\Framework\TestCase;

final class RoundResolverTest extends TestCase
{
    public function testInitiativeOrderUsesBaseValuePlusCardSpeed(): void
    {
        // Spieler Initiative 10, Gegner 8. Normal (+0): Spieler zuerst. Langsam (−5 → 5): Gegner zuerst. Schnell: Spieler.
        foreach ([['frost.eissplitter', [0, 1]], ['frost.zorn_des_frosttitans', [1, 0]], ['frost.kristallschild', [0, 1]]] as [$spell, $expected]) {
            [$s, $actions] = $this->duel($spell, 'frost.eissplitter', 10, 8);
            $log = F::log();
            RoundResolver::resolve($s, $actions, F::rng(), $log);
            self::assertSame($expected, array_column(F::ofType($log->all(), 'cast'), 'actor'), $spell);
        }
        // Verlangsamung zählt zur Initiative: Spieler 10 − 4 = 6 < 8
        [$s, $actions] = $this->duel('frost.eissplitter', 'frost.eissplitter', 10, 8);
        StatusEngine::apply($s, 0, 'slow', 2, 1, 1, F::log(), 0, 4);
        $log = F::log();
        RoundResolver::resolve($s, $actions, F::rng(), $log);
        self::assertSame([1, 0], array_column(F::ofType($log->all(), 'cast'), 'actor'));
    }

    public function testInitiativeTieIsBrokenBySeedDeterministically(): void
    {
        $orders = [];
        for ($i = 0; $i < 40; $i++) {
            $seed = dechex(0x5000 + $i);
            $run = function () use ($seed): array {
                [$s, $actions] = $this->duel('frost.eissplitter', 'frost.eissplitter', 9, 9);
                $log = F::log();
                RoundResolver::resolve($s, $actions, F::rng($seed), $log);
                return array_column(F::ofType($log->all(), 'cast'), 'actor');
            };
            $order = $run();
            self::assertSame($order, $run(), 'gleicher Seed, gleiche Reihenfolge');
            $orders[implode(',', $order)] = true;
        }
        self::assertEqualsCanonicalizing(['0,1', '1,0'], array_keys($orders));
    }

    public function testTargetDiesBeforeOwnActionRetargetsToNextLivingEnemy(): void
    {
        // Zwei Spieler (0 schnell, 1 normal), zwei Gegner (2, 3). Spieler 0 tötet Gegner 2, Spieler 1 zielte auf 2.
        $s = F::state([F::player(0), F::player(1), F::enemy(2, 'neutral', 1, 100), F::enemy(3)]);
        $s->phase = Phase::SELECT_ACTION;
        $s->participants[1]->initiative = 5;
        $s->snapshot['spells']['frost.eissplitter']['accuracy'] = 100;
        $a = $this->give($s->participants[0], 'frost.eissplitter');
        $b = $this->give($s->participants[1], 'frost.eissplitter');
        $log = F::log();
        RoundResolver::resolve($s, [
            0 => ['action' => 'cast', 'card' => $a, 'target' => 2],
            1 => ['action' => 'cast', 'card' => $b, 'target' => 2],
            2 => ['action' => 'pass'], 3 => ['action' => 'pass'],
        ], F::rng(), $log);
        $casts = F::ofType($log->all(), 'cast');
        self::assertSame([[0, 2], [1, 3]], array_map(static fn (array $c): array => [$c['actor'], $c['target']], $casts));
        self::assertTrue($s->participants[2]->defeated);
        self::assertLessThan(300, $s->participants[3]->hp);
    }

    public function testFightDecidedMidRoundCancelsRemainingActions(): void
    {
        // Einziger Gegner fällt durch Spieler 0 → Spieler 1 wirkt nicht mehr (keine Kosten), Sieg.
        $s = F::state([F::player(0), F::player(1), F::enemy(2, 'neutral', 1, 100)]);
        $s->phase = Phase::SELECT_ACTION;
        $s->participants[1]->initiative = 5;
        $s->snapshot['spells']['frost.eissplitter']['accuracy'] = 100;
        $a = $this->give($s->participants[0], 'frost.eissplitter');
        $b = $this->give($s->participants[1], 'frost.eissplitter');
        $log = F::log();
        RoundResolver::resolve($s, [0 => ['action' => 'cast', 'card' => $a, 'target' => 2], 1 => ['action' => 'cast', 'card' => $b, 'target' => 2]], F::rng(), $log);
        self::assertSame([0], array_column(F::ofType($log->all(), 'cast'), 'actor'));
        self::assertSame(3, $s->participants[1]->essence, 'verpuffte Aktion kostet nichts');
        self::assertContains($b, array_column($s->participants[1]->hand, 'id'));
        self::assertSame(Phase::VICTORY, $s->phase);
    }

    public function testStunnedParticipantDoesNotAct(): void
    {
        [$s, $actions] = $this->duel('frost.eissplitter', 'frost.eissplitter', 10, 8);
        StatusEngine::apply($s, 1, 'stun', 1, 1, 0, F::log(), 0);
        $essence = $s->participants[1]->essence;
        $log = F::log();
        RoundResolver::resolve($s, $actions, F::rng(), $log);
        self::assertSame([0], array_column(F::ofType($log->all(), 'cast'), 'actor'));
        self::assertNull(F::status($s->participants[1], 'stun'), 'Betäubung verbraucht');
        self::assertContains($actions[1]['card'], array_column($s->participants[1]->hand, 'id'), 'Karte bleibt auf der Hand');
        self::assertGreaterThanOrEqual($essence, $s->participants[1]->essence, 'keine Kosten');
    }

    public function testAnnouncedStrikeOfStunnedSourceEmitsAnnounceCancel(): void
    {
        [$s, $actions] = $this->duel('frost.eissplitter', 'frost.eissplitter', 10, 8);
        $actions[1]['announced'] = 'frost.eissplitter';
        StatusEngine::apply($s, 1, 'stun', 1, 1, 0, F::log(), 0);
        $log = F::log();
        RoundResolver::resolve($s, $actions, F::rng(), $log);
        self::assertSame([['source' => 1, 'spell' => 'frost.eissplitter', 'reason' => 'stunned']], F::ofType($log->all(), 'announce_cancel'));
    }

    public function testUnannouncedActionOfStunnedSourceEmitsNoAnnounceCancel(): void
    {
        [$s, $actions] = $this->duel('frost.eissplitter', 'frost.eissplitter', 10, 8);
        StatusEngine::apply($s, 1, 'stun', 1, 1, 0, F::log(), 0);
        $log = F::log();
        RoundResolver::resolve($s, $actions, F::rng(), $log);
        self::assertSame([], F::ofType($log->all(), 'announce_cancel'));
    }

    public function testAnnouncedStrikeOfSourceDefeatedBeforeItActsEmitsAnnounceCancel(): void
    {
        [$s, $actions] = $this->duel('frost.eissplitter', 'frost.eissplitter', 10, 8);
        $s->snapshot['spells']['frost.eissplitter']['accuracy'] = 100;
        $s->snapshot['spells']['frost.eissplitter']['effects'][0]['base'] = 5000;
        $s->participants[1]->hp = 1;
        $s->participants[1]->enemyKey = null;
        $s->participants[2] = F::enemy(2);
        $actions[1]['announced'] = 'frost.eissplitter';
        $log = F::log();
        RoundResolver::resolve($s, $actions, F::rng(), $log);
        self::assertTrue($s->participants[1]->defeated);
        self::assertSame([['source' => 1, 'spell' => 'frost.eissplitter', 'reason' => 'source_defeated']], F::ofType($log->all(), 'announce_cancel'));
    }

    public function testDueAnnouncedStrikeThatCannotBeCastEmitsAnnounceCancel(): void
    {
        $s = F::versus('rune_golem');
        $s->phase = Phase::SELECT_ACTION;
        $s->ai[1] = ['card' => 'c-verschwunden', 'spell' => 'enemy.rune_golem.runenhammer', 'round' => $s->round];
        $log = F::log();
        RoundResolver::resolve($s, [0 => ['action' => 'pass']], F::rng(), $log);
        self::assertSame(
            [['source' => 1, 'spell' => 'enemy.rune_golem.runenhammer', 'reason' => 'not_castable']],
            F::ofType($log->all(), 'announce_cancel'),
        );
    }

    public function testPendingAnnouncementOfAlreadyDefeatedSourceIsCancelledOnce(): void
    {
        [$s, $actions] = $this->duel('frost.eissplitter', 'frost.eissplitter', 10, 8);
        $s->participants[2] = F::enemy(2);
        $s->participants[1]->defeated = true;
        $s->participants[1]->hp = 0;
        $s->ai[1] = ['card' => $actions[1]['card'], 'spell' => 'frost.eissplitter', 'round' => $s->round];
        unset($actions[1]);
        $log = F::log();
        RoundResolver::resolve($s, $actions, F::rng(), $log);
        self::assertSame([['source' => 1, 'spell' => 'frost.eissplitter', 'reason' => 'source_defeated']], F::ofType($log->all(), 'announce_cancel'));
        self::assertArrayNotHasKey(1, $s->ai);
    }

    public function testBothSidesFallingInTheSameRoundIsDefeat(): void
    {
        // Beide tragen einen tödlichen Fluch, der zum Rundenende tickt; beide setzen aus.
        $s = F::state([F::player(0, 'frost', 10), F::enemy(1, 'neutral', 10)]);
        $s->phase = Phase::SELECT_ACTION;
        StatusEngine::apply($s, 0, 'curse', 3, 1, 1, F::log(), 0, 50);
        StatusEngine::apply($s, 1, 'curse', 3, 1, 0, F::log(), 0, 50);
        $log = F::log();
        RoundResolver::resolve($s, [1 => ['action' => 'pass']], F::rng(), $log);
        self::assertTrue($s->participants[0]->defeated);
        self::assertTrue($s->participants[1]->defeated);
        self::assertSame(Phase::DEFEAT, $s->phase);
        self::assertSame([['result' => 'defeat', 'round' => 1]], F::ofType($log->all(), 'result'));
    }

    public function testPlayerKillsLastEnemyButFallsAtRoundEndIsDefeat(): void
    {
        $s = F::state([F::player(0, 'frost', 10), F::enemy(1, 'neutral', 1)]);
        $s->phase = Phase::SELECT_ACTION;
        $s->snapshot['spells']['frost.eissplitter']['accuracy'] = 100;
        StatusEngine::apply($s, 0, 'curse', 3, 1, 1, F::log(), 0, 50);
        $card = $this->give($s->participants[0], 'frost.eissplitter');
        $log = F::log();
        RoundResolver::resolve($s, [0 => ['action' => 'cast', 'card' => $card, 'target' => 1]], F::rng(), $log);
        self::assertTrue($s->participants[1]->defeated);
        self::assertTrue($s->participants[0]->defeated);
        self::assertSame(Phase::DEFEAT, $s->phase);
        self::assertSame('defeat', RoundResolver::decided($s));
    }

    public function testDeathByStatusAtRoundStartResolvesTheRoundImmediately(): void
    {
        // Verbrennung tötet den Spieler zu Beginn der nächsten Runde → kein Warten auf eine Aktion
        $s = F::state([F::player(0, 'frost', 5), F::enemy(1)]);
        $s->phase = Phase::SELECT_ACTION;
        StatusEngine::apply($s, 0, 'burn', 3, 1, 1, F::log(), 0, 20);
        $s->participants[0]->hp = 25; // übersteht den ersten Tick nicht ganz: 25 − 20 = 5, zweiter Tick tötet
        $log = F::log();
        RoundResolver::resolve($s, [1 => ['action' => 'pass']], F::rng(), $log);
        self::assertSame(Phase::SELECT_ACTION, $s->phase);
        $log = F::log();
        RoundResolver::resolve($s, [1 => ['action' => 'pass']], F::rng(), $log);
        self::assertSame(Phase::DEFEAT, $s->phase);
        self::assertSame(3, $s->round);
    }

    public function testRoundWithoutCastResetsResonance(): void
    {
        [$s, $actions] = $this->duel('frost.eissplitter', 'frost.eissplitter', 10, 8);
        $s->participants[0]->resonance = ['school' => 'frost', 'count' => 2];
        RoundResolver::resolve($s, [0 => ['action' => 'pass'], 1 => $actions[1]], F::rng(), F::log());
        self::assertSame(['school' => null, 'count' => 0], $s->participants[0]->resonance);
        RoundResolver::resolve($s, [0 => ['action' => 'cast', 'card' => $this->give($s->participants[0], 'frost.eissplitter'), 'target' => 1], 1 => ['action' => 'pass']], F::rng(), F::log());
        self::assertSame('frost', $s->participants[0]->resonance['school']);
    }

    public function testCastEventCarriesTheEssencePaidForTheCard(): void
    {
        [$s, $actions] = $this->duel('frost.eissplitter', 'frost.kristallschild', 10, 8);
        $log = F::log();
        RoundResolver::resolve($s, $actions, F::rng(), $log);
        $casts = F::ofType($log->all(), 'cast');
        self::assertCount(2, $casts);
        foreach ($casts as $c) {
            // Genau die abgebuchten Kosten des Zaubers, damit der Client „−N Essenz“ aus dem Ereignis zeigen kann.
            self::assertSame($s->snapshot['spells'][$c['spell']]['cost']['essence'], $c['essence']);
            self::assertGreaterThan(0, $c['essence']);
        }
        // Bossmechaniken kosten nichts und tragen kein Feld `essence` (EffectEngineTest prüft die genaue Payload).
    }

    public function testUnaffordableAtResolutionFizzlesWithoutCost(): void
    {
        [$s, $actions] = $this->duel('frost.eissplitter', 'frost.eissplitter', 10, 8);
        $s->participants[0]->essence = 0; // z. B. durch Essenzentzug eines schnelleren Gegners
        $log = F::log();
        RoundResolver::resolve($s, $actions, F::rng(), $log);
        self::assertContains(['actor' => 0, 'target' => null, 'reason' => 'insufficient_essence'], F::ofType($log->all(), 'miss'));
        self::assertContains($actions[0]['card'], array_column($s->participants[0]->hand, 'id'));
    }

    /**
     * Spieler (Slot 0) gegen einen Gegner (Slot 1), beide mit einer Handkarte; Gegner kann wirken (Essenz 3).
     * @return array{0: BattleState, 1: array<int, array{action: string, card: string, target: int}>}
     */
    private function duel(string $playerSpell, string $enemySpell, int $playerInit, int $enemyInit): array
    {
        $s = F::state([F::player(0), F::enemy(1)]);
        $s->phase = Phase::SELECT_ACTION;
        $s->participants[0]->initiative = $playerInit;
        $s->participants[1]->initiative = $enemyInit;
        $s->participants[0]->essence = 10;
        $s->participants[1]->essence = 3;
        $a = $this->give($s->participants[0], $playerSpell);
        $b = $this->give($s->participants[1], $enemySpell);
        return [$s, [0 => ['action' => 'cast', 'card' => $a, 'target' => 1], 1 => ['action' => 'cast', 'card' => $b, 'target' => 0]]];
    }

    private function give(Participant $p, string $spell): string
    {
        $id = 'c-' . (900 + $p->slot * 10 + count($p->hand));
        $p->hand[] = ['id' => $id, 'spell' => $spell];
        return $id;
    }
}
