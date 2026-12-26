<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\BossRules;
use Arcantis\Domain\Combat\Engine\CombatEngine;
use Arcantis\Domain\Combat\Engine\EffectEngine;
use Arcantis\Domain\Combat\Engine\EventLog;
use Arcantis\Domain\Combat\Engine\Phase;
use Arcantis\Domain\Combat\Engine\StatusEngine;
use Arcantis\Tests\Support\EngineFixture as F;
use PHPUnit\Framework\TestCase;

final class BossRulesTest extends TestCase
{
    private const JUDGEMENT = 'enemy.forgotten_guardian.urteil_der_ewigkeit';

    public function testBossStateIsInitialisedWithShieldSchoolForRoundOne(): void
    {
        $s = $this->boss();
        self::assertSame(1, $s->boss['phase']);
        self::assertSame(1, $s->boss['slot']);
        self::assertSame([], $s->boss['transitioned']);
        self::assertContains($s->boss['shieldSchool'], ['inferno', 'frost', 'tempest', 'nature', 'umbra', 'celestial', 'astral', 'chronos']);
        self::assertArrayHasKey('enemy.arcane_crystal.kristallpuls', $s->snapshot['spells']);
        self::assertArrayHasKey('arcane_crystal', $s->snapshot['enemies']);
    }

    public function testShieldSchoolChangesEveryRoundBySeed(): void
    {
        $s = $this->boss();
        $schools = [$s->boss['shieldSchool']];
        for ($i = 0; $i < 12; $i++) {
            $events = CombatEngine::act($s, 0, ['action' => 'pass'], 2000);
            $shield = array_values(array_filter(F::ofType($events, 'announce'), static fn (array $a): bool => ($a['mechanic'] ?? null) === 'rune_shield'));
            self::assertCount(1, $shield);
            self::assertSame($s->boss['shieldSchool'], $shield[0]['school']);
            self::assertNotSame($schools[count($schools) - 1], $s->boss['shieldSchool'], 'wechselt jede Runde');
            $schools[] = $s->boss['shieldSchool'];
        }
        self::assertGreaterThan(3, count(array_unique($schools)));
    }

    public function testRuneShieldAbsorbs75PercentOfItsSchoolNeverAll(): void
    {
        $s = $this->boss();
        $s->boss['shieldSchool'] = 'frost';
        $boss = $s->participants[1];
        $log = F::log();
        self::assertSame(25, EffectEngine::applyDamage($s, 0, 1, 100, 'frost', $log));
        self::assertSame(375, $boss->hp);
        self::assertSame([['target' => 1, 'key' => 'rune_shield', 'amount' => 75, 'remaining' => null, 'school' => 'frost']], F::ofType($log->all(), 'absorb'));
        // nie 100 %: auch der kleinste Treffer kommt durch
        self::assertSame(1, EffectEngine::applyDamage($s, 0, 1, 1, 'frost', F::log()));
        self::assertSame(1, EffectEngine::applyDamage($s, 0, 1, 3, 'frost', F::log()));
        // andere Schule und Schaden ohne Schule zählen voll
        $boss->hp = 400;
        self::assertSame(100, EffectEngine::applyDamage($s, 0, 1, 100, 'inferno', F::log()));
        $boss->hp = 400;
        self::assertSame(100, EffectEngine::applyDamage($s, 0, 1, 100, null, F::log()));
        // nur in Phase 1
        $s->boss['phase'] = 2;
        $s->boss['transitioned'] = [2];
        $boss->hp = 400;
        self::assertSame(100, EffectEngine::applyDamage($s, 0, 1, 100, 'frost', F::log()));
    }

    public function testStatusDamageWithoutSchoolCountsFullThroughRuneShield(): void
    {
        foreach (['burn', 'poison'] as $key) {
            $s = $this->boss();
            StatusEngine::apply($s, 1, $key, 3, 1, 0, F::log(), 0, 12);
            foreach (['inferno', 'nature', 'frost', 'umbra'] as $school) {
                $s->boss['shieldSchool'] = $school;
                $hp = $s->participants[1]->hp;
                $log = F::log();
                StatusEngine::trigger($s, 'round_start', $log, F::rng());
                self::assertSame($hp - 12, $s->participants[1]->hp, $key . ' gegen Schild ' . $school);
                self::assertSame([], F::ofType($log->all(), 'absorb'));
                $s->participants[1]->statuses[0]['turns'] = 3;
            }
        }
    }

