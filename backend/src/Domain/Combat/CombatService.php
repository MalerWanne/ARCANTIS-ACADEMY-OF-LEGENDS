<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat;

use Arcantis\Domain\Combat\Content\CombatContent;
use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\CombatEngine;
use Arcantis\Domain\Combat\Engine\CorruptStateException;
use Arcantis\Domain\Combat\Engine\DeckBuilder;
use Arcantis\Domain\Combat\Engine\Phase;
use Arcantis\Domain\Combat\Engine\RuleViolation;
use Arcantis\Domain\World\ContentRepository;
use Arcantis\Domain\World\WorldService;
use Arcantis\Infra\Clock;
use Arcantis\Infra\Config;
use Arcantis\Infra\Crypto;
use Arcantis\Infra\Database;
use Arcantis\Infra\Logger;
use Arcantis\Kernel\HttpException;

/**
 * Serverautoritativer Kampfdienst über der reinen Engine (M3-B Task 7).
 *
 * Schreibende Methoden laufen in EINER Transaktion in fester Sperrreihenfolge:
 *   Charakter wählen → CombatLock::acquire (Kampfzeile) → IdempotencyStore::once(<Endpunkt>, …) mit der Wirkung
 *   [Position sperren (WorldService::lockPosition) → CombatRepository::lockSession (combat_sessions FOR UPDATE)
 *    → Zustand laden → abgelaufene Runden nachholen (höchstens combat.catchUpRoundsMax = 2) → Versions-/Rundenprüfung
 *    → Engine → speichern (Teilnehmer/Aktionen/Ereignisse) → bei Ergebnis CombatGate::finish + RewardService].
 * start() nutzt das Gerüst CombatGate::begin/enter (Kampfzeile → Idempotenz → Position → Sitzung anlegen → enterLocked).
 *
 * Fachliche Ablehnungen NACH dem Laden der Sitzung werden als {status, body} ZURÜCKGEGEBEN (nicht geworfen): so bleiben
 * nachgeholte Runden gespeichert (Review Focus 2) und die Ablehnung wird unter dem Idempotenz-Schlüssel wiederholt.
 * Fehlerkörper: {error: {code, message}, state: CombatView}. Erfolgskörper: CombatView.
 *
 * Beschädigter Zustand (CorruptStateException beim Laden oder in der Engine, RuleViolation event_budget o. ä.) →
 * Sitzung `aborted`, anti_cheat_events `combat_invalid` (Engine-Fehler TypeError/ValueError zusätzlich als `engineError`),
 * Charakter frei ohne Belohnung; Antwort 409 not_in_combat mit {inCombat: false, status: aborted} – nie ein 500.
 *
 * GET state() schreibt nichts und holt nichts nach (abgelaufene Frist nur als deadlinePassed).
 *
 * Anti-Cheat (Task 9, nur Meldungen in anti_cheat_events, nie Sperren; die Antwort bleibt der normale 4xx bzw. 200):
 * combat_card_not_in_hand (genannte Karte nicht auf der Hand, action/exchange), combat_version_skew (expectedVersion
 * oder round um ≥ 2 VOR dem Stand vor dem Nachholen – Werte, die der Server nie ausgegeben hat; Ruling 31),
 * combat_fast_actions (3 angenommene Rundenaktionen in Folge
 * < 150 ms nach Rundenöffnung, Serverzeit). Die Meldungen entstehen innerhalb von IdempotencyStore::once; eine
 * Wiederholung mit demselben Schlüssel liefert die gespeicherte Antwort ohne zweite Meldung.
 */
final class CombatService
{
    public const ENDPOINT_ACTION = 'combat.action';
    public const ENDPOINT_EXCHANGE = 'combat.exchange';
    public const ENDPOINT_FLEE = 'combat.flee';
    public const ENDPOINT_RESUME = 'combat.resume';
    public const ENDPOINT_TUTORIAL_START = 'combat.tutorial.start';
    public const ENDPOINT_TUTORIAL_SKIP = 'combat.tutorial.skip';
    /** Kampftutorial (Spec 9.3): Voraussetzung Flag des Bibliotheksrätsels, Ort Trainingsarena, Gegner Trainingspuppe. */
    public const TUTORIAL_REQUIRED_FLAG = 'riddle_solved';
    public const TUTORIAL_MAP = 'arcantis.arena';
    public const TUTORIAL_ZONE = 'arena.training';
    public const RULES_VERSION = 1;
    public const BOSS_KEY = 'forgotten_guardian';
    public const TUTORIAL_MILESTONE = RewardService::TUTORIAL_MILESTONE;
    /** Anti-Cheat (nur Meldungen): Version/Runde ab 2 voraus (Ruling 31), Reaktionszeit unter 150 ms in 3 Runden in Folge. */
    public const SKEW_REPORT_MIN = 2;
    public const FAST_ACTION_MS = 150;
    public const FAST_ACTION_STREAK = 3;

