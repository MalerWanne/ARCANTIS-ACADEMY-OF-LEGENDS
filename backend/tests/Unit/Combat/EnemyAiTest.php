<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\CombatEngine;
use Arcantis\Domain\Combat\Engine\EffectEngine;
use Arcantis\Domain\Combat\Engine\EnemyAi;
use Arcantis\Domain\Combat\Engine\Participant;
use Arcantis\Domain\Combat\Engine\Rng;
use Arcantis\Domain\Combat\Engine\RoundResolver;
use Arcantis\Domain\Combat\Engine\StatusEngine;
use Arcantis\Domain\Combat\Engine\TutorialScript;
use Arcantis\Tests\Support\EngineFixture as F;
use PHPUnit\Framework\TestCase;

final class EnemyAiTest extends TestCase
{
    private const ENEMIES = [
        'training_dummy', 'enchanted_broom', 'runaway_fire_spirit', 'book_wyrm', 'shadow_spirit',
        'frostling', 'crystal_warden', 'rune_golem', 'forgotten_guardian', 'arcane_crystal',
    ];

    /** @param list<string> $spells */
    private static function setHand(Participant $p, array $spells): void
    {
        $p->hand = [];
        foreach ($spells as $i => $spell) {
            $p->hand[] = ['id' => 'c-' . (900 + $p->slot * 10 + $i), 'spell' => $spell];
        }
    }

    private static function spellOf(Participant $p, string $cardId): string
    {
        foreach ($p->hand as $card) {
            if ($card['id'] === $cardId) {
                return $card['spell'];
            }
        }
        self::fail('Karte nicht auf der Hand: ' . $cardId);
    }

    /**
     * Bezahlt und wirkt die Wahl wie die Rundenauflösung (Kosten, Karte auf die Ablage, EffectEngine), zieht nach.
     * @param array{action: string, card?: string, target?: int} $choice
     */
    private static function execute(BattleState $s, int $slot, array $choice, Rng $rng): void
    {
        if ($choice['action'] !== 'cast') {
            return;
        }
        $p = $s->participants[$slot];
        $spell = $s->snapshot['spells'][self::spellOf($p, $choice['card'] ?? '')];
        $p->essence -= $spell['cost']['essence'];
        $p->mana -= $spell['cost']['mana'];
        foreach ($p->hand as $i => $card) {
            if ($card['id'] === $choice['card']) {
                array_splice($p->hand, $i, 1);
                $p->discard[] = $card;
                break;
            }
        }
        $log = F::log();
        EffectEngine::cast($s, $slot, $spell, $choice['target'] ?? null, $rng, $log);
        EffectEngine::drawCards($s, $slot, 1, $rng, $log);
    }

    /** @param array{action: string, card?: string, target?: int} $choice */
    private static function assertValid(BattleState $s, int $slot, array $choice, string $context): void
    {
        self::assertContains($choice['action'], ['cast', 'pass'], $context);
        if ($choice['action'] === 'pass') {
            self::assertArrayNotHasKey('card', $choice, $context);
            return;
        }
        $p = $s->participants[$slot];
        $spellKey = self::spellOf($p, $choice['card'] ?? '');
        $spell = $s->snapshot['spells'][$spellKey];
        self::assertLessThanOrEqual($p->essence, $spell['cost']['essence'], $context . ' Essenz');
        self::assertLessThanOrEqual($p->mana, $spell['cost']['mana'], $context . ' Mana');
        self::assertNotContains('mechanic', $spell['tags'], $context);
        $targets = array_column($spell['effects'], 'target');
        if (in_array('enemy', $targets, true)) {
            $t = $s->participants[$choice['target'] ?? -1] ?? null;
            self::assertNotNull($t, $context . ' Ziel fehlt');
            self::assertNotSame($p->team, $t->team, $context);
            self::assertFalse($t->defeated, $context);
        } elseif (in_array('ally', $targets, true)) {
            $t = $s->participants[$choice['target'] ?? -1] ?? null;
            self::assertNotNull($t, $context . ' Verbündeter fehlt');
            self::assertSame($p->team, $t->team, $context);
            self::assertFalse($t->defeated, $context);
        }
    }

