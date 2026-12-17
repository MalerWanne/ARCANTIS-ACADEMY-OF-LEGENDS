<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\EffectEngine;
use Arcantis\Domain\Combat\Engine\EventLog;
use Arcantis\Domain\Combat\Engine\Rng;
use Arcantis\Domain\Combat\Engine\RuleViolation;
use Arcantis\Domain\Combat\Engine\StatusEngine;
use Arcantis\Tests\Support\EngineFixture as F;
use PHPUnit\Framework\TestCase;

final class EffectEngineTest extends TestCase
{
    /** @param array<string, mixed> $override */
    private function cast(BattleState $s, string $key, ?int $target = 1, array $override = [], ?Rng $rng = null): EventLog
    {
        $log = F::log();
        EffectEngine::cast($s, 0, F::spell($key, ['accuracy' => 100] + $override), $target, $rng ?? F::rng(), $log);
        return $log;
    }

    /** @return array<string, mixed> */
    private function synthetic(string $school, int $base, int $count = 1): array
    {
        $effects = [];
        for ($i = 0; $i < $count; $i++) {
            $effects[] = ['type' => 'damage', 'target' => 'enemy', 'base' => $base];
        }
        return ['key' => $school . '.test', 'school' => $school, 'accuracy' => 100, 'target' => 'enemy', 'effects' => $effects];
    }

    public function testCastEmitsCastHitDamageInOrder(): void
    {
        $s = F::duel();
        $log = $this->cast($s, 'frost.eissplitter');
        self::assertSame(['cast', 'hit', 'damage', 'status_add'], array_column($log->all(), 'type'));
        $cast = $log->all()[0]['payload'];
        self::assertSame(['actor' => 0, 'spell' => 'frost.eissplitter', 'school' => 'frost', 'target' => 1, 'resonance' => 0], $cast);
        self::assertSame(276, $s->participants[1]->hp);
        self::assertSame(3, F::status($s->participants[1], 'chilled')['value'] ?? null);
    }

    public function testCircleModifierOnlyForDamage(): void
    {
        $s = F::state([F::player(0, 'frost'), F::enemy(1, 'tempest')]);
        $this->cast($s, 'frost.eissplitter');
        self::assertSame(300 - 27, $s->participants[1]->hp, 'Frost → Tempest: +15');
        $s = F::state([F::player(0, 'frost'), F::enemy(1, 'inferno')]);
        $this->cast($s, 'frost.eissplitter');
        self::assertSame(300 - 20, $s->participants[1]->hp, 'Inferno → Frost: −15 für Frost');
        // Kreis hängt an der Schule des Zaubers, nicht des Wirkers
        $s = F::state([F::player(0, 'inferno'), F::enemy(1, 'tempest')]);
        $this->cast($s, 'frost.eissplitter');
        self::assertSame(300 - 27, $s->participants[1]->hp);
        // Heilung ohne Kreis
        $s = F::state([F::player(0, 'nature', 100), F::enemy(1, 'umbra')]);
        $this->cast($s, 'nature.lebensfunke', 0);
        self::assertSame(113, $s->participants[0]->hp);
    }

    public function testPerEffectTargetsLebensfunke(): void
    {
        $s = F::state([F::player(0, 'nature', 100), F::enemy(1), F::enemy(2)]);
        $log = $this->cast($s, 'nature.lebensfunke', 0);
        self::assertSame(113, $s->participants[0]->hp);
        self::assertSame(3, F::status($s->participants[0], 'regeneration')['value'] ?? null);
        self::assertSame(288, $s->participants[1]->hp);
        self::assertSame(288, $s->participants[2]->hp);
        self::assertSame(1, $log->all()[0]['payload']['target'], 'Primärziel des Flächenteils: kleinster lebender Gegner');
    }