    /** Spielerseitige Ablehnungen der Engine → HTTP-Status; alle anderen Codes gelten als beschädigter Zustand. */
    private const VIOLATIONS = [
        'invalid_action' => [400, 'Diese Aktion gibt es nicht.'],
        'invalid_card' => [400, 'Diese Karte hast du nicht auf der Hand.'],
        'invalid_target' => [400, 'Dieses Ziel ist nicht gültig.'],
        'insufficient_essence' => [409, 'Dafür reicht deine Essenz nicht.'],
        'insufficient_mana' => [409, 'Dafür reicht dein Mana nicht.'],
        'exchange_limit' => [409, 'Du kannst gerade keine Karte mehr tauschen.'],
        'flee_forbidden' => [409, 'Aus diesem Kampf kannst du nicht fliehen.'],
        'combat_paused' => [409, 'Der Kampf ist pausiert. Setze ihn zuerst fort.'],
        'not_in_combat' => [409, 'Dieser Kampf ist bereits beendet.'],
    ];

    private readonly CombatLock $lock;
    private readonly IdempotencyStore $idempotency;
    private readonly CombatRepository $repo;
    private readonly CombatGate $gate;
    private readonly RewardService $rewards;

    public function __construct(
        private readonly Database $db,
        private readonly Clock $clock,
        Crypto $crypto,
        ContentRepository $maps,
        private readonly WorldService $world,
        private readonly CombatContent $content,
        private readonly bool $allowTestSeed = false,
        private readonly ?Logger $logger = null,
    ) {
        $this->lock = new CombatLock($db);
        $this->idempotency = new IdempotencyStore($db);
        $this->repo = new CombatRepository($db, $crypto, $clock);
        $this->gate = new CombatGate($db, $clock, $maps, $world);
        $this->rewards = new RewardService($db, $clock, $content);
    }

    /** Testseed nur im Entwicklungs-/Testbetrieb (app.env) oder mit combat.allowTestSeed; Produktion ignoriert ihn. */
    public static function testSeedAllowed(Config $config): bool
    {
        return in_array($config->string('app.env', 'production'), ['development', 'testing'], true)
            || $config->bool('combat.allowTestSeed', false);
    }

    /**
     * Kampf an einem Gegner-Spawn beginnen (201 + CombatView).
     * @return array{status: int, body: array<string, mixed>}
     */
    public function start(int $accountId, string $spawnKey, string $idemKey, ?string $testSeed): array
    {
        $seed = $this->seed($testSeed);
        return $this->gate->begin(
            $accountId,
            $spawnKey,
            $idemKey,
            fn (array $char, array $spawn, array $zone): array => $this->createSession($char, $spawn, $zone, $seed),
        );
    }

    /**
     * Kampftutorial beginnen (201 + CombatView), wiederholbar: Gerüst CombatGate::enter (Kampfzeile → Idempotenz
     * combat.tutorial.start → idle → Position), dann Flag riddle_solved (sonst 403 locked) und Karte arcantis.arena
     * (sonst 409 wrong_map); Sitzung kind tutorial mit DeckBuilder::tutorialDeck gegen training_dummy (TutorialScript).
     * Kein Spawn: keine Abklingzeit, Rückkehr an die Startposition.
     * @return array{status: int, body: array<string, mixed>}
     */
    public function startTutorial(int $accountId, string $idemKey, ?string $testSeed): array
    {
        $seed = $this->seed($testSeed);
        return $this->gate->enter(
            $accountId,
            self::ENDPOINT_TUTORIAL_START,
            $idemKey,
            ['testSeed' => $testSeed],
            function (array $char, array $pos) use ($seed): array {
                if (!in_array(self::TUTORIAL_REQUIRED_FLAG, $this->world->flags($char['id']), true)) {
                    throw new HttpException(403, 'locked', 'Löse zuerst Wennas Rätsel in der Bibliothek.');
                }
                if ($pos['map'] !== self::TUTORIAL_MAP) {
                    throw HttpException::conflict('wrong_map', 'Das Kampftraining findet in der Trainingsarena statt.');
                }
                return $this->createTutorialSession($char, $seed);
            },
        );
    }

