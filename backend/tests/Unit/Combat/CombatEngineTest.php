<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\CombatEngine;
use Arcantis\Domain\Combat\Engine\CorruptStateException;
use Arcantis\Domain\Combat\Engine\DeckBuilder;
use Arcantis\Domain\Combat\Engine\EffectEngine;
use Arcantis\Domain\Combat\Engine\Phase;
use Arcantis\Domain\Combat\Engine\RuleViolation;
use Arcantis\Domain\Combat\Engine\Rng;
use Arcantis\Domain\Combat\Engine\StatusEngine;
use Arcantis\Domain\Combat\Engine\TutorialScript;
use Arcantis\Tests\Support\EngineFixture as F;
use PHPUnit\Framework\TestCase;

final class CombatEngineTest extends TestCase
{
    private const PASS = ['action' => 'pass'];

    public function testCreateFreezesSnapshotAndOpensRoundOne(): void
    {
        $r = CombatEngine::create('pve', [[
            'characterId' => 7, 'name' => 'A', 'school' => 'frost', 'level' => 3,
            'deck' => array_fill(0, 12, 'frost.eissplitter'),
        ]], [['enemyKey' => 'shadow_spirit']], F::content(), 'abc', 5000);
        $s = $r['state'];
        self::assertSame(Phase::SELECT_ACTION, $s->phase);
        self::assertSame(1, $s->round);
        self::assertSame(1, $s->version);
        self::assertSame(5000, $s->roundOpenedAtMs);
        self::assertSame(['spells', 'statuses', 'reactions', 'combat', 'enemies', 'contentHash'], array_keys($s->snapshot));
        self::assertSame(['shadow_spirit'], array_keys($s->snapshot['enemies']));
        self::assertArrayHasKey('enemy.shadow_spirit.bannfluch', $s->snapshot['spells']);
        self::assertArrayNotHasKey('enemy.frostling.frosthauch', $s->snapshot['spells']);
        self::assertCount(24 + 3, $s->snapshot['spells']);
        // Ruling 14: dauerhafter Startstatus beim Start
        self::assertTrue(F::status($s->participants[1], 'umbral_veil')['permanent'] ?? false);
        // Spieler: Werte aus stats.json (Frost Stufe 3: 112 + 2·7, 55 + 2·4), Initiative aus combat.json
        $p = $s->participants[0];
        self::assertSame([126, 126, 63, 10], [$p->hp, $p->hpMax, $p->mana, $p->initiative]);
        $ids = [];
        foreach ($s->participants as $q) {
            array_push($ids, ...array_column($q->allCards(), 'id'));
        }
        sort($ids, SORT_NATURAL);
        self::assertSame(array_map(static fn (int $i): string => 'c-' . $i, range(0, count($ids) - 1)), $ids);
        self::assertSame('abc', $s->seedHex);
        // der Seed ist nicht Teil des gespeicherten Zustands
        self::assertStringNotContainsString('"abc"', json_encode($s->toArray(), JSON_THROW_ON_ERROR));
        self::assertSame($s->toArray(), BattleState::fromArray(json_decode(json_encode($s->toArray(), JSON_THROW_ON_ERROR), true))->toArray());
        $types = array_column($r['events'], 'type');
        self::assertContains('round_start', $types);
        self::assertContains('draw', $types);
    }

    public function testEssenceThreeInRoundOnePlusOneCappedAtTenAndSaved(): void
    {
        $s = F::combat();
        $p = $s->participants[0];
        $seen = [];
        for ($i = 0; $i < 10; $i++) {
            $seen[] = $p->essence;
            self::assertCount(5, $p->hand, 'Hand zu Rundenbeginn immer 5');
            CombatEngine::act($s, 0, self::PASS, 2000 + $i);
        }
        self::assertSame([3, 4, 5, 6, 7, 8, 9, 10, 10, 10], $seen);
        // Ausgeben: 1 Essenz, nächste Runde +1 → wieder 10
        CombatEngine::act($s, 0, ['action' => 'cast', 'cardInstance' => F::cardFor($p, 'frost.eissplitter'), 'targetSlot' => 1], 3000);
        self::assertSame(10, $p->essence);
        self::assertCount(5, $p->hand);
    }

