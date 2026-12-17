<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Tests\Support\CombatFixture;
use Arcantis\Tests\Support\FakeClock;
use PHPUnit\Framework\Attributes\DataProvider;

/**
 * Jeder der 24 Zauber im echten Kampf über die HTTP-API (M3-B Task 10, Spec §14.3): Die Figur der Schule (Stufe = Stufe
 * des Zaubers) hat genau den Zauber freigeschaltet (Signatur: dazu der Grundzauber, sonst kein Deck), wirkt ihn und die
 * laut Tabelle erwarteten Ereignisse folgen auf das `cast` dieses Zaubers – vor dem nächsten Zauber bzw. der nächsten Runde.
 *
 * Ereignisnotation: `typ[:schlüssel]@slot` – Slot 0 = Wirker, 1 = Gegner; `schlüssel` ist bei `status_add` der Status,
 * bei `status_expire` der Grund (`cleanse`). Mehrfache Einträge verlangen ebenso viele Ereignisse (Donnerkette).
 * Schaden des Zaubers trägt die Schule des Zaubers. Bedingte Bausteine (Resonanz, Ziel brennt, …) stehen nicht in der
 * Grundtabelle; testConditionalBonuses weist drei davon gesondert nach.
 *
 * Ablauf je Runde: Zauber auf der Hand, bezahlbar und Bedingung `ready` erfüllt → wirken (Fehlwurf → nächste Runde
 * erneut); sonst, solange Tausche übrig sind, eine Fremdkarte tauschen; sonst Aussetzen. Zauber mit Reinigung warten
 * gegen den Feuergeist, bis die Figur selbst brennt (sonst gäbe es nichts zu reinigen). `after` verlangt Ereignisse
 * irgendwann nach dem Zauber (Kristallschild: der Besen schlägt in den Schild → `absorb`). Danach Flucht.
 *
 * Seeds: der erste Seed aus 1, 2, 3, … (hex), mit dem der Ablauf alle Erwartungen erfüllt; gefunden mit
 * `ARCANTIS_SEED_SEARCH=1 php tools/phpunit.phar -c phpunit.xml --filter SpellCoverageTest` und hier fest eingetragen.
 */
final class SpellCoverageTest extends DbTestCase
{
    private const DUMMY = ['training_dummy', 'dummy_nw'];
    private const BROOM = ['enchanted_broom', null];
    private const FIRE = ['runaway_fire_spirit', null];
    /** Boss: nur er überlebt 205 Grundschaden (Schwelle 70 %), damit die Verbrennung danach sichtbar wird. */
    private const BOSS = ['forgotten_guardian', null];