    public function testMissedSpellStillAppliesSelfEffects(): void
    {
        // Ruling 5: Ein Fehlwurf hebt nur die gegnerischen Bausteine auf.
        $seed = F::seedWhereFirstRoll(static fn (int $r): bool => $r > 40);
        $s = F::state([F::player(0, 'nature', 100), F::enemy(1), F::enemy(2)]);
        StatusEngine::apply($s, 0, 'umbral_veil', 2, 1, 1, F::log(), 0, 60);
        $log = F::log();
        EffectEngine::cast($s, 0, F::spell('nature.lebensfunke'), 0, F::rng($seed), $log);
        self::assertSame(['cast', 'miss', 'heal', 'status_add'], array_column($log->all(), 'type'));
        self::assertSame('roll', $log->all()[1]['payload']['reason']);
        self::assertSame(113, $s->participants[0]->hp);
        self::assertNotNull(F::status($s->participants[0], 'regeneration'));
        self::assertSame(300, $s->participants[1]->hp);
        self::assertSame(300, $s->participants[2]->hp);
    }

    public function testAreaSpellRollsHitOncePerCast(): void
    {
        // Eine Trefferprobe je Zauber (COMBAT_SYSTEM.md §8: Kartengenauigkeit; BALANCING.md §8.5 rechnet die ganze Karte × Trefferchance)
        $hitSeed = F::seedWhereFirstRoll(static fn (int $r): bool => $r <= 90);
        $missSeed = F::seedWhereFirstRoll(static fn (int $r): bool => $r > 90);
        $s = F::state([F::player(0, 'inferno'), F::enemy(1), F::enemy(2), F::enemy(3)]);
        $log = F::log();
        EffectEngine::cast($s, 0, F::spell('inferno.flammensturm'), null, F::rng($hitSeed), $log);
        self::assertCount(1, F::ofType($log->all(), 'hit'));
        self::assertCount(3, F::ofType($log->all(), 'damage'));
        self::assertCount(3, F::ofType($log->all(), 'status_add'));

        $s = F::state([F::player(0, 'inferno'), F::enemy(1), F::enemy(2), F::enemy(3)]);
        $log = F::log();
        EffectEngine::cast($s, 0, F::spell('inferno.flammensturm'), null, F::rng($missSeed), $log);
        self::assertSame(['cast', 'miss'], array_column($log->all(), 'type'));
        foreach ([1, 2, 3] as $slot) {
            self::assertSame(300, $s->participants[$slot]->hp);
        }
    }

    public function testSelfOnlySpellDoesNotRoll(): void
    {
        $s = F::duel();
        $rng = F::rng();
        $log = F::log();
        EffectEngine::cast($s, 0, F::spell('frost.kristallschild'), 0, $rng, $log);
        self::assertSame(0, $rng->cursor());
        self::assertSame(['cast', 'status_add', 'status_add'], array_column($log->all(), 'type'));
        self::assertSame(50, F::status($s->participants[0], 'shield')['value'] ?? null);
    }

    public function testResonance8_16_24AndResetOnOtherSchool(): void
    {
        $s = F::state([F::player(0), F::enemy(1, 'neutral', 2000, 2000)]);
        $losses = [];
        for ($i = 0; $i < 5; $i++) {
            $before = $s->participants[1]->hp;
            $log = F::log();
            EffectEngine::cast($s, 0, $this->synthetic('frost', 100), 1, F::rng(), $log);
            $losses[] = $before - $s->participants[1]->hp;
            self::assertSame(min(3, $i), $log->all()[0]['payload']['resonance']);
        }
        self::assertSame([100, 108, 116, 124, 124], $losses);
        self::assertSame(['school' => 'frost', 'count' => 3], $s->participants[0]->resonance);

        $before = $s->participants[1]->hp;
        EffectEngine::cast($s, 0, $this->synthetic('tempest', 100), 1, F::rng(), F::log());
        self::assertSame(100, $before - $s->participants[1]->hp);
        self::assertSame(['school' => 'tempest', 'count' => 0], $s->participants[0]->resonance);

        // Resonanz verstärkt auch Heilung
        $s->participants[0]->hp = 100;
        $s->participants[0]->resonance = ['school' => 'nature', 'count' => 1];
        $this->cast($s, 'nature.lebensfunke', 0);
        self::assertSame(100 + 15, $s->participants[0]->hp, 'Stufe 2 = +16 %: 13 × 116 / 100 = 15');
    }

