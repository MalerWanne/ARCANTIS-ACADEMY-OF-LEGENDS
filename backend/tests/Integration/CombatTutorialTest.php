<?php

declare(strict_types=1);

namespace Arcantis\Tests\Integration;

use Arcantis\Domain\Combat\CombatService;
use Arcantis\Domain\Combat\Engine\DeckBuilder;
use Arcantis\Domain\Combat\Engine\TutorialScript;
use Arcantis\Domain\Combat\RewardService;
use Arcantis\Domain\World\ContentRepository;
use Arcantis\Kernel\HttpException;
use Arcantis\Tests\Support\EngineFixture;
use Arcantis\Tests\Support\FakeClock;

/**
 * Kampftutorial serverseitig (M3-B Task 8, Spec 9.3, 14.3, 14.8) gegen die echte Datenbank: Voraussetzungen,
 * Lehrablauf Schritt 1–9 für alle Schulen mit Zufallsseeds (festes Lehrdeck), Erstsieg mit Meilenstein und drei Freischaltungen, Wiederholung ohne
 * Belohnung, Überspringen, Fluchtverbot, EP-Bemessung bis Stufe 3 und parallele Siege (zwei Prozesse).
 */
final class CombatTutorialTest extends DbTestCase
{
    private const APPEARANCE = ['body' => 'average', 'skin' => 's3', 'face' => 'soft', 'eyes' => 'bright', 'eyeColor' => 'green',
        'hair' => 'tousled', 'hairColor' => 'copper', 'outfit' => 'novice', 'robeColor' => 'arcane'];
    /** Beliebiger Testseed für Tests, die nur einen Kampf brauchen (das Lehrdeck ist ohnehin fest, Ruling 25). */
    private const SEED = '5eed0008';
    /** Anzahl Zufallsseeds je Schule im Lehrablauf-Test. */
    private const PATH_SEEDS = 5;

    /** Charakternamen sind eindeutig: je angelegter Figur ein anderer Vorname. */
    private const NAMES = ['Talin', 'Mira', 'Ilva', 'Doran', 'Fenna', 'Joris', 'Kaela', 'Lio', 'Nerys', 'Oren', 'Pia', 'Ruvan'];