    /**
     * spell => [school, level, unlocked, [enemy, spawn], expected, ready (status auf dem Wirker) | null, after, seed]
     * @var array<string, array{0: string, 1: int, 2: list<string>, 3: array{0: string, 1: ?string}, 4: list<string>, 5: ?string, 6: list<string>, 7: string}>
     */
    private const SPELLS = [
        'inferno.glutfunke' => ['inferno', 1, ['inferno.glutfunke'], self::DUMMY, ['damage@1', 'status_add:burn@1'], null, [], '1'],
        'inferno.flammensturm' => ['inferno', 2, ['inferno.flammensturm'], self::DUMMY, ['damage@1', 'status_add:burn@1'], null, [], '1'],
        'inferno.ruf_des_feuerwyrms' => ['inferno', 3, ['inferno.glutfunke', 'inferno.ruf_des_feuerwyrms'], self::BOSS, ['damage@1', 'status_add:burn@1'], null, [], '2'],
        'frost.eissplitter' => ['frost', 1, ['frost.eissplitter'], self::DUMMY, ['damage@1', 'status_add:chilled@1'], null, [], '1'],
        'frost.kristallschild' => ['frost', 2, ['frost.kristallschild'], self::BROOM, ['status_add:shield@0', 'status_add:elemental_resist@0'], null, ['absorb@0'], '1'],
        // gegen den Boss: die Trainingspuppe (115 LP seit dem Balancing, Task 13) fällt schon am Schadensbaustein (140),
        // dann treffen Betäubung und Unterkühlt kein lebendes Ziel mehr; die Phasenschwelle des Bosses fängt den Treffer ab
        'frost.zorn_des_frosttitans' => ['frost', 3, ['frost.eissplitter', 'frost.zorn_des_frosttitans'], self::BOSS,
            ['damage@1', 'status_add:stun@1', 'status_add:chilled@1', 'status_add:shield@0'], null, [], '2'],
        'tempest.blitzschlag' => ['tempest', 1, ['tempest.blitzschlag'], self::DUMMY, ['damage@1', 'status_add:crit_up@0'], null, [], '1'],
        'tempest.donnerkette' => ['tempest', 2, ['tempest.donnerkette'], self::DUMMY, ['damage@1', 'damage@1', 'damage@1'], null, [], '1'],
        'tempest.auge_des_sturms' => ['tempest', 3, ['tempest.blitzschlag', 'tempest.auge_des_sturms'], self::DUMMY, ['damage@1', 'status_add:crit_up@0'], null, [], '2'],
        'nature.lebensfunke' => ['nature', 1, ['nature.lebensfunke'], self::DUMMY, ['heal@0', 'status_add:regeneration@0', 'damage@1'], null, [], '1'],
        'nature.heilende_wurzeln' => ['nature', 2, ['nature.heilende_wurzeln'], self::FIRE, ['heal@0', 'status_add:regeneration@0', 'status_expire:cleanse@0'], 'burn', [], '4'],
        'nature.waechter_des_weltenbaums' => ['nature', 3, ['nature.lebensfunke', 'nature.waechter_des_weltenbaums'], self::DUMMY,
            ['damage@1', 'heal@0', 'status_add:regeneration@0', 'status_add:damage_reduction@0'], null, [], '1'],
        'umbra.schattenklinge' => ['umbra', 1, ['umbra.schattenklinge'], self::DUMMY, ['damage@1', 'status_add:umbral_veil@1'], null, [], '1'],
        'umbra.seelenraub' => ['umbra', 2, ['umbra.seelenraub'], self::DUMMY, ['damage@1', 'heal@0', 'status_add:weaken@1'], null, [], '1'],
        'umbra.fluch_der_finsternis' => ['umbra', 3, ['umbra.schattenklinge', 'umbra.fluch_der_finsternis'], self::DUMMY,
            ['damage@1', 'status_add:curse@1', 'status_add:weaken@1'], null, [], '2'],
        'celestial.lichtstrahl' => ['celestial', 1, ['celestial.lichtstrahl'], self::FIRE, ['damage@1', 'status_expire:cleanse@0'], 'burn', [], '1'],
        'celestial.himmlischer_segen' => ['celestial', 2, ['celestial.himmlischer_segen'], self::FIRE,
            ['status_add:empower@0', 'status_add:shield@0', 'status_expire:cleanse@0', 'heal@0'], 'burn', [], '1'],
        'celestial.ruf_des_sonnenphoenix' => ['celestial', 3, ['celestial.lichtstrahl', 'celestial.ruf_des_sonnenphoenix'], self::FIRE,
            ['damage@1', 'heal@0', 'status_expire:cleanse@0', 'status_add:shield@0'], 'burn', [], '1'],
        'astral.sternenfunke' => ['astral', 1, ['astral.sternenfunke'], self::DUMMY, ['damage@1', 'status_add:elemental_vulnerability@1'], null, [], '1'],
        'astral.kosmische_verzerrung' => ['astral', 2, ['astral.kosmische_verzerrung'], self::DUMMY,
            ['damage@1', 'status_add:elemental_vulnerability@1', 'draw@0'], null, [], '1'],
        'astral.sternenkatastrophe' => ['astral', 3, ['astral.sternenfunke', 'astral.sternenkatastrophe'], self::DUMMY, ['damage@1'], null, [], '1'],
        'chronos.zeitimpuls' => ['chronos', 1, ['chronos.zeitimpuls'], self::DUMMY, ['damage@1', 'status_add:time_runes@1'], null, [], '1'],
        'chronos.zeitgefaengnis' => ['chronos', 2, ['chronos.zeitgefaengnis'], self::DUMMY,
            ['damage@1', 'status_add:stun@1', 'status_add:slow@1', 'status_tick@1'], null, [], '1'],
        'chronos.zerbrochene_ewigkeit' => ['chronos', 3, ['chronos.zeitimpuls', 'chronos.zerbrochene_ewigkeit'], self::DUMMY,
            ['damage@1', 'essence_gain@0', 'draw@0'], null, [], '1'],
    ];
    private const MAX_ROUNDS = 30;