    public function testHandRefillsToFiveAfterCastingEveryRound(): void
    {
        $s = F::combat();
        $p = $s->participants[0];
        for ($i = 0; $i < 6 && !$s->phase->isTerminal(); $i++) {
            CombatEngine::act($s, 0, ['action' => 'cast', 'cardInstance' => F::cardFor($p, 'frost.eissplitter'), 'targetSlot' => 1], 2000);
            if (!$s->phase->isTerminal()) {
                self::assertCount(5, $p->hand);
                self::assertCount(12, $p->allCards());
            }
        }
    }

    public function testMercyDrawSwapsInAnAffordableCardResourceNeutral(): void
    {
        $s = F::combat();
        $p = $s->participants[0];
        foreach ($p->hand as $i => $c) {
            $p->hand[$i]['spell'] = 'frost.zorn_des_frosttitans'; // 7 Essenz
        }
        foreach ($p->deck as $i => $c) {
            $p->deck[$i]['spell'] = $i === 2 ? 'frost.eissplitter' : 'frost.zorn_des_frosttitans';
        }
        $cheap = $p->deck[2]['id'];
        $p->essence = 0; // nach +1: 1 Essenz, keine Handkarte bezahlbar
        $events = CombatEngine::act($s, 0, self::PASS, 2000);
        self::assertSame([['slot' => 0]], F::ofType($events, 'mercy_draw'));
        self::assertContains($cheap, array_column($p->hand, 'id'));
        self::assertCount(5, $p->hand);
        self::assertCount(12, $p->allCards());
        self::assertSame(1, $p->essence);
        self::assertSame('frost.zorn_des_frosttitans', $p->deck[count($p->deck) - 1]['spell']);

        // eine bezahlbare Karte auf der Hand → kein mercy_draw
        $events = CombatEngine::act($s, 0, self::PASS, 3000);
        self::assertSame([], F::ofType($events, 'mercy_draw'));
    }

    public function testMercyDrawDoesNothingWithoutAffordableCardInDeck(): void
    {
        $s = F::combat();
        $p = $s->participants[0];
        foreach ($p->hand as $i => $c) {
            $p->hand[$i]['spell'] = 'frost.zorn_des_frosttitans';
        }
        foreach ($p->deck as $i => $c) {
            $p->deck[$i]['spell'] = 'frost.zorn_des_frosttitans';
        }
        $p->essence = 0;
        $events = CombatEngine::act($s, 0, self::PASS, 2000);
        self::assertSame([], F::ofType($events, 'mercy_draw'));
        self::assertCount(5, $p->hand);
    }

    public function testExchangeOncePerRoundThreePerCombatResourceNeutral(): void
    {
        $s = F::combat();
        $p = $s->participants[0];
        for ($round = 1; $round <= 3; $round++) {
            $before = [$p->essence, $p->mana, count($p->hand), count($p->allCards()), $s->round];
            $card = $p->hand[0];
            $top = $p->deck[0];
            $events = CombatEngine::exchange($s, 0, $card['id']);
            self::assertSame([$p->essence, $p->mana, count($p->hand), count($p->allCards()), $s->round], $before);
            self::assertSame($card, $p->deck[count($p->deck) - 1], 'Karte unter den Ziehstapel');
            self::assertSame($top, $p->hand[4], 'oberste Karte gezogen');
            self::assertSame([['slot' => 0, 'remainingRound' => 0, 'remainingTotal' => 3 - $round]], F::ofType($events, 'exchange'));
            self::assertSame(Phase::SELECT_ACTION, $s->phase, 'Tausch verbraucht keine Aktion');
            $this->assertRejected($s, 'exchange_limit', static fn () => CombatEngine::exchange($s, 0, $p->hand[0]['id']));
            CombatEngine::act($s, 0, self::PASS, 2000 + $round);
        }
        self::assertSame(3, $p->exchangesTotal);
        $this->assertRejected($s, 'exchange_limit', static fn () => CombatEngine::exchange($s, 0, $p->hand[0]['id']));
    }

