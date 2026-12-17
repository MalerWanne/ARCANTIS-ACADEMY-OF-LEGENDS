<?php

declare(strict_types=1);

namespace Arcantis\Tests\Support;

use Arcantis\Domain\Combat\CombatRepository;
use Arcantis\Domain\Combat\Content\CombatContent;
use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\CombatEngine;
use Arcantis\Domain\Combat\Engine\EventLog;
use Arcantis\Domain\Combat\Engine\Participant;
use Arcantis\Domain\Combat\Engine\Phase;
use Arcantis\Domain\Combat\Engine\Rng;
use Arcantis\Domain\Combat\Engine\StatusEngine;
use Arcantis\Infra\Clock;
use Arcantis\Infra\Crypto;
use Arcantis\Infra\Database;

/**
 * Testhelfer für die reine Engine: Snapshot aus den echten Inhalten (Ruling 13:
 * {spells, statuses, reactions, combat, enemies}) und kleine Zustände mit Spieler (Slot 0) und Gegnern.
 */
final class EngineFixture
{
    private static ?CombatContent $content = null;

    public static function content(): CombatContent
    {
        return self::$content ??= CombatContent::load(ARCANTIS_ROOT . '/content', ARCANTIS_ROOT . '/shared/data');
    }

    /** @return array<string, mixed> */
    public static function snapshot(): array
    {
        $c = self::content();
        $reactions = [];
        foreach ($c->reactions() as $r) {
            $reactions[$r['key']] = $r;
        }
        // Gegnerfähigkeiten liegen wie Zauber unter `spells` (dort sucht die Rundenauflösung jede Karte),
        // `enemies` hält die übrigen Gegnerdaten (Profil, Deck, Startstatus, Bossdaten) ohne die Fähigkeitsliste.
        $enemies = [];
        foreach ($c->enemies() as $key => $e) {
            unset($e['abilities']);
            $enemies[$key] = $e;
        }
        return [
            'spells' => $c->spells() + $c->abilities(),
            'statuses' => $c->statuses(),
            'reactions' => $reactions,
            'combat' => $c->config(),
            'enemies' => $enemies,
        ];
    }

    /**
     * Gegner aus content/enemies.json: Deck aus `deck` (mit $rng gemischt) oder in fester Reihenfolge
     * (`tutorialDeck`, $tutorial), 5 Handkarten, Startessenz aus combat.json. Karten-IDs c-<slot·100+i>.
     */
    public static function enemyFrom(string $key, int $slot, ?Rng $rng = null, bool $tutorial = false): Participant
    {
        $e = self::content()->enemy($key);
        $keys = $tutorial ? ($e['tutorialDeck'] ?? $e['deck']) : $e['deck'];
        $cards = [];
        foreach ($keys as $i => $spell) {
            $cards[] = ['id' => 'c-' . ($slot * 100 + $i), 'spell' => $spell];
        }
        if (!$tutorial && $rng !== null) {
            $cards = $rng->shuffle($cards);
        }
        $hand = array_splice($cards, 0, 5);
        $p = new Participant($slot, 'enemy', 'enemy', null, $key, $e['name'], $e['school'], $e['level'], $e['hp'], $e['hp'], $e['mana'], $e['mana'], 2, $e['initiative']);
        $p->deck = $cards;
        $p->hand = $hand;
        return $p;
    }

    /** Spieler (Slot 0) gegen einen Inhaltsgegner (Slot 1) mit angewandten Startstatus. */
    public static function versus(string $enemyKey, string $playerSchool = 'frost', ?Rng $rng = null): BattleState
    {
        $s = self::state([self::player(0, $playerSchool), self::enemyFrom($enemyKey, 1, $rng)]);
        StatusEngine::applyStartStatuses($s, 1, self::log());
        return $s;
    }

    /** @return array<string, mixed> Zauberdefinition aus dem Snapshot, optional mit überschriebenen Feldern */
    public static function spell(string $key, array $override = []): array
    {
        $spell = self::content()->spell($key);
        return array_replace($spell, $override);
    }

    public static function player(int $slot = 0, string $school = 'frost', int $hp = 200, int $hpMax = 200): Participant
    {
        return new Participant($slot, 'player', 'player', 1, null, 'Spieler', $school, 3, $hp, $hpMax, 50, 50, 3, 10);
    }

    public static function enemy(int $slot, string $school = 'neutral', int $hp = 300, int $hpMax = 300): Participant
    {
        return new Participant($slot, 'enemy', 'enemy', null, 'dummy', 'Gegner ' . $slot, $school, 1, $hp, $hpMax, 0, 0, 0, 5);
    }

    /** @param list<Participant> $participants */
    public static function state(array $participants): BattleState
    {
        $bySlot = [];
        foreach ($participants as $p) {
            $bySlot[$p->slot] = $p;
        }
        ksort($bySlot);
        return new BattleState('pve', 1, Phase::RESOLVE_ACTIONS, 1, 0, 0, $bySlot, self::snapshot());
    }