    private FakeClock $clock;
    private int $players = 0;
    private int $accountId = 0;
    private int $charId = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = new FakeClock();
        $this->app = $this->makeApp($this->clock);
    }

    // ------------------------------------------------------------------ Hilfen

    private function player(string $school = 'frost', bool $riddle = true, string $map = 'arcantis.arena', string $email = 'lehrling@arcantis.test'): void
    {
        self::connection()->run('DELETE FROM rate_limits'); // mehrere Konten je Test (Registrierung: 5 je Stunde und IP)
        $res = $this->request('POST', '/api/v1/auth/register', ['email' => $email, 'password' => 'sternenstaub42', 'acceptTerms' => true]);
        $sid = self::sessionCookie($res);
        $res = $this->request('POST', '/api/v1/characters', ['name' => $this->uniqueName(), 'school' => $school, 'appearance' => self::APPEARANCE], ['arc_sid' => $sid]);
        $this->charId = (int) self::body($res)['data']['character']['id'];
        $this->accountId = (int) self::connection()->scalar('SELECT account_id FROM characters WHERE id = ?', [$this->charId]);
        self::assertSame(200, $this->request('POST', '/api/v1/characters/' . $this->charId . '/select', [], ['arc_sid' => $sid])->status);
        self::assertSame(200, $this->request('POST', '/api/v1/world/arrival-complete', [], ['arc_sid' => $sid])->status);
        self::assertSame(200, $this->request('GET', '/api/v1/world/state', null, ['arc_sid' => $sid])->status);
        self::connection()->run('UPDATE character_positions SET map_key = ?, x = 7.5, y = 6.5 WHERE character_id = ?', [$map, $this->charId]);
        self::connection()->run('UPDATE characters SET map_key = ? WHERE id = ?', [$map, $this->charId]);
        if ($riddle) {
            self::connection()->run("INSERT INTO character_flags (character_id, flag_key, set_at) VALUES (?, 'riddle_solved', UTC_TIMESTAMP(3))", [$this->charId]);
        }
    }

    private function uniqueName(): string
    {
        $i = $this->players++;
        $n = count(self::NAMES);
        return self::NAMES[$i % $n] . ' ' . self::NAMES[intdiv($i, $n) % $n]; // eindeutig für bis zu 144 Figuren, ≤ 16 Zeichen
    }

    private function service(): CombatService
    {
        return new CombatService(self::connection(), $this->clock, $this->app->crypto, new ContentRepository(), $this->app->world,
            EngineFixture::content(), true);
    }

    private static function key(): string
    {
        $b = random_bytes(16);
        $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
        $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
    }

    /** @return array<string, mixed> */
    private function startTutorial(string $seed = self::SEED): array
    {
        $res = $this->service()->startTutorial($this->accountId, self::key(), $seed);
        self::assertSame(201, $res['status'], json_encode($res['body'], JSON_THROW_ON_ERROR));
        return $res['body'];
    }

    /**
     * @param array<string, mixed> $view
     * @param array<string, mixed> $action
     * @return array{status: int, body: array<string, mixed>}
     */
    private function act(array $view, array $action): array
    {
        return $this->service()->action($this->accountId, (string) $view['combatRef'], (int) $view['round'], (int) $view['stateVersion'], $action, self::key());
    }

    /** @param array<string, mixed> $view */
    private static function card(array $view, string $spell): ?string
    {
        foreach ($view['you']['hand'] as $c) {
            if ($c['spell'] === $spell) {
                return (string) $c['id'];
            }
        }
        return null;
    }

    /** @param array<string, mixed> $view */
    private static function dummy(array $view): array
    {
        foreach ($view['participants'] as $p) {
            if ($p['slot'] === 1) {
                return $p;
            }
        }
        self::fail('Puppe fehlt');
    }

    /** @param list<array<string, mixed>> $events @return list<array<string, mixed>> */
    private static function ofType(array $events, string $type): array
    {
        return array_values(array_filter($events, static fn (array $e): bool => $e['type'] === $type));
    }

    /** LP der Puppe im gespeicherten Zustand setzen (Testaufbau für einen schnellen Sieg). */
    private function setDummyHp(int $hp): void
    {
        $row = (array) self::connection()->one('SELECT id, state FROM combat_sessions ORDER BY id DESC LIMIT 1');
        $state = json_decode((string) $row['state'], true);
        foreach ($state['participants'] as $k => $p) {
            if ($p['slot'] === 1) {
                $state['participants'][$k]['hp'] = $hp;
            }
        }
        self::connection()->run('UPDATE combat_sessions SET state = ? WHERE id = ?', [json_encode($state), $row['id']]);
    }

    /**
     * Startet ein Tutorial, setzt die Puppe auf 1 LP und gewinnt mit dem eigenen Grundzauber.
     * @return array{status: int, body: array<string, mixed>}
     */
    private function quickWin(string $basic = 'frost.eissplitter'): array
    {
        $view = $this->startTutorial();
        $this->setDummyHp(1);
        $card = self::card($view, $basic);
        for ($i = 0; $card === null && $i < 5; $i++) {
            $view = $this->act($view, ['action' => 'pass'])['body'];
            $card = self::card($view, $basic);
        }
        self::assertNotNull($card, 'Grundzauber nicht auf der Hand');
        $res = $this->act($view, ['action' => 'cast', 'cardInstance' => $card, 'targetSlot' => 1]);
        self::assertSame(200, $res['status'], json_encode($res['body'], JSON_THROW_ON_ERROR));
        self::assertSame('victory', $res['body']['status']);
        return $res;
    }

    /** @return list<string> */
    private function spells(): array
    {
        return array_map(strval(...), array_column(self::connection()->all('SELECT spell_key FROM character_spells WHERE character_id = ? ORDER BY spell_key', [$this->charId]), 'spell_key'));
    }

    private function rows(string $table, string $where = '1 = 1'): int
    {
        return (int) self::connection()->scalar("SELECT COUNT(*) FROM {$table} WHERE {$where}");
    }

    /** @return array{xp: int, level: int} */
    private function progress(): array
    {
        $row = (array) self::connection()->one('SELECT xp, level FROM characters WHERE id = ?', [$this->charId]);
        return ['xp' => (int) $row['xp'], 'level' => (int) $row['level']];
    }

    private function hasFlag(string $flag): bool
    {
        return self::connection()->scalar('SELECT 1 FROM character_flags WHERE character_id = ? AND flag_key = ?', [$this->charId, $flag]) !== null;
    }

    private static function expectHttp(int $status, string $code, callable $fn): void
    {
        try {
            $fn();
            self::fail("HTTP {$status} {$code} erwartet");
        } catch (HttpException $e) {
            self::assertSame([$status, $code], [$e->status, $e->errorCode]);
        }
    }

    /** @return array{xp: int, gold: int} */
    private static function tutorialReward(): array
    {
        $reward = EngineFixture::content()->enemy(RewardService::DUMMY_KEY)['tutorialReward'] ?? null;
        self::assertIsArray($reward);
        return ['xp' => (int) $reward['xp'], 'gold' => (int) $reward['gold']];
    }

    // ------------------------------------------------------------------ Tests

    public function testTutorialRequiresRiddleSolved(): void
    {
        $this->player('frost', false);
        self::expectHttp(403, 'locked', fn () => $this->service()->startTutorial($this->accountId, self::key(), self::SEED));
        self::assertSame(0, $this->rows('combat_sessions'));

        self::connection()->run("INSERT INTO character_flags (character_id, flag_key, set_at) VALUES (?, 'riddle_solved', UTC_TIMESTAMP(3))", [$this->charId]);
        self::connection()->run("UPDATE character_positions SET map_key = 'arcantis.plaza' WHERE character_id = ?", [$this->charId]);
        self::connection()->run("UPDATE characters SET map_key = 'arcantis.plaza' WHERE id = ?", [$this->charId]);
        self::expectHttp(409, 'wrong_map', fn () => $this->service()->startTutorial($this->accountId, self::key(), self::SEED));
        self::assertSame('idle', self::connection()->scalar('SELECT status FROM character_combat_state WHERE character_id = ?', [$this->charId]) ?? 'idle');

        self::connection()->run("UPDATE character_positions SET map_key = 'arcantis.arena' WHERE character_id = ?", [$this->charId]);
        self::connection()->run("UPDATE characters SET map_key = 'arcantis.arena' WHERE id = ?", [$this->charId]);
        $key = self::key();
        $res = $this->service()->startTutorial($this->accountId, $key, self::SEED);
        self::assertSame(201, $res['status']);
        $view = $res['body'];
        $row = (array) self::connection()->one('SELECT * FROM combat_sessions');
        self::assertSame(['tutorial', null, 'active'], [$row['kind'], $row['spawn_key'], $row['status']]);
        self::assertSame('tutorial', $view['kind']);
        self::assertSame('training_dummy', self::dummy($view)['enemyKey']);
        // Lehrdeck: Grundzauber, Kristallschild, Lebensfunke, Signatur (Leihkarte, 1×).
        $state = json_decode((string) $row['state'], true);
        $player = array_values(array_filter($state['participants'], static fn (array $p): bool => $p['slot'] === 0))[0];
        $cards = array_column([...$player['hand'], ...$player['deck'], ...$player['discard']], 'spell');
        // Fest und ungemischt (Ruling 25): Starthand + Ziehstapel = Lehrreihenfolge.
        self::assertSame(DeckBuilder::tutorialDeck('frost', EngineFixture::content()), $cards);
        self::assertSame(1, count(array_keys($cards, 'frost.zorn_des_frosttitans', true)));
        // Die Leihkarte wird NICHT freigeschaltet.
        self::assertSame(['frost.eissplitter'], $this->spells());

        // combat_id gesetzt → GET state zeigt den Kampf.
        self::assertSame((int) $row['id'], (int) self::connection()->scalar('SELECT combat_id FROM character_combat_state WHERE character_id = ?', [$this->charId]));
        $get = $this->service()->state($this->accountId, 0);
        self::assertTrue($get['inCombat']);
        self::assertSame($row['ref'], $get['combatRef']);
        self::assertSame('tutorial', $get['kind']);

        // Idempotenz: gleicher Schlüssel → gleiche Antwort, keine zweite Sitzung; anderer Inhalt → 422.
        self::assertSame($res, $this->service()->startTutorial($this->accountId, $key, self::SEED));
        self::assertSame(1, $this->rows('combat_sessions'));
        self::expectHttp(422, 'idempotency_conflict', fn () => $this->service()->startTutorial($this->accountId, $key, 'abc'));
        // Neuer Schlüssel während des Kampfes → in_combat.
        self::expectHttp(409, 'in_combat', fn () => $this->service()->startTutorial($this->accountId, self::key(), self::SEED));
    }

    /**
     * Lehrablauf Spec 9.3 als Aktionsfolge für ALLE acht Schulen mit je PATH_SEEDS Zufallsseeds, ohne Kartentausch:
     * 1–4 Karte wählen, Ziel wählen, Essenz verstehen, angreifen (Runde 1–2); Runde 3 kündigt die Puppe den
     * Wuchtschlag an; 5 Schützen (Kristallschild, Runde 4); 6 Heilen (Lebensfunke, Runde 5); 7 Essenz ansparen
     * (aussetzen, bis der Signaturzauber bezahlbar ist – mehrere Runden, Ruling 27); 8 Signaturzauber; 9 Sieg.
     * Jede Lehrkarte muss in ihrem Schritt auf der Hand liegen (festes Lehrdeck, Ruling 25).
     */
    public function testTutorialWinnableWithScriptedPath(): void
    {
        $content = EngineFixture::content();
        $basics = [];
        $signatures = [];
        foreach ($content->spells() as $key => $spell) {
            if ($spell['unlock'] === 'level1') {
                $basics[$spell['school']] ??= $key;
            }
            if (in_array('signature', $spell['tags'], true)) {
                $signatures[$spell['school']] = $key;
            }
        }
        $target = static fn (string $spell): int => $content->spell($spell)['target'] === 'enemy' ? 1 : 0;
        foreach ($basics as $school => $basic) {
            for ($n = 0; $n < self::PATH_SEEDS; $n++) {
                $seed = bin2hex(random_bytes(8));
                $label = $school . ' seed ' . $seed;
                $this->player($school, true, 'arcantis.arena', 'pfad-' . $school . $n . '@arcantis.test');
                $view = $this->startTutorial($seed);
                $signature = $signatures[$school];
                $sigCost = $content->spell($signature)['cost'];
                $cast = function (array $view, string $spell, string $step) use ($target, $label): array {
                    $card = self::card($view, $spell);
                    self::assertNotNull($card, "{$label}: {$spell} fehlt in Schritt {$step}");
                    $res = $this->act($view, ['action' => 'cast', 'cardInstance' => $card, 'targetSlot' => $target($spell)]);
                    self::assertSame(200, $res['status'], $label . ' ' . json_encode($res['body']['error'] ?? null));
                    return $res['body'];
                };

                // Schritt 1–4: Grundzauber auf die Puppe; Essenz 3 → 3 (Kosten 1, +1 in der neuen Runde).
                self::assertSame(3, $view['you']['essence'], $label);
                $view = $cast($view, $basic, '1-4');
                self::assertNotEmpty(self::casts($view, $basic), $label . ': Angriff (Treffer oder Fehlschlag)');
                self::assertSame(3, $view['you']['essence'], $label);
                $view = $cast($view, $basic, '4');
                self::assertNotEmpty(self::casts($view, TutorialScript::TAP), $label . ': Polsterstoß in Runde 2');

                // Runde 3: Ankündigung des Wuchtschlags für Runde 4.
                $view = $this->act($view, ['action' => 'pass'])['body'];
                $announce = self::ofType($view['events'], 'announce');
                self::assertCount(1, $announce, $label);
                self::assertSame([TutorialScript::STRIKE, 4], [$announce[0]['payload']['spell'], $announce[0]['payload']['round']], $label);

                // Schritt 5: Schützen – der Schild fängt den Wuchtschlag (30) ab.
                $hpBefore = $view['you']['hp'];
                $view = $cast($view, 'frost.kristallschild', '5');
                self::assertCount(1, self::casts($view, TutorialScript::STRIKE), $label . ': Wuchtschlag in Runde 4');
                self::assertNotEmpty(self::ofType($view['events'], 'absorb'), $label . ': Schild absorbiert');
                self::assertGreaterThan($hpBefore - 30, $view['you']['hp'], $label);

                // Schritt 6: Heilen.
                $view = $cast($view, 'nature.lebensfunke', '6');
                self::assertNotEmpty(self::casts($view, 'nature.lebensfunke'), $label);

                // Schritt 7: Essenz ansparen; die Signatur liegt die ganze Zeit auf der Hand.
                $saved = 0;
                while ($view['you']['essence'] < $sigCost['essence'] && $saved < 10) {
                    self::assertNotNull(self::card($view, $signature), $label . ': Signatur auf der Hand');
                    $view = $this->act($view, ['action' => 'pass'])['body'];
                    $saved++;
                }
                self::assertGreaterThanOrEqual(1, $saved, $label);
                self::assertGreaterThanOrEqual($sigCost['essence'], $view['you']['essence'], $label);
                self::assertGreaterThanOrEqual($sigCost['mana'], $view['you']['mana'], $label);
                self::assertSame('active', $view['status'], $label . ': die Puppe steht bis zum Signaturzauber');
                self::assertGreaterThan(0, self::dummy($view)['hp'], $label);

                // Schritt 8: Signaturzauber.
                $view = $cast($view, $signature, '8');
                self::assertNotEmpty(self::casts($view, $signature), $label);

                // Schritt 9: Sieg – bezahlbare Lehrkarten spielen (Schaden zuerst), bis die Puppe fällt.
                for ($i = 0; $i < 30 && $view['status'] === 'active'; $i++) {
                    $action = ['action' => 'pass'];
                    foreach ([$signature, $basic, 'nature.lebensfunke', 'frost.kristallschild'] as $spell) {
                        $card = self::card($view, $spell);
                        $cost = $content->spell($spell)['cost'];
                        if ($card !== null && $cost['essence'] <= $view['you']['essence'] && $cost['mana'] <= $view['you']['mana']) {
                            $action = ['action' => 'cast', 'cardInstance' => $card, 'targetSlot' => $target($spell)];
                            break;
                        }
                    }
                    $view = $this->act($view, $action)['body'];
                }
                self::assertSame('victory', $view['status'], $label);
                self::assertSame(self::tutorialReward()['xp'], $view['rewards']['xp'], $label);
                self::assertSame('idle', self::connection()->scalar('SELECT status FROM character_combat_state WHERE character_id = ?', [$this->charId]), $label);
            }
        }
    }

    /**
     * Zauber-Ereignisse eines Zaubers in der Antwort.
     * @param array<string, mixed> $view
     * @return list<array<string, mixed>>
     */
    private static function casts(array $view, string $spell): array
    {
        return array_values(array_filter(self::ofType($view['events'], 'cast'), static fn (array $e): bool => ($e['payload']['spell'] ?? null) === $spell));
    }

    public function testTutorialFirstWinUnlocksThreeCardsAndMilestone(): void
    {
        $this->player();
        $reward = self::tutorialReward();
        $res = $this->quickWin();
        $rewards = $res['body']['rewards'];
        $expected = ['frost.kristallschild', 'nature.lebensfunke', 'tempest.blitzschlag'];
        $unlocks = $rewards['unlocks'];
        sort($unlocks);
        self::assertSame($expected, $unlocks);
        self::assertSame(['tutorial.combat'], $rewards['milestones']);
        self::assertSame([$reward['xp'], $reward['gold']], [$rewards['xp'], $rewards['gold']]);
        self::assertSame(['frost.eissplitter', ...$expected], $this->spells());
        self::assertSame('victory', self::connection()->scalar("SELECT source FROM character_milestones WHERE character_id = ? AND milestone_key = 'tutorial.combat'", [$this->charId]));
        self::assertTrue($this->hasFlag('tutorial.combat_done'));
        self::assertSame(1, $this->rows('combat_rewards'));
        self::assertSame($reward['xp'], $this->progress()['xp']);
        self::assertSame(1, $this->rows('character_wallet_ledger', "reason = 'tutorial_victory'"));
        self::assertSame($reward['gold'], (int) self::connection()->scalar('SELECT gold FROM character_wallets WHERE character_id = ?', [$this->charId]));
        // Zurück in der Welt, keine Abklingzeit.
        self::assertSame('idle', self::connection()->scalar('SELECT status FROM character_combat_state WHERE character_id = ?', [$this->charId]));
        self::assertSame(0, $this->rows('character_spawn_cooldowns'));
    }

    public function testTutorialRepeatNoReward(): void
    {
        $this->player();
        $this->quickWin();
        $after = $this->progress();
        $spells = $this->spells();

        $res = $this->quickWin();
        self::assertSame(['alreadyDone' => true], $res['body']['rewards']);
        self::assertSame(1, $this->rows('combat_rewards'));
        self::assertSame(2, $this->rows('combat_sessions', "status = 'victory'"));
        self::assertSame($after, $this->progress());
        self::assertSame($spells, $this->spells());
        self::assertSame(1, $this->rows('character_wallet_ledger'));
        self::assertSame(1, $this->rows('character_milestones'));
        self::assertSame('victory', self::connection()->scalar('SELECT source FROM character_milestones WHERE character_id = ?', [$this->charId]));
    }

    public function testSkipGivesCardsNoXpOnce(): void
    {
        $this->player();
        $key = self::key();
        $res = $this->service()->skipTutorial($this->accountId, $key);
        self::assertSame(200, $res['status']);
        $unlocks = $res['body']['unlocks'];
        sort($unlocks);
        self::assertSame(['frost.kristallschild', 'nature.lebensfunke', 'tempest.blitzschlag'], $unlocks);
        self::assertSame(['skipped' => true, 'milestone' => 'tutorial.combat', 'xp' => 0], array_intersect_key($res['body'], ['skipped' => 1, 'milestone' => 1, 'xp' => 1]));
        self::assertSame('skip', self::connection()->scalar('SELECT source FROM character_milestones WHERE character_id = ?', [$this->charId]));
        self::assertTrue($this->hasFlag('tutorial.combat_done'));
        self::assertSame(['xp' => 0, 'level' => 1], $this->progress());
        self::assertSame(0, $this->rows('combat_rewards'));
        self::assertSame(0, $this->rows('character_wallet_ledger'));

        // Wiederholung mit demselben Schlüssel → gespeicherte Antwort; anderer Endpunkt mit dem Schlüssel → 422.
        self::assertSame($res, $this->service()->skipTutorial($this->accountId, $key));
        self::expectHttp(422, 'idempotency_conflict', fn () => $this->service()->startTutorial($this->accountId, $key, self::SEED));
        // Neuer Schlüssel → bereits erledigt.
        self::expectHttp(409, 'already_done', fn () => $this->service()->skipTutorial($this->accountId, self::key()));

        // Das Tutorial bleibt spielbar, gibt aber nichts mehr.
        $win = $this->quickWin();
        self::assertSame(['alreadyDone' => true], $win['body']['rewards']);
        self::assertSame(['xp' => 0, 'level' => 1], $this->progress());
        self::assertSame(0, $this->rows('combat_rewards'));
        self::assertSame('skip', self::connection()->scalar('SELECT source FROM character_milestones WHERE character_id = ?', [$this->charId]));
    }

    /** Ruling 26: Überspringen während des laufenden Tutorialkampfs → 409 in_combat, nichts geschrieben. */
    public function testSkipDuringTutorialFightIs409(): void
    {
        $this->player();
        $this->startTutorial();
        self::expectHttp(409, 'in_combat', fn () => $this->service()->skipTutorial($this->accountId, self::key()));
        self::assertSame(0, $this->rows('character_milestones'));
        self::assertSame(['frost.eissplitter'], $this->spells());
        self::assertFalse($this->hasFlag('tutorial.combat_done'));
        self::assertSame(0, $this->rows('combat_idempotency', "endpoint = 'combat.tutorial.skip'"));
        // Nach dem Kampf ist Überspringen wieder möglich – hier schon erledigt durch den Sieg.
        $this->setDummyHp(1);
        $view = $this->service()->state($this->accountId, 0);
        $card = self::card($view, 'frost.eissplitter');
        self::assertNotNull($card);
        self::assertSame('victory', $this->act($view, ['action' => 'cast', 'cardInstance' => $card, 'targetSlot' => 1])['body']['status']);
        self::expectHttp(409, 'already_done', fn () => $this->service()->skipTutorial($this->accountId, self::key()));
    }

    public function testSkipAfterWinIs409(): void
    {
        $this->player();
        $this->quickWin();
        $before = [$this->progress(), $this->spells()];
        self::expectHttp(409, 'already_done', fn () => $this->service()->skipTutorial($this->accountId, self::key()));
        self::assertSame($before, [$this->progress(), $this->spells()]);
        self::assertSame('victory', self::connection()->scalar('SELECT source FROM character_milestones WHERE character_id = ?', [$this->charId]));
    }

    public function testTutorialFleeForbidden(): void
    {
        $this->player();
        $view = $this->startTutorial();
        $res = $this->service()->flee($this->accountId, (string) $view['combatRef'], (int) $view['stateVersion'], self::key());
        self::assertSame(409, $res['status']);
        self::assertSame('flee_forbidden', $res['body']['error']['code']);
        self::assertSame('active', $res['body']['state']['status']);
        self::assertSame('in_combat', self::connection()->scalar('SELECT status FROM character_combat_state WHERE character_id = ?', [$this->charId]));
    }

    /** Freischaltungen je Schule (Spec 14.3): Kristallschild, Lebensfunke, Grundzauber der Partnerschule – idempotent. */
    public function testUnlockSetPerSchoolIncludesPartnerBasic(): void
    {
        $expected = [
            'inferno' => ['frost.kristallschild', 'inferno.glutfunke', 'nature.lebensfunke'],
            'nature' => ['frost.kristallschild', 'inferno.glutfunke', 'nature.lebensfunke'],
            'frost' => ['frost.eissplitter', 'frost.kristallschild', 'nature.lebensfunke', 'tempest.blitzschlag'],
            'tempest' => ['frost.eissplitter', 'frost.kristallschild', 'nature.lebensfunke', 'tempest.blitzschlag'],
            'umbra' => ['celestial.lichtstrahl', 'frost.kristallschild', 'nature.lebensfunke', 'umbra.schattenklinge'],
            'celestial' => ['celestial.lichtstrahl', 'frost.kristallschild', 'nature.lebensfunke', 'umbra.schattenklinge'],
            'astral' => ['astral.sternenfunke', 'chronos.zeitimpuls', 'frost.kristallschild', 'nature.lebensfunke'],
            'chronos' => ['astral.sternenfunke', 'chronos.zeitimpuls', 'frost.kristallschild', 'nature.lebensfunke'],
        ];
        foreach ($expected as $school => $spells) {
            $this->player($school, true, 'arcantis.arena', $school . '@arcantis.test');
            self::assertSame(200, $this->service()->skipTutorial($this->accountId, self::key())['status']);
            self::assertSame($spells, $this->spells(), $school);
        }
    }

    /**
     * EP-Bemessung: Tutorialsieg + Siege gegen reguläre Gegner der Gebietsstufe (Gegnerstufe = aktuelle Charakterstufe,
     * ohne Trainingspuppe, Boss, Beschwörung). Über ALLE Reihenfolgen: Stufe 3 (250 EP) nach 5 bis 6 Siegen, nie nach 4.
     * Danach eine schnellste und eine langsamste Reihenfolge durch den echten RewardService.
     */
    public function testXpPacingReachesLevel3AfterTutorialPlus5To6Fights(): void
    {
        $content = EngineFixture::content();
        $byLevel = [];
        foreach ($content->enemies() as $key => $e) {
            if ($e['kind'] === 'pve' && $key !== RewardService::DUMMY_KEY) {
                $byLevel[$e['level']][$key] = $e['reward']['xp'];
            }
        }
        $tutorialXp = self::tutorialReward()['xp'];
        $threshold = 250;
        self::assertSame(3, RewardService::levelFor($threshold));
        self::assertSame(2, RewardService::levelFor($threshold - 1));
        $counts = [];
        $explore = function (int $xp, int $fights, array $path) use (&$explore, &$counts, $byLevel, $threshold): void {
            if ($xp >= $threshold) {
                $counts[$fights][] = $path;
                return;
            }
            foreach ($byLevel[RewardService::levelFor($xp)] ?? [] as $key => $gain) {
                $explore($xp + $gain, $fights + 1, [...$path, $key]);
            }
        };
        $explore($tutorialXp, 0, []);
        ksort($counts);
        self::assertSame([5, 6], array_keys($counts), 'Siege bis Stufe 3 über alle Reihenfolgen');
        // Kein Pfad erreicht Stufe 3 nach 4 Siegen (implizit oben); die beste Reihenfolge nach 4 Siegen bleibt darunter.
        $fast = $counts[5][0];
        $slow = $counts[6][0];

        foreach ([$fast, $slow] as $n => $path) {
            $this->player('frost', true, 'arcantis.arena', 'pacing' . $n . '@arcantis.test');
            $svc = new RewardService(self::connection(), $this->clock, $content);
            $session = function (string $kind): array {
                $ref = self::key();
                self::connection()->run(
                    "INSERT INTO combat_sessions (ref, kind, arena, status, phase, seed_enc, rules_version, content_hash, state, created_at, updated_at)
                     VALUES (?, ?, 'test', 'victory', 'VICTORY', 'x', 1, ?, '{}', UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))",
                    [$ref, $kind, str_repeat('0', 64)],
                );
                return [(int) self::connection()->scalar('SELECT id FROM combat_sessions WHERE ref = ?', [$ref]), $ref];
            };
            self::connection()->transaction(function () use ($svc, $session, $content): void {
                [$id, $ref] = $session('tutorial');
                $svc->grantTutorial($this->charId, $id, $ref, ['key' => RewardService::DUMMY_KEY] + $content->enemy(RewardService::DUMMY_KEY));
            });
            foreach ($path as $i => $enemyKey) {
                self::connection()->transaction(function () use ($svc, $session, $content, $enemyKey): void {
                    [$id, $ref] = $session('pve');
                    $svc->grantVictory($this->charId, $id, $ref, ['key' => $enemyKey] + $content->enemy($enemyKey), 'pve');
                });
                $level = $this->progress()['level'];
                if ($i + 1 <= 4) {
                    self::assertLessThan(3, $level, 'nach Tutorial + ' . ($i + 1));
                }
            }
            self::assertSame(3, $this->progress()['level'], 'Pfad ' . implode(',', $path));
        }
    }

    /**
     * Spec 14.8: parallel ausgelöste Tutorialsiege (zwei eigene PHP-Prozesse mit eigener Datenbankverbindung) –
     * a) zwei Abschlüsse verschiedener Tutorialkämpfe gleichzeitig (RewardService direkt, ohne Kampfsperre),
     * b) Siegaktion und Überspringen gleichzeitig über den Kampfdienst. Je Rennen genau ein Meilenstein, höchstens eine
     * Belohnungszeile, EP genau einmal.
     */
    public function testParallelTutorialWinsGrantOnce(): void
    {
        $reward = self::tutorialReward();
        for ($rep = 0; $rep < 4; $rep++) {
            // a) zwei Siege, zwei Sitzungen, gleichzeitige Belohnung.
            $this->player('frost', true, 'arcantis.arena', 'parallel-a' . $rep . '@arcantis.test');
            $jobs = [];
            foreach ([1, 2] as $n) {
                $ref = self::key();
                self::connection()->run(
                    "INSERT INTO combat_sessions (ref, kind, arena, status, phase, seed_enc, rules_version, content_hash, state, created_at, updated_at)
                     VALUES (?, 'tutorial', 'test', 'victory', 'VICTORY', 'x', 1, ?, '{}', UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))",
                    [$ref, str_repeat('0', 64)],
                );
                $jobs[] = ['tutorial_grant', ['character' => $this->charId, 'combat' => (int) self::connection()->scalar('SELECT id FROM combat_sessions WHERE ref = ?', [$ref]), 'ref' => $ref]];
            }
            $results = $this->race($jobs);
            $done = array_map(static fn (array $r): bool => (bool) ($r['body']['alreadyDone'] ?? false), $results);
            sort($done);
            self::assertSame([false, true], $done, json_encode($results, JSON_THROW_ON_ERROR));
            $this->assertGrantedOnce($reward['xp'], 'victory');

            // b) Siegaktion und Überspringen gleichzeitig: Überspringen ist während des Kampfes verboten (Ruling 26) –
            //    409 in_combat (Kampf läuft noch) oder 409 already_done (nach dem Sieg); der Sieg belohnt genau einmal.
            $this->player('frost', true, 'arcantis.arena', 'parallel-b' . $rep . '@arcantis.test');
            $view = $this->startTutorial();
            $this->setDummyHp(1);
            $card = self::card($view, 'frost.eissplitter');
            self::assertNotNull($card);
            [$action, $skip] = $this->race([
                ['tutorial_action', ['ref' => $view['combatRef'], 'round' => $view['round'], 'version' => $view['stateVersion'], 'card' => $card, 'key' => self::key()]],
                ['tutorial_skip', ['key' => self::key(), 'offsetMs' => $rep % 2 === 0 ? 0 : 1]],
            ]);
            self::assertSame(200, $action['status'], json_encode($action, JSON_THROW_ON_ERROR));
            self::assertSame('victory', $action['body']['status']);
            self::assertSame(['tutorial.combat'], $action['body']['rewards']['milestones']);
            self::assertSame(409, $skip['status']);
            self::assertContains($skip['code'], ['in_combat', 'already_done']);
            $this->assertGrantedOnce($reward['xp'], 'victory');
        }
    }

    private function assertGrantedOnce(int $xp, string $source): void
    {
        self::assertSame(1, $this->rows('character_milestones', 'character_id = ' . $this->charId));
        self::assertSame($source, self::connection()->scalar('SELECT source FROM character_milestones WHERE character_id = ?', [$this->charId]));
        self::assertSame($source === 'victory' ? 1 : 0, $this->rows('combat_rewards', 'character_id = ' . $this->charId));
        self::assertSame($source === 'victory' ? 1 : 0, $this->rows('character_wallet_ledger', 'character_id = ' . $this->charId));
        self::assertSame($xp, $this->progress()['xp']);
        self::assertSame(['frost.eissplitter', 'frost.kristallschild', 'nature.lebensfunke', 'tempest.blitzschlag'], $this->spells());
        self::assertTrue($this->hasFlag('tutorial.combat_done'));
    }

    /**
     * Startet je Auftrag einen eigenen PHP-Prozess (tests/Concurrency/worker.php) mit eigener Verbindung und gemeinsamem
     * Startzeitpunkt (Muster aus ConcurrencyTest).
     * @param list<array{0: string, 1: array<string, mixed>}> $jobs
     * @return list<array{ok: bool, status: int, code: ?string, body: mixed, lateMs: float}>
     */
    private function race(array $jobs): array
    {
        $env = ['PATH' => (string) getenv('PATH')];
        foreach (['HOST', 'NAME', 'USER', 'PASSWORD'] as $k) {
            $env['ARCANTIS_TEST_DB_' . $k] = (string) getenv('ARCANTIS_TEST_DB_' . $k);
        }
        $base = microtime(true) + 0.2;
        $procs = [];
        foreach ($jobs as [$scenario, $params]) {
            $startAt = sprintf('%.6f', $base + (float) ($params['offsetMs'] ?? 0) / 1000);
            unset($params['offsetMs']);
            $cmd = [PHP_BINARY, dirname(__DIR__) . '/Concurrency/worker.php', $scenario, (string) $this->accountId, $startAt, (string) json_encode($params)];
            $proc = proc_open($cmd, [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, null, $env);
            self::assertIsResource($proc);
            fclose($pipes[0]);
            $procs[] = [$proc, $pipes];
        }
        $results = [];
        foreach ($procs as [$proc, $pipes]) {
            $out = (string) stream_get_contents($pipes[1]);
            $err = (string) stream_get_contents($pipes[2]);
            fclose($pipes[1]);
            fclose($pipes[2]);
            proc_close($proc);
            $decoded = json_decode(trim($out), true);
            self::assertIsArray($decoded, "Worker ohne JSON-Ausgabe:\n{$out}\n{$err}");
            self::assertNotSame(500, $decoded['status'], 'Worker-Fehler: ' . $decoded['code']);
            $results[] = $decoded;
        }
        /** @var list<array{ok: bool, status: int, code: ?string, body: mixed, lateMs: float}> $results */
        return $results;
    }
}
