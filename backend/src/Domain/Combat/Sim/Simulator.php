<?php

declare(strict_types=1);

namespace Arcantis\Domain\Combat\Sim;

use Arcantis\Domain\Character\CharacterStats;
use Arcantis\Domain\Combat\Content\CombatContent;
use Arcantis\Domain\Combat\Engine\BattleState;
use Arcantis\Domain\Combat\Engine\CombatEngine;
use Arcantis\Domain\Combat\Engine\DeckBuilder;
use Arcantis\Domain\Combat\Engine\EventLog;
use Arcantis\Domain\Combat\Engine\Participant;
use Arcantis\Domain\Combat\Engine\Rng;
use Arcantis\Domain\Combat\Engine\RoundResolver;

/**
 * `sim:combat`: Kämpfe mit der reinen Engine (CombatEngine, ohne Datenbank, Uhr und Zufall von außen) und
 * SimplePlayerPolicy. Gleicher Seed → gleiches Ergebnis.
 *
 * Methode je Paarung (Schule × Gegner):
 * - Spielerstufe = Stufe des Gegners (Gebietsstufe); Boss: `boss.requires.level` (3); Tutorial: Stufe 1.
 * - Deck = DeckBuilder::build(Schule, Stufe, Freischaltungen) mit den Freischaltungen nach dem Kampftutorial
 *   (eigene Zauber bis zur Stufe + Kristallschild, Lebensfunke, Partner-Grundzauber), ohne Boss-Erstsieg.
 *   Tutorial: DeckBuilder::tutorialDeck, Kampfart `tutorial` (Lehrskript der Puppe).
 * - LP/Mana aus stats.json (CharacterStats), Initiative aus combat.json – wie CombatService::start.
 * - Kampf-Seed je Lauf: sha256("sim:<seed>:<schule>:<gegner>:<lauf>"). Nach MAX_ROUNDS Runden ohne Ergebnis zählt
 *   der Kampf als `stalled` (kein Sieg).
 *
 * Boss (Spec 14.6): `phase` = erreichte Bossphase am Kampfende (0 ohne Boss), `judgements` = gewirkte „Urteil“-Schläge
 * des Bosses; die Zusammenfassung zählt Kämpfe, die Phase 3 erreichen (`phase3Pct`), Kämpfe mit mindestens einem Urteil
 * (`judgementFightPct`) und Urteile je Kampf.
 *
 * @phpstan-type FightResult array{result: string, rounds: int, hp: int, hpMax: int, reactions: int, casts: int, spells: array<string, int>, phase: int, judgements: int}
 * @phpstan-type Summary array{school: string, enemy: string, level: int, runs: int, wins: int, defeats: int, stalled: int, winRate: float, avgRounds: float, avgHpLeftPct: float, reactionsPerFight: float, reactionFightPct: float, castRate: float, phase3Pct: float, judgementFightPct: float, judgementsPerFight: float, spells: array<string, int>}
 */
final class Simulator
{
    public const MAX_ROUNDS = 60;
    public const TUTORIAL = 'tutorial';

    public function __construct(private readonly CombatContent $content)
    {
    }

    /** @return list<string> Schulen in der Reihenfolge, in der sie zuerst unter den Zaubern (content/spells) vorkommen */
    public function schools(): array
    {
        $schools = [];
        foreach ($this->content->spells() as $spell) {
            $schools[$spell['school']] = true;
        }
        return array_keys($schools);
    }

    /**
     * Gegner der Zielwerte: alle Standardgegner (kind pve), danach der Boss (Beschwörungen nicht).
     * @return list<string>
     */
    public function enemies(): array
    {
        $pve = [];
        $boss = [];
        foreach ($this->content->enemies() as $key => $e) {
            if (($e['kind'] ?? null) === 'pve') {
                $pve[] = (string) $key;
            } elseif (($e['kind'] ?? null) === 'boss') {
                $boss[] = (string) $key;
            }
        }
        return [...$pve, ...$boss];
    }

    public function isBoss(string $enemy): bool
    {
        return $enemy !== self::TUTORIAL && ($this->content->enemy($enemy)['kind'] ?? null) === 'boss';
    }

    /** Spielerstufe der Paarung: Gegnerstufe, Boss `requires.level`, Tutorial 1. */
    public function levelFor(string $enemy): int
    {
        if ($enemy === self::TUTORIAL) {
            return 1;
        }
        $e = $this->content->enemy($enemy);
        $requires = is_array($e['boss'] ?? null) && is_array($e['boss']['requires'] ?? null) ? $e['boss']['requires'] : [];
        if (is_int($requires['level'] ?? null)) {
            return $requires['level'];
        }
        return is_int($e['level'] ?? null) ? $e['level'] : 1;
    }