    public function testResonanceAtLeastCondition(): void
    {
        $s = F::state([F::player(0, 'astral'), F::enemy(1, 'neutral', 1000, 1000)]);
        $log = $this->cast($s, 'astral.sternenfunke');
        self::assertCount(1, F::ofType($log->all(), 'damage'));
        $log = $this->cast($s, 'astral.sternenfunke');
        self::assertCount(2, F::ofType($log->all(), 'damage'));
    }

    public function testTargetHasStatusAndHpBelowConditions(): void
    {
        $s = F::state([F::player(0, 'inferno'), F::enemy(1, 'neutral', 1000, 1000)]);
        $log = $this->cast($s, 'inferno.ruf_des_feuerwyrms');
        self::assertCount(1, F::ofType($log->all(), 'damage'));
        $log = $this->cast($s, 'inferno.ruf_des_feuerwyrms');
        self::assertCount(2, F::ofType($log->all(), 'damage'), 'Ziel brennt → Zusatzschaden');

        $s = F::state([F::player(0, 'celestial', 60, 200), F::enemy(1, 'neutral', 1000, 1000)]);
        $log = $this->cast($s, 'celestial.ruf_des_sonnenphoenix');
        self::assertCount(2, F::ofType($log->all(), 'heal'), 'LP unter 35 % → zweite Heilung');
        $s = F::state([F::player(0, 'celestial', 100, 200), F::enemy(1, 'neutral', 1000, 1000)]);
        $log = $this->cast($s, 'celestial.ruf_des_sonnenphoenix');
        self::assertCount(1, F::ofType($log->all(), 'heal'));
    }

    public function testDrainHealsCasterShare(): void
    {
        $s = F::state([F::player(0, 'umbra', 100), F::enemy(1)]);
        $this->cast($s, 'umbra.seelenraub');
        self::assertSame(300 - 58, $s->participants[1]->hp);
        self::assertSame(108, $s->participants[0]->hp, 'Entzug 15 %: 58 × 15 / 100 = 8');
        self::assertSame(5, F::status($s->participants[1], 'weaken')['value'] ?? null);
    }

    public function testEssenceDrawAndModifyDuration(): void
    {
        $s = F::state([F::player(0, 'chronos'), F::enemy(1, 'neutral', 1000, 1000)]);
        $p = $s->participants[0];
        $p->essence = 9;
        $p->hand = [['id' => 'c-1', 'spell' => 'chronos.zeitimpuls']];
        $p->deck = [];
        $p->discard = [['id' => 'c-2', 'spell' => 'chronos.zeitimpuls'], ['id' => 'c-3', 'spell' => 'chronos.zeitgefaengnis']];
        StatusEngine::apply($s, 0, 'empower', 2, 1, 0, F::log(), 0, 10);
        StatusEngine::apply($s, 1, 'burn', 2, 1, 0, F::log(), 0, 6);
        $log = $this->cast($s, 'chronos.zerbrochene_ewigkeit');
        self::assertSame(10, $p->essence, 'Essenz gedeckelt auf 10');
        self::assertSame(1, F::ofType($log->all(), 'essence_gain')[0]['amount']);
        self::assertCount(2, $p->hand, 'leerer Ziehstapel → gemischte Ablage');
        self::assertCount(1, $p->deck);
        self::assertSame([], $p->discard);
        self::assertSame(4, F::status($s->participants[1], 'burn')['turns'] ?? null);
        self::assertSame(3, F::status($p, 'empower')['turns'] ?? null);
    }

    public function testModifyDurationLeavesStunAlone(): void
    {
        $s = F::state([F::player(0, 'chronos'), F::enemy(1, 'neutral', 1000, 1000)]);
        $this->cast($s, 'chronos.zeitgefaengnis');
        $e = $s->participants[1];
        self::assertSame(1, F::status($e, 'stun')['turns'] ?? null, 'Betäubung zählt Aktionen, keine Runden');
        self::assertSame(3, F::status($e, 'slow')['turns'] ?? null);
    }