    public function testGiantHitAtFullHpEndsExactlyAtSeventyPercent(): void
    {
        $s = $this->boss();
        $this->hugeSplitter($s);
        $boss = $s->participants[1];
        self::assertSame(400, $boss->hp);
        $events = CombatEngine::act($s, 0, $this->splitterAction($s), 2000);
        $damage = array_values(array_filter(F::ofType($events, 'damage'), static fn (array $d): bool => $d['target'] === 1));
        self::assertSame(120, $damage[0]['amount']);
        self::assertSame(280, $damage[0]['hp'], '70 % von 400, Überschuss verfällt');
        // die eben beschworenen Kristalle regenerieren den Wächter schon zum Ende dieser Runde
        self::assertSame(288, $boss->hp);
        self::assertGreaterThan(0, $damage[0]['overflow']);
        self::assertSame(2, $s->boss['phase']);
        self::assertSame([['slot' => 1, 'from' => 1, 'to' => 2, 'key' => 'awakened', 'name' => 'Erwacht']], F::ofType($events, 'phase_change'));
        self::assertNull($s->boss['shieldSchool']);
        // zwei Kristalle als eigene Teilnehmer in Slot 2 und 3
        $summons = F::ofType($events, 'summon');
        self::assertSame([2, 3], array_column($summons, 'slot'));
        self::assertSame(['arcane_crystal', 'arcane_crystal'], [$s->participants[2]->enemyKey, $s->participants[3]->enemyKey]);
        self::assertSame(['enemy', 'enemy'], [$s->participants[2]->team, $s->participants[3]->team]);
        self::assertSame([2, 3], $s->boss['crystals']);
        self::assertSame(Phase::SELECT_ACTION, $s->phase);
        $s->validateAgainstSnapshot();
    }

    public function testEachTransitionHappensOnceAndGivesEssenceOnlyThen(): void
    {
        $s = $this->boss();
        $this->hugeSplitter($s);
        $boss = $s->participants[1];
        $essenceEvents = [];
        $phaseChanges = [];
        $track = static function (array $events) use (&$essenceEvents, &$phaseChanges): void {
            foreach ($events as $e) {
                if ($e['type'] === 'essence_gain' && $e['payload']['slot'] === 1 && ($e['payload']['reason'] ?? null) === 'phase_change') {
                    $essenceEvents[] = $e['payload']['amount'];
                }
                if ($e['type'] === 'phase_change') {
                    $phaseChanges[] = $e['payload']['to'];
                }
            }
        };
        $boss->essence = 0;
        $track(CombatEngine::act($s, 0, $this->splitterAction($s), 2000));
        self::assertSame([3], $essenceEvents);
        // Phase 2: Wächter voll geheilt → Treffer endet an der Phase-2-Schwelle (35 %), kein zweiter Übergang nach 2
        $boss->hp = 400;
        $track(CombatEngine::act($s, 0, $this->splitterAction($s), 3000));
        self::assertSame(140 + 8, $boss->hp, 'Schwelle 35 % (140) + Kristallregeneration zum Rundenende');
        self::assertSame(3, $s->boss['phase']);
        self::assertSame([2, 3], $phaseChanges);
        self::assertSame([2, 3], $s->boss['transitioned']);
        // Phase 3: keine Schwelle mehr, kein weiterer Übergang, keine weitere Bossessenz durch Übergänge
        $boss->hp = 400;
        $track(CombatEngine::act($s, 0, ['action' => 'pass'], 4000));
        $boss->hp = 100;
        $track(CombatEngine::act($s, 0, ['action' => 'pass'], 5000));
        self::assertSame([2, 3], $phaseChanges);
        self::assertSame([3, 3], $essenceEvents);
    }