    /** Zufälliger, aber gültiger Zustand je Seed: Gegner, Essenz, LP, Verbündete, Bossphase. */
    private static function randomState(int $i): BattleState
    {
        $gen = Rng::fromSeed(dechex(0x5000 + $i));
        $key = self::ENEMIES[$i % count(self::ENEMIES)];
        $player = F::player(0, ['inferno', 'frost', 'nature', 'umbra'][$gen->int(0, 3)], $gen->int(1, 200), 200);
        $enemy = F::enemyFrom($key, 1, $gen);
        $enemy->essence = $gen->int(0, 10);
        $enemy->hp = $gen->int(1, $enemy->hpMax);
        $parts = [$player, $enemy];
        if ($gen->chance(50)) {
            $ally = F::enemyFrom($gen->chance(50) ? 'arcane_crystal' : 'frostling', 2, $gen);
            $ally->hp = $gen->int(1, $ally->hpMax);
            $ally->defeated = $gen->chance(20);
            $parts[] = $ally;
        }
        $s = F::state($parts);
        $s->round = $gen->int(1, 12);
        if ($key === 'forgotten_guardian') {
            $s->boss = ['phase' => $gen->int(1, 3)];
        }
        if ($gen->chance(30)) {
            StatusEngine::apply($s, 0, 'shield', 2, 1, 0, F::log(), 0, 20);
        }
        return $s;
    }

    public function testNeverChoosesUnaffordableOrInvalidOver1000Seeds(): void
    {
        $casts = 0;
        for ($i = 0; $i < 1000; $i++) {
            $s = self::randomState($i);
            $rng = Rng::fromSeed(dechex(0x9000 + $i));
            $choice = EnemyAi::choose($s, 1, $rng);
            self::assertValid($s, 1, $choice, 'Seed ' . $i);
            if ($choice['action'] === 'cast') {
                $casts++;
            }
            self::execute($s, 1, $choice, $rng); // castbar ohne Ausnahme
            if (isset($s->participants[2]) && !$s->participants[2]->defeated) {
                $ally = EnemyAi::choose($s, 2, $rng);
                self::assertValid($s, 2, $ally, 'Seed ' . $i . ' Verbündeter');
                self::execute($s, 2, $ally, $rng);
            }
        }
        self::assertGreaterThan(400, $casts, 'die KI handelt überwiegend');
    }

    public function testChargerSavesUntilHeavyAbilityIsAffordable(): void
    {
        for ($seed = 0; $seed < 50; $seed++) {
            $s = F::versus('rune_golem');
            $s->snapshot['enemies']['rune_golem']['profile'] = ['charger'];
            // feste Trefferchance: die Prüfung gilt dem Sparen, nicht der getunten Genauigkeit (BALANCING „Simulation M3“)
            $s->snapshot['spells']['enemy.rune_golem.runenhammer']['accuracy'] = 95;
            $golem = $s->participants[1];
            self::setHand($golem, ['enemy.rune_golem.steinfaust', 'enemy.rune_golem.runenpanzer', 'enemy.rune_golem.runenhammer', 'enemy.rune_golem.steinfaust', 'enemy.rune_golem.steinfaust']);
            $cost = F::content()->ability('enemy.rune_golem.runenhammer')['cost']['essence'];
            for ($essence = 0; $essence < $cost; $essence++) {
                $golem->essence = $essence;
                self::assertSame(['action' => 'pass'], EnemyAi::choose($s, 1, Rng::fromSeed(dechex(0x100 + $seed))), 'spart bei Essenz ' . $essence);
            }
            $golem->essence = $cost;
            $choice = EnemyAi::choose($s, 1, Rng::fromSeed(dechex(0x100 + $seed)));
            self::assertSame('cast', $choice['action']);
            self::assertSame('enemy.rune_golem.runenhammer', self::spellOf($golem, $choice['card'] ?? ''));
            self::assertSame(0, $choice['target'] ?? null);
        }
        // ohne schwere Fähigkeit auf der Hand handelt der Sparer normal
        $s = F::versus('rune_golem');
        $s->snapshot['enemies']['rune_golem']['profile'] = ['charger'];
        self::setHand($s->participants[1], ['enemy.rune_golem.steinfaust', 'enemy.rune_golem.steinfaust']);
        $s->participants[1]->essence = 1;
        self::assertSame('cast', EnemyAi::choose($s, 1, F::rng())['action']);
    }