    /**
     * Freigeschaltete Zauber: eigene Schule bis zur Stufe + Tutorial-Freischaltungen.
     * @return list<string>
     */
    public function unlocked(string $school, int $level): array
    {
        $keys = [];
        foreach ($this->content->spells() as $key => $spell) {
            if ($spell['school'] === $school && preg_match('/^level(\d+)$/', $spell['unlock'], $m) === 1 && (int) $m[1] <= $level) {
                $keys[] = (string) $key;
            }
        }
        return array_values(array_unique([...$keys, ...DeckBuilder::tutorialUnlocks($school, $this->content)]));
    }

    /** @return list<string> */
    public function deckFor(string $school, string $enemy): array
    {
        if ($enemy === self::TUTORIAL) {
            return DeckBuilder::tutorialDeck($school, $this->content);
        }
        $level = $this->levelFor($enemy);
        return DeckBuilder::build($school, $level, $this->unlocked($school, $level), false, $this->content);
    }

    public static function seedHex(int $seed, string $school, string $enemy, int $run): string
    {
        return hash('sha256', 'sim:' . $seed . ':' . $school . ':' . $enemy . ':' . $run);
    }

    /**
     * Ein Kampf bis zum Ergebnis (höchstens MAX_ROUNDS Runden).
     * @return FightResult
     */
    public function fight(string $school, string $enemy, string $seedHex): array
    {
        $created = $this->create($school, $enemy, $seedHex);
        $s = $created['state'];
        $policyRng = Rng::fromSeed(hash('sha256', $seedHex . ':policy'));
        $stats = ['reactions' => 0, 'casts' => 0, 'spells' => [], 'judgements' => 0];
        $judgement = $this->judgementAbility($enemy);
        $this->count($created['events'], $stats, $judgement);
        while (CombatEngine::result($s) === null && $s->round <= self::MAX_ROUNDS) {
            $action = SimplePlayerPolicy::choose($s, 0, $policyRng);
            $this->count(CombatEngine::act($s, 0, $action, 0), $stats, $judgement);
        }
        $me = $s->participants[0];
        return [
            'result' => CombatEngine::result($s) ?? 'stalled',
            'rounds' => $s->round,
            'hp' => $me->hp,
            'hpMax' => $me->hpMax,
            'reactions' => $stats['reactions'],
            'casts' => $stats['casts'],
            'spells' => $stats['spells'],
            'phase' => is_array($s->boss) && is_int($s->boss['phase'] ?? null) ? $s->boss['phase'] : 0,
            'judgements' => $stats['judgements'],
        ];
    }

    /**
     * $runs Kämpfe einer Paarung mit den Seeds seedHex($seed, …, 0 … runs−1).
     * @return Summary
     */
    public function pairing(string $school, string $enemy, int $runs, int $seed): array
    {
        $wins = $defeats = $stalled = $rounds = $reactions = $reactionFights = $casts = $phase3 = $judgementFights = $judgements = 0;
        $hpLeftPct = 0.0;
        $spells = [];
        for ($i = 0; $i < $runs; $i++) {
            $r = $this->fight($school, $enemy, self::seedHex($seed, $school, $enemy, $i));
            $rounds += $r['rounds'];
            $reactions += $r['reactions'];
            $reactionFights += $r['reactions'] > 0 ? 1 : 0;
            $casts += $r['casts'];
            $phase3 += $r['phase'] >= 3 ? 1 : 0;
            $judgementFights += $r['judgements'] > 0 ? 1 : 0;
            $judgements += $r['judgements'];
            foreach ($r['spells'] as $k => $n) {
                $spells[$k] = ($spells[$k] ?? 0) + $n;
            }
            match ($r['result']) {
                'victory' => $wins++,
                'defeat' => $defeats++,
                default => $stalled++,
            };
            if ($r['result'] === 'victory') {
                $hpLeftPct += 100 * $r['hp'] / max(1, $r['hpMax']);
            }
        }
        ksort($spells);
        $n = max(1, $runs);
        return [
            'school' => $school, 'enemy' => $enemy, 'level' => $this->levelFor($enemy), 'runs' => $runs,
            'wins' => $wins, 'defeats' => $defeats, 'stalled' => $stalled,
            'winRate' => round(100 * $wins / $n, 1),
            'avgRounds' => round($rounds / $n, 2),
            'avgHpLeftPct' => $wins > 0 ? round($hpLeftPct / $wins, 1) : 0.0,
            'reactionsPerFight' => round($reactions / $n, 2),
            'reactionFightPct' => round(100 * $reactionFights / $n, 1),
            'castRate' => $rounds > 0 ? round(100 * $casts / $rounds, 1) : 0.0,
            'phase3Pct' => round(100 * $phase3 / $n, 1),
            'judgementFightPct' => round(100 * $judgementFights / $n, 1),
            'judgementsPerFight' => round($judgements / $n, 2),
            'spells' => $spells,
        ];
    }