    /**
     * Kampftutorial überspringen (nur ohne Meilenstein): Meilenstein tutorial.combat (source skip), Flag
     * tutorial.combat_done, Kristallschild, Lebensfunke, Partner-Grundzauber – keine EP. Mit Meilenstein → 409 already_done,
     * während eines laufenden Kampfes → 409 in_combat (Ruling 26).
     * Sperrreihenfolge: Kampfzeile → Idempotenz combat.tutorial.skip → Belohnungstabellen.
     * @return array{status: int, body: array<string, mixed>}
     */
    public function skipTutorial(int $accountId, string $idemKey): array
    {
        $char = $this->world->selectedCharacter($accountId);
        return $this->db->transaction(function () use ($char, $idemKey): array {
            $current = $this->lock->acquire($char['id']);
            $result = $this->idempotency->once($char['id'], self::ENDPOINT_TUTORIAL_SKIP, $idemKey, [], function () use ($char, $current): array {
                // Ruling 26: nicht während eines Kampfes (auch nicht während des Tutorialkampfs) überspringen.
                if ($current['status'] === 'in_combat') {
                    throw HttpException::conflict('in_combat', 'Du befindest dich gerade in einem Kampf.');
                }
                $done = $this->rewards->skipTutorial($char['id'])
                    ?? throw HttpException::conflict('already_done', 'Das Kampftraining ist bereits abgeschlossen.');
                return ['status' => 200, 'body' => [
                    'skipped' => true, 'milestone' => RewardService::TUTORIAL_MILESTONE, 'xp' => 0, 'unlocks' => $done['unlocks'],
                ]];
            });
            return ['status' => $result['status'], 'body' => $result['body']];
        });
    }

    /**
     * Verbindliche Aktion der Runde: {action: cast|pass|flee, cardInstance?, targetSlot?}.
     * @param array<string, mixed> $action
     * @return array{status: int, body: array<string, mixed>}
     */
    public function action(int $accountId, string $combatRef, int $round, int $expectedVersion, array $action, string $idemKey): array
    {
        $engineAction = ['action' => is_string($action['action'] ?? null) ? $action['action'] : ''];
        if (is_string($action['cardInstance'] ?? null)) {
            $engineAction['cardInstance'] = $action['cardInstance'];
        }
        if (is_int($action['targetSlot'] ?? null)) {
            $engineAction['targetSlot'] = $action['targetSlot'];
        }
        $payload = ['combatRef' => $combatRef, 'round' => $round, 'expectedVersion' => $expectedVersion] + $engineAction;
        return $this->act($accountId, self::ENDPOINT_ACTION, $idemKey, $payload, $combatRef, $round, $expectedVersion, $engineAction);
    }

    /**
     * Karte tauschen (vor der Aktion, verbraucht sie nicht).
     * @return array{status: int, body: array<string, mixed>}
     */
    public function exchange(int $accountId, string $combatRef, int $round, int $expectedVersion, string $cardInstance, string $idemKey): array
    {
        $payload = ['combatRef' => $combatRef, 'round' => $round, 'expectedVersion' => $expectedVersion, 'cardInstance' => $cardInstance];
        return $this->mutate($accountId, self::ENDPOINT_EXCHANGE, $idemKey, $payload, $combatRef,
            function (BattleState $s, int $slot, array $ctx, int $nowMs, array &$events) use ($round, $expectedVersion, $cardInstance): ?array {
                $error = $this->checkTurn($s, $ctx, $expectedVersion, $round);
                if ($error !== null) {
                    return $error;
                }
                $this->reportCardNotInHand($ctx, $cardInstance, $s->round,
                    static function () use ($s, $slot, $cardInstance, &$events): void {
                        array_push($events, ...CombatEngine::exchange($s, $slot, $cardInstance));
                    });
                return null;
            });
    }

    /**
     * Flucht (außer Tutorial): sofort, ohne Belohnung und Strafe, Rückkehr zur Startposition.
     * @return array{status: int, body: array<string, mixed>}
     */
    public function flee(int $accountId, string $combatRef, int $expectedVersion, string $idemKey): array
    {
        $payload = ['combatRef' => $combatRef, 'expectedVersion' => $expectedVersion];
        return $this->act($accountId, self::ENDPOINT_FLEE, $idemKey, $payload, $combatRef, null, $expectedVersion, ['action' => 'flee']);
    }