    public function testAnnouncerAnnouncesExactlyOneRoundBeforeTheStrike(): void
    {
        $strikes = 0;
        for ($seed = 0; $seed < 20; $seed++) {
            $rng = Rng::fromSeed(dechex(0x700 + $seed));
            $s = F::versus('rune_golem', 'frost', $rng);
            $s->participants[0]->hp = $s->participants[0]->hpMax = 5000;
            $golem = $s->participants[1];
            $announced = [];
            $hammers = [];
            for ($round = 1; $round <= 12; $round++) {
                $s->round = $round;
                $golem->essence = min(10, $golem->essence + 1);
                $choice = EnemyAi::choose($s, 1, $rng);
                self::assertValid($s, 1, $choice, 'Runde ' . $round);
                if (isset($choice['announce'])) {
                    self::assertSame($round + 1, $choice['announce']['round']);
                    self::assertSame('enemy.rune_golem.runenhammer', $choice['announce']['spell']);
                    $announced[$round] = true;
                }
                if ($choice['action'] === 'cast' && self::spellOf($golem, $choice['card'] ?? '') === 'enemy.rune_golem.runenhammer') {
                    $hammers[$round] = true;
                }
                self::execute($s, 1, $choice, $rng);
            }
            foreach (array_keys($hammers) as $r) {
                self::assertArrayHasKey($r - 1, $announced, 'Schlag in Runde ' . $r . ' ohne Ankündigung');
            }
            foreach (array_keys($announced) as $r) {
                if ($r < 12) {
                    self::assertArrayHasKey($r + 1, $hammers, 'Ankündigung in Runde ' . $r . ' ohne Schlag');
                }
            }
            $strikes += count($hammers);
        }
        self::assertGreaterThan(20, $strikes);
    }

    public function testDueAnnouncedStrikeThatCannotBeCastIsReportedAsCancel(): void
    {
        $s = F::versus('rune_golem', 'frost', F::rng());
        $s->round = 3;
        // die angekündigte Karte ist nicht mehr auf der Hand → Schlag nicht ausführbar
        $s->ai[1] = ['card' => 'c-verschwunden', 'spell' => 'enemy.rune_golem.runenhammer', 'round' => 3];
        $choice = EnemyAi::choose($s, 1, F::rng());
        self::assertSame(['spell' => 'enemy.rune_golem.runenhammer'], $choice['cancel'] ?? null);
        self::assertValid($s, 1, $choice, 'Ersatzaktion');

        // nicht fällig (Folgerunde) → kein Verfall
        $s->ai[1] = ['card' => 'c-verschwunden', 'spell' => 'enemy.rune_golem.runenhammer', 'round' => 4];
        self::assertArrayNotHasKey('cancel', EnemyAi::choose($s, 1, F::rng()));
    }

    public function testHealerHealsAllyBelowHalf(): void
    {
        $hand = ['enemy.crystal_warden.kristallsplitter', 'enemy.crystal_warden.heilkristall', 'enemy.crystal_warden.kristallwall', 'enemy.crystal_warden.kristallsplitter', 'enemy.crystal_warden.kristallsplitter'];
        for ($seed = 0; $seed < 50; $seed++) {
            $s = F::state([F::player(), F::enemyFrom('crystal_warden', 1), F::enemyFrom('frostling', 2)]);
            self::setHand($s->participants[1], $hand);
            $s->participants[1]->essence = 3;
            $s->participants[2]->hp = intdiv($s->participants[2]->hpMax * 40, 100);
            $choice = EnemyAi::choose($s, 1, Rng::fromSeed(dechex(0x300 + $seed)));
            self::assertSame('cast', $choice['action']);
            self::assertSame('enemy.crystal_warden.heilkristall', self::spellOf($s->participants[1], $choice['card'] ?? ''));
            self::assertSame(2, $choice['target'] ?? null);

            // alle gesund → keine Heilung
            $s->participants[2]->hp = $s->participants[2]->hpMax;
            $choice = EnemyAi::choose($s, 1, Rng::fromSeed(dechex(0x300 + $seed)));
            if ($choice['action'] === 'cast') {
                self::assertNotSame('enemy.crystal_warden.heilkristall', self::spellOf($s->participants[1], $choice['card'] ?? ''));
            }
        }
    }