    public function testTransitionFlagBlocksASecondTransitionEvenIfThePhaseNumberWereReset(): void
    {
        $s = $this->boss();
        $s->boss['transitioned'] = [2];
        $s->participants[1]->hp = 200;
        $log = F::log();
        BossRules::check($s, F::rng(), $log);
        self::assertSame([], F::ofType($log->all(), 'phase_change'));
        self::assertSame(0, BossRules::hpFloor($s, 1), 'Schwelle gilt nur, solange ihr Übergang aussteht');
        self::assertCount(2, $s->participants, 'keine zweite Beschwörung');
    }

    public function testBossEssenceAfterTransitionIsCappedAtTen(): void
    {
        $s = $this->boss();
        $this->hugeSplitter($s);
        $s->participants[0]->initiative = 50; // Spieler handelt vor dem Wächter
        $s->participants[1]->essence = 9;
        $events = CombatEngine::act($s, 0, $this->splitterAction($s), 2000);
        $gain = array_values(array_filter(F::ofType($events, 'essence_gain'), static fn (array $e): bool => ($e['reason'] ?? null) === 'phase_change'));
        self::assertSame([1, 10], [$gain[0]['amount'], $gain[0]['essence']]);
    }

    public function testCrystalsGiveTwentyFivePercentDamageAndRegenerationUntilBothFall(): void
    {
        $s = $this->phaseTwo();
        $boss = $s->participants[1];
        self::assertSame(25, BossRules::damageDealtPct($s, 1));
        self::assertSame(0, BossRules::damageDealtPct($s, 2), 'nur der Wächter');
        $archiv = F::content()->ability('enemy.forgotten_guardian.archivschlag');
        $archiv['accuracy'] = 100;
        $hit = function (BattleState $s) use ($archiv): int {
            $p = $s->participants[0];
            $p->hp = $p->hpMax;
            $s->participants[1]->resonance = ['school' => null, 'count' => 0];
            EffectEngine::cast($s, 1, $archiv, 0, F::rng('aaaa'), new EventLog(0, 1, 1000));
            return $p->hpMax - $p->hp;
        };
        self::assertSame(intdiv($archiv['effects'][0]['base'] * 125, 100), $hit($s));

        $boss->hp = 200;
        $log = F::log();
        BossRules::roundEnd($s, $log);
        self::assertSame(208, $boss->hp);
        self::assertSame('crystal', F::ofType($log->all(), 'heal')[0]['reason']);

        // ein Kristall fällt → Bonus bleibt
        EffectEngine::applyDamage($s, 0, 2, 999, null, F::log());
        self::assertSame(25, BossRules::damageDealtPct($s, 1));
        // beide fallen → kein Bonus, keine Regeneration
        EffectEngine::applyDamage($s, 0, 3, 999, null, F::log());
        self::assertSame(0, BossRules::damageDealtPct($s, 1));
        self::assertSame($archiv['effects'][0]['base'], $hit($s));
        BossRules::roundEnd($s, F::log());
        self::assertSame(208, $boss->hp);
    }

    public function testRegenerationIsAppliedAtRoundEndInARealRound(): void
    {
        $s = $this->phaseTwo();
        $s->participants[1]->hp = 200;
        $events = CombatEngine::act($s, 0, ['action' => 'pass'], 9000);
        self::assertContains(['reason' => 'crystal', 'source' => 2, 'target' => 1, 'amount' => 8, 'hp' => $s->participants[1]->hp], F::ofType($events, 'heal'));
    }

