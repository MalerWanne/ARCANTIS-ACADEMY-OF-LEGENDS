<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\Content\CombatContent;
use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\CombatEngine;
use Arcantis\Domain\Combat\Engine\DeckBuilder;
use Arcantis\Domain\Combat\Engine\RoundResolver;
use Arcantis\Domain\Combat\Engine\StatusEngine;
use PHPUnit\Framework\TestCase;

/**
 * Seeds von e2e/battle-reactions.spec.ts (M3-C Task 23): je Elementarreaktion eine Figur der Stufe 3 mit genau zwei
 * Karten (Grundzauber, der den Auslöser setzt, und Partner-Grundzauber, der die Reaktion auslöst) gegen den Feuergeist
 * des Testinhalts (backend/tests/Support/fixtures/content-gate, Ruling 4: nur Testinhalt). Strategie wie im Browser:
 * Trägt der Gegner den Auslöser, Partnerzauber, sonst Auslöserzauber, sonst der andere, sonst Aussetzen; „wirkbar“
 * heißt wie in der Kartenhand (cardRules.ts) genug Essenz und Mana. Geprüft wird, dass die Reaktion innerhalb von
 * zehn Runden auftritt und die Figur dabei lebt – eine Balanceänderung fällt hier auf statt im langen Browserlauf.
 * Seed = sha256("react:<reaktion>:<n>"), n = erster Wert ab 1, mit dem das gelingt (ARCANTIS_SEED_SEARCH=1 sucht 1–64).
 */
final class ReactionStagingFixtureTest extends TestCase
{
    /**
     * Reaktion → [Schule, Auslöserzauber, Partnerzauber, Auslöserstatus, n, Folgeereignis]. Wildfeuer: der Feuergeist brennt
     * dauerhaft. Das Folgeereignis („typ“ oder „typ:schlüssel“) muss im selben Zug nach `reaction` stehen, damit der
     * Bildstreifen die bedingten Schritte zeigt: Ausbreitung der Verbrennung, Betäubung (Seed-Chance: n = 4), Lebensraub.
     * Raumzeitbruch: der Feuergeist trägt beim Auslösen keine verschiebbaren Stärkungen/Schwächungen – keine Dauerpfeile
     * (KNOWN_ISSUES), deshalb nur der Schaden.
     */
    public const FIGHTS = [
        'wildfire' => ['nature', 'inferno.glutfunke', 'nature.lebensfunke', 'burn', 1, 'status_add:burn'],
        'crystal_discharge' => ['frost', 'frost.eissplitter', 'tempest.blitzschlag', 'chilled', 4, 'status_add:stun'],
        'arcane_eclipse' => ['umbra', 'umbra.schattenklinge', 'celestial.lichtstrahl', 'umbral_veil', 1, 'heal'],
        'spacetime_rift' => ['chronos', 'chronos.zeitimpuls', 'astral.sternenfunke', 'time_runes', 1, 'damage'],
    ];
    public const LEVEL = 3;

    /**
     * Grundzauber-Galerie desselben Specs: je Grund-/Zweitzauber eine Figur seiner Schule (Stufe 5, Deck nur aus diesem
     * Zauber), aussetzen, bis er bezahlbar ist, dann wirken. Seed sha256("base:<zauber>:1"); geprüft: gewirkt, Figur lebt.
     */
    public const GALLERY = [
        'inferno.flammensturm', 'frost.eissplitter', 'tempest.blitzschlag', 'tempest.donnerkette', 'nature.lebensfunke',
        'nature.heilende_wurzeln', 'umbra.schattenklinge', 'umbra.seelenraub', 'celestial.lichtstrahl',
        'celestial.himmlischer_segen', 'astral.sternenfunke', 'astral.kosmische_verzerrung', 'chronos.zeitimpuls',
        'chronos.zeitgefaengnis',
    ];
    public const ROUNDS = 10;
    /** Obergrenze des Browserlaufs: zehn Runden bis zur Reaktion plus 15 bis zum Ende. */
    public const MAX_ROUNDS = 25;

    public function testSeedsTriggerEachReactionAlive(): void
    {
        $root = dirname(__DIR__, 4);
        $c = CombatContent::load($root . '/backend/tests/Support/fixtures/content-gate', $root . '/shared/data');
        foreach (self::FIGHTS as $reaction => [, , $reactor, , $n]) {
            if (getenv('ARCANTIS_SEED_SEARCH') === '1') {
                for ($i = 1; $i <= 64; $i++) {
                    if (self::play($c, $reaction, $i)['ok']) {
                        fwrite(STDERR, sprintf("\n%s: n = %d\n", $reaction, $i));
                        $n = $i;
                        break;
                    }
                }
            }
            $r = self::play($c, $reaction, $n);
            self::assertTrue($r['reacted'], "$reaction: Reaktion mit n = $n innerhalb von " . self::ROUNDS . ' Runden');
            self::assertTrue($r['alive'], "$reaction: Figur lebt bei der Reaktion");
            self::assertSame($reactor, $r['spell'], "$reaction: ausgelöst vom Partnerzauber");
            self::assertTrue($r['followed'], "$reaction: Folgeereignis " . self::FIGHTS[$reaction][5]);
        }
    }

