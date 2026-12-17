<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\Engine\Rng;
use Arcantis\Domain\Combat\Engine\StatusEngine;
use Arcantis\Domain\Combat\Sim\SimplePlayerPolicy;
use Arcantis\Domain\Combat\Sim\Simulator;
use Arcantis\Tests\Support\EngineFixture;
use PHPUnit\Framework\TestCase;

final class SimulatorTest extends TestCase
{
    private static function sim(): Simulator
    {
        return new Simulator(EngineFixture::content());
    }

    public function testSameSeedSameResult(): void
    {
        $sim = self::sim();
        foreach (['inferno' => 'enchanted_broom', 'chronos' => 'forgotten_guardian', 'nature' => Simulator::TUTORIAL] as $school => $enemy) {
            $seed = Simulator::seedHex(7, $school, $enemy, 3);
            self::assertSame($sim->fight($school, $enemy, $seed), self::sim()->fight($school, $enemy, $seed), "$school/$enemy");
            self::assertSame($sim->pairing($school, $enemy, 5, 11), $sim->pairing($school, $enemy, 5, 11));
        }
        self::assertSame($sim->duel('frost', 'umbra', 4, 3), $sim->duel('frost', 'umbra', 4, 3));
    }

    public function testDifferentSeedsGiveDifferentFights(): void
    {
        $sim = self::sim();
        $fights = [];
        for ($i = 0; $i < 6; $i++) {
            $fights[] = json_encode($sim->fight('tempest', 'shadow_spirit', Simulator::seedHex(1, 'tempest', 'shadow_spirit', $i)));
        }
        self::assertGreaterThan(1, count(array_unique($fights)));
    }

    public function testSeedHexIsStableHex(): void
    {
        self::assertSame(hash('sha256', 'sim:1:frost:frostling:0'), Simulator::seedHex(1, 'frost', 'frostling', 0));
    }

    public function testPairingSetupLevelsAndDecks(): void
    {
        $sim = self::sim();
        self::assertSame(['training_dummy', 'enchanted_broom', 'runaway_fire_spirit', 'book_wyrm', 'shadow_spirit', 'frostling',
            'crystal_warden', 'rune_golem', 'forgotten_guardian'], $sim->enemies());
        self::assertCount(8, $sim->schools());
        self::assertSame(1, $sim->levelFor('enchanted_broom'));
        self::assertSame(2, $sim->levelFor('frostling'));
        self::assertSame(3, $sim->levelFor('forgotten_guardian'));
        self::assertSame(1, $sim->levelFor(Simulator::TUTORIAL));
        // Stufe 1: Grundzauber + Tutorial-Freischaltungen, Stufe 3: + zweiter Zauber + Signatur (1×)
        self::assertEqualsCanonicalizing(['umbra.schattenklinge', 'frost.kristallschild', 'nature.lebensfunke', 'celestial.lichtstrahl'], $sim->unlocked('umbra', 1));
        $deck = $sim->deckFor('umbra', 'forgotten_guardian');
        self::assertCount(12, $deck);
        self::assertSame(1, array_count_values($deck)['umbra.fluch_der_finsternis']);
        self::assertContains('umbra.seelenraub', $deck);
        self::assertNotContains('umbra.fluch_der_finsternis', $sim->deckFor('umbra', 'frostling'));
        self::assertSame('training_dummy', $sim->create('umbra', Simulator::TUTORIAL, '01')['state']->participants[1]->enemyKey);
        self::assertSame('tutorial', $sim->create('umbra', Simulator::TUTORIAL, '01')['state']->kind);
        self::assertSame('boss', $sim->create('umbra', 'forgotten_guardian', '01')['state']->kind);
    }

    public function testPairingSummaryCounts(): void
    {
        $r = self::sim()->pairing('inferno', 'runaway_fire_spirit', 10, 1);
        self::assertSame(10, $r['wins'] + $r['defeats'] + $r['stalled']);
        self::assertSame(round(100 * $r['wins'] / 10, 1), $r['winRate']);
        self::assertGreaterThan(0, $r['avgRounds']);
        self::assertGreaterThan(0, array_sum($r['spells']));
        // Inferno gegen den Feuergeist (Verbrennungsmarker): Lebensfunke löst Wildfeuer aus
        self::assertGreaterThan(0, $r['reactionsPerFight']);
    }

    public function testPolicyShieldsAgainstAnnouncedStrike(): void
    {
        $sim = self::sim();
        $s = $sim->create('inferno', 'rune_golem', '0a')['state'];
        $me = $s->participants[0];
        $me->hand = [['id' => 'h1', 'spell' => 'inferno.glutfunke'], ['id' => 'h2', 'spell' => 'frost.kristallschild']];
        $me->essence = 3;
        self::assertSame('h1', SimplePlayerPolicy::choose($s, 0, Rng::fromSeed('01'))['cardInstance'] ?? null);
        $s->ai[1] = ['card' => 'x', 'spell' => 'enemy.rune_golem.runenhammer', 'round' => $s->round];
        self::assertSame(['action' => 'cast', 'cardInstance' => 'h2', 'targetSlot' => null], SimplePlayerPolicy::choose($s, 0, Rng::fromSeed('01')));
    }

