<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\Content\CombatContent;
use Arcantis\Domain\Combat\Engine\CombatEngine;
use Arcantis\Domain\Combat\Engine\DeckBuilder;
use Arcantis\Domain\World\ContentRepository;
use PHPUnit\Framework\TestCase;

/**
 * Testinhalt des Gate-Ausschnitts (M3-C Task 16, Entscheidung E3): backend/tests/Support/fixtures/content-gate/ ist
 * content/ per Symlink, nur die Trainingsarena weicht ab (Spawn gate_fire_spirit mit dem Feuergeist; seit Task 18 je ein
 * Spawn für die übrigen Arenen – Bücherwurm, Frostling, Runengolem –, damit e2e/battle-arenas.spec.ts sie in einem echten
 * Kampf aufnehmen kann; seit Task 24 zusätzlich der Bossspawn gate_forgotten_guardian für e2e/battle-boss.spec.ts – der
 * Boss ist in der Welt erst ab M3-D erreichbar). Geladen wird er
 * ausschließlich von der Gate-Instanz der E2E-Tests (e2e/fixtures/gate-config.php, paths.content).
 * Der Test hält ihn mit content/ synchron und prüft, dass Seed und Plan aus e2e/battle-gate.spec.ts weiter zum Sieg
 * durch den Feueratem führen – so fällt eine Balanceänderung hier auf statt erst im langen Browserlauf.
 */
final class GateFixtureTest extends TestCase
{
    private const SPAWN = 'gate_fire_spirit';
    /** Testspawns der Arenen (Task 18): Name im Testinhalt → [Spawn in content/, Gegner]. */
    private const ARENA_SPAWNS = [
        'gate_book_wyrm' => ['broom_ne', 'book_wyrm'],
        'gate_frostling' => ['dummy_sw', 'frostling'],
        'gate_rune_golem' => ['fire_spirit_se', 'rune_golem'],
    ];
    /** Zusätzlicher Bossspawn (Task 24), nur im Testinhalt: Objekt-ID und Gegner. */
    public const BOSS_SPAWN = 'gate_forgotten_guardian';
    private const BOSS_ID = 24;
    /** Wie SEED in e2e/battle-gate.spec.ts: sha256("gate:14"). */
    private const SEED = '2690414cdfd7b7e57eae6af1a7066b2a5955102e86577e6ec5df20953675e7c8';
    private const GLUT = 'inferno.glutfunke';
    private const SHIELD = 'frost.kristallschild';
    private const WYRM = 'inferno.ruf_des_feuerwyrms';

    private static function root(): string
    {
        return dirname(__DIR__, 4);
    }

    private static function fixture(): string
    {
        return self::root() . '/backend/tests/Support/fixtures/content-gate';
    }

    public function testFixtureIsContentExceptTheArena(): void
    {
        $content = self::root() . '/content';
        $entries = array_values(array_diff(scandir($content) ?: [], ['.', '..']));
        self::assertSame($entries, array_values(array_diff(scandir(self::fixture()) ?: [], ['.', '..'])), 'gleiche Einträge wie content/');
        foreach ($entries as $entry) {
            if ($entry === 'maps') {
                continue;
            }
            self::assertTrue(is_link(self::fixture() . '/' . $entry), "$entry ist ein Symlink");
            self::assertSame(realpath($content . '/' . $entry), realpath(self::fixture() . '/' . $entry), $entry);
        }
        foreach (glob($content . '/maps/*.json') ?: [] as $map) {
            $twin = self::fixture() . '/maps/' . basename($map);
            self::assertFileExists($twin, basename($map));
            if (basename($map) !== 'arcantis.arena.json') {
                self::assertSame(realpath($map), realpath($twin), basename($map));
            }
        }
        self::assertCount(count(glob($content . '/maps/*.json') ?: []), glob(self::fixture() . '/maps/*.json') ?: []);

        // Die Arena unterscheidet sich nur im Spawn: Name und Gegner, sonst identisch mit content/.
        $prod = json_decode((string) file_get_contents($content . '/maps/arcantis.arena.json'), true, 64, JSON_THROW_ON_ERROR);
        $gate = json_decode((string) file_get_contents(self::fixture() . '/maps/arcantis.arena.json'), true, 64, JSON_THROW_ON_ERROR);
        self::assertIsArray($prod);
        self::assertIsArray($gate);
        // Der Bossspawn ist ein zusätzliches Objekt (nächste freie ID); ohne ihn muss der Rest übereinstimmen.
        $added = 0;
        foreach ($gate['layers'] as $li => $layer) {
            foreach ($layer['objects'] ?? [] as $oi => $obj) {
                if (($obj['name'] ?? '') === self::BOSS_SPAWN) {
                    self::assertSame(self::BOSS_ID, $obj['id']);
                    unset($gate['layers'][$li]['objects'][$oi]);
                    $gate['layers'][$li]['objects'] = array_values($gate['layers'][$li]['objects']);
                    $added++;
                }
            }
        }
        self::assertSame(1, $added, 'genau ein Bossspawn');
        self::assertSame(self::BOSS_ID + 1, $gate['nextobjectid']);
        $gate['nextobjectid'] = $prod['nextobjectid'];
        $changed = 0;
        $expected = [self::SPAWN => 'dummy_nw'] + array_map(static fn (array $a): string => $a[0], self::ARENA_SPAWNS);
        foreach ($gate['layers'] as $li => $layer) {
            foreach ($layer['objects'] ?? [] as $oi => $obj) {
                $name = $obj['name'] ?? '';
                if (isset($expected[$name])) {
                    $original = $prod['layers'][$li]['objects'][$oi];
                    $gate['layers'][$li]['objects'][$oi] = $original;
                    self::assertSame($expected[$name], $original['name']);
                    $changed++;
                }
            }
        }
        self::assertSame(count($expected), $changed);
        self::assertSame($prod, $gate, 'Arena des Testinhalts = content/ bis auf die Gate- und Arenaspawns');
    }

