<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\EffectEngine;
use Arcantis\Domain\Combat\Engine\EventLog;
use Arcantis\Domain\Combat\Engine\StatusEngine;
use Arcantis\Tests\Support\EngineFixture as F;
use PHPUnit\Framework\TestCase;

/**
 * M3-C Task 6 (Direktive 02, hebt Ruling 48 auf): Elementargegner greifen in ihrer Schule an, damit
 * Elementarresistenzen (Kristallschild, schulgebundene Bannkreise) einen spielerischen Nutzen haben. Der Kreis
 * zählt je Paarung Charakter ↔ Gegner genau einmal (Formulas::circleOnce), deshalb bleibt das Balancing stabil.
 */
final class ElementalResistanceTest extends TestCase
{
    /** Gegner, die elementar angreifen müssen (Plan Task 6). */
    private const ELEMENTAL = ['runaway_fire_spirit' => 'inferno', 'frostling' => 'frost', 'shadow_spirit' => 'umbra'];

    public function testAtLeastThreeEnemiesAttackElementally(): void
    {
        $elemental = [];
        foreach (F::content()->enemies() as $key => $enemy) {
            if ($enemy['school'] === 'neutral') {
                continue;
            }
            $attacks = array_values(array_filter($enemy['abilities'], self::damages(...)));
            if ($attacks !== [] && array_filter($attacks, static fn (array $a): bool => $a['school'] !== $enemy['school']) === []) {
                $elemental[] = $key;
            }
        }
        foreach (self::ELEMENTAL as $key => $school) {
            self::assertSame($school, F::content()->enemy($key)['school']);
            self::assertContains($key, $elemental, "$key greift nicht in seiner Schule an");
        }
        self::assertGreaterThanOrEqual(3, count($elemental));
    }

    /**
     * Ruling 9 (Fix-Runde 1): Kristallschild ist ein Elementarschutz – seine Resistenz (Wähler `elemental`) wirkt nur
     * gegen Schaden einer der acht Schulen. Paartest: derselbe Angriff (gleicher Grundwert, gleicher Seed) einmal in
     * der Gegnerschule, einmal als `neutral`. Elementar: Schild + Resistenz; neutral: nur der Schild (Summe =
     * Grundschaden). Vor Ruling 9 (Schule `all`) war auch der neutrale Treffer reduziert.
     */
    public function testKristallschildReducesElementalAttack(): void
    {
        $ward = self::kristallschildWard();
        self::assertSame('elemental', $ward['school']);
        self::assertGreaterThanOrEqual(20, $ward['value'], 'spürbar: mindestens 20 %');
        foreach (self::ELEMENTAL as $enemyKey => $school) {
            foreach (self::attacks($enemyKey) as $ability) {
                self::assertSame($school, F::content()->abilities()[$ability]['school'], "$ability greift elementar an");
                $base = self::base($ability);
                self::assertSame($base, $this->hitPlayer($enemyKey, $ability, false), "$ability ohne Schutz: voller Grundschaden, kein Kreis");
                $elemental = $this->hitPlayer($enemyKey, $ability, true);
                $neutral = $this->hitPlayer($enemyKey, $ability, true, null, 'nature', 'neutral');
                self::assertSame(intdiv($base * (100 - $ward['value']), 100), $elemental, "$ability elementar mit Kristallschild");
                self::assertSame($base, $neutral, "$ability neutral mit Kristallschild: keine Resistenz");
                self::assertLessThan($neutral, $elemental, $ability);
            }
        }
    }

    /**
     * Gegenprobe auf Engine-Ebene: Wähler `all` (Verhalten vor Ruling 9) senkt auch neutralen Schaden, `elemental`
     * nicht; Schaden ohne Schule (null) senken beide nicht.
     */
    public function testElementalSelectorDiffersFromAll(): void
    {
        $neutralWith = function (string $selector, ?string $damageSchool): int {
            $s = F::versus('enchanted_broom', 'nature');
            StatusEngine::apply($s, 0, 'elemental_resist', 2, 1, 0, F::log(), 0, 25, $selector);
            return StatusEngine::modifier($s, $s->participants[0], 'resistance', $damageSchool);
        };
        self::assertSame(25, $neutralWith('all', 'neutral'), 'vor Ruling 9: all wirkt gegen neutral');
        self::assertSame(0, $neutralWith('elemental', 'neutral'), 'jetzt: elemental wirkt nicht gegen neutral');
        foreach (F::content()->config()['circle']['ring'] as $school) {
            self::assertSame(25, $neutralWith('elemental', $school), $school);
        }
        self::assertSame(0, $neutralWith('elemental', null));
        self::assertSame(0, $neutralWith('all', null));
    }