    /**
     * @param array<string, mixed> $payload
     * @param array{action: string, cardInstance?: string, targetSlot?: int} $engineAction
     * @return array{status: int, body: array<string, mixed>}
     */
    private function act(int $accountId, string $endpoint, string $idemKey, array $payload, string $combatRef, ?int $round, int $expectedVersion, array $engineAction): array
    {
        $kind = $engineAction['action'];
        return $this->mutate($accountId, $endpoint, $idemKey, $payload, $combatRef,
            function (BattleState $s, int $slot, array $ctx, int $nowMs, array &$events, array &$actions) use ($round, $expectedVersion, $engineAction, $kind): ?array {
                // Flucht: keine Rundenprüfung (auch pausiert erlaubt).
                $error = $this->checkTurn($s, $ctx, $expectedVersion, $kind === 'flee' ? null : $round);
                if ($error !== null) {
                    return $error;
                }
                $actedRound = $s->round;
                $reactionMs = $nowMs - $s->roundOpenedAtMs;
                $this->reportCardNotInHand($ctx, $engineAction['cardInstance'] ?? null, $actedRound,
                    static function () use ($s, $slot, $engineAction, $nowMs, &$events): void {
                        array_push($events, ...CombatEngine::act($s, $slot, $engineAction, $nowMs));
                    });
                if ($kind !== 'flee') {
                    $this->trackReaction($s, $ctx, $actedRound, $reactionMs);
                }
                $actions[] = [
                    'round' => $actedRound, 'slot' => $slot, 'action' => $kind,
                    'card' => $kind === 'cast' ? ($engineAction['cardInstance'] ?? null) : null,
                    'target' => $kind === 'cast' ? ($engineAction['targetSlot'] ?? null) : null, 'source' => 'player',
                ];
                return null;
            });
    }

    /**
     * Wiederverbindung/Fortsetzen: holt abgelaufene Runden nach, beendet eine Pause mit neuer Frist.
     * @return array{status: int, body: array<string, mixed>}
     */
    public function resume(int $accountId, string $combatRef, string $idemKey): array
    {
        return $this->mutate($accountId, self::ENDPOINT_RESUME, $idemKey, ['combatRef' => $combatRef], $combatRef,
            static function (BattleState $s, int $slot, array $ctx, int $nowMs, array &$events): ?array {
                array_push($events, ...CombatEngine::resume($s, $nowMs));
                return null;
            });
    }

    /**
     * Rein lesend: laufender Kampf mit Ereignissen seit $sinceSeq; ohne Kampf {inCombat: false}. Schreibt nichts.
     * @return array<string, mixed>
     */
    public function state(int $accountId, int $sinceSeq): array
    {
        if ($sinceSeq < 0) {
            throw HttpException::badRequest('validation', 'Ungültige Ereignisnummer.');
        }
        $char = $this->world->selectedCharacter($accountId);
        $row = $this->repo->currentSession($char['id']);
        if ($row === null) {
            return ['inCombat' => false];
        }
        try {
            $state = $this->repo->loadState($row);
        } catch (CorruptStateException) {
            // Lesen repariert nichts: der nächste schreibende Aufruf (oder cron:run) bricht die Sitzung ab.
            return ['inCombat' => true, 'combatRef' => (string) $row['ref'], 'status' => (string) $row['status'], 'invalid' => true];
        }
        return CombatView::for($state, (int) $row['viewer_slot'], $row, $this->repo->events((int) $row['id'], $sinceSeq), $this->nowMs());
    }

    // ---------------------------------------------------------------------------------------------