    /**
     * Spec §14.3 (Task 27): Der Browserlauf kämpft nach der Reaktion mit derselben Strategie bis zum Ende weiter. Mit
     * denselben Seeds endet jeder dieser Kämpfe mit Sieg (spätestens nach MAX_ROUNDS Runden).
     */
    public function testSeedsReachVictory(): void
    {
        $root = dirname(__DIR__, 4);
        $c = CombatContent::load($root . '/backend/tests/Support/fixtures/content-gate', $root . '/shared/data');
        foreach (self::FIGHTS as $reaction => [$school, $applier, $reactor, $trigger, $n]) {
            $deck = DeckBuilder::build($school, self::LEVEL, [$applier, $reactor], false, $c);
            $s = CombatEngine::create('pve', [['characterId' => 1, 'name' => 'Rea', 'school' => $school, 'level' => self::LEVEL, 'deck' => $deck]],
                [['enemyKey' => 'runaway_fire_spirit']], $c, hash('sha256', "react:$reaction:$n"), 0)['state'];
            for ($round = 1; $round <= self::MAX_ROUNDS && CombatEngine::result($s) === null; $round++) {
                CombatEngine::act($s, 0, self::choose($s, $c, $trigger, $applier, $reactor), 0);
            }
            self::assertSame('victory', CombatEngine::result($s), "$reaction: Sieg mit n = $n");
        }
    }

    public function testGallerySeedsCastEachBaseSpellAlive(): void
    {
        $root = dirname(__DIR__, 4);
        $c = CombatContent::load($root . '/backend/tests/Support/fixtures/content-gate', $root . '/shared/data');
        foreach (self::GALLERY as $spell) {
            $school = explode('.', $spell)[0];
            $deck = DeckBuilder::build($school, 5, [$spell], false, $c);
            $s = CombatEngine::create('pve', [['characterId' => 1, 'name' => 'Gal', 'school' => $school, 'level' => 5, 'deck' => $deck]],
                [['enemyKey' => 'runaway_fire_spirit']], $c, hash('sha256', "base:$spell:1"), 0)['state'];
            [$essence, $mana] = RoundResolver::cost($c->spell($spell));
            $self = in_array($c->spell($spell)['target'] ?? '', ['self', 'ally'], true);
            $cast = false;
            for ($round = 1; $round <= 14 && !$cast; $round++) {
                self::assertNull(CombatEngine::result($s), "$spell: Runde $round läuft");
                $action = ['action' => 'pass'];
                $p = $s->participants[0];
                foreach ($p->hand as $h) {
                    if ($h['spell'] === $spell && $p->essence >= $essence && $p->mana >= $mana) {
                        $action = ['action' => 'cast', 'cardInstance' => $h['id'], 'targetSlot' => $self ? 0 : 1];
                    }
                }
                $cast = $action['action'] === 'cast';
                CombatEngine::act($s, 0, $action, 0);
            }
            self::assertTrue($cast, "$spell: gewirkt");
            self::assertGreaterThan(0, $s->participants[0]->hp, "$spell: Figur lebt");
        }
    }

    /**
     * @return array{ok: bool, reacted: bool, alive: bool, spell: mixed, followed: bool, round: int}
     */
    private static function play(CombatContent $c, string $reaction, int $n): array
    {
        [$school, $applier, $reactor, $trigger, , $follow] = self::FIGHTS[$reaction];
        $deck = DeckBuilder::build($school, self::LEVEL, [$applier, $reactor], false, $c);
        $s = CombatEngine::create('pve', [['characterId' => 1, 'name' => 'Rea', 'school' => $school, 'level' => self::LEVEL, 'deck' => $deck]],
            [['enemyKey' => 'runaway_fire_spirit']], $c, hash('sha256', "react:$reaction:$n"), 0)['state'];
        for ($round = 1; $round <= self::ROUNDS; $round++) {
            if (CombatEngine::result($s) !== null) {
                break;
            }
            $action = self::choose($s, $c, $trigger, $applier, $reactor);
            $events = CombatEngine::act($s, 0, $action, 0);
            foreach ($events as $e) {
                if ($e['type'] === 'reaction' && ($e['payload']['key'] ?? null) === $reaction) {
                    $alive = $s->participants[0]->hp > 0;
                    [$type, $key] = array_pad(explode(':', $follow, 2), 2, null);
                    $followed = false;
                    foreach ($events as $x) {
                        if ($x['seq'] > $e['seq'] && $x['type'] === $type && ($key === null || ($x['payload']['key'] ?? null) === $key)) {
                            $followed = true;
                        }
                    }
                    $spell = null;
                    foreach ($events as $x) {
                        if ($x['type'] === 'cast' && ($x['payload']['actor'] ?? null) === 0) {
                            $spell = $x['payload']['spell'];
                        }
                    }
                    return ['ok' => $alive && $spell === $reactor && $followed, 'reacted' => true, 'alive' => $alive, 'spell' => $spell, 'followed' => $followed, 'round' => $round];
                }
            }
        }
        return ['ok' => false, 'reacted' => false, 'alive' => $s->participants[0]->hp > 0, 'spell' => null, 'followed' => false, 'round' => self::ROUNDS];
    }

    /** @return array{action: string, cardInstance?: string, targetSlot?: int} */
    private static function choose(BattleState $s, CombatContent $c, string $trigger, string $applier, string $reactor): array
    {
        $p = $s->participants[0];
        $primed = StatusEngine::has($s->participants[1], $trigger);
        foreach ($primed ? [$reactor, $applier] : [$applier, $reactor] as $spell) {
            [$essence, $mana] = RoundResolver::cost($c->spell($spell));
            if ($p->essence < $essence || $p->mana < $mana) {
                continue;
            }
            foreach ($p->hand as $h) {
                if ($h['spell'] === $spell) {
                    $self = in_array($c->spell($spell)['target'] ?? '', ['self', 'ally'], true);
                    return ['action' => 'cast', 'cardInstance' => $h['id'], 'targetSlot' => $self ? 0 : 1];
                }
            }
        }
        return ['action' => 'pass'];
    }
}