    public function testPolicyHealsBelowFortyPercent(): void
    {
        $s = self::sim()->create('inferno', 'enchanted_broom', '0b')['state'];
        $me = $s->participants[0];
        $me->hand = [['id' => 'h1', 'spell' => 'inferno.glutfunke'], ['id' => 'h2', 'spell' => 'nature.lebensfunke']];
        $me->hp = intdiv($me->hpMax * 41, 100);
        self::assertSame('h1', SimplePlayerPolicy::choose($s, 0, Rng::fromSeed('01'))['cardInstance'] ?? null);
        $me->hp = intdiv($me->hpMax * 39, 100);
        self::assertSame('h2', SimplePlayerPolicy::choose($s, 0, Rng::fromSeed('01'))['cardInstance'] ?? null);
    }

    public function testPolicyTriggersPartnerReaction(): void
    {
        $s = self::sim()->create('inferno', 'enchanted_broom', '0c')['state'];
        $me = $s->participants[0];
        $me->hand = [['id' => 'h1', 'spell' => 'frost.eissplitter'], ['id' => 'h2', 'spell' => 'nature.lebensfunke']];
        // ohne Verbrennung: größter erwarteter Schaden (Eissplitter)
        self::assertSame('h1', SimplePlayerPolicy::choose($s, 0, Rng::fromSeed('01'))['cardInstance'] ?? null);
        // fast abgelaufene Verbrennung: Lebensfunke (Natur) löst Wildfeuer aus – Zauber plus Reaktion (Schaden,
        // neue Verbrennung) schlagen Eissplitter, obwohl Lebensfunke allein weniger Schaden macht
        StatusEngine::apply($s, 1, 'burn', 1, 1, 0, EngineFixture::log(), 0, 1);
        self::assertSame(['action' => 'cast', 'cardInstance' => 'h2', 'targetSlot' => null], SimplePlayerPolicy::choose($s, 0, Rng::fromSeed('01')));
        // starke, lange Verbrennung: das Verbrauchen kostet mehr Restschaden, als die Reaktion bringt → Eissplitter
        $s->participants[1]->statuses = [];
        StatusEngine::apply($s, 1, 'burn', 3, 1, 0, EngineFixture::log(), 0, 40);
        self::assertSame('h1', SimplePlayerPolicy::choose($s, 0, Rng::fromSeed('01'))['cardInstance'] ?? null);
    }

    public function testPolicyCastsSignatureWhenAffordableAndSavesOtherwise(): void
    {
        $s = self::sim()->create('frost', 'forgotten_guardian', '0d')['state'];
        $me = $s->participants[0];
        $me->hand = [['id' => 'h1', 'spell' => 'frost.eissplitter'], ['id' => 'h2', 'spell' => 'frost.zorn_des_frosttitans']];
        $me->essence = 3;
        self::assertSame(['action' => 'pass'], SimplePlayerPolicy::choose($s, 0, Rng::fromSeed('01')));
        $me->essence = 7;
        self::assertSame('h2', SimplePlayerPolicy::choose($s, 0, Rng::fromSeed('01'))['cardInstance'] ?? null);
        // unter 50 % LP (aber über der Heilgrenze) kein Ansparen, Schaden
        $me->essence = 3;
        $me->hp = intdiv($me->hpMax * 45, 100);
        self::assertSame('h1', SimplePlayerPolicy::choose($s, 0, Rng::fromSeed('01'))['cardInstance'] ?? null);
        $me->hp = $me->hpMax;
        // Rest-LP des Gegners höchstens fehlende Essenz × erwarteter Schaden: kein Ansparen
        $s->participants[1]->hp = 10;
        self::assertSame('h1', SimplePlayerPolicy::choose($s, 0, Rng::fromSeed('01'))['cardInstance'] ?? null);
        $s->participants[1]->hp = $s->participants[1]->hpMax;
        self::assertSame(['action' => 'pass'], SimplePlayerPolicy::choose($s, 0, Rng::fromSeed('01')));
        // Flächenkarte (Lebensfunke, 100 %) erreicht einen schwachen zweiten Gegner (Kristall): kein Ansparen
        $me->hand[0] = ['id' => 'h1', 'spell' => 'nature.lebensfunke'];
        self::assertSame(['action' => 'pass'], SimplePlayerPolicy::choose($s, 0, Rng::fromSeed('01')), 'ohne zweiten Gegner wird gespart');
        $crystal = clone $s->participants[1];
        $crystal->slot = 2;
        $crystal->hp = 10;
        $s->participants[2] = $crystal;
        self::assertSame('h1', SimplePlayerPolicy::choose($s, 0, Rng::fromSeed('01'))['cardInstance'] ?? null);
        unset($s->participants[2]);
        $me->hand[0] = ['id' => 'h1', 'spell' => 'frost.eissplitter'];
        // Mana reicht nicht: kein Ansparen, Schaden
        $me->mana = 0;
        self::assertSame('h1', SimplePlayerPolicy::choose($s, 0, Rng::fromSeed('01'))['cardInstance'] ?? null);
    }

    public function testPolicyCyclesShieldOnlyHand(): void
    {
        $s = self::sim()->create('frost', 'enchanted_broom', '0e')['state'];
        $me = $s->participants[0];
        $me->hand = [['id' => 'h1', 'spell' => 'frost.kristallschild'], ['id' => 'h2', 'spell' => 'frost.kristallschild']];
        self::assertSame('h1', SimplePlayerPolicy::choose($s, 0, Rng::fromSeed('01'))['cardInstance'] ?? null);
    }
}