    /**
     * Sitzungsfabrik für CombatGate::begin (unter Kampf- und Positionssperre, nach ChallengeRules).
     * @param array<string, mixed> $char
     * @param array<string, mixed> $spawn
     * @param array<string, mixed> $zone
     * @return array{combatRef: string, body: array<string, mixed>, combatId: int}
     */
    private function createSession(array $char, array $spawn, array $zone, string $seed): array
    {
        $characterId = (int) $char['id'];
        $level = (int) $char['level'];
        $enemyKey = (string) $spawn['enemyKey'];
        $enemy = $this->content->enemies()[$enemyKey] ?? null;
        if ($enemy === null || $enemy['kind'] === 'summon') {
            throw new HttpException(404, 'unknown_spawn', 'Diesen Gegner gibt es hier nicht.');
        }
        $milestones = array_map(strval(...), array_column(
            $this->db->all('SELECT milestone_key FROM character_milestones WHERE character_id = ?', [$characterId]),
            'milestone_key',
        ));
        $kind = $enemyKey === self::BOSS_KEY ? 'boss' : 'pve';
        if ($kind === 'boss') {
            $requires = is_array($enemy['boss']['requires'] ?? null) ? $enemy['boss']['requires'] : [];
            $minLevel = is_int($requires['level'] ?? null) ? $requires['level'] : 3;
            $milestone = is_string($requires['milestone'] ?? null) ? $requires['milestone'] : self::TUTORIAL_MILESTONE;
            if ($level < $minLevel) {
                throw new HttpException(403, 'level_too_low', sprintf('Dafür brauchst du mindestens Stufe %d.', $minLevel), ['minLevel' => $minLevel]);
            }
            if (!in_array($milestone, $milestones, true)) {
                throw new HttpException(403, 'locked', 'Diese Herausforderung ist noch nicht freigeschaltet.');
            }
        }
        $unlocked = array_map(strval(...), array_column(
            $this->db->all('SELECT spell_key FROM character_spells WHERE character_id = ? ORDER BY spell_key', [$characterId]),
            'spell_key',
        ));
        $deck = DeckBuilder::build((string) $char['school'], $level, $unlocked, in_array(RewardService::BOSS_MILESTONE, $milestones, true), $this->content);
        $nowMs = $this->nowMs();
        $created = CombatEngine::create(
            $kind,
            [['characterId' => $characterId, 'name' => (string) $char['name'], 'school' => (string) $char['school'], 'level' => $level, 'deck' => $deck]],
            [['enemyKey' => $enemyKey]],
            $this->content,
            $seed,
            $nowMs,
        );
        $row = [
            'ref' => self::uuid(), 'kind' => $kind, 'arena' => (string) $zone['key'], 'spawn_key' => (string) $spawn['key'],
            'seed' => $seed, 'rules_version' => self::RULES_VERSION,
        ];
        $id = $this->repo->create($row, $created['state'], $created['events']);
        return [
            'combatRef' => $row['ref'],
            'combatId' => $id,
            'body' => CombatView::for($created['state'], 0, $row, $created['events'], $nowMs),
        ];
    }

    /**
     * Tutorialsitzung (unter Kampf- und Positionssperre, nach den Tutorialprüfungen).
     * @param array{id: int, name: string, school: string, level: int} $char
     * @return array{combatRef: string, body: array<string, mixed>, combatId: int}
     */
    private function createTutorialSession(array $char, string $seed): array
    {
        $nowMs = $this->nowMs();
        $created = CombatEngine::create(
            'tutorial',
            [['characterId' => $char['id'], 'name' => $char['name'], 'school' => $char['school'], 'level' => $char['level'],
                'deck' => DeckBuilder::tutorialDeck($char['school'], $this->content)]],
            [['enemyKey' => RewardService::DUMMY_KEY]],
            $this->content,
            $seed,
            $nowMs,
        );
        $row = ['ref' => self::uuid(), 'kind' => 'tutorial', 'arena' => self::TUTORIAL_ZONE, 'spawn_key' => null, 'seed' => $seed,
            'rules_version' => self::RULES_VERSION];
        $id = $this->repo->create($row, $created['state'], $created['events']);
        return ['combatRef' => $row['ref'], 'combatId' => $id, 'body' => CombatView::for($created['state'], 0, $row, $created['events'], $nowMs)];
    }

    /**
     * Gemeinsame Pipeline der schreibenden Kampfaufrufe (siehe Klassenkommentar).
     * @param array<string, mixed> $payload
     * @param callable(BattleState, int, array{characterId: int, combatRef: string, endpoint: string, version: int, round: int}, int, array<int, mixed>, array<int, mixed>): ?array{status: int, code: string, message: string} $step
     *        (Zustand, Spielerslot, Kontext mit Version/Runde vor dem Nachholen, Zeit, &Ereignisse, &Aktionen) → null oder Ablehnung
     * @return array{status: int, body: array<string, mixed>}
     */
    private function mutate(int $accountId, string $endpoint, string $idemKey, array $payload, string $combatRef, callable $step): array
    {
        $char = $this->world->selectedCharacter($accountId);
        return $this->db->transaction(function () use ($char, $endpoint, $idemKey, $payload, $combatRef, $step): array {
            $this->lock->acquire($char['id']);
            $result = $this->idempotency->once($char['id'], $endpoint, $idemKey, $payload, function () use ($char, $endpoint, $combatRef, $step): array {
                $this->world->lockPosition($char);
                $row = $this->repo->lockSession($char['id'], $combatRef);
                if (!in_array($row['status'], CombatRepository::ACTIVE, true)) {
                    return self::reject(409, 'not_in_combat', self::VIOLATIONS['not_in_combat'][1], CombatView::ended($combatRef, (string) $row['status']));
                }
                return $this->run($char['id'], $endpoint, $row, $step);
            });
            return ['status' => $result['status'], 'body' => $result['body']];
        });
    }