    public function testChoiceIgnoresThePlayersHand(): void
    {
        for ($i = 0; $i < 300; $i++) {
            $a = self::randomState($i);
            $b = BattleState::fromArray($a->toArray());
            $p = $b->participants[0];
            $p->hand = [['id' => 'c-1', 'spell' => 'frost.zorn_des_frosttitans'], ['id' => 'c-2', 'spell' => 'frost.kristallschild']];
            $p->deck = [['id' => 'c-3', 'spell' => 'nature.lebensfunke']];
            $p->discard = [['id' => 'c-4', 'spell' => 'frost.eissplitter']];
            $ra = Rng::fromSeed(dechex(0x9000 + $i));
            $rb = Rng::fromSeed(dechex(0x9000 + $i));
            self::assertSame(EnemyAi::choose($a, 1, $ra), EnemyAi::choose($b, 1, $rb), 'Seed ' . $i);
            self::assertSame($ra->cursor(), $rb->cursor());
        }
    }

    public function testSameSeedSameChoice(): void
    {
        $differs = false;
        for ($i = 0; $i < 300; $i++) {
            $a = self::randomState($i);
            $b = self::randomState($i);
            $first = EnemyAi::choose($a, 1, Rng::fromSeed('beef' . $i));
            self::assertSame($first, EnemyAi::choose($b, 1, Rng::fromSeed('beef' . $i)));
            self::assertSame($a->toArray(), $b->toArray());
            $c = self::randomState($i);
            $differs = $differs || EnemyAi::choose($c, 1, Rng::fromSeed('cafe' . $i)) !== $first;
        }
        self::assertTrue($differs, 'Seed-Zufall zwischen den besten 2 wirkt');
    }

    public function testPhasedChoosesOnlyAbilitiesOfTheCurrentPhase(): void
    {
        $phases = F::content()->enemy('forgotten_guardian')['boss']['phases'];
        foreach ($phases as $phase) {
            for ($seed = 0; $seed < 30; $seed++) {
                $s = F::versus('forgotten_guardian');
                $s->boss = ['phase' => $phase['phase']];
                self::setHand($s->participants[1], array_merge(F::content()->enemy('forgotten_guardian')['deck'], ['enemy.forgotten_guardian.urteil_der_ewigkeit']));
                $s->participants[1]->essence = 5;
                $choice = EnemyAi::choose($s, 1, Rng::fromSeed(dechex(0x400 + $seed)));
                self::assertSame('cast', $choice['action']);
                self::assertContains(self::spellOf($s->participants[1], $choice['card'] ?? ''), $phase['abilities']);
            }
        }
    }

