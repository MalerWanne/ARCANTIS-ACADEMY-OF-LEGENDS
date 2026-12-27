<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Engine;

use Arcantis\Domain\Character\CharacterStats;
use Arcantis\Domain\Combat\Content\CombatContent;

/**
 * Öffentliche, reine Kampf-Engine (ohne Datenbank, Uhr und Zufall von außen). Regeln nach dem Start nur aus dem
 * eingefrorenen Snapshot (Ruling 13); Zufall nur aus dem Kampf-Seed, dessen Cursor in BattleState::rngCursor steht.
 *
 * Atomarität (Ruling 17): act, exchange, timeout und resume lassen den übergebenen Zustand bei jeder Ausnahme
 * unverändert. Eingangs wird der Zustand gegen den Snapshot geprüft (CorruptStateException); Inhaltsfehler aus der
 * Tiefe der Engine (InvalidArgumentException, TypeError, ValueError) werden ebenfalls als CorruptStateException
 * gemeldet – beschädigter Zustand erscheint nie als allgemeiner Fehler.
 *
 * Jede erfolgreiche schreibende Methode erhöht `version` um 1 (resume ohne Pause ändert nichts).
 *
 * @phpstan-type Event array{seq: int, round: int, type: string, payload: array<string, mixed>}
 */
final class CombatEngine
{
    /** Geschätzte Abspieldauer je Ereignistyp in ms (Darstellungsschätzung, kein Regelwert; gedeckelt animationGraceMsMax). */
    private const GRACE_MS = [
        'round_start' => 600, 'cast' => 1200, 'miss' => 400, 'crit' => 300, 'damage' => 500, 'absorb' => 300,
        'heal' => 500, 'status_add' => 250, 'status_tick' => 400, 'status_expire' => 150, 'reaction' => 1500,
        'summon' => 1500, 'shield_break' => 400, 'phase_change' => 2500, 'announce' => 800, 'defeat' => 1200,
        'status_resist' => 300, 'announce_cancel' => 300, 'draw' => 300, 'mercy_draw' => 300, 'exchange' => 300,
    ];

    /**
     * Abspielzugabe der ersten Runde zusätzlich zu ihren Ereignissen (M3-C Task 26): Der Client zeigt vor den
     * Startereignissen den Übergang Welt → Arena (Spec §8.1, volle Fassung 2,2 s; client/src/battle/transition.ts) und im
     * Bosskampf das Erwachen des Bosses (volle Fassung 3,8 s; client/src/battle/bossStaging.ts introDuration). Ohne diese
     * Zugabe verkürzte die Inszenierung die Entscheidungszeit von Runde 1 (Befund Task 24: 24 s statt 30 s). Die Summe
     * bleibt unter animationGraceMsMax gedeckelt; der Client verlängert die Frist nie selbst (er zeigt deadlineAt).
     * Kurze Animationen und reduzierte Bewegung brauchen weniger – die Zugabe richtet sich nach der längsten Fassung.
     */
    public const OPENING_GRACE_MS = 2200;
    public const BOSS_INTRO_GRACE_MS = 3800;