    public function testGateSpawnOnlyInTheFixture(): void
    {
        $spawn = (new ContentRepository(self::fixture()))->map('arcantis.arena')?->enemySpawn('arcantis.arena:' . self::SPAWN);
        self::assertNotNull($spawn);
        self::assertSame('runaway_fire_spirit', $spawn['enemyKey']);
        self::assertNull((new ContentRepository(self::root() . '/content'))->map('arcantis.arena')?->enemySpawn('arcantis.arena:' . self::SPAWN));
    }

    public function testArenaSpawnsOnlyInTheFixture(): void
    {
        $fixture = (new ContentRepository(self::fixture()))->map('arcantis.arena');
        $prod = (new ContentRepository(self::root() . '/content'))->map('arcantis.arena');
        foreach (self::ARENA_SPAWNS as $name => [, $enemy]) {
            $spawn = $fixture?->enemySpawn('arcantis.arena:' . $name);
            self::assertNotNull($spawn, $name);
            self::assertSame($enemy, $spawn['enemyKey'], $name);
            self::assertSame(0, $spawn['cooldownSeconds'], $name);
            self::assertNull($prod?->enemySpawn('arcantis.arena:' . $name), $name);
        }
    }

    public function testBossSpawnOnlyInTheFixture(): void
    {
        $spawn = (new ContentRepository(self::fixture()))->map('arcantis.arena')?->enemySpawn('arcantis.arena:' . self::BOSS_SPAWN);
        self::assertNotNull($spawn);
        self::assertSame('forgotten_guardian', $spawn['enemyKey']);
        self::assertSame(0, $spawn['cooldownSeconds']);
        self::assertNull((new ContentRepository(self::root() . '/content'))->map('arcantis.arena')?->enemySpawn('arcantis.arena:' . self::BOSS_SPAWN));
        foreach (glob(self::root() . '/content/maps/*.json') ?: [] as $map) {
            self::assertStringNotContainsString('"forgotten_guardian"', (string) file_get_contents($map), basename($map) . ': Boss in content/ erst ab M3-D erreichbar');
        }
    }

    public function testSeedAndPlanEndWithTheWyrm(): void
    {
        $c = CombatContent::load(self::fixture(), self::root() . '/shared/data');
        $deck = DeckBuilder::build('inferno', 3, [self::GLUT, self::SHIELD, self::WYRM], false, $c);
        $s = CombatEngine::create('pve', [['characterId' => 1, 'name' => 'Gate', 'school' => 'inferno', 'level' => 3, 'deck' => $deck]], [['enemyKey' => 'runaway_fire_spirit']], $c, self::SEED, 0)['state'];
        $plan = [self::GLUT, 'pass', 'pass', 'pass', 'pass', 'pass', self::SHIELD, self::WYRM];
        foreach ($plan as $i => $step) {
            self::assertNull(CombatEngine::result($s), 'Runde ' . ($i + 1) . ' läuft');
            $action = ['action' => 'pass'];
            if ($step !== 'pass') {
                $card = null;
                foreach ($s->participants[0]->hand as $h) {
                    if ($h['spell'] === $step) {
                        $card = $h['id'];
                        break;
                    }
                }
                self::assertNotNull($card, "Runde " . ($i + 1) . ": $step auf der Hand");
                $action = ['action' => 'cast', 'cardInstance' => $card, 'targetSlot' => $step === self::SHIELD ? 0 : 1];
            }
            CombatEngine::act($s, 0, $action, 0);
        }
        self::assertSame('victory', CombatEngine::result($s));
        self::assertSame(8, $s->round);
        self::assertGreaterThan(0, $s->participants[0]->hp);
    }
}