    public function testTutorialScriptDeterministic(): void
    {
        $runs = [];
        foreach (['01', 'ff', 'abc123'] as $seed) {
            $rng = Rng::fromSeed($seed);
            $s = F::state([F::player(0, 'inferno'), F::enemyFrom('training_dummy', 1, null, true)]);
            $s->kind = 'tutorial';
            $s->tutorial = ['step' => 0];
            $dummy = $s->participants[1];
            $run = [];
            for ($round = 1; $round <= 9; $round++) {
                $s->round = $round;
                $dummy->essence = min(10, $dummy->essence + 1);
                $choice = TutorialScript::choose($s, 1, $rng);
                self::assertValid($s, 1, $choice, 'Tutorial Runde ' . $round);
                $run[] = [$choice['action'], $choice['action'] === 'cast' ? self::spellOf($dummy, $choice['card'] ?? '') : null, $choice['announce'] ?? null];
                self::execute($s, 1, $choice, Rng::fromSeed('aa'));
            }
            self::assertSame(0, $rng->cursor(), 'Skript nutzt keinen Zufall');
            self::assertIsInt($s->tutorial['step'] ?? null);
            $runs[] = $run;
        }
        self::assertSame($runs[0], $runs[1]);
        self::assertSame($runs[0], $runs[2]);
        $run = $runs[0];
        self::assertSame(['pass', null, null], $run[0], 'Runde 1 harmlos');
        self::assertSame(['cast', 'enemy.training_dummy.polsterstoss', null], $run[1], 'Runde 2 harmlos');
        self::assertSame(['pass', null, ['spell' => 'enemy.training_dummy.wuchtschlag', 'round' => 4]], $run[2], 'Runde 3 kündigt an');
        self::assertSame(['cast', 'enemy.training_dummy.wuchtschlag', null], $run[3], 'Runde 4 schlägt zu');
        foreach (array_slice($run, 4) as $later) {
            self::assertContains($later[1], [null, 'enemy.training_dummy.polsterstoss'], 'danach schwach');
            self::assertNull($later[2]);
        }
    }

    public function testPermanentStartStatusIsReappliedAfterConsumption(): void
    {
        $s = F::versus('runaway_fire_spirit', 'nature');
        $spirit = $s->participants[1];
        $burn = F::status($spirit, 'burn');
        self::assertNotNull($burn);
        self::assertTrue($burn['permanent'] ?? false);
        self::assertSame(0, $burn['value']);

        // läuft nicht ab und brennt den Geist nicht selbst
        $log = F::log();
        for ($i = 0; $i < 4; $i++) {
            StatusEngine::trigger($s, 'round_start', $log, F::rng());
        }
        self::assertNotNull(F::status($spirit, 'burn'));
        self::assertSame($spirit->hpMax, $spirit->hp);
        self::assertSame([], F::ofType($log->all(), 'status_tick'));
        self::assertSame([], F::ofType($log->all(), 'status_expire'));

        // Wildfeuer verbraucht den Marker; die verteilte Verbrennung ist eine normale Instanz
        $log = F::log();
        EffectEngine::cast($s, 0, F::spell('nature.lebensfunke'), null, F::rng(), $log);
        self::assertSame('wildfire', F::ofType($log->all(), 'reaction')[0]['key'] ?? null);
        $spread = F::status($spirit, 'burn');
        self::assertNotNull($spread);
        self::assertFalse($spread['permanent'] ?? false);
        StatusEngine::reapplyPermanent($s, $log);
        self::assertSame(3, F::status($spirit, 'burn')['value'] ?? null, 'vorhandener Status (Wildfeuer-Verbrennung 3) bleibt unberührt');

        // Abklingzeit: verbraucht in Runde R, zurück erst zu Beginn von Runde R + 1 + MARKER_REARM_ROUNDS
        $consumedIn = $s->round;
        self::assertSame($consumedIn + 1 + StatusEngine::MARKER_REARM_ROUNDS, $spirit->markerRearm['burn'] ?? null);
        $copy = BattleState::fromArray(json_decode(json_encode($s->toArray(), JSON_THROW_ON_ERROR), true));
        self::assertSame($spirit->markerRearm, $copy->participants[1]->markerRearm, 'Abklingzeit übersteht die Serialisierung');

        // nach Ablauf der verteilten Verbrennung wartet der Marker die Abklingzeit ab
        for ($i = 0; $i < 2; $i++) {
            StatusEngine::trigger($s, 'round_start', $log, F::rng());
        }
        self::assertNull(F::status($spirit, 'burn'));
        for ($round = $consumedIn; $round <= $consumedIn + StatusEngine::MARKER_REARM_ROUNDS; $round++) {
            $s->round = $round;
            StatusEngine::reapplyPermanent($s, F::log());
            self::assertNull(F::status($spirit, 'burn'), 'Runde ' . $round . ': noch in der Abklingzeit');
        }
        $s->round = $consumedIn + 1 + StatusEngine::MARKER_REARM_ROUNDS;
        $log = F::log();
        StatusEngine::reapplyPermanent($s, $log);
        self::assertSame([], $spirit->markerRearm, 'Eintrag nach der Rückkehr gelöscht');
        $again = F::status($spirit, 'burn');
        self::assertTrue($again['permanent'] ?? false);
        self::assertSame(0, $again['value'] ?? null);
        self::assertCount(1, F::ofType($log->all(), 'status_add'));

        // Zustand mit Marker übersteht die Serialisierung
        $copy = BattleState::fromArray(json_decode(json_encode($s->toArray(), JSON_THROW_ON_ERROR), true));
        self::assertTrue(F::status($copy->participants[1], 'burn')['permanent'] ?? false);
        self::assertSame($s->toArray(), $copy->toArray());
    }

