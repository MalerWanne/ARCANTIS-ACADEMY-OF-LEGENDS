<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\Content\CombatContent;
use Arcantis\Domain\Combat\Engine\CombatEngine;
use Arcantis\Domain\Combat\Engine\DeckBuilder;
use Arcantis\Domain\Combat\Engine\RoundResolver;
use PHPUnit\Framework\TestCase;

/**
 * Seeds von e2e/battle-signatures.spec.ts (M3-C Task 21, ab Task 22 alle acht Schulen außer Inferno, das Gate): je Schule eine Figur der Stufe 5 mit Signatur- und
 * Grundzauber gegen den Feuergeist des Testinhalts (backend/tests/Support/fixtures/content-gate). Plan: aussetzen, bis
 * der Signaturzauber auf der Hand und bezahlbar ist, dann wirken. Geprüft wird, dass die Figur dabei lebt – so fällt
 * eine Balanceänderung hier auf statt erst im langen Browserlauf.
 */
final class SignatureFixtureTest extends TestCase
{
    /** Schule → [Signaturzauber, Grundzauber, n in sha256("sig:<schule>:<n>")]. */
    private const SIGS = [
        'frost' => ['frost.zorn_des_frosttitans', 'frost.eissplitter', 1],
        'tempest' => ['tempest.auge_des_sturms', 'tempest.blitzschlag', 1],
        'nature' => ['nature.waechter_des_weltenbaums', 'nature.lebensfunke', 5],
        'umbra' => ['umbra.fluch_der_finsternis', 'umbra.schattenklinge', 10],
        // Task 22
        'celestial' => ['celestial.ruf_des_sonnenphoenix', 'celestial.lichtstrahl', 1],
        'astral' => ['astral.sternenkatastrophe', 'astral.sternenfunke', 3],
        'chronos' => ['chronos.zerbrochene_ewigkeit', 'chronos.zeitimpuls', 5],
    ];

    public function testSeedsReachTheSignatureAlive(): void
    {
        $root = dirname(__DIR__, 4);
        $c = CombatContent::load($root . '/backend/tests/Support/fixtures/content-gate', $root . '/shared/data');
        foreach (self::SIGS as $school => [$sig, $basic, $n]) {
            $deck = DeckBuilder::build($school, 5, [$sig, $basic], false, $c);
            $s = CombatEngine::create('pve', [['characterId' => 1, 'name' => 'Sig', 'school' => $school, 'level' => 5, 'deck' => $deck]],
                [['enemyKey' => 'runaway_fire_spirit']], $c, hash('sha256', "sig:$school:$n"), 0)['state'];
            [$essence, $mana] = RoundResolver::cost($c->spell($sig));
            $cast = false;
            for ($round = 1; $round <= 14 && !$cast; $round++) {
                self::assertNull(CombatEngine::result($s), "$school: Runde $round läuft");
                $action = ['action' => 'pass'];
                $p = $s->participants[0];
                foreach ($p->hand as $h) {
                    if ($h['spell'] === $sig && $p->essence >= $essence && $p->mana >= $mana) {
                        $action = ['action' => 'cast', 'cardInstance' => $h['id'], 'targetSlot' => 1];
                    }
                }
                $cast = $action['action'] === 'cast';
                CombatEngine::act($s, 0, $action, 0);
            }
            self::assertTrue($cast, "$school: Signaturzauber gewirkt");
            self::assertGreaterThan(0, $s->participants[0]->hp, "$school: Figur lebt");
        }
    }
}