    /** Spieler (Slot 0, Frost) gegen $enemies neutrale Gegner (Slots 1…n). */
    public static function duel(int $enemies = 1, string $playerSchool = 'frost'): BattleState
    {
        $ps = [self::player(0, $playerSchool)];
        for ($i = 1; $i <= $enemies; $i++) {
            $ps[] = self::enemy($i);
        }
        return self::state($ps);
    }

    /**
     * Kampf über CombatEngine::create (Spieler Slot 0, Gegner ab Slot 1), Stand: Runde 1, SELECT_ACTION.
     * Standarddeck: 6× Eissplitter, 3× Kristallschild, 3× Lebensfunke.
     * @param list<string>|null $deck
     * @param array<string, int> $player zusätzliche Spielerfelder (hpMax, manaMax, initiative)
     */
    public static function combat(string $kind = 'pve', string $enemy = 'training_dummy', string $school = 'frost', ?array $deck = null, string $seed = '5eed', array $player = []): BattleState
    {
        $deck ??= [...array_fill(0, 6, 'frost.eissplitter'), ...array_fill(0, 3, 'frost.kristallschild'), ...array_fill(0, 3, 'nature.lebensfunke')];
        $pl = ['characterId' => 7, 'name' => 'Testschüler', 'school' => $school, 'level' => 3, 'deck' => $deck] + $player;
        return CombatEngine::create($kind, [$pl], [['enemyKey' => $enemy]], self::content(), $seed, 1000)['state'];
    }

    /**
     * Echte laufende Kampfsitzung (Trainingspuppe, Runde 1) für eine Kampfreferenz, die ein M3-A-Test über
     * CombatState::enter/CombatGate mit einer Attrappe vergeben hat. Seit M3-B Task 11 gibt die Kampf-Recovery eine
     * in_combat-Zeile ohne laufende Sitzung bei der nächsten schreibenden Weltanfrage frei; wer „Welt im Kampf gesperrt“
     * prüft, braucht deshalb eine Sitzung. Teilnehmer Slot 0 ist $characterId.
     * @return int combat_sessions.id
     */
    public static function persistSession(Database $db, Crypto $crypto, Clock $clock, int $characterId, string $ref): int
    {
        $deck = [...array_fill(0, 6, 'frost.eissplitter'), ...array_fill(0, 3, 'frost.kristallschild'), ...array_fill(0, 3, 'nature.lebensfunke')];
        $created = CombatEngine::create('pve', [['characterId' => $characterId, 'name' => 'Testschüler', 'school' => 'frost', 'level' => 1, 'deck' => $deck]],
            [['enemyKey' => 'training_dummy']], self::content(), '5eed', (int) round($clock->micro() * 1000));
        $id = (new CombatRepository($db, $crypto, $clock))->create(
            ['ref' => $ref, 'kind' => 'pve', 'arena' => 'arena.training', 'spawn_key' => null, 'seed' => '5eed', 'rules_version' => 1],
            $created['state'],
            $created['events'],
        );
        $db->run('UPDATE character_combat_state SET combat_id = ? WHERE character_id = ? AND combat_ref = ?', [$id, $characterId, $ref]);
        return $id;
    }

    /** Erste Handkarte mit diesem Zauber (Karten-ID); legt sie notfalls auf die Hand, indem die erste Handkarte umgewidmet wird. */
    public static function cardFor(Participant $p, string $spell): string
    {
        foreach ($p->hand as $c) {
            if ($c['spell'] === $spell) {
                return $c['id'];
            }
        }
        $p->hand[0]['spell'] = $spell;
        return $p->hand[0]['id'];
    }

    public static function log(): EventLog
    {
        $log = new EventLog();
        $log->beginAction();
        return $log;
    }

    public static function rng(string $seed = 'abc123'): Rng
    {
        return Rng::fromSeed($seed);
    }

    /**
     * Erster Seed (aus einer festen Folge), dessen erste Ziehung int(1,100) die Bedingung erfüllt.
     * @param callable(int): bool $accept
     */
    public static function seedWhereFirstRoll(callable $accept): string
    {
        for ($i = 1; $i < 10000; $i++) {
            $seed = dechex(0x1000 + $i);
            if ($accept(Rng::fromSeed($seed)->int(1, 100))) {
                return $seed;
            }
        }
        throw new \RuntimeException('kein Seed gefunden');
    }

    /**
     * @param list<array{seq: int, round: int, type: string, payload: array<string, mixed>}> $events
     * @return list<array<string, mixed>>
     */
    public static function ofType(array $events, string $type): array
    {
        $out = [];
        foreach ($events as $e) {
            if ($e['type'] === $type) {
                $out[] = $e['payload'];
            }
        }
        return $out;
    }

    /** @return array{key: string, turns: int, stacks: int, sourceSlot: int, order: int, value: int, school: string|null, ticks: int}|null */
    public static function status(Participant $p, string $key): ?array
    {
        foreach ($p->statuses as $s) {
            if ($s['key'] === $key) {
                return $s;
            }
        }
        return null;
    }
}