    /**
     * @param array<string, mixed> $row gesperrte Sitzungszeile mit viewer_slot
     * @param callable(BattleState, int, array{characterId: int, combatRef: string, endpoint: string, version: int, round: int}, int, array<int, mixed>, array<int, mixed>): ?array{status: int, code: string, message: string} $step
     * @return array{status: int, body: array<string, mixed>}
     */
    private function run(int $characterId, string $endpoint, array $row, callable $step): array
    {
        $slot = (int) $row['viewer_slot'];
        $events = [];
        $actions = [];
        $error = null;
        $nowMs = $this->nowMs();
        try {
            $state = $this->repo->loadState($row);
            $ctx = ['characterId' => $characterId, 'combatRef' => (string) $row['ref'], 'endpoint' => $endpoint,
                'version' => $state->version, 'round' => $state->round];
            $this->catchUp($state, $slot, $nowMs, $events, $actions);
            try {
                $error = $step($state, $slot, $ctx, $nowMs, $events, $actions);
            } catch (RuleViolation $e) {
                if (!isset(self::VIOLATIONS[$e->reason])) {
                    throw $e;
                }
                $error = ['status' => self::VIOLATIONS[$e->reason][0], 'code' => $e->reason, 'message' => self::VIOLATIONS[$e->reason][1]];
            }
        } catch (CorruptStateException | RuleViolation $e) {
            return $this->abortInvalid($characterId, $row, $e);
        }

        /** @var list<array{seq: int, round: int, type: string, payload: array<string, mixed>}> $events */
        /** @var list<array{round: int, slot: int, action: string, card?: string|null, target?: int|null, source: string}> $actions */
        if ($events !== []) {
            $this->repo->save((int) $row['id'], $state, $events, null, $actions);
        }
        $rewards = $this->finishIfDecided($characterId, $row, $state, true);
        $view = CombatView::for($state, $slot, $row, $events, $nowMs, $rewards);
        return $error === null ? ['status' => 200, 'body' => $view] : self::reject($error['status'], $error['code'], $error['message'], $view);
    }

    /**
     * Abgelaufene Runden als `pass` nachholen, höchstens combat.catchUpRoundsMax je Anfrage (danach ist der Kampf pausiert).
     * @param array<int, mixed> $events
     * @param array<int, mixed> $actions
     */
    private function catchUp(BattleState $s, int $slot, int $nowMs, array &$events, array &$actions): void
    {
        $max = $s->snapshot['combat']['catchUpRoundsMax'] ?? 2;
        for ($n = 0; $n < (is_int($max) ? $max : 2) && $s->phase === Phase::SELECT_ACTION && $nowMs >= CombatEngine::deadlineMs($s); $n++) {
            $round = $s->round;
            array_push($events, ...CombatEngine::timeout($s, $nowMs));
            $actions[] = ['round' => $round, 'slot' => $slot, 'action' => 'pass', 'source' => 'timeout'];
            $s->fastActionStreak = 0; // eine verpasste Runde unterbricht die Serie schneller Aktionen
        }
    }