    private FakeClock $clock;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = new FakeClock();
    }

    /** @return array<string, array{0: string}> */
    public static function spells(): array
    {
        $out = [];
        foreach (array_keys(self::SPELLS) as $key) {
            $out[$key] = [$key];
        }
        return $out;
    }

    public function testTableCoversAllSpellsInContent(): void
    {
        $keys = [];
        foreach (glob(ARCANTIS_ROOT . '/content/spells/*.json') ?: [] as $file) {
            foreach (json_decode((string) file_get_contents($file), true, 64, JSON_THROW_ON_ERROR)['spells'] as $s) {
                $keys[] = $s['key'];
            }
        }
        sort($keys);
        $table = array_keys(self::SPELLS);
        sort($table);
        self::assertCount(24, $keys);
        self::assertSame($keys, $table);
    }

    #[DataProvider('spells')]
    public function testSpellProducesExpectedEvents(string $spell): void
    {
        $seed = self::SPELLS[$spell][7];
        if (getenv('ARCANTIS_SEED_SEARCH') === '1') {
            $seed = $this->searchSeed($spell);
        }
        $failure = $this->cover($spell, $seed, $fx);
        self::assertNull($failure, $spell . ' mit Seed ' . $seed . ': ' . (string) $failure);
        self::assertSame(0, (int) self::connection()->scalar('SELECT COUNT(*) FROM anti_cheat_events'));
        self::assertFalse($fx->inCombat());
    }

    /** Sternenfunke zweimal in Folge (Deck nur Sternenfunke): der zweite trägt Resonanz 1 und damit den Zusatzschaden. */
    public function testResonanceBonusOfSternenfunke(): void
    {
        $fx = $this->fixture('astral', 1, ['astral.sternenfunke'], 'training_dummy', 'dummy_nw', '1');
        $fx->playOut(static fn (): ?string => $fx->canCast('astral.sternenfunke') ? 'astral.sternenfunke' : null);
        $bonus = false;
        foreach ($fx->castsBy(0) as [$key, $events]) {
            if ($events[0]['payload']['resonance'] >= 1 && self::countEvents($events, 'damage@1', $key) === 2) {
                $bonus = true;
            }
        }
        self::assertTrue($bonus, 'Sternenfunke mit Resonanz ohne Zusatzschaden');
    }

    /** @return array<string, array{0: string, 1: string, 2: string, 3: string, 4: string}> */
    public static function conditionalSignatures(): array
    {
        return [
            'feuerwyrm_auf_brennendes_ziel' => ['inferno', 'inferno.glutfunke', 'inferno.ruf_des_feuerwyrms', 'burn', '1'],
            'sternenkatastrophe_auf_verwundbares_ziel' => ['astral', 'astral.sternenfunke', 'astral.sternenkatastrophe', 'elemental_vulnerability', '1'],
        ];
    }

    /**
     * Signatur mit Bedingung `target_has_status`: erst der Grundzauber setzt den Status (sobald die Signatur danach
     * bezahlbar ist), dann die Signatur → zwei Schadensereignisse des Zaubers auf den Gegner (+40 bzw. +70). Gegen den
     * Boss, weil jeder Standardgegner schon am ersten Baustein fällt (der zweite trifft dann kein lebendes Ziel mehr).
     */
    #[DataProvider('conditionalSignatures')]
    public function testSignatureBonusOnPrimedTarget(string $school, string $basic, string $signature, string $status, string $seed): void
    {
        if (getenv('ARCANTIS_SEED_SEARCH') === '1') {
            for ($i = 1; $i <= 64 && !$this->primedSignature($school, $basic, $signature, $status, dechex($i)); $i++) {
            }
            fwrite(STDERR, sprintf("\n%s (bedingt): Seed %s\n", $signature, dechex($i)));
            $seed = dechex($i);
        }
        self::assertTrue($this->primedSignature($school, $basic, $signature, $status, $seed), $signature . ' mit Seed ' . $seed . ': kein Zusatzschaden auf Ziel mit ' . $status);
    }

    private function primedSignature(string $school, string $basic, string $signature, string $status, string $seed): bool
    {
        $fx = $this->fixture($school, 3, [$basic, $signature], 'forgotten_guardian', null, $seed);
        $cost = CombatFixture::spellCost($signature)['essence'];
        $found = false;
        for ($i = 0; $i < self::MAX_ROUNDS && $fx->inCombat() && !$found; $i++) {
            $view = $fx->view();
            $primed = in_array($status, $fx->statusesOf(1), true);
            if ($primed && $fx->canCast($signature)) {
                $fx->cast($signature);
                $casts = $fx->castsBy(0);
                $found = self::countEvents($casts[count($casts) - 1][1], 'damage@1', $signature) === 2;
            } elseif (!$primed && $fx->cardFor($signature) !== null && $view['you']['essence'] >= $cost && $fx->canCast($basic)) {
                $fx->cast($basic); // −1 jetzt, +1 zur nächsten Runde: die Signatur ist danach bezahlbar
            } elseif ($fx->cardFor($signature) === null && $view['you']['exchangesLeft'] > 0) {
                $fx->exchange(self::otherCard($view, $signature));
            } else {
                $fx->passRound();
            }
        }
        if ($fx->inCombat()) {
            $fx->flee();
        }
        return $found;
    }

    // ---------------------------------------------------------------------------------------------

    /** @param list<string> $unlocked */
    private function fixture(string $school, int $level, array $unlocked, string $enemy, ?string $spawn, string $seed): CombatFixture
    {
        $fx = new CombatFixture(self::connection(), $this->clock);
        $fx->player($school, $level, $unlocked, $enemy === 'forgotten_guardian' ? ['tutorial.combat'] : []);
        $fx->startFight($enemy, $seed, $spawn);
        return $fx;
    }

    /** @return ?string Fehlerbeschreibung oder null bei Erfolg */
    private function cover(string $spell, string $seed, ?CombatFixture &$fx = null): ?string
    {
        [$school, $level, $unlocked, [$enemy, $spawn], $expected, $ready, $after] = self::SPELLS[$spell];
        $fx = $this->fixture($school, $level, $unlocked, $enemy, $spawn, $seed);
        $target = in_array(self::cardTarget($spell), ['self', 'ally'], true) ? 0 : 1;
        $done = false;
        $castAt = null;
        $last = 'nicht gewirkt';
        for ($i = 0; $i < self::MAX_ROUNDS && $fx->inCombat(); $i++) {
            $view = $fx->view();
            if ($done) {
                if ($after === [] || self::missing(array_slice($fx->events(), $castAt), $after, null) === []) {
                    break;
                }
                $fx->passRound();
                continue;
            }
            $isReady = $ready === null || in_array($ready, $fx->statusesOf(0), true);
            if ($fx->canCast($spell) && $isReady) {
                $castAt = count($fx->events());
                $fx->cast($spell, $target);
                $casts = array_values(array_filter($fx->castsBy(0), static fn (array $c): bool => $c[0] === $spell));
                $events = $casts[count($casts) - 1][1];
                $missing = self::missing($events, $expected, $spell);
                $done = $missing === [];
                $last = $done ? '' : 'fehlt ' . implode(', ', $missing) . ' in ' . json_encode(array_column($events, 'type'));
                continue;
            }
            if ($fx->cardFor($spell) === null && $view['you']['exchangesLeft'] > 0) {
                $fx->exchange(self::otherCard($view, $spell));
                continue; // Tausch verbraucht keine Aktion
            }
            $fx->passRound();
        }
        if (!$done) {
            return $last . ' (Ergebnis ' . json_encode($fx->view()['result'] ?? null) . ')';
        }
        if ($after !== [] && ($m = self::missing(array_slice($fx->events(), (int) $castAt), $after, null)) !== []) {
            return 'danach fehlt ' . implode(', ', $m);
        }
        if ($fx->inCombat()) {
            $fx->flee();
        }
        return null;
    }

    /** Seedsuche (nur mit ARCANTIS_SEED_SEARCH=1): erster Seed 1…64, mit dem alle Erwartungen erfüllt sind. */
    private function searchSeed(string $spell): string
    {
        for ($i = 1; $i <= 64; $i++) {
            if ($this->cover($spell, dechex($i), $fx) === null) {
                fwrite(STDERR, sprintf("\n%s: Seed %s\n", $spell, dechex($i)));
                return dechex($i);
            }
            if ($fx !== null && $fx->inCombat()) {
                $fx->flee();
            }
        }
        self::fail($spell . ': kein Seed in 1–64');
    }

    /**
     * Erwartete Ereignisse, die in $events fehlen (mit Vielfachheit).
     * @param list<array{seq: int, round: int, type: string, payload: array<string, mixed>}> $events
     * @param list<string> $expected
     * @return list<string>
     */
    private static function missing(array $events, array $expected, ?string $spell): array
    {
        $missing = [];
        foreach (array_count_values($expected) as $spec => $n) {
            if (self::countEvents($events, $spec, $spell) < $n) {
                $missing[] = $spec;
            }
        }
        return $missing;
    }

    /**
     * Anzahl der Ereignisse nach Notation `typ[:schlüssel]@slot`; Schaden zählt nur mit der Schule des Zaubers und ohne Reaktion.
     * @param list<array{seq: int, round: int, type: string, payload: array<string, mixed>}> $events
     */
    private static function countEvents(array $events, string $spec, ?string $spell): int
    {
        preg_match('/^([a-z_]+)(?::([a-z_]+))?@(\d)$/', $spec, $m);
        [, $type, $key, $slot] = $m + [3 => '0'];
        $school = $spell !== null ? explode('.', $spell)[0] : null;
        $n = 0;
        foreach ($events as $e) {
            $p = $e['payload'];
            if ($e['type'] !== $type || ($p['target'] ?? $p['slot'] ?? null) !== (int) $slot) {
                continue;
            }
            if ($key !== '' && ($type === 'status_add' ? $p['key'] : ($p['reason'] ?? null)) !== $key) {
                continue;
            }
            if ($type === 'damage' && (isset($p['reaction']) || ($school !== null && $p['school'] !== $school))) {
                continue;
            }
            $n++;
        }
        return $n;
    }

    /** @param array<string, mixed> $view */
    private static function otherCard(array $view, string $spell): string
    {
        foreach ($view['you']['hand'] as $c) {
            if ($c['spell'] !== $spell) {
                return (string) $c['id'];
            }
        }
        self::fail('keine andere Karte auf der Hand');
    }

    private static function cardTarget(string $spell): string
    {
        foreach (glob(ARCANTIS_ROOT . '/content/spells/*.json') ?: [] as $file) {
            foreach (json_decode((string) file_get_contents($file), true, 64, JSON_THROW_ON_ERROR)['spells'] as $s) {
                if ($s['key'] === $spell) {
                    return (string) $s['target'];
                }
            }
        }
        self::fail('Unbekannter Zauber ' . $spell);
    }
}