    /**
     * Legt einen Kampf an, friert die Definitionen ein und führt Runde 1 bis SELECT_ACTION aus.
     * @param list<array{characterId: int, name: string, school: string, level: int, deck: list<string>, hpMax?: int, manaMax?: int, initiative?: int}> $players
     * @param list<array{enemyKey: string}> $enemies
     * @return array{state: BattleState, events: list<Event>}
     */
    public static function create(string $kind, array $players, array $enemies, CombatContent $c, string $seedHex, int $nowMs): array
    {
        if (!in_array($kind, BattleState::KINDS, true)) {
            throw new \InvalidArgumentException('Unbekannte Kampfart: ' . $kind);
        }
        if ($players === [] || $enemies === []) {
            throw new \InvalidArgumentException('Spieler und Gegner erforderlich');
        }
        $rng = Rng::fromSeed($seedHex);
        $s = new BattleState($kind, 0, Phase::INIT, 1, 0, 0, [], self::snapshot($c, $enemies));
        $s->seedHex = $seedHex;
        $slot = 0;
        $initiative = self::initiativeConfig($s);
        foreach ($players as $pl) {
            foreach ($pl['deck'] as $key) {
                if (!isset($c->spells()[$key])) {
                    throw new \InvalidArgumentException('Unbekannter Zauber im Deck: ' . $key);
                }
            }
            $stats = isset($pl['hpMax'], $pl['manaMax']) ? null : CharacterStats::for($pl['level'], 0, $pl['school']);
            $hp = $pl['hpMax'] ?? $stats['hpMax'] ?? 1;
            $mana = $pl['manaMax'] ?? $stats['manaMax'] ?? 0;
            $p = new Participant(
                $slot, RoundResolver::PLAYER_TEAM, 'player', $pl['characterId'], null, $pl['name'], $pl['school'], $pl['level'],
                $hp, $hp, $mana, $mana, RoundResolver::essence($s, 'start'), $pl['initiative'] ?? $initiative,
            );
            // Tutorial (Ruling 25): festes Lehrdeck in der Reihenfolge von DeckBuilder::tutorialDeck, ungemischt.
            $cards = RoundResolver::cards($s, $pl['deck']);
            $p->deck = $kind === 'tutorial' ? $cards : $rng->shuffle($cards);
            $s->participants[$slot++] = $p;
        }
        foreach ($enemies as $en) {
            $def = StatusEngine::enemyDef($s, $en['enemyKey']) ?? throw new \InvalidArgumentException('Unbekannter Gegner: ' . $en['enemyKey']);
            $tutorial = $kind === 'tutorial' && is_array($def['tutorialDeck'] ?? null);
            $s->participants[$slot] = RoundResolver::enemyParticipant($s, $slot, $en['enemyKey'], $def, 'enemy', $tutorial, $rng);
            $slot++;
        }
        if ($kind === 'tutorial') {
            $s->tutorial = ['step' => 0];
        }
        BossRules::init($s);
        $log = self::log($s);
        $log->beginAction();
        foreach ($s->participants as $p) {
            if ($p->enemyKey !== null) {
                StatusEngine::applyStartStatuses($s, $p->slot, $log);
            }
        }
        RoundResolver::openRound($s, $rng, $log);
        self::finish($s, $rng, $log, $nowMs);
        $s->animationGraceMs = self::openingGraceMs($s, $log->all());
        $s->version = 1;
        $s->validateAgainstSnapshot();
        return ['state' => $s, 'events' => $log->all()];
    }

    /**
     * Verbindliche Aktion eines Spielers für die laufende Runde; Solo löst sofort auf.
     * @param array{action: string, cardInstance?: string, targetSlot?: int|null} $action
     * @return list<Event>
     * @throws RuleViolation invalid_action | invalid_actor | invalid_card | invalid_target | insufficient_essence |
     *         insufficient_mana | flee_forbidden | combat_paused | not_in_combat
     */
    public static function act(BattleState $s, int $slot, array $action, int $nowMs): array
    {
        return self::atomic($s, static function () use ($s, $slot, $action, $nowMs): array {
            $kind = $action['action'];
            if ($s->phase->isTerminal()) {
                throw new RuleViolation('not_in_combat');
            }
            $p = self::player($s, $slot);
            if ($kind === 'flee') {
                if ($s->kind === 'tutorial') {
                    throw new RuleViolation('flee_forbidden');
                }
                self::expectPhase($s, [Phase::SELECT_ACTION, Phase::PAUSED]);
                $rng = self::rng($s);
                $log = self::log($s);
                $log->beginAction();
                Phase::assertTransition($s->phase, Phase::FLED);
                $s->phase = Phase::FLED;
                $s->timeouts = 0;
                $log->push('flee', ['slot' => $slot]);
                $log->push('result', ['result' => 'fled', 'round' => $s->round]);
                self::finish($s, $rng, $log, $nowMs);
                return $log->all();
            }
            self::expectPhase($s, [Phase::SELECT_ACTION]);
            $resolved = ['action' => 'pass'];
            if ($kind === 'cast') {
                $resolved = self::validateCast($s, $p, $action);
            } elseif ($kind !== 'pass') {
                throw new RuleViolation('invalid_action');
            }
            $rng = self::rng($s);
            $log = self::log($s);
            $s->timeouts = 0;
            RoundResolver::resolve($s, [$slot => $resolved], $rng, $log);
            self::finish($s, $rng, $log, $nowMs);
            return $log->all();
        });
    }