    /**
     * Versions- und Rundenprüfung nach dem Nachholen. $round null = keine Rundenprüfung (Flucht).
     * Veraltete Version (vor dem Nachholen) → stale_state; pausiert → combat_paused (außer Flucht); andere Runde → round_mismatch.
     * Anti-Cheat (nur Meldung, Ruling 31): Version oder Runde um ≥ 2 VORAUS gegenüber dem Stand vor dem Nachholen →
     * combat_version_skew – der Server hat diesen Wert nie ausgegeben. Ein Client, der zurückliegt (um beliebig viel:
     * zweiter Tab nach Tausch + Wirken, Cron-Nachholen bei Abwesenheit, Wiederholung nach verlorener Antwort), bekommt
     * nur die normale 409 mit aktuellem Zustand; ebenso ein Vorgriff um genau 1.
     * @param array{characterId: int, combatRef: string, endpoint: string, version: int, round: int} $ctx
     * @return array{status: int, code: string, message: string}|null
     */
    private function checkTurn(BattleState $s, array $ctx, int $expectedVersion, ?int $round): ?array
    {
        if ($expectedVersion !== $ctx['version']) {
            $this->reportSkew($ctx, 'expectedVersion', $expectedVersion, $ctx['version']);
            return ['status' => 409, 'code' => 'stale_state', 'message' => 'Der Kampf hat sich inzwischen geändert. Hier ist der aktuelle Stand.'];
        }
        if ($round === null) {
            return null;
        }
        if ($s->phase === Phase::PAUSED) {
            return ['status' => 409, 'code' => 'combat_paused', 'message' => self::VIOLATIONS['combat_paused'][1]];
        }
        if ($round !== $s->round) {
            $this->reportSkew($ctx, 'round', $round, $ctx['round']);
            return ['status' => 409, 'code' => 'round_mismatch', 'message' => 'Diese Runde ist bereits vorbei. Hier ist die aktuelle.'];
        }
        return null;
    }

    /** @param array{characterId: int, combatRef: string, endpoint: string, version: int, round: int} $ctx */
    private function reportSkew(array $ctx, string $field, int $sent, int $actual): void
    {
        if ($sent - $actual >= self::SKEW_REPORT_MIN) {
            $this->repo->report($ctx['characterId'], 'combat_version_skew',
                ['combatRef' => $ctx['combatRef'], 'endpoint' => $ctx['endpoint'], 'field' => $field, 'sent' => $sent, 'actual' => $actual]);
        }
    }

    /**
     * Führt den Engine-Aufruf aus; lehnt die Engine eine vom Client genannte Karte als `invalid_card` ab (nicht auf der
     * Hand), entsteht vor dem Weiterreichen der Ablehnung die Meldung combat_card_not_in_hand (in derselben Transaktion,
     * die Ablehnung wird zurückgegeben, nicht geworfen). Ohne Kartenangabe keine Meldung.
     * @param array{characterId: int, combatRef: string, endpoint: string, version: int, round: int} $ctx
     */
    private function reportCardNotInHand(array $ctx, ?string $cardInstance, int $round, callable $engineCall): void
    {
        try {
            $engineCall();
        } catch (RuleViolation $e) {
            if ($e->reason === 'invalid_card' && $cardInstance !== null) {
                $this->repo->report($ctx['characterId'], 'combat_card_not_in_hand',
                    ['combatRef' => $ctx['combatRef'], 'endpoint' => $ctx['endpoint'], 'cardInstance' => $cardInstance, 'round' => $round]);
            }
            throw $e;
        }
    }

    /**
     * Reaktionszeit (Serverzeit: Anfrage − Rundenöffnung) einer angenommenen Rundenaktion (cast/pass). Unter
     * FAST_ACTION_MS zählt die Serie hoch, sonst beginnt sie neu; bei FAST_ACTION_STREAK Runden in Folge entsteht eine
     * Meldung combat_fast_actions und die Serie beginnt von vorn (nur Meldung, die Aktion gilt).
     * @param array{characterId: int, combatRef: string, endpoint: string, version: int, round: int} $ctx
     */
    private function trackReaction(BattleState $s, array $ctx, int $round, int $reactionMs): void
    {
        $s->fastActionStreak = $reactionMs < self::FAST_ACTION_MS ? $s->fastActionStreak + 1 : 0;
        if ($s->fastActionStreak >= self::FAST_ACTION_STREAK) {
            $this->repo->report($ctx['characterId'], 'combat_fast_actions',
                ['combatRef' => $ctx['combatRef'], 'round' => $round, 'streak' => $s->fastActionStreak, 'lastReactionMs' => max(0, $reactionMs)]);
            $s->fastActionStreak = 0;
        }
    }

