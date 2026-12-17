<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Tests\Support\CombatFixture;
use Arcantis\Tests\Support\FakeClock;
use PHPUnit\Framework\Attributes\DataProvider;

/**
 * Jede Elementarreaktion im vollständigen Kampf über die HTTP-API (M3-B Task 10, Spec §7.5, §14.1, §14.3):
 * Start bis `victory` mit festem Seed, nur mit den Solo-Karten einer Figur (eigener Grundzauber + Grundzauber der
 * Partnerschule, wie nach dem Kampftutorial freigeschaltet). Je Reaktion zwei Kämpfe:
 *
 *  1. Die Figur der Schule, die den Auslöserstatus setzt, gegen die Trainingspuppe am echten Spawn dummy_nw:
 *     erst Grundzauber (Status), dann Partner-Grundzauber (Reaktion).
 *  2. Die Figur der Partnerschule gegen den passenden Gegner mit Startstatus (Feuergeist/Frostling/Schattengeist/
 *     Runengolem; Startstatus = dauerhafter Marker, Ruling 14) an einem Testspawn aus CombatFixture.
 *
 * Seeds: je Kampf der erste Seed aus 1, 2, 3, … (hex), mit dem die feste Strategie unten gewinnt. Gefunden mit
 * `ARCANTIS_SEED_SEARCH=1 php tools/phpunit.phar -c phpunit.xml --filter ReactionFightTest` (sucht in 1–64 und gibt
 * den ersten Seed mit Sieg und Reaktion aus); danach hier fest eingetragen. Die Assertions selbst sind unabhängig von
 * der Suche: Ereignis `reaction` mit dem richtigen Schlüssel, verbrauchter Auslöser, Ergebnis `victory`.
 */
final class ReactionFightTest extends DbTestCase
{
    // Spielerstufen 2/2/3 für Tempest/Celestial/Astral: Frostling, Schattengeist (Stufe 2) und Runengolem (Stufe 3) sind
    // Gebietsgegner dieser Stufen; auf Stufe 1 ist der Kampf mit der festen Zwei-Karten-Strategie nicht verlässlich
    // gewinnbar, der Test braucht aber das Ergebnis `victory` (Ruling 2).
    /**
     * name => [reaction, consumed status, school, level, applier spell, reactor spell, enemy key, spawn (null = test_<enemy>), seed]
     * @var array<string, array{0: string, 1: string, 2: string, 3: int, 4: string, 5: string, 6: string, 7: ?string, 8: string}>
     */
    private const FIGHTS = [
        'wildfire_inferno_dummy' => ['wildfire', 'burn', 'inferno', 1, 'inferno.glutfunke', 'nature.lebensfunke', 'training_dummy', 'dummy_nw', '1'],
        'wildfire_nature_fire_spirit' => ['wildfire', 'burn', 'nature', 1, 'inferno.glutfunke', 'nature.lebensfunke', 'runaway_fire_spirit', null, '2'],
        'crystal_discharge_frost_dummy' => ['crystal_discharge', 'chilled', 'frost', 1, 'frost.eissplitter', 'tempest.blitzschlag', 'training_dummy', 'dummy_nw', '1'],
        'crystal_discharge_tempest_frostling' => ['crystal_discharge', 'chilled', 'tempest', 2, 'frost.eissplitter', 'tempest.blitzschlag', 'frostling', null, '2'],
        'arcane_eclipse_umbra_dummy' => ['arcane_eclipse', 'umbral_veil', 'umbra', 1, 'umbra.schattenklinge', 'celestial.lichtstrahl', 'training_dummy', 'dummy_nw', '1'],
        'arcane_eclipse_celestial_shadow_spirit' => ['arcane_eclipse', 'umbral_veil', 'celestial', 2, 'umbra.schattenklinge', 'celestial.lichtstrahl', 'shadow_spirit', null, '1'],
        'spacetime_rift_chronos_dummy' => ['spacetime_rift', 'time_runes', 'chronos', 1, 'chronos.zeitimpuls', 'astral.sternenfunke', 'training_dummy', 'dummy_nw', '1'],
        'spacetime_rift_astral_rune_golem' => ['spacetime_rift', 'time_runes', 'astral', 3, 'chronos.zeitimpuls', 'astral.sternenfunke', 'rune_golem', null, '1'],
    ];