    public function testReapplyPermanentCoversAllMarkersAndSkipsDefeated(): void
    {
        foreach (['frostling' => 'chilled', 'shadow_spirit' => 'umbral_veil', 'rune_golem' => 'time_runes'] as $enemy => $status) {
            $s = F::versus($enemy);
            self::assertNotNull(StatusEngine::consume($s, 1, $status));
            StatusEngine::reapplyPermanent($s, F::log());
            self::assertTrue(F::status($s->participants[1], $status)['permanent'] ?? false, $enemy);
            // Zeitgefängnis-Verlängerung und Ablauf berühren den Marker nicht
            StatusEngine::modifyDuration($s, 1, 'debuff', 1, F::log());
            self::assertSame(1, F::status($s->participants[1], $status)['turns'] ?? null);
            $s->participants[1]->defeated = true;
            $s->participants[1]->statuses = [];
            StatusEngine::reapplyPermanent($s, F::log());
            self::assertSame([], $s->participants[1]->statuses, 'besiegte Gegner erhalten nichts');
        }
        // eigene Anwendung desselben Status hebt die Dauerhaftigkeit auf
        $s = F::versus('frostling');
        StatusEngine::apply($s, 1, 'chilled', 2, 1, 0, F::log(), 0, 3);
        $chilled = F::status($s->participants[1], 'chilled');
        self::assertFalse($chilled['permanent'] ?? false);
        self::assertSame(2, $chilled['turns'] ?? null);
    }

    public function testMarkerConsumedByReactionWaitsTwoFullRoundsInRealRounds(): void
    {
        // echter Rundenablauf über CombatEngine::act: Lebensfunke löst in Runde 1 Wildfeuer am Marker aus,
        // danach zwei volle Runden ohne Marker (die verteilte Verbrennung wird entfernt, nur der Marker zählt)
        $checked = false;
        foreach (range(1, 40) as $n) {
            $s = F::combat('pve', 'runaway_fire_spirit', 'nature', array_fill(0, 12, 'nature.lebensfunke'), dechex(4096 + $n));
            [$me, $spirit] = [$s->participants[0], $s->participants[1]];
            $me->hp = $me->hpMax = $spirit->hp = $spirit->hpMax = 5000;
            $events = CombatEngine::act($s, 0, ['action' => 'cast', 'cardInstance' => $me->hand[0]['id'], 'targetSlot' => null], 1000);
            $reaction = F::ofType($events, 'reaction')[0] ?? null;
            if (($reaction['key'] ?? null) !== 'wildfire' || $s->round !== 2) {
                continue;
            }
            self::assertSame(1 + 1 + StatusEngine::MARKER_REARM_ROUNDS, $spirit->markerRearm['burn'] ?? null);
            $seen = [];
            for ($round = 2; $round <= 5; $round++) {
                if ($round === 2) {
                    $spirit->statuses = array_values(array_filter($spirit->statuses, static fn (array $i): bool => $i['key'] !== 'burn'));
                }
                $seen[$s->round] = F::status($spirit, 'burn') !== null;
                CombatEngine::act($s, 0, ['action' => 'pass'], 1000);
            }
            self::assertSame([2 => false, 3 => false, 4 => true, 5 => true], $seen, 'Marker zurück erst zu Beginn von Runde 4');
            $checked = true;
            break;
        }
        self::assertTrue($checked, 'kein Seed mit Wildfeuer in Runde 1');

        // Verbrauch ohne Reaktion (Reinigung, Ablauf) setzt keine Abklingzeit: zurück zum nächsten Rundenbeginn
        $s = F::combat('pve', 'frostling');
        $s->participants[0]->hp = $s->participants[0]->hpMax = 5000;
        StatusEngine::consume($s, 1, 'chilled');
        CombatEngine::act($s, 0, ['action' => 'pass'], 1000);
        self::assertTrue(F::status($s->participants[1], 'chilled')['permanent'] ?? false);
        self::assertSame([], $s->participants[1]->markerRearm);
    }