    public function testExchangeRejectsCardNotInHand(): void
    {
        $s = F::combat();
        $this->assertRejected($s, 'invalid_card', static fn () => CombatEngine::exchange($s, 0, $s->participants[0]->deck[0]['id']));
        $this->assertRejected($s, 'invalid_actor', static fn () => CombatEngine::exchange($s, 1, $s->participants[1]->hand[0]['id']));
    }

    public function testEveryRejectionHasItsCodeAndChangesNothing(): void
    {
        $s = F::combat('pve', 'shadow_spirit');
        $p = $s->participants[0];
        $splitter = F::cardFor($p, 'frost.eissplitter');
        $this->assertRejected($s, 'invalid_card', static fn () => CombatEngine::act($s, 0, ['action' => 'cast', 'cardInstance' => $p->deck[0]['id'], 'targetSlot' => 1], 2000));
        $this->assertRejected($s, 'invalid_card', static fn () => CombatEngine::act($s, 0, ['action' => 'cast', 'targetSlot' => 1], 2000));
        $this->assertRejected($s, 'invalid_target', static fn () => CombatEngine::act($s, 0, ['action' => 'cast', 'cardInstance' => $splitter, 'targetSlot' => 0], 2000));
        $this->assertRejected($s, 'invalid_target', static fn () => CombatEngine::act($s, 0, ['action' => 'cast', 'cardInstance' => $splitter, 'targetSlot' => 9], 2000));
        $this->assertRejected($s, 'invalid_target', static fn () => CombatEngine::act($s, 0, ['action' => 'cast', 'cardInstance' => $splitter], 2000));
        $titan = $p->hand[1]['id'];
        $p->hand[1]['spell'] = 'frost.zorn_des_frosttitans';
        $this->assertRejected($s, 'insufficient_essence', static fn () => CombatEngine::act($s, 0, ['action' => 'cast', 'cardInstance' => $titan, 'targetSlot' => 1], 2000));
        $p->essence = 10;
        $p->mana = 19;
        $this->assertRejected($s, 'insufficient_mana', static fn () => CombatEngine::act($s, 0, ['action' => 'cast', 'cardInstance' => $titan, 'targetSlot' => 1], 2000));
        $this->assertRejected($s, 'invalid_action', static fn () => CombatEngine::act($s, 0, ['action' => 'dance'], 2000));
        $this->assertRejected($s, 'invalid_actor', static fn () => CombatEngine::act($s, 1, self::PASS, 2000));
        $s->participants[1]->defeated = true;
        $this->assertRejected($s, 'invalid_target', static fn () => CombatEngine::act($s, 0, ['action' => 'cast', 'cardInstance' => $splitter, 'targetSlot' => 1], 2000));
    }

    /** Ruling 25/28: Spielerdeck im Tutorial ungemischt; Ablage → Ziehstapel stellt die Lehrreihenfolge ohne Zufall her. */
    public function testTutorialPlayerDeckUnshuffledAndReshuffleRestoresTeachingOrder(): void
    {
        $deck = DeckBuilder::tutorialDeck('frost', F::content());
        $t = F::combat('tutorial', 'training_dummy', 'frost', $deck);
        $p = $t->participants[0];
        self::assertSame($deck, array_column([...$p->hand, ...$p->deck], 'spell'));
        $pve = F::combat('pve', 'training_dummy', 'frost', $deck);
        self::assertNotSame($deck, array_column([...$pve->participants[0]->hand, ...$pve->participants[0]->deck], 'spell'), 'außerhalb des Tutorials gemischt');

        $cards = [...$p->hand, ...$p->deck];
        $shuffled = array_reverse($cards);
        $rng = Rng::fromSeed('5eed', 3);
        self::assertSame($cards, EffectEngine::reshuffle($t, $shuffled, $rng));
        self::assertSame(3, $rng->cursor(), 'kein Zufall im Tutorial');
        $pveRng = Rng::fromSeed('5eed', 3);
        EffectEngine::reshuffle($pve, $shuffled, $pveRng);
        self::assertGreaterThan(3, $pveRng->cursor());
    }

