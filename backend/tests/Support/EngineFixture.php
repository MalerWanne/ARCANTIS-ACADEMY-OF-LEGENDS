<?php

declare(strict_types=1);

namespace Arcantis\Tests\Support;

use Arcantis\Domain\Combat\Content\CombatContent;
use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\EventLog;
use Arcantis\Domain\Combat\Engine\Participant;
use Arcantis\Domain\Combat\Engine\Phase;
use Arcantis\Domain\Combat\Engine\Rng;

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
        return [
            'spells' => $c->spells(),
            'statuses' => $c->statuses(),
            'reactions' => $reactions,
            'combat' => $c->config(),
            'enemies' => [],
        ];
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
