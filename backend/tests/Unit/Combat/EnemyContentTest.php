<?php

declare(strict_types=1);

namespace Arcantis\Tests\Unit\Combat;

use Arcantis\Domain\Combat\Content\CombatContent;
use Arcantis\Domain\Combat\Content\SpellValidator;
use Arcantis\Tests\Support\EngineFixture as F;
use PHPUnit\Framework\TestCase;

final class EnemyContentTest extends TestCase
{
    private const PROFILES = [
        'training_dummy' => ['defensive'],
        'enchanted_broom' => ['aggressive'],
        'runaway_fire_spirit' => ['aggressive'],
        'book_wyrm' => ['controller'],
        'shadow_spirit' => ['controller'],
        'frostling' => ['defensive'],
        'crystal_warden' => ['healer'],
        'rune_golem' => ['charger', 'announcer'],
        'forgotten_guardian' => ['phased'],
        'arcane_crystal' => ['defensive'],
    ];

    public function testExactlyTheTenEnemiesWithProfilesAndKinds(): void
    {
        $enemies = F::content()->enemies();
        $keys = array_keys($enemies);
        sort($keys);
        $expected = array_keys(self::PROFILES);
        sort($expected);
        self::assertSame($expected, $keys);
        foreach (self::PROFILES as $key => $profile) {
            self::assertSame($profile, $enemies[$key]['profile'], $key);
            $kind = match ($key) {
                'forgotten_guardian' => 'boss',
                'arcane_crystal' => 'summon',
                default => 'pve',
            };
            self::assertSame($kind, $enemies[$key]['kind'], $key);
            self::assertSame($key, F::content()->enemy($key)['key']);
        }
        self::assertSame('Arkane Trainingspuppe', $enemies['training_dummy']['name']);
        self::assertSame('Runengolem', $enemies['rune_golem']['name']);
        self::assertGreaterThan(
            max(array_map(static fn (array $e): int => $e['key'] === 'enchanted_broom' ? 0 : $e['initiative'], $enemies)),
            $enemies['enchanted_broom']['initiative'],
            'Besen hat die höchste Initiative',
        );
    }

    public function testEveryAbilityValidatesAsSpellAndIsNoPlayerCard(): void
    {
        $content = F::content();
        $statuses = $content->statuses();
        $count = 0;
        foreach ($content->enemies() as $key => $enemy) {
            self::assertNotSame([], $enemy['abilities'], $key);
            $abilityKeys = [];
            foreach ($enemy['abilities'] as $ability) {
                self::assertSame([], SpellValidator::validate($ability, $statuses, $key), $ability['key']);
                self::assertStringStartsWith('enemy.' . $key . '.', $ability['key']);
                self::assertSame($ability, $content->ability($ability['key']));
                $abilityKeys[] = $ability['key'];
                $count++;
            }
            foreach ([...$enemy['deck'], ...($enemy['tutorialDeck'] ?? [])] as $card) {
                self::assertContains($card, $abilityKeys, $key . ': Deckkarte ohne Fähigkeit');
            }
            self::assertGreaterThanOrEqual(8, count($enemy['deck']));
            self::assertLessThanOrEqual(12, count($enemy['deck']));
            self::assertGreaterThan(0, $enemy['hp']);
            self::assertArrayHasKey('xp', $enemy['reward']);
            self::assertArrayHasKey('gold', $enemy['reward']);
        }
        self::assertSame($count, count($content->abilities()));
        self::assertCount(24, $content->spells(), 'Gegnerfähigkeiten zählen nicht zu den 24 Zaubern');
        foreach (array_keys($content->spells()) as $spellKey) {
            self::assertStringStartsNotWith('enemy.', $spellKey);
        }
    }

    public function testValidatorRejectsWrongAbilityKeyAndPlayerUnlock(): void
    {
        $content = F::content();
        $ability = $content->ability('enemy.rune_golem.steinfaust');
        self::assertNotSame([], SpellValidator::validate($ability, $content->statuses()), 'ohne Gegnermodus kein Spielerzauber');
        self::assertNotSame([], SpellValidator::validate($ability, $content->statuses(), 'frostling'), 'Schlüssel gehört zum Golem');
        self::assertNotSame([], SpellValidator::validate(['unlock' => 'level1'] + $ability, $content->statuses(), 'rune_golem'));
        $neutral = $content->ability('enemy.enchanted_broom.borstenhieb');
        self::assertSame('neutral', $neutral['school']);
        self::assertNotSame([], SpellValidator::validate(['key' => 'neutral.borstenhieb'] + $neutral, $content->statuses()));
    }

    public function testReactiveStartStatusesArePermanentReactionTriggers(): void
    {
        $triggers = [];
        foreach (F::content()->reactions() as $r) {
            foreach ($r['statusSchools'] as $keys) {
                foreach ($keys as $k) {
                    $triggers[$k] = $r['key'];
                }
            }
        }
        $expected = [
            'runaway_fire_spirit' => ['burn', 'wildfire'],
            'frostling' => ['chilled', 'crystal_discharge'],
            'shadow_spirit' => ['umbral_veil', 'arcane_eclipse'],
            'rune_golem' => ['time_runes', 'spacetime_rift'],
        ];
        foreach (F::content()->enemies() as $key => $enemy) {
            if (!isset($expected[$key])) {
                self::assertSame([], $enemy['startStatuses'], $key);
                continue;
            }
            [$status, $reaction] = $expected[$key];
            self::assertCount(1, $enemy['startStatuses'], $key);
            $start = $enemy['startStatuses'][0];
            self::assertSame($status, $start['status']);
            self::assertTrue($start['permanent']);
            self::assertSame(0, $start['value'], 'Marker ohne Eigenschaden (Ruling 14)');
            self::assertSame($reaction, $triggers[$status] ?? null);
        }
    }