    public function testFleeForbiddenInTutorialAllowedOtherwise(): void
    {
        $t = F::combat('tutorial');
        $this->assertRejected($t, 'flee_forbidden', static fn () => CombatEngine::act($t, 0, ['action' => 'flee'], 2000));

        $s = F::combat();
        $events = CombatEngine::act($s, 0, ['action' => 'flee'], 2000);
        self::assertSame(Phase::FLED, $s->phase);
        self::assertSame('fled', CombatEngine::result($s));
        self::assertSame(['flee', 'result'], array_column($events, 'type'));
        $this->assertRejected($s, 'not_in_combat', static fn () => CombatEngine::act($s, 0, self::PASS, 3000));
        $this->assertRejected($s, 'not_in_combat', static fn () => CombatEngine::exchange($s, 0, $s->participants[0]->hand[0]['id']));
    }

    public function testTimeoutPassesThenPausesAfterTwoAndResumeSetsNewDeadline(): void
    {
        $s = F::combat();
        $deadline = CombatEngine::deadlineMs($s);
        self::assertSame(1000 + $s->animationGraceMs + 30000, $deadline);
        self::assertLessThanOrEqual(12000, $s->animationGraceMs);
        $this->assertRejected($s, 'deadline_not_reached', static fn () => CombatEngine::timeout($s, $deadline - 1));

        $events = CombatEngine::timeout($s, $deadline + 99999);
        self::assertSame('timeout', $events[0]['type']);
        self::assertSame(['round' => 1, 'timeouts' => 1], $events[0]['payload']);
        self::assertSame(2, $s->round);
        self::assertSame(Phase::SELECT_ACTION, $s->phase);
        self::assertSame($deadline, $s->roundOpenedAtMs, 'neue Runde öffnet am Fristende der abgelaufenen');
        self::assertSame([], array_filter(F::ofType($events, 'cast'), static fn (array $c): bool => $c['actor'] === 0), 'Zeitüberschreitung = Aussetzen');

        $events = CombatEngine::timeout($s, CombatEngine::deadlineMs($s));
        self::assertSame(Phase::PAUSED, $s->phase);
        self::assertSame(3, $s->round);
        self::assertSame('pause', $events[count($events) - 1]['type']);
        $this->assertRejected($s, 'combat_paused', static fn () => CombatEngine::act($s, 0, self::PASS, 9_000_000));
        $this->assertRejected($s, 'combat_paused', static fn () => CombatEngine::timeout($s, 9_000_000));

        $events = CombatEngine::resume($s, 9_000_000);
        self::assertSame(['resume'], array_column($events, 'type'));
        self::assertSame(Phase::SELECT_ACTION, $s->phase);
        self::assertSame(0, $s->timeouts);
        self::assertSame(9_030_000, CombatEngine::deadlineMs($s));
        // resume ohne Pause ändert nichts
        $v = $s->version;
        self::assertSame([], CombatEngine::resume($s, 9_500_000));
        self::assertSame($v, $s->version);
    }

    public function testPlayerActionResetsTimeoutStreak(): void
    {
        $s = F::combat();
        CombatEngine::timeout($s, CombatEngine::deadlineMs($s));
        CombatEngine::act($s, 0, self::PASS, CombatEngine::deadlineMs($s) - 10);
        self::assertSame(0, $s->timeouts);
        CombatEngine::timeout($s, CombatEngine::deadlineMs($s));
        self::assertSame(Phase::SELECT_ACTION, $s->phase, 'nur 2 Fristen in Folge pausieren');
    }

