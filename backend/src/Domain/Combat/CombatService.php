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
use Arcantis\Domain\System\Audit;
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
 * Ruling 24 (Task 11): Vor jedem schreibenden Kampfaufruf läuft CombatRecovery::checkCharacter in einer eigenen kurzen
 * Transaktion (verwaiste/beendete/beschädigte/seit 24 h pausierte Kämpfe werden freigegeben).
 *
 * Beschädigter Zustand (CorruptStateException beim Laden oder in der Engine, RuleViolation event_budget o. ä.) und jede
 * andere unerwartete Ausnahme aus Laden, Nachholen oder Engine (Fix-Welle I-1, z. B. LogicException, RuntimeException,
 * DivisionByZeroError) → CombatRecovery::abortInvalid: Sitzung `aborted`, anti_cheat_events `combat_invalid`
 * (Engine-/Programmfehler und Engine-Grenzen zusätzlich als `engineError` mit Klasse/Meldung/Fundstelle und Logzeile
 * `combat_engine_error`), Charakter frei ohne Belohnung; Antwort 409 not_in_combat mit {inCombat: false, status: aborted}.
 * Ausgenommen (CombatRecovery::mustPropagate, gesamte getPrevious()-Kette): \PDOException (Deadlock 1213/1205 →
 * Wiederholung in Database::transaction, andere Datenbankfehler → 500), HttpException und der Sperrfolge-Wächter
 * LogicException('lock_order').
 *
 * Fehlerpolitik beim Speichern (M3-C Task 1): Speichern, Kampfende und Aufbau der Antwort (save, finishIfDecided,
 * CombatView::for) laufen hinter dem SAVEPOINT combat_save. Eine Ausnahme dort, die aus dem Zustand stammt (z. B.
 * JsonException beim Kodieren, ValueError, TypeError), rollt bis zum Savepoint zurück (kein halb gespeicherter Zustand,
 * keine halbe Belohnung) und beendet den Kampf über CombatRecovery::abortInvalid mit engine_error = 1 – Antwort 409
 * not_in_combat statt 500. Infrastrukturfehler (mustPropagate, auch verschachtelt) bleiben ein 500 mit vollem Rollback.
 * Ausnahme seit M3-C Task 3 (Controller-Ruling 5): Scheitert nur der Belohnungsschritt eines schon entschiedenen Sieges,
 * springt allein er zum inneren SAVEPOINT combat_reward zurück; der Kampf bleibt victory mit reward_pending = 1
 * (Antwortfeld rewardPending: true, Logzeile combat_reward_failed) statt als combat_invalid ohne Belohnung zu enden.
 *
 * Ausstehende Belohnung (Entscheidung E1, M3-C Task 3): Jeder Kampf-POST (start, tutorial/start, tutorial/skip, action,
 * exchange, flee, resume, abandon) zahlt innerhalb von IdempotencyStore::once, nach der Positionssperre, zuerst die
 * ausstehenden Siegbelohnungen der Figur aus (grantPendingRewards; reward_pending gesetzt vom Cron-Sieg oder von einem
 * gescheiterten Belohnungsschritt, Controller-Ruling 5); die Antwort trägt sie als rewardsGranted. Wirft die Anfrage
 * danach eine HttpException, rollt die Vergabe mit zurück und bleibt ausstehend. Schreibende Weltanfragen nutzen
 * denselben Weg über den Haken in WorldService::lockWorld (App). GET state vergibt nichts.
 *
 * Notausgang abandon() (Entscheidung E2): beendet nur einen Kampf, den der Server selbst als nicht ladbar/nicht
 * fortsetzbar erkennt (Laden oder Aufbau der Sicht scheitert) oder der engine_error = 1 trägt; sonst 409 not_abandonable.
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
    public const ENDPOINT_ABANDON = 'combat.abandon';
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
    private readonly CombatRecovery $recovery;
    private readonly Audit $audit;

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
        $this->recovery = new CombatRecovery($db, $clock, $crypto, $maps, $logger);
        $this->audit = new Audit($db);
    }

    /**
     * Ruling 24: ERSTER Schritt jedes schreibenden Kampfaufrufs – verwaiste, beendete, beschädigte oder seit 24 h
     * pausierte Kämpfe der gewählten Figur werden in einer eigenen kurzen Transaktion freigegeben, bevor die Anfrage
     * (mit Idempotenz) bearbeitet wird; ein gültiger laufender Kampf bleibt unverändert.
     * @return array{id: int, name: string, school: string, level: int, xp: int, appearance: mixed, map_key: string}
     */
    private function recoveredCharacter(int $accountId): array
    {
        $char = $this->world->selectedCharacter($accountId);
        $this->recovery->checkCharacter($char['id']);
        return $char;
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
        $this->recoveredCharacter($accountId);
        return $this->gate->begin(
            $accountId,
            $spawnKey,
            $idemKey,
            function (array $char, array $spawn, array $zone) use ($seed): array {
                $granted = $this->grantPendingRewards((int) $char['id']);
                $session = $this->createSession($char, $spawn, $zone, $seed);
                if ($granted !== null) {
                    $session['body']['rewardsGranted'] = $granted;
                }
                return $session;
            },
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
        $this->recoveredCharacter($accountId);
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
                $granted = $this->grantPendingRewards($char['id']);
                $session = $this->createTutorialSession($char, $seed);
                if ($granted !== null) {
                    $session['body']['rewardsGranted'] = $granted;
                }
                return $session;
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
        $char = $this->recoveredCharacter($accountId);
        return $this->db->transaction(function () use ($char, $idemKey): array {
            $current = $this->lock->acquire($char['id']);
            $result = $this->idempotency->once($char['id'], self::ENDPOINT_TUTORIAL_SKIP, $idemKey, [], function () use ($char, $current): array {
                // Ruling 26: nicht während eines Kampfes (auch nicht während des Tutorialkampfs) überspringen.
                if ($current['status'] === 'in_combat') {
                    throw HttpException::conflict('in_combat', 'Du befindest dich gerade in einem Kampf.');
                }
                $granted = $this->grantPendingRewards($char['id']);
                $done = $this->rewards->skipTutorial($char['id'])
                    ?? throw HttpException::conflict('already_done', 'Das Kampftraining ist bereits abgeschlossen.');
                return self::withGrant(['status' => 200, 'body' => [
                    'skipped' => true, 'milestone' => RewardService::TUTORIAL_MILESTONE, 'xp' => 0, 'unlocks' => $done['unlocks'],
                ]], $granted);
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
     * Kontrollierter Notausgang (Entscheidung E2, POST combat/abandon): beendet den EIGENEN Kampf $combatRef nur, wenn
     * der Server ihn selbst als nicht ladbar/nicht fortsetzbar erkennt – CombatRepository::loadState oder der Aufbau
     * der CombatView wirft (außer mustPropagate) – oder die Sitzung engine_error = 1 trägt. Ergebnis wie jeder
     * Abbruch wegen beschädigten Zustands (CombatRecovery::abortInvalid): Sitzung aborted, anti_cheat_events
     * combat_invalid ({via: abandon}), Figur an die Rückkehrposition, keine Belohnung, kein Verlust (EP, Gold, Zauber
     * unberührt). Dazu ein Audit-Eintrag combat.abandon (Akteur: das Konto) in derselben Transaktion.
     * Gesunder Kampf → 409 not_abandonable mit aktuellem Zustand (dafür gibt es die Flucht); beendeter Kampf → 409
     * not_in_combat; fremde/unbekannte Referenz → 404 not_in_combat (wie überall).
     *
     * Bewusst OHNE vorgeschaltetes CombatRecovery::checkCharacter: das bräche einen unlesbaren Zustand selbst ab, bevor
     * der Notausgang ihn sieht (dann ohne Audit und mit not_in_combat statt der erwarteten Bestätigung).
     * Sperrreihenfolge: Kampfzeile → Idempotenz combat.abandon → Position → Sitzung → Teilnehmer/Ereignisse →
     * characters (CombatGate::finish) → admin_audit_logs (nur Einfügen).
     * @return array{status: int, body: array<string, mixed>}
     */
    public function abandon(int $accountId, string $combatRef, string $idemKey): array
    {
        $char = $this->world->selectedCharacter($accountId);
        return $this->db->transaction(function () use ($accountId, $char, $combatRef, $idemKey): array {
            $this->lock->acquire($char['id']);
            $result = $this->idempotency->once($char['id'], self::ENDPOINT_ABANDON, $idemKey, ['combatRef' => $combatRef],
                function () use ($accountId, $char, $combatRef): array {
                    $this->world->lockPosition($char);
                    $granted = $this->grantPendingRewards($char['id']);
                    return self::withGrant($this->abandonLocked($accountId, $char, $combatRef), $granted);
                });
            return ['status' => $result['status'], 'body' => $result['body']];
        });
    }

    /**
     * Wirkung von abandon() unter Kampf- und Positionssperre (innerhalb von IdempotencyStore::once).
     * @param array{id: int} $char
     * @return array{status: int, body: array<string, mixed>}
     */
    private function abandonLocked(int $accountId, array $char, string $combatRef): array
    {
        $row = $this->repo->lockSession($char['id'], $combatRef);
        if (!in_array($row['status'], CombatRepository::ACTIVE, true)) {
            return self::reject(409, 'not_in_combat', self::VIOLATIONS['not_in_combat'][1], CombatView::ended($combatRef, (string) $row['status']));
        }
        $cause = null;
        $view = null;
        try {
            $state = $this->repo->loadState($row);
            $view = CombatView::for($state, (int) $row['viewer_slot'], $row, [], $this->nowMs());
        } catch (\Throwable $e) {
            if (CombatRecovery::mustPropagate($e)) {
                throw $e;
            }
            $cause = $e;
        }
        if ($cause === null && (int) $row['engine_error'] === 1) {
            $cause = new CorruptStateException('Sitzung ist als engine_error markiert');
        }
        if ($cause === null) {
            /** @var array<string, mixed> $view */
            return self::reject(409, 'not_abandonable',
                'Dieser Kampf läuft fehlerfrei und kann nicht abgebrochen werden. Du kannst fliehen.', $view);
        }
        $this->recovery->abortInvalid($char['id'], $row, $cause, ['via' => 'abandon']);
        $this->audit->record($accountId, 'combat.abandon', 'character', (string) $char['id'], null, [
            'combatRef' => $combatRef, 'cause' => $cause::class . ': ' . $cause->getMessage(),
        ]);
        return ['status' => 200, 'body' => [
            'inCombat' => false, 'combatRef' => $combatRef, 'status' => 'aborted', 'reason' => 'combat_invalid',
        ]];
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
            return CombatView::for($state, (int) $row['viewer_slot'], $row, $this->repo->events((int) $row['id'], $sinceSeq), $this->nowMs(), null, $sinceSeq === 0);
        } catch (\Throwable $e) {
            // Lesen repariert nichts: ein schreibender Kampfaufruf, der auf denselben Fehler trifft (Laden, Nachholen,
            // Engine, Speichern oder Aufbau der Sicht), bricht die Sitzung als combat_invalid ab; POST combat/abandon
            // beendet sie sofort. Gilt auch für unerwartete Ausnahmen beim Aufbau der Sicht (Fix-Welle I-1);
            // Datenbankfehler bleiben Fehler. Die Ursache steht als combat_view_error im Anwendungslog.
            if (CombatRecovery::mustPropagate($e)) {
                throw $e;
            }
            $this->logger?->error('combat_view_error', ['combatRef' => (string) $row['ref'], 'type' => $e::class, 'msg' => $e->getMessage(),
                'at' => $e->getFile() . ':' . $e->getLine()]);
            return ['inCombat' => true, 'combatRef' => (string) $row['ref'], 'status' => (string) $row['status'], 'invalid' => true];
        }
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
        $char = $this->recoveredCharacter($accountId);
        return $this->db->transaction(function () use ($char, $endpoint, $idemKey, $payload, $combatRef, $step): array {
            $this->lock->acquire($char['id']);
            $result = $this->idempotency->once($char['id'], $endpoint, $idemKey, $payload, function () use ($char, $endpoint, $combatRef, $step): array {
                $this->world->lockPosition($char);
                // E1: zuerst eine ausstehende Belohnung früherer Kämpfe (auch dieses, falls der Cron ihn gewonnen hat).
                $granted = $this->grantPendingRewards($char['id']);
                $row = $this->repo->lockSession($char['id'], $combatRef);
                if (!in_array($row['status'], CombatRepository::ACTIVE, true)) {
                    return self::withGrant(self::reject(409, 'not_in_combat', self::VIOLATIONS['not_in_combat'][1],
                        CombatView::ended($combatRef, (string) $row['status'])), $granted);
                }
                return self::withGrant($this->run($char['id'], $endpoint, $row, $step), $granted);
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
            CombatRecovery::catchUp($state, $slot, $nowMs, $events, $actions);
            try {
                $error = $step($state, $slot, $ctx, $nowMs, $events, $actions);
            } catch (RuleViolation $e) {
                if (!isset(self::VIOLATIONS[$e->reason])) {
                    throw $e;
                }
                $error = ['status' => self::VIOLATIONS[$e->reason][0], 'code' => $e->reason, 'message' => self::VIOLATIONS[$e->reason][1]];
            }
        } catch (\Throwable $e) {
            // I-1 (Fix-Welle M3-B): JEDE Ausnahme aus Laden, Nachholen und Engine beendet den Kampf als beschädigt (409,
            // Bericht combat_invalid, bei Engine-/Programmfehlern mit engineError und Logzeile) – außer Datenbank-, HTTP-
            // und Sperrfolgefehlern (CombatRecovery::mustPropagate: ein Deadlock muss die Wiederholung erreichen).
            // Der Abbruch wird ZURÜCKGEGEBEN, nicht geworfen, und committet deshalb mit dieser Transaktion.
            if (CombatRecovery::mustPropagate($e)) {
                throw $e;
            }
            $this->recovery->abortInvalid($characterId, $row, $e);
            return self::reject(409, 'not_in_combat', 'Dieser Kampf war fehlerhaft und wurde ohne Folgen beendet.', CombatView::ended((string) $row['ref'], 'aborted'));
        }

        /** @var list<array{seq: int, round: int, type: string, payload: array<string, mixed>}> $events */
        /** @var list<array{round: int, slot: int, action: string, card?: string|null, target?: int|null, source: string}> $actions */
        // M3-C Task 1: Fehlerpolitik beim Speichern (siehe Klassenkommentar). Der Savepoint liegt NACH den Meldungen und
        // dem Idempotenz-Platzhalter: beide bleiben bei einem Rücksprung erhalten.
        $this->db->run('SAVEPOINT combat_save');
        try {
            if ($events !== []) {
                $this->repo->save((int) $row['id'], $state, $events, null, $actions);
            }
            $rewards = $this->finishIfDecided($characterId, $row, $state);
            $view = CombatView::for($state, $slot, $row, $events, $nowMs, is_array($rewards) ? $this->presentRewards($rewards) : null);
            if ($rewards === false) {
                $view['rewardPending'] = true;
            }
            $view = $this->withSummary($view, $row, $state, $slot);
        } catch (\Throwable $e) {
            if (CombatRecovery::mustPropagate($e)) {
                throw $e;
            }
            $this->db->run('ROLLBACK TO SAVEPOINT combat_save');
            $this->recovery->abortInvalid($characterId, $row, $e, ['stage' => 'save']);
            return self::reject(409, 'not_in_combat', 'Dieser Kampf war fehlerhaft und wurde ohne Folgen beendet.', CombatView::ended((string) $row['ref'], 'aborted'));
        }
        $this->db->run('RELEASE SAVEPOINT combat_save');
        return $error === null ? ['status' => 200, 'body' => $view] : self::reject($error['status'], $error['code'], $error['message'], $view);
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
     * Kampfende nach einem Engine-Aufruf im eigenen POST des Spielers: Charakter zurück in die Welt (CombatGate::finish)
     * und bei Sieg die Belohnung. Die Recovery (Task 11) nutzt nur CombatGate::conclude und kennt den Belohnungsdienst
     * nicht (Sieg beim Nachholen → reward_pending, Entscheidung E1).
     *
     * Controller-Ruling 5 (M3-C Task 3): Der Belohnungsschritt läuft hinter einem eigenen SAVEPOINT combat_reward.
     * Wirft er eine Ausnahme, die nicht unter mustPropagate fällt (Programm-/Inhaltsfehler), springt nur er zurück –
     * keine halb geschriebene Belohnung –, der Kampf bleibt `victory` und wird mit reward_pending = 1 markiert
     * (Logzeile combat_reward_failed); die nächste eigene Anfrage zahlt ihn über grantPendingRewards genau einmal aus.
     * Datenbankfehler verlassen die Methode (500 mit vollem Rollback, wie bisher).
     * @param array<string, mixed> $row
     * @return array<string, mixed>|false|null Belohnung bei Sieg, false = Sieg mit ausstehender Belohnung, null = kein Sieg
     */
    private function finishIfDecided(int $characterId, array $row, BattleState $state): array|false|null
    {
        if ($this->gate->conclude($characterId, $row, $state) !== 'victory') {
            return null;
        }
        $this->db->run('SAVEPOINT combat_reward');
        try {
            $rewards = $this->grant($characterId, (int) $row['id'], (string) $row['ref'], $state);
        } catch (\Throwable $e) {
            if (CombatRecovery::mustPropagate($e)) {
                throw $e;
            }
            $this->db->run('ROLLBACK TO SAVEPOINT combat_reward');
            $this->db->run('RELEASE SAVEPOINT combat_reward');
            $this->repo->markRewardPending((int) $row['id']);
            $this->logger?->error('combat_reward_failed', ['combatRef' => (string) $row['ref'], 'type' => $e::class,
                'msg' => $e->getMessage(), 'at' => $e->getFile() . ':' . $e->getLine()]);
            return false;
        }
        $this->db->run('RELEASE SAVEPOINT combat_reward');
        return $rewards;
    }

    /**
     * Siegbelohnung über den Belohnungsdienst (Tutorial oder regulär), genau einmal durch dessen Tore.
     * @return array<string, mixed>
     */
    private function grant(int $characterId, int $combatId, string $combatRef, BattleState $state): array
    {
        $enemy = CombatGate::primaryEnemy($state);
        if ($state->kind === 'tutorial') {
            return $this->rewards->grantTutorial($characterId, $combatId, $combatRef, $enemy);
        }
        return $this->rewards->grantVictory($characterId, $combatId, $combatRef, $enemy, $state->kind);
    }

    /**
     * Entscheidung E1 (M3-C Task 3): ausstehende Siegbelohnungen der Figur auszahlen – im Kontext und in der Transaktion
     * einer EIGENEN Anfrage des Spielers (jeder Kampf-POST außer GET combat/state, jede schreibende Weltanfrage über den
     * Haken in WorldService::lockWorld). Voraussetzung: Kampfzeile der Figur in dieser Transaktion gesperrt.
     *
     * Sperrreihenfolge: character_combat_state (Aufrufer) → character_positions → combat_sessions (FOR UPDATE, erneut
     * reward_pending = 1 und status victory geprüft) → characters → Belohnungstabellen (RewardService). Alle Anfragen
     * derselben Figur reihen sich an der Kampfzeile auf; eine zweite parallele Anfrage findet danach reward_pending = 0
     * und vergibt nichts (zusätzlich schützt combat_rewards bzw. der Tutorial-Meilenstein als UNIQUE-Tor).
     *
     * Scheitert eine Vergabe an einer Ausnahme außerhalb von mustPropagate (z. B. unlesbarer Zustand, Inhaltsfehler),
     * springt nur sie zum SAVEPOINT combat_pending zurück, reward_pending bleibt 1, Logzeile combat_reward_pending_failed,
     * und die Anfrage des Spielers läuft normal weiter (kein dauerhafter 500, KNOWN_ISSUES). Datenbankfehler verlassen
     * die Methode.
     * @return array<string, mixed>|null
     *         {combatRefs, xp, gold, unlocked, levelUp, milestones, unlockedCards, progress?}: Summe der in DIESER Anfrage vergebenen Belohnungen, null = nichts vergeben
     */
    public function grantPendingRewards(int $characterId): ?array
    {
        $ids = CombatRepository::pendingRewardIds($this->db, $characterId);
        if ($ids === []) {
            return null;
        }
        CombatLock::assertHeld($this->db, $characterId);
        $this->db->one('SELECT character_id FROM character_positions WHERE character_id = ? FOR UPDATE', [$characterId]);
        $granted = null;
        foreach ($ids as $id) {
            $this->db->run('SAVEPOINT combat_pending');
            try {
                $reward = $this->grantPending($characterId, $id);
            } catch (\Throwable $e) {
                if (CombatRecovery::mustPropagate($e)) {
                    throw $e;
                }
                $this->db->run('ROLLBACK TO SAVEPOINT combat_pending');
                $this->db->run('RELEASE SAVEPOINT combat_pending');
                $this->logger?->error('combat_reward_pending_failed', ['combatId' => $id, 'characterId' => $characterId,
                    'type' => $e::class, 'msg' => $e->getMessage(), 'at' => $e->getFile() . ':' . $e->getLine()]);
                continue;
            }
            $this->db->run('RELEASE SAVEPOINT combat_pending');
            if ($reward === null) {
                continue;
            }
            $granted ??= ['combatRefs' => [], 'xp' => 0, 'gold' => 0, 'unlocked' => [], 'levelUp' => false, 'milestones' => [], 'unlockedCards' => []];
            $granted['combatRefs'][] = $reward['combatRef'];
            // Erfahrungsleiste (Task 25): Stand vor der ersten und nach der letzten Vergabe dieser Anfrage.
            if ($reward['progress'] !== null) {
                $granted['progress'] = ['before' => $granted['progress']['before'] ?? $reward['progress']['before'], 'after' => $reward['progress']['after']];
            }
            $granted['unlockedCards'] += $this->unlockedCards($reward['unlocks']);
            $granted['xp'] += $reward['xp'];
            $granted['gold'] += $reward['gold'];
            $granted['unlocked'] = [...$granted['unlocked'], ...$reward['unlocks']];
            $granted['levelUp'] = $granted['levelUp'] || $reward['levelUp'] !== null;
            $granted['milestones'] = [...$granted['milestones'], ...$reward['milestones']];
        }
        return $granted;
    }

    /**
     * Eine ausstehende Belohnung (Sitzung $id) unter Sitzungssperre auszahlen und die Markierung entfernen.
     * @return array{combatRef: string, xp: int, gold: int, unlocks: list<string>, levelUp: ?int, milestones: list<string>, progress: array<string, mixed>|null}|null
     *         null = nichts (mehr) zu vergeben (parallel schon ausgezahlt oder durch das Tor als erledigt erkannt)
     */
    private function grantPending(int $characterId, int $id): ?array
    {
        $row = $this->db->one('SELECT * FROM combat_sessions WHERE id = ? FOR UPDATE', [$id]);
        if ($row === null || (int) $row['reward_pending'] !== 1) {
            return null;
        }
        if ($row['status'] !== 'victory') {
            $this->repo->clearRewardPending($id); // nur ein Sieg trägt eine Belohnung
            return null;
        }
        $state = $this->repo->loadState($row);
        $reward = $this->grant($characterId, $id, (string) $row['ref'], $state);
        $this->repo->clearRewardPending($id);
        if (($reward['alreadyDone'] ?? false) === true) {
            return null;
        }
        $unlocks = is_array($reward['unlocks'] ?? null) ? array_values(array_map(strval(...), $reward['unlocks'])) : [];
        $milestones = is_array($reward['milestones'] ?? null) ? array_values(array_map(strval(...), $reward['milestones'])) : [];
        $levelUp = $reward['levelUp'] ?? null;
        return [
            'combatRef' => (string) $row['ref'],
            'xp' => is_int($reward['xp'] ?? null) ? $reward['xp'] : 0,
            'gold' => is_int($reward['gold'] ?? null) ? $reward['gold'] : 0,
            'unlocks' => $unlocks,
            'levelUp' => is_int($levelUp) ? $levelUp : null,
            'milestones' => $milestones,
            'progress' => is_array($reward['progress'] ?? null) ? $reward['progress'] : null,
        ];
    }

    /**
     * Hängt eine in dieser Anfrage vergebene ausstehende Belohnung an die Antwort: in die CombatView (Erfolg) bzw. in
     * `state` (fachliche Ablehnung {error, state}), sonst auf die oberste Ebene des Körpers.
     * @param array{status: int, body: array<string, mixed>} $result
     * @param array<string, mixed>|null $granted
     * @return array{status: int, body: array<string, mixed>}
     */
    private static function withGrant(array $result, ?array $granted): array
    {
        if ($granted === null) {
            return $result;
        }
        if (isset($result['body']['error']) && is_array($result['body']['state'] ?? null)) {
            $result['body']['state']['rewardsGranted'] = $granted;
        } else {
            $result['body']['rewardsGranted'] = $granted;
        }
        return $result;
    }

    /**
     * Belohnung für die Antwort (Task 25): wie vom RewardService, dazu `unlockedCards` – die Kartendefinitionen der
     * freigeschalteten Zauber aus dem aktuellen Content (CombatView::cardDef), damit der Siegbildschirm Namen und Karte
     * zeigt, ohne etwas zu erfinden.
     * @param array<string, mixed> $rewards
     * @return array<string, mixed>
     */
    private function presentRewards(array $rewards): array
    {
        if (!is_array($rewards['unlocks'] ?? null)) {
            return $rewards; // {alreadyDone: true}: nichts vergeben, nichts anzuzeigen
        }
        $rewards['unlockedCards'] = $this->unlockedCards(array_values(array_filter($rewards['unlocks'], 'is_string')));
        return $rewards;
    }

    /**
     * @param list<string> $keys
     * @return array<string, array<string, mixed>>
     */
    private function unlockedCards(array $keys): array
    {
        $out = [];
        foreach ($keys as $key) {
            try {
                $out[$key] = CombatView::cardDef($key, $this->content->spell($key));
            } catch (\UnexpectedValueException) {
                // Unbekannter Zauber (Content geändert): ohne Karte, der Schlüssel bleibt in `unlocks`.
            }
        }
        return $out;
    }

    /**
     * Kampfstatistik für Sieg- und Niederlagenbildschirm (Spec 9.4, Task 25) aus ALLEN gespeicherten Ereignissen dieses
     * Kampfes (combat_events), nur wenn die Antwort das Ende trägt (victory/defeat). Reine Auswertung, schreibt nichts.
     * @param array<string, mixed> $view
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private function withSummary(array $view, array $row, BattleState $state, int $slot): array
    {
        if (!in_array($view['result'] ?? null, ['victory', 'defeat'], true)) {
            return $view;
        }
        $view['summary'] = CombatSummary::of($this->repo->events((int) $row['id'], 0), $state, $slot);
        return $view;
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