    public function testBossDataHoldsPhasesShieldSummonAndJudgement(): void
    {
        $boss = F::content()->enemy('forgotten_guardian')['boss'] ?? null;
        self::assertIsArray($boss);
        self::assertSame(['level' => 3, 'milestone' => 'tutorial.combat'], $boss['requires']);
        self::assertSame(3, $boss['transitionEssence']);
        $bounds = array_map(static fn (array $p): array => [$p['phase'], $p['name'], $p['fromPct'], $p['toPct']], $boss['phases']);
        self::assertSame([[1, 'Versiegelt', 100, 70], [2, 'Erwacht', 70, 35], [3, 'Zorn des Archivs', 35, 0]], $bounds);
        $abilities = array_column(F::content()->enemy('forgotten_guardian')['abilities'], 'key');
        foreach ($boss['phases'] as $p) {
            self::assertNotSame([], $p['abilities']);
            foreach ($p['abilities'] as $a) {
                self::assertContains($a, $abilities);
            }
        }
        self::assertSame(1, $boss['runeShield']['phase']);
        self::assertSame(75, $boss['runeShield']['absorbPct']);
        $rotation = $boss['runeShield']['rotation'];
        sort($rotation);
        $schools = SpellValidator::SCHOOLS;
        sort($schools);
        self::assertSame($schools, $rotation);
        self::assertSame(['phase' => 2, 'enemy' => 'arcane_crystal', 'count' => 2], array_intersect_key($boss['summon'], array_flip(['phase', 'enemy', 'count'])));
        self::assertSame(25, $boss['summon']['whileAlive']['damageDealtPct']);
        self::assertGreaterThan(0, $boss['summon']['whileAlive']['regeneration']);
        self::assertSame('enemy.forgotten_guardian.urteil_der_ewigkeit', $boss['judgement']['ability']);
        self::assertSame('Urteil der Ewigkeit', F::content()->ability($boss['judgement']['ability'])['name']);
        self::assertSame([3, 2, 1], [$boss['judgement']['phase'], $boss['judgement']['everyRounds'], $boss['judgement']['announceRoundsBefore']]);
        self::assertContains('mechanic', F::content()->ability($boss['judgement']['ability'])['tags']);
        self::assertNotContains($boss['judgement']['ability'], F::content()->enemy('forgotten_guardian')['deck'], 'Mechanik ist keine Handkarte');
    }

    public function testCooldownsFollowCombatConfig(): void
    {
        $cooldowns = F::content()->config()['cooldowns'];
        self::assertIsArray($cooldowns);
        foreach (F::content()->enemies() as $key => $enemy) {
            $expected = match ($enemy['kind']) {
                'boss' => $cooldowns['boss'],
                'summon' => 0,
                default => $key === 'training_dummy' ? $cooldowns['training_dummy'] : $cooldowns['default'],
            };
            self::assertSame($expected, $enemy['cooldownSeconds'], $key);
        }
        self::assertSame(['xp' => 2, 'gold' => 0], F::content()->enemy('training_dummy')['reward']);
    }

    /** Erstsieg-Belohnung des Kampftutorials (Task 8): nur an der Trainingspuppe, Schema wie reward, wird geprüft. */
    public function testTutorialRewardOnlyOnDummyAndValidated(): void
    {
        foreach (F::content()->enemies() as $key => $enemy) {
            self::assertSame($key === 'training_dummy', isset($enemy['tutorialReward']), $key);
        }
        $tmp = sys_get_temp_dir() . '/arcantis-tutreward-' . bin2hex(random_bytes(4));
        exec('cp -r ' . escapeshellarg(ARCANTIS_ROOT . '/content') . ' ' . escapeshellarg($tmp));
        try {
            $data = json_decode((string) file_get_contents($tmp . '/enemies.json'), true, 512, JSON_THROW_ON_ERROR);
            $data['enemies'][0]['tutorialReward'] = ['xp' => -1, 'gold' => 0];
            file_put_contents($tmp . '/enemies.json', json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE));
            try {
                CombatContent::load($tmp, ARCANTIS_ROOT . '/shared/data');
                self::fail('Ungültige tutorialReward akzeptiert');
            } catch (\UnexpectedValueException $e) {
                self::assertStringContainsString('training_dummy: tutorialReward', $e->getMessage());
            }
        } finally {
            exec('rm -rf ' . escapeshellarg($tmp));
        }
    }

    public function testSnapshotHoldsEnemiesAndCastableAbilities(): void
    {
        $snap = F::snapshot();
        self::assertIsArray($snap['enemies']);
        self::assertArrayHasKey('rune_golem', $snap['enemies']);
        self::assertArrayNotHasKey('abilities', $snap['enemies']['rune_golem']);
        self::assertSame(F::content()->ability('enemy.rune_golem.runenhammer'), $snap['spells']['enemy.rune_golem.runenhammer']);
    }
}