    public function testAnimationGraceIsEstimatedAndCappedAt12000(): void
    {
        $s = F::combat();
        $many = array_fill(0, 50, ['seq' => 1, 'round' => 1, 'type' => 'cast', 'payload' => []]);
        self::assertSame(12000, CombatEngine::graceMs($s, $many));
        self::assertSame(1200, CombatEngine::graceMs($s, [$many[0]]));
        self::assertSame(0, CombatEngine::graceMs($s, []));
        $s->animationGraceMs = 99999; // auch ein zu großer gespeicherter Wert wird gedeckelt
        self::assertSame($s->roundOpenedAtMs + 12000 + 30000, CombatEngine::deadlineMs($s));
    }

    /**
     * M3-C Task 26 (Befund Task 24): Runde 1 bekommt zusätzlich zur Abspielzeit ihrer Startereignisse den Übergang
     * Welt → Arena und im Bosskampf das Erwachen des Bosses – die volle Entscheidungszeit bleibt nach der Inszenierung.
     */
    public function testOpeningGraceCoversTransitionAndBossIntro(): void
    {
        $created = CombatEngine::create('pve', [['characterId' => 7, 'name' => 'T', 'school' => 'frost', 'level' => 3,
            'deck' => array_fill(0, 12, 'frost.eissplitter')]], [['enemyKey' => 'training_dummy']], F::content(), '5eed', 1000);
        $pve = $created['state'];
        $events = CombatEngine::graceMs($pve, $created['events']);
        self::assertSame(min(12000, $events + CombatEngine::OPENING_GRACE_MS), $pve->animationGraceMs);
        self::assertSame(1000 + $pve->animationGraceMs + 30000, CombatEngine::deadlineMs($pve));

        $boss = CombatEngine::create('boss', [['characterId' => 7, 'name' => 'T', 'school' => 'frost', 'level' => 5,
            'deck' => array_fill(0, 12, 'frost.eissplitter')]], [['enemyKey' => 'forgotten_guardian']], F::content(), '5eed', 1000);
        $b = $boss['state'];
        $expected = min(12000, CombatEngine::graceMs($b, $boss['events']) + CombatEngine::OPENING_GRACE_MS + CombatEngine::BOSS_INTRO_GRACE_MS);
        self::assertSame($expected, $b->animationGraceMs);
        // Übergang (2,2 s) + Erwachen (3,8 s) + Startereignisse passen unter die Deckelung: nichts wird abgeschnitten.
        self::assertLessThan(12000, CombatEngine::graceMs($b, $boss['events']) + 6000);
        self::assertGreaterThanOrEqual(6000 + CombatEngine::graceMs($b, $boss['events']), $b->animationGraceMs);
        self::assertSame(1000 + $b->animationGraceMs + 30000, CombatEngine::deadlineMs($b));

        // Spätere Runden: nur die eigenen Ereignisse (keine Übergangszugabe mehr).
        $next = CombatEngine::act($b, 0, self::PASS, 5000);
        self::assertSame(CombatEngine::graceMs($b, $next), $b->animationGraceMs);
    }

    public function testSameSeedSameActionsGiveIdenticalEventsAndState(): void
    {
        $run = static function (string $seed): array {
            $s = F::combat('pve', 'runaway_fire_spirit', 'nature', null, $seed);
            $all = [];
            for ($i = 0; $i < 8 && !$s->phase->isTerminal(); $i++) {
                $p = $s->participants[0];
                $a = $i % 3 === 2 ? self::PASS : ['action' => 'cast', 'cardInstance' => $p->hand[0]['id'], 'targetSlot' => 1];
                if ($i === 1) {
                    $all[] = CombatEngine::exchange($s, 0, $p->hand[1]['id']);
                }
                $all[] = CombatEngine::act($s, 0, $a, 1000 * $i);
            }
            return [$all, $s->toArray()];
        };
        self::assertSame($run('feed01'), $run('feed01'));
        self::assertNotSame($run('feed01')[0], $run('feed02')[0]);
    }