    public function testJudgementEveryTwoRoundsAnnouncedOneRoundBefore(): void
    {
        $s = $this->phaseTwo();
        foreach ([2, 3] as $slot) {
            EffectEngine::applyDamage($s, 0, $slot, 999, null, F::log());
        }
        $this->hugeSplitter($s);
        $p = $s->participants[0];
        $p->hpMax = 100000;
        $p->hp = 100000;
        CombatEngine::act($s, 0, $this->splitterAction($s), 2000);
        self::assertSame(3, $s->boss['phase']);
        $t = $s->round - 1; // Übergangsrunde
        self::assertSame($t + 2, $s->boss['judgementRound']);
        $announces = [];
        $strikes = [];
        $firstRound = $s->round;
        $collect = static function (array $events) use (&$announces, &$strikes): void {
            foreach ($events as $e) {
                if ($e['type'] === 'announce' && ($e['payload']['spell'] ?? null) === self::JUDGEMENT) {
                    $announces[] = [$e['round'], $e['payload']['round'], $e['payload']['inRounds']];
                }
                if ($e['type'] === 'cast' && $e['payload']['spell'] === self::JUDGEMENT) {
                    $strikes[] = $e['round'];
                }
            }
        };
        // Ankündigung für T+2 kam zum Beginn von T+1 (schon im letzten Aufruf)
        $collect(CombatEngine::act($s, 0, ['action' => 'pass'], 3000));
        self::assertSame($firstRound, $t + 1);
        for ($i = 0; $i < 6; $i++) {
            $collect(CombatEngine::act($s, 0, ['action' => 'pass'], 4000 + $i));
        }
        self::assertSame([$t + 2, $t + 4, $t + 6], array_slice($strikes, 0, 3));
        self::assertSame([[$t + 3, $t + 4, 1], [$t + 5, $t + 6, 1]], array_slice($announces, 0, 2));
        // die KI wählt das Urteil nie selbst: jeder Schlag fällt in eine Taktrunde
        foreach ($strikes as $r) {
            self::assertSame(0, ($r - $t) % 2);
        }
    }

    public function testJudgementAnnouncementBeforeFirstStrikeIsEmittedAtRoundStart(): void
    {
        $s = $this->phaseTwo();
        $this->hugeSplitter($s);
        $s->participants[0]->hpMax = $s->participants[0]->hp = 100000;
        $events = CombatEngine::act($s, 0, $this->splitterAction($s), 2000);
        $t = $s->round - 1;
        $judgement = array_values(array_filter(F::ofType($events, 'announce'), static fn (array $a): bool => ($a['spell'] ?? null) === self::JUDGEMENT));
        self::assertSame([['actor' => 1, 'spell' => self::JUDGEMENT, 'round' => $t + 2, 'inRounds' => 1]], $judgement);
    }

    public function testStunnedBossLosesTheStrikeButKeepsTheBeat(): void
    {
        $s = $this->phaseTwo();
        $this->hugeSplitter($s);
        $s->participants[0]->hpMax = $s->participants[0]->hp = 100000;
        CombatEngine::act($s, 0, $this->splitterAction($s), 2000);
        $due = $s->boss['judgementRound'];
        CombatEngine::act($s, 0, ['action' => 'pass'], 3000); // bis zur Schlagrunde
        self::assertSame($due, $s->round);
        StatusEngine::apply($s, 1, 'stun', 1, 1, 0, F::log(), 0);
        $events = CombatEngine::act($s, 0, ['action' => 'pass'], 4000);
        self::assertSame([], array_filter(F::ofType($events, 'cast'), static fn (array $c): bool => $c['spell'] === self::JUDGEMENT));
        self::assertSame($due + 2, $s->boss['judgementRound']);
        self::assertSame([['source' => 1, 'spell' => self::JUDGEMENT, 'reason' => 'stunned']], F::ofType($events, 'announce_cancel'));
    }

    public function testPhaseChangeCancelsPendingAnnouncedStrikeOfTheBoss(): void
    {
        $s = $this->boss();
        $this->hugeSplitter($s);
        $s->ai[1] = ['card' => 'c-x', 'spell' => 'enemy.forgotten_guardian.urteil_der_ewigkeit', 'round' => $s->round + 1];
        $events = CombatEngine::act($s, 0, $this->splitterAction($s), 2000);
        self::assertSame(1, count(F::ofType($events, 'phase_change')));
        self::assertSame(
            [['source' => 1, 'spell' => self::JUDGEMENT, 'reason' => 'phase_change']],
            F::ofType($events, 'announce_cancel'),
        );
        self::assertArrayNotHasKey(1, $s->ai);
        $types = array_column($events, 'type');
        self::assertLessThan(array_search('announce_cancel', $types, true), array_search('phase_change', $types, true));
    }

