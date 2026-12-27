<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Domain\Combat\RewardService;
use Arcantis\Infra\Clock;
use Arcantis\Tests\Support\EngineFixture;

/**
 * Siegbelohnung genau einmal (Spec 14.5/14.8): EP und Stufenaufstieg, Freischaltungen, Gold nur mit Journalzeile,
 * Trainingspuppe symbolisch, Boss-Erstsieg mit Meilenstein. Direkt gegen die Datenbank, ohne Kampf.
 */
final class RewardServiceTest extends DbTestCase
{
    private const APPEARANCE = ['body' => 'average', 'skin' => 's3', 'face' => 'soft', 'eyes' => 'bright', 'eyeColor' => 'green',
        'hair' => 'tousled', 'hairColor' => 'copper', 'outfit' => 'novice', 'robeColor' => 'arcane'];

    private int $charId = 0;

    private function character(string $school = 'frost'): void
    {
        $res = $this->request('POST', '/api/v1/auth/register', ['email' => 'lohn@arcantis.test', 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        $sid = self::sessionCookie($res);
        $res = $this->request('POST', '/api/v1/characters', ['name' => 'Talin Eisglut', 'school' => $school, 'appearance' => self::APPEARANCE], ['arc_sid' => $sid]);
        $this->charId = (int) self::body($res)['data']['character']['id'];
    }

    /** Sitzungszeile als Fremdschlüsselziel; liefert [id, ref]. @return array{int, string} */
    private function session(string $kind = 'pve'): array
    {
        $ref = sprintf('%08x-0000-4000-8000-%012x', random_int(0, 0xffffffff), random_int(0, 0xffffffff));
        self::connection()->run(
            "INSERT INTO combat_sessions (ref, kind, arena, status, phase, seed_enc, rules_version, content_hash, state, created_at, updated_at)
             VALUES (?, ?, 'arena.training', 'victory', 'VICTORY', 'x', 1, ?, '{}', UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))",
            [$ref, $kind, str_repeat('0', 64)],
        );
        return [self::connection()->lastId(), $ref];
    }

    /**
     * @param array<string, mixed> $enemy
     * @return array<string, mixed>
     */
    private function grant(array $enemy, string $kind = 'pve', ?array $session = null): array
    {
        [$id, $ref] = $session ?? $this->session($kind);
        $svc = new RewardService(self::connection(), new Clock(), EngineFixture::content());
        return self::connection()->transaction(fn (): array => $svc->grantVictory($this->charId, $id, $ref, $enemy, $kind));
    }

    /** @return array<string, mixed> */
    private static function enemy(string $key): array
    {
        return ['key' => $key] + EngineFixture::content()->enemy($key);
    }

    private function gold(): int
    {
        return (int) (self::connection()->scalar('SELECT gold FROM character_wallets WHERE character_id = ?', [$this->charId]) ?? 0);
    }

    /** @return list<string> */
    private function spells(): array
    {
        return array_map(strval(...), array_column(self::connection()->all('SELECT spell_key FROM character_spells WHERE character_id = ? ORDER BY spell_key', [$this->charId]), 'spell_key'));
    }

    public function testLevelUpUnlocksSecondAndSignature(): void
    {
        $this->character();
        self::assertSame(['frost.eissplitter'], $this->spells());
        // 100 EP → Stufe 2: zweiter Schulzauber.
        $r = $this->grant(['key' => 'test_enemy', 'reward' => ['xp' => 100, 'gold' => 0]]);
        self::assertSame(['xp' => 100, 'gold' => 0, 'levelUp' => 2, 'unlocks' => ['frost.kristallschild'], 'milestones' => [],
            'progress' => ['before' => ['level' => 1, 'xp' => 0, 'xpLevelStart' => 0, 'xpNext' => 100], 'after' => ['level' => 2, 'xp' => 100, 'xpLevelStart' => 100, 'xpNext' => 250]]], $r);
        // +200 EP → 300 ≥ 250: Stufe 3, Signaturzauber.
        $r = $this->grant(['key' => 'test_enemy', 'reward' => ['xp' => 200, 'gold' => 0]]);
        self::assertSame([3, ['frost.zorn_des_frosttitans']], [$r['levelUp'], $r['unlocks']]);
        self::assertSame(['level' => 3, 'xp' => 300], array_map('intval', (array) self::connection()->one('SELECT level, xp FROM characters WHERE id = ?', [$this->charId])));
        self::assertSame(['frost.eissplitter', 'frost.kristallschild', 'frost.zorn_des_frosttitans'], $this->spells());
        // Kein Aufstieg: levelUp null, keine Freischaltung; Sprung über zwei Stufen schaltet beide frei.
        $r = $this->grant(['key' => 'test_enemy', 'reward' => ['xp' => 10, 'gold' => 0]]);
        self::assertSame([null, []], [$r['levelUp'], $r['unlocks']]);
        self::assertSame(['frost.zorn_des_frosttitans'], json_decode((string) self::connection()->scalar(
            'SELECT unlocks FROM combat_rewards WHERE character_id = ? ORDER BY created_at, combat_id LIMIT 1 OFFSET 1', [$this->charId])));
        self::assertSame(3, RewardService::levelFor(449));
        self::assertSame(4, RewardService::levelFor(450));
    }

    public function testLevelJumpUnlocksBoth(): void
    {
        $this->character('inferno');
        $r = $this->grant(['key' => 'test_enemy', 'reward' => ['xp' => 260, 'gold' => 0]]);
        self::assertSame(3, $r['levelUp']);
        self::assertSame(['inferno.flammensturm', 'inferno.ruf_des_feuerwyrms'], $r['unlocks']);
    }

    public function testGoldOnlyWithLedgerRow(): void
    {
        $this->character();
        $session = $this->session();
        $r = $this->grant(self::enemy('enchanted_broom'), 'pve', $session);
        self::assertSame([30, 6], [$r['xp'], $r['gold']]);
        self::assertSame(6, $this->gold());
        $ledger = self::connection()->all('SELECT delta, reason, ref FROM character_wallet_ledger WHERE character_id = ?', [$this->charId]);
        self::assertSame([['delta' => 6, 'reason' => 'combat_victory', 'ref' => 'combat:' . $session[1]]], array_map(
            static fn (array $l): array => ['delta' => (int) $l['delta'], 'reason' => $l['reason'], 'ref' => $l['ref']], $ledger));
        // Zweiter Aufruf für denselben Kampf: nichts, alreadyDone.
        $again = $this->grant(self::enemy('enchanted_broom'), 'pve', $session);
        self::assertTrue($again['alreadyDone'] ?? false);
        self::assertSame([0, 0], [$again['xp'], $again['gold']]);
        self::assertSame(6, $this->gold());
        self::assertSame(30, (int) self::connection()->scalar('SELECT xp FROM characters WHERE id = ?', [$this->charId]));
        self::assertSame(1, (int) self::connection()->scalar('SELECT COUNT(*) FROM combat_rewards'));
        // Summe des Journals = Guthaben.
        self::assertSame($this->gold(), (int) self::connection()->scalar('SELECT SUM(delta) FROM character_wallet_ledger WHERE character_id = ?', [$this->charId]));
    }

    public function testDummyRepeatSymbolicXp(): void
    {
        $this->character();
        $dummy = self::enemy('training_dummy');
        $dummy['reward'] = ['xp' => 50, 'gold' => 9]; // auch mit höheren Inhaltswerten bleibt es symbolisch
        for ($i = 0; $i < 3; $i++) {
            $r = $this->grant($dummy);
            self::assertSame([2, 0], [$r['xp'], $r['gold']]);
        }
        self::assertSame(6, (int) self::connection()->scalar('SELECT xp FROM characters WHERE id = ?', [$this->charId]));
        self::assertSame(0, (int) self::connection()->scalar('SELECT COUNT(*) FROM character_wallet_ledger'));
        self::assertSame(0, $this->gold());
        self::assertSame(3, (int) self::connection()->scalar('SELECT COUNT(*) FROM combat_rewards WHERE gold = 0 AND xp = 2'));
    }

    public function testBossFirstWinMilestoneOnceThenNormalReward(): void
    {
        $this->character();
        $boss = self::enemy('forgotten_guardian');
        $first = $this->grant($boss, 'boss');
        self::assertSame([200, 60, [RewardService::BOSS_MILESTONE]], [$first['xp'], $first['gold'], $first['milestones']]);
        self::assertSame(1, (int) self::connection()->scalar("SELECT COUNT(*) FROM character_flags WHERE character_id = ? AND flag_key = 'guardian_defeated'", [$this->charId]));
        $second = $this->grant($boss, 'boss');
        self::assertSame([200, 60, []], [$second['xp'], $second['gold'], $second['milestones']]);
        self::assertSame(1, (int) self::connection()->scalar('SELECT COUNT(*) FROM character_milestones WHERE character_id = ? AND milestone_key = ?', [$this->charId, RewardService::BOSS_MILESTONE]));
        self::assertSame(120, $this->gold());
        self::assertSame(2, (int) self::connection()->scalar('SELECT COUNT(*) FROM character_wallet_ledger'));
        // Ein regulärer Sieg setzt keinen Bossmeilenstein.
        self::assertSame([], $this->grant(self::enemy('rune_golem'))['milestones']);
    }

    /**
     * I-4 / Ruling 50: Die Genau-einmal-Tore nutzen ODKU + rowCount. Nachweis der rowCount-Semantik in genau dieser
     * PDO-Konfiguration (Database::connect, ohne MYSQL_ATTR_FOUND_ROWS): neu = 1, vorhanden und unverändert = 0.
     * Mit CLIENT_FOUND_ROWS wäre der zweite Wert 1 und jedes Tor ließe doppelte Belohnungen durch.
     */
    public function testOnDuplicateKeyRowCountSemantics(): void
    {
        $this->character();
        $sql = 'INSERT INTO character_flags (character_id, flag_key, set_at) VALUES (?, ?, UTC_TIMESTAMP(3))
                ON DUPLICATE KEY UPDATE character_id = character_id';
        self::assertSame(1, self::connection()->run($sql, [$this->charId, 'odku.probe'])->rowCount());
        self::assertSame(0, self::connection()->run($sql, [$this->charId, 'odku.probe'])->rowCount());
    }

    /**
     * I-4: Anders als INSERT IGNORE stuft ODKU Fremdschlüsselfehler nicht zu Warnungen herab – ein Sieg für eine Figur,
     * die es nicht (mehr) gibt, wirft und schreibt nichts, statt still als „schon erledigt“ zu gelten.
     */
    public function testForeignKeyFailureSurfacesInsteadOfAlreadyDone(): void
    {
        $this->character();
        $svc = new RewardService(self::connection(), new Clock(), EngineFixture::content());
        [$id, $ref] = $this->session();
        foreach ([
            'grantVictory' => fn (): mixed => $svc->grantVictory(999999, $id, $ref, self::enemy('enchanted_broom'), 'pve'),
            'grantTutorial' => fn (): mixed => $svc->grantTutorial(999999, $id, $ref, self::enemy(RewardService::DUMMY_KEY)),
            'skipTutorial' => fn (): mixed => $svc->skipTutorial(999999),
        ] as $name => $call) {
            try {
                self::connection()->transaction($call);
                self::fail($name . ': Fremdschlüsselfehler erwartet');
            } catch (\PDOException $e) {
                self::assertSame(1452, (int) ($e->errorInfo[1] ?? 0), $name . ': ' . $e->getMessage());
            }
        }
        self::assertSame(0, (int) self::connection()->scalar('SELECT COUNT(*) FROM combat_rewards'));
        self::assertSame(0, (int) self::connection()->scalar('SELECT COUNT(*) FROM character_milestones'));
    }

    public function testRewardServiceOnlyReferencedByCombatService(): void
    {
        $src = ARCANTIS_ROOT . '/backend/src';
        $users = [];
        $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($src, \FilesystemIterator::SKIP_DOTS));
        foreach ($it as $file) {
            /** @var \SplFileInfo $file */
            if ($file->getExtension() !== 'php') {
                continue;
            }
            $code = (string) file_get_contents($file->getPathname());
            // Nur echte Code-Token zählen (Kommentare ausgenommen).
            foreach (\PhpToken::tokenize($code) as $token) {
                if ($token->is([T_STRING, T_NAME_QUALIFIED, T_NAME_FULLY_QUALIFIED]) && str_ends_with($token->text, 'RewardService')) {
                    $users[] = substr($file->getPathname(), strlen($src) + 1);
                    break;
                }
            }
        }
        sort($users);
        self::assertSame(['Domain/Combat/CombatService.php', 'Domain/Combat/RewardService.php'], $users);
        // Und CombatService ist die einzige Klasse, die ihn als Eigenschaft hält.
        $holders = [];
        foreach ((new \ReflectionClass(\Arcantis\Domain\Combat\CombatService::class))->getProperties() as $p) {
            if ((string) $p->getType() === RewardService::class) {
                $holders[] = $p->getName();
            }
        }
        self::assertSame(['rewards'], $holders);
    }
}