    public function testActIsAtomicOnEventBudgetOverflow(): void
    {
        $s = F::combat();
        $s->snapshot['combat']['maxEventsPerAction'] = 2;
        $before = $s->toArray();
        try {
            CombatEngine::act($s, 0, ['action' => 'cast', 'cardInstance' => F::cardFor($s->participants[0], 'frost.eissplitter'), 'targetSlot' => 1], 2000);
            self::fail('event_budget erwartet');
        } catch (RuleViolation $e) {
            self::assertSame('event_budget', $e->reason);
        }
        // F::cardFor kann die Hand umwidmen – vor dem Aufruf geschehen, also im Vergleichsstand enthalten
        $before['participants'][0]['hand'] = $s->toArray()['participants'][0]['hand'];
        self::assertSame($before, $s->toArray());
        self::assertSame(Phase::SELECT_ACTION, $s->phase);
    }

    public function testAllPublicMutatorsAreAtomic(): void
    {
        $s = F::combat();
        $card = F::cardFor($s->participants[0], 'frost.eissplitter');
        $before = $s->toArray();
        $s->snapshot['combat']['maxEventsPerAction'] = 0;
        $tight = $s->toArray();
        foreach ([
            static fn () => CombatEngine::act($s, 0, self::PASS, 2000),
            static fn () => CombatEngine::exchange($s, 0, $card),
            static fn () => CombatEngine::timeout($s, 10_000_000),
        ] as $call) {
            try {
                $call();
                self::fail('Ausnahme erwartet');
            } catch (RuleViolation $e) {
                self::assertSame('event_budget', $e->reason);
            }
            self::assertSame($tight, $s->toArray());
        }
        $s->snapshot['combat']['maxEventsPerAction'] = 32;
        self::assertSame($before, $s->toArray());
        // Pausierter Kampf, resume mit Budget 0
        $s->phase = Phase::PAUSED;
        $s->snapshot['combat']['maxEventsPerAction'] = 0;
        $paused = $s->toArray();
        try {
            CombatEngine::resume($s, 5);
            self::fail('Ausnahme erwartet');
        } catch (RuleViolation) {
        }
        self::assertSame($paused, $s->toArray());
    }

    public function testCorruptStateIsReportedAsCorruptAndLeavesStateUnchanged(): void
    {
        $cases = [
            'Karte mit unbekanntem Zauber' => static function (BattleState $s): void {
                $s->participants[0]->hand[0]['spell'] = 'frost.gibt_es_nicht';
            },
            'Status unbekannt' => static function (BattleState $s): void {
                $s->participants[1]->statuses[] = ['key' => 'nope', 'turns' => 1, 'stacks' => 1, 'sourceSlot' => 0, 'order' => 0, 'value' => 1, 'school' => null, 'ticks' => 0];
            },
            'Essenz über 10' => static function (BattleState $s): void {
                $s->participants[0]->essence = 11;
            },
            'Gegner nicht im Snapshot' => static function (BattleState $s): void {
                $s->participants[1]->enemyKey = 'unbekannt';
            },
            'Snapshot ohne Status' => static function (BattleState $s): void {
                unset($s->snapshot['statuses']);
            },
            'Kampfart unbekannt' => static function (BattleState $s): void {
                $s->kind = 'arena';
            },
            'Zauber ohne Schule im Snapshot' => static function (BattleState $s): void {
                $s->snapshot['spells']['frost.eissplitter']['school'] = null;
            },
        ];
        foreach ($cases as $name => $corrupt) {
            $s = F::combat();
            $card = F::cardFor($s->participants[0], 'frost.eissplitter');
            $corrupt($s);
            $before = $s->toArray();
            try {
                CombatEngine::act($s, 0, ['action' => 'cast', 'cardInstance' => $card, 'targetSlot' => 1], 2000);
                self::fail($name . ': CorruptStateException erwartet');
            } catch (CorruptStateException) {
            }
            self::assertSame($before, $s->toArray(), $name);
        }
    }