    public function testPlayerFallingInTransitionRoundIsDefeat(): void
    {
        $s = $this->boss();
        $this->hugeSplitter($s);
        $p = $s->participants[0];
        $p->hp = 5;
        $p->initiative = 50; // Spieler trifft vor dem Wächter
        StatusEngine::apply($s, 0, 'curse', 3, 1, 1, F::log(), 0, 50);
        $events = CombatEngine::act($s, 0, $this->splitterAction($s), 2000);
        self::assertSame(1, count(F::ofType($events, 'phase_change')), 'Übergang fand statt');
        self::assertTrue($p->defeated);
        self::assertSame(Phase::DEFEAT, $s->phase);
        self::assertSame('defeat', CombatEngine::result($s));
        self::assertSame([['result' => 'defeat', 'round' => 1]], F::ofType($events, 'result'));
    }

    public function testBossDeathShattersCrystalsAndWins(): void
    {
        $s = $this->phaseTwo();
        $this->hugeSplitter($s);
        $s->participants[0]->hpMax = $s->participants[0]->hp = 100000;
        $s->boss['phase'] = 3;
        $s->boss['transitioned'] = [2, 3];
        $s->participants[1]->hp = 10;
        $events = CombatEngine::act($s, 0, $this->splitterAction($s), 2000);
        self::assertSame(Phase::VICTORY, $s->phase);
        self::assertTrue($s->participants[2]->defeated && $s->participants[3]->defeated);
        self::assertContains(['slot' => 2, 'by' => null, 'reason' => 'bound'], F::ofType($events, 'defeat'));
    }

    public function testDamageOverTimeCanTriggerTheTransitionAtRoundStart(): void
    {
        $s = $this->boss();
        $s->participants[1]->hp = 285;
        StatusEngine::apply($s, 1, 'poison', 3, 1, 0, F::log(), 0, 20);
        $events = CombatEngine::act($s, 0, ['action' => 'pass'], 2000);
        self::assertSame(2, $s->boss['phase']);
        self::assertSame(1, count(F::ofType($events, 'phase_change')));
        self::assertGreaterThanOrEqual(280 - 20, $s->participants[1]->hp);
    }

    private function boss(): BattleState
    {
        $s = F::combat('boss', 'forgotten_guardian', 'frost', null, 'b055');
        $s->participants[0]->hpMax = $s->participants[0]->hp = 2000;
        // Regelprüfung mit festen Rechenwerten (400 LP, Kristallregeneration 8), unabhängig vom getunten Inhalt
        // (BALANCING.md „Simulation M3“); Snapshot mitgezogen, damit validateAgainstSnapshot greift.
        $s->participants[1]->hpMax = $s->participants[1]->hp = 400;
        $s->snapshot['enemies']['forgotten_guardian']['hp'] = 400;
        $s->snapshot['enemies']['forgotten_guardian']['boss']['summon']['whileAlive']['regeneration'] = 8;
        return $s;
    }

    /** Boss in Phase 2 mit zwei Kristallen (über einen echten Übergang). */
    private function phaseTwo(): BattleState
    {
        $s = $this->boss();
        $this->hugeSplitter($s);
        CombatEngine::act($s, 0, $this->splitterAction($s), 1500);
        self::assertSame(2, $s->boss['phase']);
        return $s;
    }

    /** Eissplitter trifft sicher und mit 5000 Grundschaden (Testinhalt im Snapshot). */
    private function hugeSplitter(BattleState $s): void
    {
        $s->snapshot['spells']['frost.eissplitter']['accuracy'] = 100;
        $s->snapshot['spells']['frost.eissplitter']['effects'][0]['base'] = 5000;
    }

    /** @return array{action: string, cardInstance: string, targetSlot: int} */
    private function splitterAction(BattleState $s): array
    {
        $p = $s->participants[0];
        $p->essence = max($p->essence, 1);
        return ['action' => 'cast', 'cardInstance' => F::cardFor($p, 'frost.eissplitter'), 'targetSlot' => 1];
    }
}