    /**
     * Karte tauschen (Spec 14.2): Handkarte unter den Ziehstapel, oberste ziehen; 1× je Runde, 3× je Kampf, verbraucht
     * keine Aktion, ressourcenneutral. Leerer Ziehstapel → zuerst die gemischte Ablage (wie beim Ziehen).
     * @return list<Event>
     * @throws RuleViolation exchange_limit | invalid_card | invalid_actor | combat_paused | not_in_combat
     */
    public static function exchange(BattleState $s, int $slot, string $cardInstance): array
    {
        return self::atomic($s, static function () use ($s, $slot, $cardInstance): array {
            if ($s->phase->isTerminal()) {
                throw new RuleViolation('not_in_combat');
            }
            $p = self::player($s, $slot);
            self::expectPhase($s, [Phase::SELECT_ACTION]);
            $ex = $s->snapshot['combat']['exchange'] ?? null;
            $perRound = is_array($ex) && is_int($ex['perRound'] ?? null) ? $ex['perRound'] : throw new CorruptStateException('exchange fehlt');
            $perCombat = is_int($ex['perCombat'] ?? null) ? $ex['perCombat'] : throw new CorruptStateException('exchange fehlt');
            if ($p->exchangesRound >= $perRound || $p->exchangesTotal >= $perCombat) {
                throw new RuleViolation('exchange_limit');
            }
            $idx = self::handIndex($p, $cardInstance) ?? throw new RuleViolation('invalid_card');
            $rng = self::rng($s);
            $log = self::log($s);
            $log->beginAction();
            if ($p->deck === [] && $p->discard !== []) {
                $p->deck = EffectEngine::reshuffle($s, $p->discard, $rng);
                $p->discard = [];
            }
            $p->deck[] = $p->hand[$idx];
            array_splice($p->hand, $idx, 1);
            $top = array_shift($p->deck);
            if ($top !== null) {
                $p->hand[] = $top;
            }
            $p->exchangesRound++;
            $p->exchangesTotal++;
            $log->push('exchange', [
                'slot' => $slot, 'remainingRound' => $perRound - $p->exchangesRound, 'remainingTotal' => $perCombat - $p->exchangesTotal,
            ]);
            $s->rngCursor = $rng->cursor();
            $s->seq = $log->seq();
            $s->version++;
            return $log->all();
        });
    }

    /**
     * Genau eine abgelaufene Runde als `pass` aller Spieler (Ereignis `timeout`); nach pauseAfterTimeouts Fristen in
     * Folge ohne Spieleraktion → PAUSED (Ereignis `pause`). Die neue Runde öffnet zum Fristende der abgelaufenen.
     * @return list<Event>
     * @throws RuleViolation deadline_not_reached | combat_paused | not_in_combat
     */
    public static function timeout(BattleState $s, int $nowMs): array
    {
        return self::atomic($s, static function () use ($s, $nowMs): array {
            if ($s->phase->isTerminal()) {
                throw new RuleViolation('not_in_combat');
            }
            self::expectPhase($s, [Phase::SELECT_ACTION]);
            $deadline = self::deadlineMs($s);
            if ($nowMs < $deadline) {
                throw new RuleViolation('deadline_not_reached');
            }
            $rng = self::rng($s);
            $log = self::log($s);
            $log->beginAction();
            $s->timeouts++;
            $log->push('timeout', ['round' => $s->round, 'timeouts' => $s->timeouts]);
            RoundResolver::resolve($s, [], $rng, $log);
            if (!$s->phase->isTerminal() && $s->timeouts >= RoundResolver::config($s, 'pauseAfterTimeouts')) {
                Phase::assertTransition($s->phase, Phase::PAUSED);
                $s->phase = Phase::PAUSED;
                $log->beginAction();
                $log->push('pause', ['round' => $s->round, 'timeouts' => $s->timeouts]);
            }
            self::finish($s, $rng, $log, $deadline);
            return $log->all();
        });
    }

    /**
     * Setzt einen pausierten Kampf fort: neue Frist ab $nowMs, Fristzähler zurück. Ohne Pause: keine Änderung.
     * @return list<Event>
     * @throws RuleViolation not_in_combat
     */
    public static function resume(BattleState $s, int $nowMs): array
    {
        return self::atomic($s, static function () use ($s, $nowMs): array {
            if ($s->phase->isTerminal()) {
                throw new RuleViolation('not_in_combat');
            }
            if ($s->phase !== Phase::PAUSED) {
                return [];
            }
            $log = self::log($s);
            $log->beginAction();
            Phase::assertTransition($s->phase, Phase::SELECT_ACTION);
            $s->phase = Phase::SELECT_ACTION;
            $s->timeouts = 0;
            $log->push('resume', ['round' => $s->round]);
            $s->seq = $log->seq();
            $s->roundOpenedAtMs = $nowMs;
            $s->animationGraceMs = 0;
            $s->version++;
            return $log->all();
        });
    }