    /**
     * Kampfende nach einem Engine-Aufruf: Charakter zurück in die Welt (CombatGate::finish) und – nur wenn
     * $grantRewards (eigener POST des Spielers, Ruling 22) – Siegbelohnung. Recovery (Task 11) ruft mit false.
     * @param array<string, mixed> $row
     * @return array<string, mixed>|null Belohnung bei Sieg
     */
    private function finishIfDecided(int $characterId, array $row, BattleState $state, bool $grantRewards): ?array
    {
        $result = CombatEngine::result($state);
        if ($result === null) {
            return null;
        }
        $enemy = $this->primaryEnemy($state);
        $cooldown = $result === 'victory' ? $this->cooldownSeconds($state, $enemy) : 0;
        $spawnKey = $row['spawn_key'] === null ? null : (string) $row['spawn_key'];
        $this->gate->finish($characterId, (string) $row['ref'], $result, $spawnKey, $cooldown);
        if ($result !== 'victory' || !$grantRewards) {
            return null;
        }
        if ($state->kind === 'tutorial') {
            return $this->rewards->grantTutorial($characterId, (int) $row['id'], (string) $row['ref'], $enemy);
        }
        return $this->rewards->grantVictory($characterId, (int) $row['id'], (string) $row['ref'], $enemy, $state->kind);
    }

    /**
     * Beschädigter Zustand: Sitzung aborted, Meldung combat_invalid, Charakter frei (ohne Belohnung).
     * @param array<string, mixed> $row
     * @return array{status: int, body: array<string, mixed>}
     */
    private function abortInvalid(int $characterId, array $row, \Throwable $e): array
    {
        $ref = (string) $row['ref'];
        $details = ['combatRef' => $ref, 'reason' => $e instanceof RuleViolation ? $e->reason : $e->getMessage()];
        $previous = $e->getPrevious();
        if ($previous instanceof \TypeError || $previous instanceof \ValueError) {
            // Engine-Fehler (kein manipulierter Zustand): getrennt erkennbar im Bericht und im Fehlerprotokoll.
            $details['engineError'] = $previous::class . ': ' . $previous->getMessage() . ' @ ' . basename($previous->getFile()) . ':' . $previous->getLine();
            $this->logger?->error('combat_engine_error', ['combatRef' => $ref, 'type' => $previous::class, 'msg' => $previous->getMessage(),
                'at' => $previous->getFile() . ':' . $previous->getLine()]);
        }
        $this->repo->abort((int) $row['id'], 'invalid');
        $this->repo->report($characterId, 'combat_invalid', $details);
        $current = $this->db->scalar("SELECT combat_ref FROM character_combat_state WHERE character_id = ? AND status = 'in_combat'", [$characterId]);
        if ($current === $ref) {
            $this->gate->finish($characterId, $ref, 'aborted', null, 0);
        }
        return self::reject(409, 'not_in_combat', 'Dieser Kampf war fehlerhaft und wurde ohne Folgen beendet.', CombatView::ended($ref, 'aborted'));
    }

    /** @return array<string, mixed> Gegnerdefinition (Snapshot) des ersten regulären Gegners */
    private function primaryEnemy(BattleState $s): array
    {
        foreach ($s->participants as $p) {
            if ($p->enemyKey !== null && $p->kind === 'enemy') {
                $def = $s->snapshot['enemies'][$p->enemyKey] ?? null;
                return ['key' => $p->enemyKey] + (is_array($def) ? $def : []);
            }
        }
        return [];
    }

    /**
     * Abklingzeit nach Sieg aus combat.json cooldowns (Snapshot): Boss, Gegnerschlüssel (Trainingspuppe 0), sonst default.
     * @param array<string, mixed> $enemy
     */
    private function cooldownSeconds(BattleState $s, array $enemy): int
    {
        $cd = is_array($s->snapshot['combat']['cooldowns'] ?? null) ? $s->snapshot['combat']['cooldowns'] : [];
        $value = $s->kind === 'boss' ? ($cd['boss'] ?? null) : ($cd[(string) ($enemy['key'] ?? '')] ?? $cd['default'] ?? null);
        return is_int($value) && $value >= 0 ? $value : 60;
    }

    private function seed(?string $testSeed): string
    {
        if ($testSeed !== null && $this->allowTestSeed) {
            if (preg_match('/^[0-9a-fA-F]{1,64}$/', $testSeed) !== 1) {
                throw HttpException::badRequest('validation', 'Ungültiger Testseed.');
            }
            return strtolower($testSeed);
        }
        return bin2hex(random_bytes(16));
    }

    private function nowMs(): int
    {
        return (int) round($this->clock->micro() * 1000);
    }

    private static function uuid(): string
    {
        $b = random_bytes(16);
        $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
        $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
    }

    /**
     * @param array<string, mixed> $state
     * @return array{status: int, body: array<string, mixed>}
     */
    private static function reject(int $status, string $code, string $message, array $state): array
    {
        return ['status' => $status, 'body' => ['error' => ['code' => $code, 'message' => $message], 'state' => $state]];
    }
}