    private FakeClock $clock;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = new FakeClock();
    }

    /** @return array<string, array{0: string}> */
    public static function fights(): array
    {
        $out = [];
        foreach (array_keys(self::FIGHTS) as $name) {
            $out[$name] = [$name];
        }
        return $out;
    }

    #[DataProvider('fights')]
    public function testReactionInFullFightToVictory(string $name): void
    {
        [$reaction, $consumed, , , , $reactor, , , $seed] = self::FIGHTS[$name];
        if (getenv('ARCANTIS_SEED_SEARCH') === '1') {
            $seed = $this->searchSeed($name);
        }
        $fx = $this->fight($name, $seed);

        self::assertSame('victory', $fx->view()['result'] ?? null, $name . ' mit Seed ' . $seed . ' endet nicht mit Sieg');
        $reactions = array_values(array_filter($fx->events(), static fn (array $e): bool => $e['type'] === 'reaction'));
        self::assertNotSame([], $reactions, $name . ': keine Reaktion');
        foreach ($reactions as $r) {
            self::assertSame($reaction, $r['payload']['key'], $name);
            self::assertSame($consumed, $r['payload']['consumed'], $name);
            self::assertSame([0], $r['payload']['contributors'], $name);
            self::assertSame(1, $r['payload']['target'], $name);
        }
        // Belohnung genau einmal (Sieg über die API gebucht).
        self::assertSame(1, (int) self::connection()->scalar('SELECT COUNT(*) FROM combat_rewards'));
        // Ausgelöst nur vom Partner-Grundzauber, höchstens eine Reaktion je Zauber, alle Reaktionen stammen aus eigenen Zaubern.
        $inCasts = 0;
        foreach ($fx->castsBy(0) as [$spell, $events]) {
            $n = count(array_filter($events, static fn (array $e): bool => $e['type'] === 'reaction'));
            self::assertLessThanOrEqual(1, $n, $spell);
            if ($n > 0) {
                self::assertSame($reactor, $spell, $name);
            }
            $inCasts += $n;
        }
        self::assertSame(count($reactions), $inCasts, $name);
        $this->assertReactionEffects($reaction, $fx->events());
    }

    // ---------------------------------------------------------------------------------------------

    private function fight(string $name, string $seed): CombatFixture
    {
        [, $trigger, $school, $level, $applier, $reactor, $enemy, $spawn] = self::FIGHTS[$name];
        $fx = new CombatFixture(self::connection(), $this->clock);
        $fx->player($school, $level, [$applier, $reactor]);
        $fx->startFight($enemy, $seed, $spawn);
        // Strategie: Trägt das Ziel den Auslöser, Partnerzauber (Reaktion); sonst Grundzauber, der den Auslöser setzt;
        // sonst, was bezahlbar ist; sonst Aussetzen.
        $fx->playOut(static function () use ($fx, $trigger, $applier, $reactor): ?string {
            $primed = in_array($trigger, $fx->statusesOf(1), true);
            foreach ($primed ? [$reactor, $applier] : [$applier, $reactor] as $spell) {
                if ($fx->canCast($spell)) {
                    return $spell;
                }
            }
            return null;
        });
        return $fx;
    }

    /** Seedsuche (nur mit ARCANTIS_SEED_SEARCH=1): erster Seed 1…64 mit Sieg und Reaktion. */
    private function searchSeed(string $name): string
    {
        for ($i = 1; $i <= 64; $i++) {
            $seed = dechex($i);
            $fx = $this->fight($name, $seed);
            $won = ($fx->view()['result'] ?? null) === 'victory';
            $reacted = array_filter($fx->events(), static fn (array $e): bool => $e['type'] === 'reaction') !== [];
            self::connection()->run('DELETE FROM combat_rewards');
            if ($won && $reacted) {
                fwrite(STDERR, sprintf("\n%s: Seed %s\n", $name, $seed));
                return $seed;
            }
        }
        self::fail($name . ': kein Seed in 1–64 gewinnt mit Reaktion');
    }

    /**
     * Wirkung der Reaktion laut content/reactions.json, an den Ereignissen nach `reaction` bis zum nächsten Zauber,
     * zur nächsten Runde oder zur nächsten Reaktion geprüft.
     * @param list<array{seq: int, round: int, type: string, payload: array<string, mixed>}> $events
     */
    private function assertReactionEffects(string $reaction, array $events): void
    {
        foreach ($events as $i => $e) {
            if ($e['type'] !== 'reaction') {
                continue;
            }
            $after = [];
            foreach (array_slice($events, $i + 1) as $x) {
                if (in_array($x['type'], ['cast', 'round_start', 'reaction', 'result'], true)) {
                    break;
                }
                $after[] = $x;
            }
            $types = array_column($after, 'type');
            $damage = array_values(array_filter($after, static fn (array $x): bool => $x['type'] === 'damage' && ($x['payload']['reaction'] ?? null) === $reaction));
            $absorbed = array_filter($after, static fn (array $x): bool => $x['type'] === 'absorb');
            self::assertTrue(count($damage) === 1 || $absorbed !== [], $reaction . ': Reaktionsschaden (oder vom Schild absorbiert)');
            $targetFell = in_array('defeat', $types, true);
            if ($reaction === 'wildfire' && !$targetFell) {
                $spread = array_filter($after, static fn (array $x): bool => $x['type'] === 'status_add' && $x['payload']['key'] === 'burn' && $x['payload']['target'] === 1);
                self::assertNotSame([], $spread, 'Wildfeuer: Verbrennung springt auf das Ziel über');
            }
            if ($reaction === 'arcane_eclipse') {
                self::assertContains('heal', $types, 'Arkane Finsternis: Lebensraub');
            }
            // Kristallentladung: Betäubung nur mit Seed-Chance; Raumzeitbruch: Dauerverschiebung nur, wenn das Ziel
            // Stärkungen/Schwächungen trägt – beides kein fester Nachweis je Kampf (Engine-Tests decken es ab).
        }
    }
}