    /** Frist der laufenden Runde: Rundenöffnung + Abspielzugabe (≤ animationGraceMsMax) + decisionSeconds. */
    public static function deadlineMs(BattleState $s): int
    {
        $grace = min(RoundResolver::config($s, 'animationGraceMsMax'), max(0, $s->animationGraceMs));
        return $s->roundOpenedAtMs + $grace + RoundResolver::config($s, 'decisionSeconds') * 1000;
    }

    /** @param list<Event> $events geschätzte Abspieldauer, gedeckelt */
    public static function graceMs(BattleState $s, array $events): int
    {
        $sum = 0;
        foreach ($events as $e) {
            $sum += self::GRACE_MS[$e['type']] ?? 0;
        }
        return min(RoundResolver::config($s, 'animationGraceMsMax'), $sum);
    }

    /**
     * Abspielzugabe der ersten Runde: Startereignisse + Übergang (+ Erwachen im Bosskampf), gedeckelt animationGraceMsMax.
     * @param list<Event> $events
     */
    public static function openingGraceMs(BattleState $s, array $events): int
    {
        $sum = self::OPENING_GRACE_MS + ($s->kind === 'boss' ? self::BOSS_INTRO_GRACE_MS : 0);
        foreach ($events as $e) {
            $sum += self::GRACE_MS[$e['type']] ?? 0;
        }
        return min(RoundResolver::config($s, 'animationGraceMsMax'), $sum);
    }

    public static function result(BattleState $s): ?string
    {
        return match ($s->phase) {
            Phase::VICTORY => 'victory',
            Phase::DEFEAT => 'defeat',
            Phase::FLED => 'fled',
            default => null,
        };
    }

    // ---------------------------------------------------------------------------------------------

    /**
     * @template T
     * @param callable(): T $fn
     * @return T
     */
    private static function atomic(BattleState $s, callable $fn): mixed
    {
        $backup = serialize($s);
        $objects = $s->participants;
        try {
            $s->validateAgainstSnapshot();
            return $fn();
        } catch (\Throwable $e) {
            self::restore($s, $backup, $objects);
            if ($e instanceof \InvalidArgumentException || $e instanceof \TypeError || $e instanceof \ValueError) {
                throw new CorruptStateException('Kampfzustand oder Snapshot ungültig: ' . $e->getMessage(), 0, $e);
            }
            throw $e;
        }
    }

    /**
     * Stellt den Zustand aus der Sicherung wieder her – in place, auch die Teilnehmerobjekte (Aufrufer dürfen
     * Referenzen auf Participant halten); während des Aufrufs hinzugekommene Teilnehmer (Beschwörungen) entfallen.
     * @param array<int, Participant> $objects Teilnehmerobjekte vor dem Aufruf
     */
    private static function restore(BattleState $s, string $backup, array $objects): void
    {
        $copy = unserialize($backup, ['allowed_classes' => [BattleState::class, Participant::class, Phase::class]]);
        if (!$copy instanceof BattleState) {
            throw new \LogicException('Sicherung des Kampfzustands unlesbar');
        }
        foreach (get_object_vars($copy) as $prop => $value) {
            if ($prop !== 'participants') {
                $s->{$prop} = $value;
            }
        }
        $parts = [];
        foreach ($copy->participants as $slot => $saved) {
            $target = $objects[$slot] ?? $saved;
            foreach (get_object_vars($saved) as $prop => $value) {
                $target->{$prop} = $value;
            }
            $parts[$slot] = $target;
        }
        $s->participants = $parts;
    }