    public function testPlayerBurnReplacesPermanentMarkerInsteadOfStacking(): void
    {
        $s = F::versus('runaway_fire_spirit', 'inferno');
        $spirit = $s->participants[1];
        EffectEngine::cast($s, 0, F::spell('inferno.glutfunke'), null, F::rng(), F::log());
        $burn = F::status($spirit, 'burn');
        self::assertNotNull($burn);
        self::assertSame(1, $burn['stacks']);
        self::assertFalse($burn['permanent'] ?? false, 'Spielerbrand ist eine gewöhnliche Instanz');
        $value = $burn['value'];
        self::assertGreaterThan(0, $value);

        $log = F::log();
        $hp = $spirit->hp;
        StatusEngine::trigger($s, 'round_start', $log, F::rng());
        self::assertSame($hp - $value, $spirit->hp, 'ein Tick entspricht genau dem Zauberwert');

        // Ablauf der Spielerbrand-Instanz, danach kehrt der Marker zurück
        for ($i = 0; $i < 5 && F::status($spirit, 'burn') !== null; $i++) {
            StatusEngine::trigger($s, 'round_start', F::log(), F::rng());
        }
        self::assertNull(F::status($spirit, 'burn'));
        StatusEngine::reapplyPermanent($s, F::log());
        $marker = F::status($spirit, 'burn');
        self::assertTrue($marker['permanent'] ?? false);
        self::assertSame(0, $marker['value'] ?? null);
    }

    public function testFeuerwyrmCallKeepsItsOwnBurnStacksOnTheMarkedSpirit(): void
    {
        $s = F::versus('runaway_fire_spirit', 'inferno');
        $s->participants[1]->hp = $s->participants[1]->hpMax = 1000; // überlebt den Burst
        EffectEngine::cast($s, 0, F::spell('inferno.ruf_des_feuerwyrms', ['accuracy' => 100]), null, F::rng(), F::log());
        $burn = F::status($s->participants[1], 'burn');
        self::assertNotNull($burn);
        self::assertSame(2, $burn['stacks']);
        self::assertFalse($burn['permanent'] ?? false);
    }

    /** Die KI kündigt einen Schlag an; wird der Wirker in der Schlagrunde betäubt, meldet der Server den Verfall. */
    public function testStunnedAnnouncerEmitsAnnounceCancelForItsDueStrike(): void
    {
        $found = false;
        foreach (['a1', 'b2', 'c3', 'd4', 'e5', 'f6', '07', '18', '29', '3a'] as $seed) {
            $s = F::combat('pve', 'rune_golem', 'frost', null, $seed);
            $s->participants[0]->hpMax = $s->participants[0]->hp = 100000;
            for ($i = 0; $i < 8 && !$found; $i++) {
                $events = CombatEngine::act($s, 0, ['action' => 'pass'], 2000 + $i * 1000);
                $announced = F::ofType($events, 'announce');
                if ($announced === [] || !isset($s->ai[1])) {
                    continue;
                }
                $spell = $s->ai[1]['spell'];
                StatusEngine::apply($s, 1, 'stun', 1, 1, 0, F::log(), 0);
                $events = CombatEngine::act($s, 0, ['action' => 'pass'], 20000);
                self::assertSame(
                    [['source' => 1, 'spell' => $spell, 'reason' => 'stunned']],
                    F::ofType($events, 'announce_cancel'),
                );
                $found = true;
            }
            if ($found) {
                break;
            }
        }
        self::assertTrue($found, 'kein Seed lieferte eine Ankündigung');
    }
}