    public function testRandomEnemyUsesSeedDeterministically(): void
    {
        $run = function (string $seed): array {
            $s = F::state([F::player(0, 'tempest'), F::enemy(1), F::enemy(2), F::enemy(3)]);
            $log = F::log();
            EffectEngine::cast($s, 0, F::spell('tempest.donnerkette', ['accuracy' => 100]), 1, F::rng($seed), $log);
            return array_map(static fn (array $d): int => $d['target'], F::ofType($log->all(), 'damage'));
        };
        $targets = $run('beef');
        self::assertCount(3, $targets);
        self::assertSame(1, $targets[0]);
        self::assertSame($targets, $run('beef'));
        $all = [];
        for ($i = 0; $i < 40; $i++) {
            foreach (array_slice($run(dechex(0x9000 + $i)), 1) as $t) {
                $all[$t] = true;
            }
        }
        ksort($all);
        self::assertSame([1, 2, 3], array_keys($all));
    }

    public function testDefeatEndsEffectsOnThatTarget(): void
    {
        $s = F::state([F::player(0, 'inferno'), F::enemy(1, 'neutral', 10, 100)]);
        $log = $this->cast($s, 'inferno.glutfunke');
        self::assertTrue($s->participants[1]->defeated);
        self::assertSame(0, $s->participants[1]->hp);
        self::assertSame(['cast', 'hit', 'damage', 'defeat'], array_column($log->all(), 'type'));
        self::assertSame([], $s->participants[1]->statuses);
    }

    public function testDeadTargetRetargetsOrFizzles(): void
    {
        $s = F::state([F::player(0), F::enemy(1), F::enemy(2), F::enemy(3)]);
        $s->participants[1]->defeated = true;
        $s->participants[1]->hp = 0;
        $s->participants[2]->defeated = true;
        $s->participants[2]->hp = 0;
        $log = $this->cast($s, 'frost.eissplitter', 2);
        self::assertSame(3, $log->all()[0]['payload']['target']);
        self::assertSame(276, $s->participants[3]->hp);

        $s->participants[3]->defeated = true;
        $s->participants[3]->hp = 0;
        $log = $this->cast($s, 'frost.zorn_des_frosttitans', 3);
        self::assertSame(['cast', 'miss'], array_column($log->all(), 'type'));
        self::assertSame('no_target', $log->all()[1]['payload']['reason']);
        self::assertNull(F::status($s->participants[0], 'shield'), 'verpuffter Zauber wirkt gar nicht');
    }

    public function testInvalidTargetRejected(): void
    {
        $s = F::duel();
        try {
            $this->cast($s, 'frost.eissplitter', 0);
            self::fail('eigener Slot als Gegnerziel');
        } catch (RuleViolation $e) {
            self::assertSame('invalid_target', $e->reason);
        }
        $this->expectException(RuleViolation::class);
        $this->cast($s, 'frost.eissplitter', 7);
    }

    public function testEventBudget32(): void
    {
        $s = F::state([F::player(0), F::enemy(1, 'neutral', 5000, 5000)]);
        $log = F::log();
        EffectEngine::cast($s, 0, $this->synthetic('frost', 1, 30), 1, F::rng(), $log);
        self::assertCount(32, $log->all(), 'cast + hit + 30 × damage = 32');

        $log = F::log();
        try {
            EffectEngine::cast($s, 0, $this->synthetic('frost', 1, 31), 1, F::rng(), $log);
            self::fail('mehr als 32 Ereignisse');
        } catch (RuleViolation $e) {
            self::assertSame('event_budget', $e->reason);
        }
        self::assertCount(32, $log->all());
    }

    public function testRealisticWorstCaseStaysInBudget(): void
    {
        // Drei brennende Gegner, Lebensfunke löst je Gegner Wildfeuer aus
        $s = F::state([F::player(0, 'nature', 100), F::enemy(1), F::enemy(2), F::enemy(3)]);
        foreach ([1, 2, 3] as $slot) {
            StatusEngine::apply($s, $slot, 'burn', 2, 3, 0, F::log(), 0, 6);
            StatusEngine::apply($s, $slot, 'shield', 2, 1, $slot, F::log(), 0, 5);
        }
        $log = $this->cast($s, 'nature.lebensfunke', 0);
        self::assertLessThanOrEqual(32, count($log->all()));
        self::assertCount(3, F::ofType($log->all(), 'reaction'));
    }
}