    /**
     * @param array{action: string, cardInstance?: string, targetSlot?: int|null} $action
     * @return array{action: string, card: string, target: int|null}
     */
    private static function validateCast(BattleState $s, Participant $p, array $action): array
    {
        $cardId = $action['cardInstance'] ?? null;
        $idx = is_string($cardId) ? self::handIndex($p, $cardId) : null;
        if ($idx === null || !is_string($cardId)) {
            throw new RuleViolation('invalid_card');
        }
        $spell = RoundResolver::spell($s, $p->hand[$idx]['spell']);
        $targetSlot = $action['targetSlot'] ?? null;
        $target = null;
        $kind = $spell['target'] ?? null;
        if ($kind === 'enemy') {
            $t = $targetSlot !== null ? ($s->participants[$targetSlot] ?? null) : null;
            if ($t === null || $t->team === $p->team || $t->defeated) {
                throw new RuleViolation('invalid_target');
            }
            $target = $targetSlot;
        } elseif ($kind === 'ally' && $targetSlot !== null) {
            $t = $s->participants[$targetSlot] ?? null;
            if ($t === null || $t->team !== $p->team || $t->defeated) {
                throw new RuleViolation('invalid_target');
            }
            $target = $targetSlot;
        }
        [$essence, $mana] = RoundResolver::cost($spell);
        if ($essence > $p->essence) {
            throw new RuleViolation('insufficient_essence');
        }
        if ($mana > $p->mana) {
            throw new RuleViolation('insufficient_mana');
        }
        return ['action' => 'cast', 'card' => $cardId, 'target' => $target];
    }

    private static function player(BattleState $s, int $slot): Participant
    {
        $p = $s->participants[$slot] ?? null;
        if ($p === null || $p->team !== RoundResolver::PLAYER_TEAM || $p->defeated) {
            throw new RuleViolation('invalid_actor');
        }
        return $p;
    }

    /** @param list<Phase> $allowed */
    private static function expectPhase(BattleState $s, array $allowed): void
    {
        if (!in_array($s->phase, $allowed, true)) {
            throw new RuleViolation($s->phase === Phase::PAUSED ? 'combat_paused' : 'illegal_transition');
        }
    }

    private static function handIndex(Participant $p, string $cardId): ?int
    {
        foreach ($p->hand as $i => $c) {
            if ($c['id'] === $cardId) {
                return $i;
            }
        }
        return null;
    }

    private static function rng(BattleState $s): Rng
    {
        if ($s->seedHex === null) {
            throw new \LogicException('Kampf-Seed nicht gesetzt (BattleState::$seedHex nach dem Laden setzen)');
        }
        return Rng::fromSeed($s->seedHex, $s->rngCursor);
    }

    private static function log(BattleState $s): EventLog
    {
        return new EventLog($s->seq, $s->round, RoundResolver::config($s, 'maxEventsPerAction'));
    }

    /** Schreibt Cursor, Folgenummer, Rundenöffnung und Abspielzugabe zurück; Version +1. */
    private static function finish(BattleState $s, Rng $rng, EventLog $log, int $openedAtMs): void
    {
        $s->rngCursor = $rng->cursor();
        $s->seq = $log->seq();
        $s->roundOpenedAtMs = $openedAtMs;
        $s->animationGraceMs = self::graceMs($s, $log->all());
        $s->version++;
    }

    private static function initiativeConfig(BattleState $s): int
    {
        $v = $s->snapshot['combat']['initiative']['player'] ?? null;
        return is_int($v) ? $v : throw new CorruptStateException('initiative.player fehlt');
    }

    /**
     * Snapshot (Ruling 13): alle 24 Zauber, die Fähigkeiten der beteiligten und beschwörbaren Gegner, alle Status und
     * Reaktionen, combat.json, die Gegnerdaten (ohne Fähigkeitsliste).
     * @param list<array{enemyKey: string}> $enemies
     * @return array<string, mixed>
     */
    private static function snapshot(CombatContent $c, array $enemies): array
    {
        $keys = [];
        foreach ($enemies as $en) {
            $keys[$en['enemyKey']] = true;
            $boss = $c->enemy($en['enemyKey'])['boss'] ?? null;
            $summon = is_array($boss) && is_array($boss['summon'] ?? null) ? ($boss['summon']['enemy'] ?? null) : null;
            if (is_string($summon)) {
                $keys[$summon] = true;
            }
        }
        $spells = $c->spells();
        $out = [];
        foreach (array_keys($keys) as $key) {
            $e = $c->enemy((string) $key);
            foreach ($c->abilities() as $abilityKey => $ability) {
                if (str_starts_with($abilityKey, 'enemy.' . $key . '.')) {
                    $spells[$abilityKey] = $ability;
                }
            }
            unset($e['abilities']);
            $out[(string) $key] = $e;
        }
        $reactions = [];
        foreach ($c->reactions() as $r) {
            $reactions[$r['key']] = $r;
        }
        return [
            'spells' => $spells, 'statuses' => $c->statuses(), 'reactions' => $reactions, 'combat' => $c->config(),
            'enemies' => $out, 'contentHash' => $c->hash(),
        ];
    }
}