    /**
     * Schule gegen Schule (informativ, Spec 9.7: 58-%-Grenze erst ab PvP M9): beide Seiten mit Stufe-3-Deck und
     * SimplePlayerPolicy, gleiche Initiative (Gleichstand per Seed). Liefert die Siegquote von $a (Slot 0) in %.
     * Technik: Kampf über CombatEngine::create gegen die Trainingspuppe, deren Slot dann durch einen Spieler-Teilnehmer
     * der Gegenseite ersetzt wird; die Runden löst RoundResolver::resolve mit beiden Aktionen auf.
     */
    public function duel(string $a, string $b, int $runs, int $seed): float
    {
        $wins = 0;
        for ($i = 0; $i < $runs; $i++) {
            $seedHex = self::seedHex($seed, $a, 'duel-' . $b, $i);
            $level = 3;
            $s = CombatEngine::create(
                'pve',
                [['characterId' => 1, 'name' => 'A', 'school' => $a, 'level' => $level, 'deck' => $this->duelDeck($a)]],
                [['enemyKey' => 'training_dummy']],
                $this->content,
                $seedHex,
                0,
            )['state'];
            $rng = Rng::fromSeed($seedHex, $s->rngCursor);
            $stats = CharacterStats::for($level, 0, $b);
            $foe = new Participant(1, RoundResolver::ENEMY_TEAM, 'enemy', 2, null, 'B', $b, $level,
                $stats['hpMax'], $stats['hpMax'], $stats['manaMax'], $stats['manaMax'], $s->participants[0]->essence, $s->participants[0]->initiative);
            $s->participants[1] = $foe;
            $foe->deck = $rng->shuffle(RoundResolver::cards($s, $this->duelDeck($b)));
            $foe->hand = array_splice($foe->deck, 0, RoundResolver::config($s, 'handSize'));
            $policyRng = Rng::fromSeed(hash('sha256', $seedHex . ':policy'));
            while (CombatEngine::result($s) === null && $s->round <= self::MAX_ROUNDS) {
                $actions = [];
                foreach ([0, 1] as $slot) {
                    $c = SimplePlayerPolicy::choose($s, $slot, $policyRng);
                    $actions[$slot] = $c['action'] === 'cast'
                        ? ['action' => 'cast', 'card' => $c['cardInstance'] ?? '', 'target' => $c['targetSlot'] ?? null]
                        : ['action' => 'pass'];
                }
                $log = new EventLog($s->seq, $s->round, RoundResolver::config($s, 'maxEventsPerAction'));
                RoundResolver::resolve($s, $actions, $rng, $log);
                $s->seq = $log->seq();
            }
            $wins += CombatEngine::result($s) === 'victory' ? 1 : 0;
        }
        return round(100 * $wins / max(1, $runs), 1);
    }

    /** @return list<string> */
    private function duelDeck(string $school): array
    {
        return DeckBuilder::build($school, 3, $this->unlocked($school, 3), false, $this->content);
    }

    /** Zauberschlüssel des Boss-Urteils (`boss.judgement.ability`) oder null. */
    private function judgementAbility(string $enemy): ?string
    {
        if (!$this->isBoss($enemy)) {
            return null;
        }
        $boss = $this->content->enemy($enemy)['boss'] ?? null;
        $j = is_array($boss) ? ($boss['judgement'] ?? null) : null;
        return is_array($j) && is_string($j['ability'] ?? null) ? $j['ability'] : null;
    }

    /**
     * @param list<array{seq: int, round: int, type: string, payload: array<string, mixed>}> $events
     * @param array{reactions: int, casts: int, spells: array<string, int>, judgements: int} $stats
     */
    private function count(array $events, array &$stats, ?string $judgement = null): void
    {
        foreach ($events as $e) {
            if ($e['type'] === 'reaction' && ($e['payload']['contributors'] ?? null) === [0]) {
                $stats['reactions']++;
            } elseif ($judgement !== null && $e['type'] === 'cast' && ($e['payload']['spell'] ?? null) === $judgement) {
                $stats['judgements']++;
            } elseif ($e['type'] === 'cast' && ($e['payload']['actor'] ?? null) === 0 && is_string($e['payload']['spell'] ?? null)) {
                $stats['casts']++;
                $key = $e['payload']['spell'];
                $stats['spells'][$key] = ($stats['spells'][$key] ?? 0) + 1;
            }
        }
    }

    /**
     * Kampf der Paarung anlegen (Runde 1 offen), wie CombatService::start bzw. startTutorial.
     * @return array{state: BattleState, events: list<array{seq: int, round: int, type: string, payload: array<string, mixed>}>}
     */
    public function create(string $school, string $enemy, string $seedHex): array
    {
        $tutorial = $enemy === self::TUTORIAL;
        return CombatEngine::create(
            $tutorial ? 'tutorial' : ($this->isBoss($enemy) ? 'boss' : 'pve'),
            [['characterId' => 1, 'name' => 'Simulation', 'school' => $school, 'level' => $this->levelFor($enemy), 'deck' => $this->deckFor($school, $enemy)]],
            [['enemyKey' => $tutorial ? 'training_dummy' : $enemy]],
            $this->content,
            $seedHex,
            0,
        );
    }
}