    public function testValidateAgainstSnapshotAcceptsFreshStates(): void
    {
        foreach ([['pve', 'rune_golem'], ['tutorial', 'training_dummy'], ['boss', 'forgotten_guardian']] as [$kind, $enemy]) {
            $s = F::combat($kind, $enemy);
            $s->validateAgainstSnapshot();
            $copy = BattleState::fromArray(json_decode(json_encode($s->toArray(), JSON_THROW_ON_ERROR), true));
            $copy->validateAgainstSnapshot();
            self::assertSame($s->toArray(), $copy->toArray());
        }
        $this->addToAssertionCount(1);
    }

    public function testTutorialDummyUsesUnshuffledTutorialDeckAndScriptOncePerRoundEvenStunned(): void
    {
        $s = F::combat('tutorial');
        $dummy = $s->participants[1];
        $tutorialDeck = F::content()->enemy('training_dummy')['tutorialDeck'];
        self::assertSame(array_slice($tutorialDeck, 0, 5), array_column($dummy->hand, 'spell'));
        self::assertSame(array_slice($tutorialDeck, 5), array_column($dummy->deck, 'spell'));
        self::assertSame(['step' => 0], $s->tutorial);

        CombatEngine::act($s, 0, self::PASS, 2000); // Schritt 0: Puppe setzt aus
        self::assertSame(1, $s->tutorial['step']);
        // Schritt 1 wäre Polsterstoß – die Puppe ist betäubt: Skript läuft trotzdem genau einmal, aber kein Zauber
        StatusEngine::apply($s, 1, 'stun', 1, 1, 0, F::log(), 0);
        $events = CombatEngine::act($s, 0, self::PASS, 3000);
        self::assertSame(2, $s->tutorial['step']);
        self::assertSame([], F::ofType($events, 'cast'));
        // Schritt 2: Ankündigung des Wuchtschlags, Schritt 3: Wuchtschlag
        $events = CombatEngine::act($s, 0, self::PASS, 4000);
        self::assertSame([['actor' => 1, 'spell' => TutorialScript::STRIKE, 'round' => 4, 'inRounds' => 1]], F::ofType($events, 'announce'));
        $events = CombatEngine::act($s, 0, self::PASS, 5000);
        self::assertSame(TutorialScript::STRIKE, F::ofType($events, 'cast')[0]['spell']);
        self::assertSame(4, $s->tutorial['step']);
    }

    public function testVictoryEndsTheFight(): void
    {
        $s = F::combat();
        $s->participants[1]->hp = 1;
        $s->snapshot['spells']['frost.eissplitter']['accuracy'] = 100;
        $events = CombatEngine::act($s, 0, ['action' => 'cast', 'cardInstance' => F::cardFor($s->participants[0], 'frost.eissplitter'), 'targetSlot' => 1], 2000);
        self::assertSame(Phase::VICTORY, $s->phase);
        self::assertSame('victory', CombatEngine::result($s));
        self::assertSame([['result' => 'victory', 'round' => 1]], F::ofType($events, 'result'));
        self::assertNull(CombatEngine::result(F::combat()));
    }

    public function testCardCostsArePaidAndCardGoesToDiscard(): void
    {
        $s = F::combat();
        $p = $s->participants[0];
        $card = F::cardFor($p, 'frost.kristallschild');
        CombatEngine::act($s, 0, ['action' => 'cast', 'cardInstance' => $card], 2000);
        self::assertSame(3 - 2 + 1, $p->essence);
        self::assertContains($card, array_column([...$p->discard, ...$p->deck], 'id'));
        self::assertNotNull(F::status($p, 'shield'));
    }

    /** @param callable(): mixed $call */
    private function assertRejected(BattleState $s, string $code, callable $call): void
    {
        $before = $s->toArray();
        try {
            $call();
            self::fail('RuleViolation ' . $code . ' erwartet');
        } catch (RuleViolation $e) {
            self::assertSame($code, $e->reason);
        }
        self::assertSame($before, $s->toArray(), 'Zustand nach Ablehnung ' . $code . ' unverändert');
    }
}