    /** Ein schulgebundener Bannkreis (Elementarresistenz einer Schule) wirkt nur gegen Angriffe dieser Schule. */
    public function testSchoolBoundResistanceOnlyAgainstItsSchool(): void
    {
        $frost = self::attacks('frostling')[0];
        $fire = self::attacks('runaway_fire_spirit')[0];
        self::assertSame(intdiv(self::base($frost) * 70, 100), $this->hitPlayer('frostling', $frost, false, 'frost'));
        self::assertSame(self::base($fire), $this->hitPlayer('runaway_fire_spirit', $fire, false, 'frost'));
    }

    /**
     * Paarung Inferno-Charakter ↔ Frostling: der Charakter trifft mit +15 (Kreisvorteil), der Frostangriff des
     * Frostlings trifft den Inferno-Charakter ohne −15 – der Kreis zählt genau einmal.
     */
    public function testCircleCountsOncePerPairing(): void
    {
        $s = F::versus('frostling', 'inferno');
        $log = F::log();
        $spell = ['key' => 'inferno.test', 'school' => 'inferno', 'accuracy' => 100, 'target' => 'enemy',
            'effects' => [['type' => 'damage', 'target' => 'enemy', 'base' => 100]]];
        EffectEngine::cast($s, 0, $spell, 1, F::rng(), $log);
        self::assertSame(115, self::dealtTo($log, 1), 'Inferno → Frost: +15');

        $ability = self::attacks('frostling')[0];
        self::assertSame(self::base($ability), $this->hitPlayer('frostling', $ability, false, null, 'inferno'), 'Frost → Inferno: kein −15');
        // Gegenprobe Tempest-Charakter (Frost ist stark gegen Tempest): kein +15 auf den Frostangriff
        self::assertSame(self::base($ability), $this->hitPlayer('frostling', $ability, false, null, 'tempest'), 'Frost → Tempest: kein +15');
    }

    // ---------------------------------------------------------------------------------------------

    /** Schaden (absorbiert + LP-Verlust), den der Spieler durch einen sicheren Treffer der Fähigkeit erleidet. */
    private function hitPlayer(string $enemyKey, string $ability, bool $kristallschild, ?string $wardSchool = null, string $playerSchool = 'nature', ?string $asSchool = null): int
    {
        $s = F::versus($enemyKey, $playerSchool);
        if ($kristallschild) {
            EffectEngine::cast($s, 0, F::spell('frost.kristallschild'), null, F::rng(), F::log());
        }
        if ($wardSchool !== null) {
            StatusEngine::apply($s, 0, 'elemental_resist', 2, 1, 0, F::log(), 0, 30, $wardSchool);
        }
        $log = F::log();
        $spell = self::ability($s, $ability);
        if ($asSchool !== null) {
            $spell['school'] = $asSchool;
        }
        EffectEngine::cast($s, 1, $spell, 0, F::rng(), $log);
        return self::dealtTo($log, 0);
    }

    /** @return array{school: string, value: int} Elementarresistenz des Kristallschilds aus dem Inhalt */
    private static function kristallschildWard(): array
    {
        foreach (F::spell('frost.kristallschild')['effects'] as $e) {
            if (($e['status'] ?? null) === 'elemental_resist') {
                return ['school' => $e['school'], 'value' => $e['value']];
            }
        }
        self::fail('Kristallschild ohne Elementarresistenz');
    }

    private static function dealtTo(EventLog $log, int $slot): int
    {
        $sum = 0;
        foreach ($log->all() as $e) {
            $p = $e['payload'];
            if (($e['type'] === 'damage' || $e['type'] === 'absorb') && ($p['target'] ?? null) === $slot) {
                $sum += is_int($p['amount'] ?? null) ? $p['amount'] : 0;
            }
        }
        return $sum;
    }

    /** @return array<string, mixed> Fähigkeit aus dem Snapshot, Treffer sicher */
    private static function ability(BattleState $s, string $key): array
    {
        $spells = $s->snapshot['spells'];
        self::assertIsArray($spells);
        $a = $spells[$key] ?? null;
        self::assertIsArray($a, $key);
        return ['accuracy' => 100] + $a;
    }

    /** @return list<string> schadende Fähigkeiten des Gegners */
    private static function attacks(string $enemyKey): array
    {
        $out = [];
        foreach (F::content()->enemy($enemyKey)['abilities'] as $a) {
            if (self::damages($a)) {
                $out[] = $a['key'];
            }
        }
        self::assertNotSame([], $out, $enemyKey);
        return $out;
    }

    private static function base(string $abilityKey): int
    {
        $a = F::content()->abilities()[$abilityKey];
        foreach ($a['effects'] as $x) {
            if (in_array($x['type'], ['damage', 'drain'], true) && $x['target'] === 'enemy') {
                return $x['base'];
            }
        }
        self::fail('kein Schaden: ' . $abilityKey);
    }

    /** @param array<string, mixed> $a */
    private static function damages(array $a): bool
    {
        foreach ($a['effects'] as $x) {
            if (in_array($x['type'], ['damage', 'drain'], true) && $x['target'] === 'enemy') {
                return true;
            }
        }
        return false;
    }
}
